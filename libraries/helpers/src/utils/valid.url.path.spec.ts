import { readFileSync } from 'fs';
import { join } from 'path';
import { ALLOWED_POST_FILE_EXTENSIONS, ValidUrlExtension } from './valid.url.path';

// A fourth list of file types (found 2026-12-01): a post refused any file that was not a picture or .mp4 ("File must have a valid extension"),
// although the upload had just stored it. The post's list must cover every type the upload takes.
describe('the file endings a post may carry', () => {
  const check = new ValidUrlExtension();
  const ok = (name: string) => check.validate(name, {} as any);

  it('take pictures, video, audio files and documents, with or without a query', () => {
    for (const name of [
      'a.png',
      'a.JPG',
      'a.jpeg',
      'a.gif',
      'a.webp',
      'a.mp4',
      'a.mov',
      'a.webm',
      'a.mp3',
      'a.m4a',
      'a.wav',
      'a.ogg',
      'a.flac',
      'a.pdf',
      'a.docx',
      'a.xlsx',
      'a.pptx',
      'http://localhost:4007/uploads/2026/12/01/x.mov?v=1',
    ])
      expect(ok(name)).toBe(true);
  });

  it('refuse what is not on the list', () => {
    for (const name of ['a.exe', 'a.html', 'a.svg', 'a.zip', 'a', '', 'a.png.exe'])
      expect(ok(name)).toBe(false);
    expect(check.validate(undefined as any, {} as any)).toBe(false);
  });

  it('cover every type the upload accepts', () => {
    const source = readFileSync(
      join(__dirname, '../../../nestjs-libraries/src/upload/custom.upload.validation.ts'),
      'utf8'
    );
    const start = source.indexOf('UPLOAD_ALLOWED_MIME');
    const mimes = [
      ...new Set(
        [...source.slice(start, source.indexOf(']);', start)).matchAll(/'([a-z0-9.+-]+\/[a-z0-9.+-]+)'/g)].map(
          (m) => m[1]
        )
      ),
    ];
    const endingOf: Record<string, string[]> = {
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/gif': ['.gif'],
      'image/webp': ['.webp'],
      'image/avif': [],
      'image/bmp': [],
      'image/tiff': [],
      'video/mp4': ['.mp4'],
      'video/quicktime': ['.mov'],
      'video/webm': ['.webm'],
      'audio/mpeg': ['.mp3'],
      'audio/mp4': ['.m4a'],
      'audio/x-m4a': ['.m4a'],
      'audio/wav': ['.wav'],
      'audio/ogg': ['.ogg'],
      'application/ogg': ['.ogg'],
      'audio/flac': ['.flac'],
      'audio/x-flac': ['.flac'],
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
    };
    for (const mime of mimes) {
      expect(endingOf[mime]).toBeDefined(); // a new upload type needs a line here, and an ending in the list
      for (const ext of endingOf[mime]) expect(ALLOWED_POST_FILE_EXTENSIONS).toContain(ext);
    }
  });
});
