import {
  InboxChannelContext,
  InboxNetworkError,
  InboxReplyTarget,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';
import { ActionSupport, NetworkActions } from './actions.types';

const baseUrl = () =>
  (process.env.PRACTICE_NETWORK_URL || 'http://practice-network:4100').replace(/\/$/, '');

const call = async (
  ctx: InboxChannelContext,
  method: string,
  path: string,
  body?: unknown
): Promise<void> => {
  const response = await (ctx.fetchImpl ?? fetch)(baseUrl() + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new InboxNetworkError(
      `Practice network answered ${response.status} to ${method} ${path}`,
      response.status,
      response.status === 429 || response.status >= 500
    );
  }
};

/**
 * The pretend network (development and tests only, like its channel type and its inbox): every action is offered and really happens
 * there, so the whole path from the DCC screen to "the network did it" can be proven without a developer app.
 */
export class PracticeActions implements NetworkActions {
  readonly identifiers = ['practice'] as const;

  support(): ActionSupport {
    return {
      hideComment: { supported: true, note: 'Practice network: marks the comment hidden.' },
      deleteComment: { supported: true, note: 'Practice network: deletes the comment.' },
      blockAuthor: { supported: true, note: 'Practice network: remembers the person as blocked.' },
      removePost: { supported: true, note: 'Practice network: deletes the post.' },
    };
  }

  async hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await call(ctx, 'POST', `/api/comments/${encodeURIComponent(target.networkId)}/hide`);
  }

  async deleteComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await call(ctx, 'DELETE', `/api/comments/${encodeURIComponent(target.networkId)}`);
  }

  async blockAuthor(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await call(ctx, 'POST', `/api/comments/${encodeURIComponent(target.networkId)}/block`);
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    await call(ctx, 'DELETE', `/api/posts/${encodeURIComponent(networkPostId)}`);
  }
}
