import 'reflect-metadata';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { YoutubeProvider } from './youtube.provider';

// The engine's own uploads live on its disk. On a host where FRONTEND_URL is a loopback or private address the engine cannot fetch
// its own address, so the size and the byte ranges of a video must come from the file, never from the network.
describe('YouTube reads the engine\'s own uploads from the disk', () => {
  let dir: string;
  const saved = { front: process.env.FRONTEND_URL, dir: process.env.UPLOAD_DIRECTORY };
  const address = 'http://localhost:4007/uploads/2026/12/01/clip.mp4';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'engine-uploads-'));
    mkdirSync(join(dir, '2026', '12', '01'), { recursive: true });
    writeFileSync(join(dir, '2026', '12', '01', 'clip.mp4'), Buffer.from('0123456789abcdefghij'));
    process.env.FRONTEND_URL = 'http://localhost:4007';
    process.env.UPLOAD_DIRECTORY = dir;
  });
  afterAll(() => {
    process.env.FRONTEND_URL = saved.front;
    process.env.UPLOAD_DIRECTORY = saved.dir;
    rmSync(dir, { recursive: true, force: true });
  });

  it('gets the size and a byte range from the file, with no request to the network', async () => {
    const provider: any = new YoutubeProvider();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('the network must not be used'));
    try {
      expect(await provider.youtubeMediaSize(address)).toBe(20);
      const body = await provider.youtubeChunkStream(address, 5, 9);
      expect(await new Response(body).text()).toBe('56789');
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });
});
