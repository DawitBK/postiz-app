import 'reflect-metadata';

jest.mock('@gitroom/helpers/utils/timer', () => ({ timer: jest.fn().mockResolvedValue(undefined) }));

import { BadBody, SocialAbstract } from './social.abstract';

class Probe extends SocialAbstract {
  identifier = 'probe';
}

const answer = (status: number, body = '{}') => new Response(body, { status });

// A gateway answer (502, 503, 504) does not say whether the platform did the work. With an Idempotency-Key the request can be sent
// again safely; without one it cannot, so it must still stop and be reported.
describe('fetch: gateway answers and idempotent requests', () => {
  let network: jest.SpyInstance;
  afterEach(() => network.mockRestore());

  it('sends a request with an Idempotency-Key again after a 502, with the same key, and returns the answer', async () => {
    network = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(answer(502, '<html>Bad Gateway</html>'))
      .mockResolvedValueOnce(answer(504, ''))
      .mockResolvedValueOnce(answer(201, '{"id":"1"}'));
    const result = await new Probe().fetch('https://example.test/api/v1/statuses', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'k-1' },
    });
    expect(result.status).toBe(201);
    expect(network).toHaveBeenCalledTimes(3);
    for (const call of network.mock.calls)
      expect(new Headers((call[1] as any).headers).get('idempotency-key')).toBe('k-1');
  });

  it('gives up after a few tries when the gateway keeps answering 502', async () => {
    network = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => answer(502));
    await expect(
      new Probe().fetch('https://example.test/x', { method: 'POST', headers: { 'Idempotency-Key': 'k-2' } })
    ).rejects.toBeInstanceOf(BadBody);
    expect(network.mock.calls.length).toBeGreaterThan(1);
    expect(network.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('does not send a request without an Idempotency-Key again after a 502 (it could be done twice)', async () => {
    network = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => answer(502));
    await expect(new Probe().fetch('https://example.test/x', { method: 'POST' })).rejects.toBeInstanceOf(BadBody);
    expect(network).toHaveBeenCalledTimes(1);
  });
});
