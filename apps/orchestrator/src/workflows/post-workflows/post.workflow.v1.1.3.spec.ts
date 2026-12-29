import http from 'node:http';
import { AddressInfo } from 'node:net';
import { ActivityFailure, ApplicationFailure } from '@temporalio/common';

// The workflow's own code runs; the engine around it is replaced by the activities below.
const activities: Record<string, jest.Mock> = {};
jest.mock('@temporalio/workflow', () => ({
  ...jest.requireActual('@temporalio/common'),
  proxyActivities: () =>
    new Proxy({}, { get: (_, name: string) => (...args: any[]) => activities[name](...args) }),
  sleep: jest.fn().mockResolvedValue(undefined),
  defineSignal: (name: string) => name,
  setHandler: jest.fn(),
  startChild: jest.fn(),
}));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.search.attribute', () => ({ postId: 'postId' }));
jest.mock('@gitroom/nestjs-libraries/services/make.is', () => ({ makeId: () => 'id' }));

// The real bot library, talking to a local stand-in for Telegram.
jest.mock('node-telegram-bot-api', () => {
  const Bot = jest.requireActual('node-telegram-bot-api');
  return class extends Bot {
    constructor() {
      super('1:test', { baseApiUrl: 'http://127.0.0.1:1' });
      (globalThis as any).telegramStandIn = this;
    }
  };
});

import { postWorkflowV112 } from './post.workflow.v1.1.2';
import { postWorkflowV113 } from './post.workflow.v1.1.3';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';

const integration = { id: 'i', name: 'Channel', providerIdentifier: 'telegram', organizationId: 'o' };
const failure = (cause: Error) =>
  new ActivityFailure('failed', 'postSocialPending', '1', 'MAXIMUM_ATTEMPTS_REACHED' as any, undefined, cause);
const transient = () => failure(ApplicationFailure.create({ message: 'try again', type: 'Error' }));

describe('post workflow: what the post is shown as while it is tried again', () => {
  // every state the post had, in order, as DCC could have read it
  let states: string[];
  let list: any[];

  beforeEach(() => {
    states = [];
    list = [{ id: 'p', state: 'QUEUE', organizationId: 'o', publishDate: new Date(0), settings: '{}', integration }];
    Object.assign(activities, {
      getPost: jest.fn(async () => list[0]),
      getPostsList: jest.fn(async () => list),
      isCommentable: jest.fn(async () => true),
      changeState: jest.fn(async (id: string, state: string) => void states.push(`${id} ${state}`)),
      updatePost: jest.fn(async (id: string) => void states.push(`${id} PUBLISHED`)),
      inAppNotification: jest.fn(async () => undefined),
      sendWebhooks: jest.fn(async () => undefined),
      internalPlugs: jest.fn(async () => []),
      globalPlugs: jest.fn(async () => []),
      postComment: jest.fn(async () => [{ id: 'c', postId: '2', releaseURL: 'u', status: 'completed' }]),
      postSocialPending: jest.fn(async () => [{ id: 'p', postId: '1', releaseURL: 'u', status: 'completed' }]),
    });
  });

  const run = (workflow: typeof postWorkflowV113) => workflow({ taskQueue: 'telegram', postId: 'p', organizationId: 'o' });

  it('the version before this one showed a post as failed that then went out', async () => {
    activities.postSocialPending.mockRejectedValueOnce(transient());
    await run(postWorkflowV112);
    expect(states).toEqual(['p ERROR', 'p PUBLISHED']);
  });

  it('is never shown as failed when a later attempt publishes it', async () => {
    activities.postSocialPending.mockRejectedValueOnce(transient()).mockRejectedValueOnce(transient());
    await run(postWorkflowV113);
    expect(states).toEqual(['p PUBLISHED']);
    expect(activities.postSocialPending).toHaveBeenCalledTimes(3);
  });

  it('does not leave a published post as failed because its comment needed a second attempt', async () => {
    list.push({ ...list[0], id: 'c' });
    activities.postComment.mockRejectedValueOnce(transient());
    await run(postWorkflowV113);
    expect(states).toEqual(['p PUBLISHED', 'c PUBLISHED']);
  });

  it('is shown as failed once, with the reason kept, when no attempt publishes it', async () => {
    const error = transient();
    activities.postSocialPending.mockRejectedValue(error);
    await run(postWorkflowV113);
    expect(activities.postSocialPending).toHaveBeenCalledTimes(5);
    expect(activities.changeState.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ['ERROR', error],
      ['ERROR', 'Could not publish after several attempts'],
    ]);
    // nothing is sent after the post was first shown as failed
    expect(Math.max(...activities.postSocialPending.mock.invocationCallOrder)).toBeLessThan(
      activities.changeState.mock.invocationCallOrder[0]
    );
  });

  it('still stops at once on a final refusal', async () => {
    activities.postSocialPending.mockRejectedValue(
      failure(ApplicationFailure.create({ message: 'may have already published', type: 'bad_body', nonRetryable: true }))
    );
    await run(postWorkflowV113);
    expect(states).toEqual(['p ERROR']);
    expect(activities.postSocialPending).toHaveBeenCalledTimes(1);
  });

  describe('with a stand-in for Telegram', () => {
    let server: http.Server;
    let answers: Array<'limit' | 'cut' | 'ok'>;
    let requests: number;
    let channel: number;

    beforeAll(async () => {
      server = http.createServer((req, res) => {
        req.resume().on('end', () => {
          requests++;
          const answer = answers.shift() || 'ok';
          res.setHeader('content-type', 'application/json');
          if (answer === 'limit') {
            res.statusCode = 429;
            return res.end(
              JSON.stringify({
                ok: false,
                error_code: 429,
                description: 'Too Many Requests: retry after 1',
                parameters: { retry_after: 1 },
              })
            );
          }
          channel++;
          if (answer === 'cut') return res.destroy();
          res.end(JSON.stringify({ ok: true, result: { message_id: 7 } }));
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      (globalThis as any).telegramStandIn.options.baseApiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise((resolve) => server.close(resolve)));

    beforeEach(() => {
      requests = channel = 0;
      // as the engine does: an error of the provider reaches the workflow inside an ActivityFailure
      activities.postSocialPending.mockImplementation(async () => {
        try {
          return await new TelegramProvider().post('channel', '-1001', [{ id: 'p', message: 'hello', media: [] } as any]);
        } catch (err: any) {
          throw failure(err instanceof ApplicationFailure ? err : ApplicationFailure.create({ message: err.message, type: 'Error' }));
        }
      });
    });

    it('waits out "too many requests" and publishes once, never shown as failed', async () => {
      answers = ['limit', 'limit', 'ok'];
      const started = Date.now();
      await run(postWorkflowV113);
      expect(states).toEqual(['p PUBLISHED']);
      expect([requests, channel]).toEqual([3, 1]);
      expect(Date.now() - started).toBeGreaterThanOrEqual(1900);
      expect(activities.postSocialPending).toHaveBeenCalledTimes(1);
    }, 15000);

    it('stops and warns when the answer is lost after the wait, with one copy in the channel', async () => {
      answers = ['limit', 'cut'];
      await run(postWorkflowV113);
      expect(states).toEqual(['p ERROR']);
      expect([requests, channel]).toEqual([2, 1]);
      expect(activities.changeState.mock.calls[0][2].cause.message).toContain('may have already published');
    }, 15000);
  });
});
