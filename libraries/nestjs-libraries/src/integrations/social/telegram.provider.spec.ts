import 'reflect-metadata';

const sendMessage = jest.fn();
jest.mock('node-telegram-bot-api', () =>
  jest.fn().mockImplementation(() => ({ sendMessage }))
);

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
