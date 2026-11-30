import { readFileSync } from 'fs';
import { join } from 'path';

// The engine had three lists of the file types it takes (the upload validation, the local storage and the Cloudflare storage). They drifted:
// the storage took audio the validation refused, and .mov was in none of them. Found 2026-12-01 when a real .mov upload was refused with 400.
// The lists are read from the source text: importing the validation module pulls in file-type, an ES module that jest here cannot load.
const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');
const listIn = (file: string, name: string): string[] => {
  const source = read(file);
  const start = source.indexOf(name);
  const body = source.slice(start, source.indexOf(']);', start));
  const found = [...body.matchAll(/'([a-z0-9.+-]+\/[a-z0-9.+-]+)'/g)].map((m) => m[1]);
  return [...new Set(found)].sort(); // a type repeated in a comment counts once
};

describe('the lists of file types the engine takes agree', () => {
  const validation = listIn('custom.upload.validation.ts', 'UPLOAD_ALLOWED_MIME');
  const local = listIn('local.storage.ts', 'LOCAL_STORAGE_ALLOWED_MIME');
  const cloudflare = listIn('cloudflare.storage.ts', 'ALLOWED_MIME_TYPES');

  it('take phone video, audio files and documents as well as pictures and mp4', () => {
    for (const mime of [
      'image/png',
      'video/mp4',
      'video/quicktime',
      'video/webm',
      'audio/mpeg',
      'audio/x-m4a',
      'audio/wav',
      'audio/flac',
      'application/ogg',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ])
      expect(validation).toContain(mime);
  });

  it('the validation, the local storage and the Cloudflare storage take exactly the same types', () => {
    expect(local).toEqual(validation);
    expect(cloudflare).toEqual(validation);
  });

  it('audio files and documents have a size limit (a type without one would be refused as unsupported)', () => {
    const source = read('custom.upload.validation.ts');
    expect(source).toContain("mimeType.startsWith('audio/')");
    expect(source).toContain("mimeType.startsWith('application/')");
  });
});
