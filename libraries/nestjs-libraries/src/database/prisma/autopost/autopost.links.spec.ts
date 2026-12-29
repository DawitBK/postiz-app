import 'reflect-metadata';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import dns from 'node:dns/promises';

// Only what opens the links is under test: no database, no AI, no workflow engine.
jest.mock('@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository', () => ({ AutopostRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/make.is', () => ({ makeId: () => 'id' }));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.search.attribute', () => ({ organizationId: 'organizationId' }));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@langchain/openai', () => ({ ChatOpenAI: class {}, DallEAPIWrapper: class {} }));
jest.mock('@langchain/langgraph', () => ({ StateGraph: class {}, START: 'start', END: 'end' }));

import { AutopostService } from './autopost.service';

const feed = (link: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><item><title>a</title><link>${link}</link>` +
  `<pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><description>news</description></item></channel></rss>`;

// The feed's owner writes the links in it, so a link is an address a stranger asks the engine to open.
describe('autopost: links that come out of a feed', () => {
  const service = new AutopostService({} as any, {} as any, {} as any, {} as any);
  const seen: string[] = [];
  let internal: http.Server;
  let base: string;
  let lookup: jest.SpyInstance;
  let network: jest.SpyInstance | undefined;

  beforeAll(async () => {
    // stands in for a service that only this machine or its private network can reach
    internal = http.createServer((req, res) => {
      seen.push(req.url!);
      res.end(req.url === '/feed' ? feed('https://news.example/a') : '<body>internal secret</body>');
    });
    await new Promise<void>((resolve) => internal.listen(0, '127.0.0.1', resolve));
    base = `127.0.0.1:${(internal.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => internal.close(resolve)));

  beforeEach(() => {
    seen.length = 0;
    lookup = jest.spyOn(dns, 'lookup').mockImplementation((async (host: string) => [
      { address: host === 'inside.example' ? '10.0.0.5' : '93.184.216.34', family: 4 },
    ]) as any);
  });
  afterEach(() => {
    lookup.mockRestore();
    network?.mockRestore();
    network = undefined;
  });

  it('does not open an article link to this machine', async () => {
    expect(await service.loadUrl(`http://${base}/secret`)).toBe('');
    expect(seen).toEqual([]);
  });

  it('does not open a feed on this machine', async () => {
    expect(await service.loadXML(`http://${base}/feed`)).toEqual({ success: false });
    expect(seen).toEqual([]);
  });

  it.each([
    ['a private address', 'http://192.168.1.10/'],
    ['the cloud metadata address', 'http://169.254.169.254/latest/meta-data/'],
    ['this machine by its IPv6 address', 'http://[::1]/'],
    ['a name that leads to a private address', 'https://inside.example/'],
    ['a file', 'file:///etc/passwd'],
  ])('does not open %s', async (_, link) => {
    network = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('<body>internal secret</body>'));
    expect(await service.loadUrl(link)).toBe('');
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    ['an article', (url: string) => service.loadUrl(url), ''],
    ['a feed', (url: string) => service.loadXML(url), { success: false }],
  ])('does not follow a redirect of %s to this machine', async (_, open, nothing) => {
    network = jest.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(null, { status: 302, headers: { location: `http://${base}/secret` } })
    );
    expect(await open('https://news.example/a')).toEqual(nothing);
    expect(network).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
  });

  it('stops after a few redirects', async () => {
    network = jest.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(null, { status: 301, headers: { location: '/again' } })
    );
    expect(await service.loadUrl('https://news.example/a')).toBe('');
    expect(network.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it('still reads a public article, over http and through a redirect', async () => {
    network = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: 'https://news.example/b' } }))
      .mockResolvedValueOnce(new Response('<body><script>x()</script><p>Good news</p></body>'));
    expect(await service.loadUrl('http://news.example/a')).toBe('Good news');
    expect(network.mock.calls.map((c) => c[0])).toEqual(['http://news.example/a', 'https://news.example/b']);
  });

  it('still reads the newest item of a public feed', async () => {
    network = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(feed('https://news.example/a')));
    expect(await service.loadXML('https://news.example/feed')).toMatchObject({
      success: true,
      url: 'https://news.example/a',
      description: 'news',
    });
  });
});
