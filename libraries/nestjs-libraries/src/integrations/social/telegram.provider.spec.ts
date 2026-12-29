import 'reflect-metadata';

const sendMessage = jest.fn();
const sendMediaGroup = jest.fn();
jest.mock('node-telegram-bot-api', () =>
  jest.fn().mockImplementation(() => ({ sendMessage, sendMediaGroup }))
);
const timer = jest.fn().mockResolvedValue(undefined);
jest.mock('@gitroom/helpers/utils/timer', () => ({ timer: (ms: number) => timer(ms) }));

import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { TelegramProvider } from './telegram.provider';

const failure = (code: string, message: string, errorCode?: number) =>
  Object.assign(new Error(`${code}: ${message}`), {
    code,
    ...(errorCode ? { response: { body: { error_code: errorCode } } } : {}),
  });

// Temporal runs a failed post again unless the error is BadBody, and Telegram cannot be asked whether a send arrived.
describe('telegram: a lost answer', () => {
  const send = () =>
    new TelegramProvider().post('channel', '-1001', [
      { id: '1', message: 'hello', media: [] } as any,
    ]);

  beforeEach(() => sendMessage.mockReset());

  it.each([
    ['the connection broke', failure('EFATAL', 'Error: socket hang up')],
    ['the connection was reset', failure('EFATAL', 'Error: read ECONNRESET')],
    ['the answer was cut off or a gateway page', failure('EPARSE', 'Error parsing response')],
    ['Telegram answered 502', failure('ETELEGRAM', '502 Bad Gateway', 502)],
  ])('stops with a warning when %s', async (_, error) => {
    sendMessage.mockRejectedValue(error);
    const thrown: any = await send().catch((e) => e);
    expect(thrown).toBeInstanceOf(BadBody);
    expect(thrown.message).toContain('may have already published');
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Telegram said too many requests', failure('ETELEGRAM', '429 Too Many Requests', 429)],
    ['no connection was made', failure('EFATAL', 'Error: connect ECONNREFUSED 1.2.3.4:443')],
    ['the name did not resolve', failure('EFATAL', 'Error: getaddrinfo ENOTFOUND api.telegram.org')],
  ])('leaves the error retryable when %s', async (_, error) => {
    sendMessage.mockRejectedValue(error);
    await expect(send()).rejects.toBe(error);
  });
});

// Telegram answers 429 with the seconds after which it takes the next send. Nothing was sent, so it is safe to wait and send again.
describe('telegram: too many requests', () => {
  const limited = (seconds: number) =>
    Object.assign(new Error('ETELEGRAM: 429 Too Many Requests'), {
      code: 'ETELEGRAM',
      response: { body: { ok: false, error_code: 429, parameters: { retry_after: seconds } } },
    });
  const post = (media: any[] = []) =>
    new TelegramProvider().post('channel', '-1001', [{ id: '1', message: 'hello', media } as any]);

  beforeEach(() => [sendMessage, sendMediaGroup, timer].forEach((mock) => mock.mockClear()));
  afterEach(() => [sendMessage, sendMediaGroup].forEach((mock) => mock.mockReset()));

  it('waits as long as Telegram says, then sends', async () => {
    sendMessage.mockRejectedValueOnce(limited(17)).mockResolvedValueOnce({ message_id: 5 });
    expect(await post()).toMatchObject([{ postId: '5', status: 'completed' }]);
    expect(timer.mock.calls).toEqual([[17000]]);
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it('stops for good, saying it was not published, when the waits get too long', async () => {
    sendMessage.mockRejectedValue(limited(400));
    const thrown: any = await post().catch((e) => e);
    expect(thrown).toBeInstanceOf(BadBody);
    expect(thrown.message).toContain('was not published');
    expect(timer.mock.calls).toEqual([[400000]]);
  });

  it('sends only the part that was refused again, not the part that is already out', async () => {
    const media = Array.from({ length: 11 }, (_, i) => ({ path: `https://files.example/${i}.png` }));
    sendMediaGroup
      .mockResolvedValueOnce([{ message_id: 8 }])
      .mockRejectedValueOnce(limited(3))
      .mockResolvedValueOnce([{ message_id: 9 }]);
    expect(await post(media)).toMatchObject([{ postId: '8' }]);
    expect(sendMediaGroup.mock.calls.map((c) => c[1].length)).toEqual([10, 1, 1]);
  });
});
