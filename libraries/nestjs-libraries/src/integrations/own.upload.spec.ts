import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fetchMedia, ownUploadLocalPath } from './own.upload';

describe('own uploads are read from the disk, never fetched from the engine itself', () => {
  let dir: string;
  const bytes = Buffer.from('0123456789abcdefghij');
  const env = () => ({ FRONTEND_URL: 'http://localhost:4007', UPLOAD_DIRECTORY: dir });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'engine-uploads-'));
    mkdirSync(join(dir, '2026', '12', '01'), { recursive: true });
    writeFileSync(join(dir, '2026', '12', '01', 'clip.mp4'), bytes);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('maps an own upload address to its file, for pictures, video and audio alike', () => {
    for (const name of ['a.png', 'b.mp4', 'c.mp3', 'd.ogg']) {
      const file = ownUploadLocalPath(`http://localhost:4007/uploads/2026/12/01/${name}`, env());
      expect(file).toBe(join(dir, '2026', '12', '01', name));
    }
    expect(ownUploadLocalPath('http://localhost:4007/uploads/2026/12/01/a.png?v=2#x', env())).toBe(
      join(dir, '2026', '12', '01', 'a.png')
    );
  });

  it('leaves every other address alone, and refuses to leave the upload directory', () => {
    expect(ownUploadLocalPath('https://example.org/uploads/2026/12/01/a.png', env())).toBeNull();
    expect(ownUploadLocalPath('http://localhost:4007/api/users', env())).toBeNull();
    expect(ownUploadLocalPath('http://localhost:4007/uploads/../../etc/passwd', env())).toBeNull();
    expect(ownUploadLocalPath('http://localhost:4007/uploads/%2e%2e/%2e%2e/etc/passwd', env())).toBeNull();
    expect(ownUploadLocalPath('http://localhost:4007/uploads/', env())).toBeNull();
    expect(ownUploadLocalPath('http://localhost:4007/uploads/a%00.png', env())).toBeNull();
    expect(ownUploadLocalPath(undefined, env())).toBeNull();
    expect(ownUploadLocalPath('http://localhost:4007/uploads/x.png', {})).toBeNull();
  });

  it('answers HEAD, GET and a byte range from the file, with the same headers a server gives', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, env());
    try {
      const remote = jest.fn();
      const address = 'http://localhost:4007/uploads/2026/12/01/clip.mp4';

      const head = await fetchMedia(address, { method: 'HEAD' }, remote);
      expect(head.status).toBe(200);
      expect(head.headers.get('content-length')).toBe(String(bytes.length));

      const whole = await fetchMedia(address, {}, remote);
      expect(Buffer.from(await whole.arrayBuffer())).toEqual(bytes);

      const part = await fetchMedia(address, { headers: { Range: 'bytes=5-9' } }, remote);
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe(`bytes 5-9/${bytes.length}`);
      expect(Buffer.from(await part.arrayBuffer()).toString()).toBe('56789');

      const missing = await fetchMedia('http://localhost:4007/uploads/2026/12/01/none.mp4', {}, remote);
      expect(missing.status).toBe(404);
      expect(remote).not.toHaveBeenCalled();
    } finally {
      process.env = saved;
    }
  });

  it('sends any other address to the guarded fetch it was given', async () => {
    const remote = jest.fn().mockResolvedValue(new Response('x'));
    await fetchMedia('https://cdn.example.org/a.mp4', { method: 'HEAD' }, remote);
    expect(remote).toHaveBeenCalledWith('https://cdn.example.org/a.mp4', { method: 'HEAD' });
  });
});
