import { createReadStream, statSync } from 'fs';
import { resolve, sep } from 'path';
import { Readable } from 'stream';

/**
 * Where the engine's own uploads live on this machine, for a media address that points at them.
 *
 * With local storage an upload's address is FRONTEND_URL + '/uploads/YYYY/MM/DD/<name>'. On a host where FRONTEND_URL is a loopback
 * or private address (the engine on the same machine as DCC, reached only by DCC) the engine cannot fetch that address from itself:
 * its SSRF guard refuses loopback and private addresses (as it must for anything a user supplies), and nothing listens there from inside
 * its own container. So a provider that downloads the bytes would fail ("Blocked IP") for every picture, video and audio file.
 * The file is on this disk, so it is read from the disk, and only from the upload directory (the resolved path must stay inside it).
 * Anything else, including another host's address, returns null and goes through the normal guarded fetch.
 */
export function ownUploadLocalPath(
  address: string | undefined | null,
  env: { FRONTEND_URL?: string; UPLOAD_DIRECTORY?: string } = process.env
): string | null {
  const front = (env.FRONTEND_URL || '').replace(/\/+$/, '');
  const dir = env.UPLOAD_DIRECTORY;
  if (!address || !front || !dir) return null;
  const prefix = `${front}/uploads/`;
  if (!address.startsWith(prefix)) return null;
  let relative = address.slice(prefix.length).split('#')[0].split('?')[0];
  try {
    relative = decodeURIComponent(relative);
  } catch {
    return null;
  }
  if (!relative || relative.includes('\0')) return null;
  const base = resolve(dir);
  const file = resolve(base, relative);
  return file.startsWith(base + sep) ? file : null;
}

/**
 * fetch() for a media address: an own upload is answered from the disk (the same status, content-length and body a real server gives,
 * including a byte range), everything else goes to `remote` (the caller's guarded fetch). GET and HEAD only.
 */
export async function fetchMedia(
  address: string,
  init: { method?: string; headers?: Record<string, string> } & Record<string, any>,
  remote: (address: string, init: any) => Promise<Response>
): Promise<Response> {
  const local = ownUploadLocalPath(address);
  if (!local) return remote(address, init);
  let size: number;
  try {
    size = statSync(local).size;
  } catch {
    return new Response(null, { status: 404 });
  }
  const headers: Record<string, string> = {
    'content-length': String(size),
    'accept-ranges': 'bytes',
  };
  if ((init.method || 'GET').toUpperCase() === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }
  const range = /^bytes=(\d+)-(\d*)$/.exec(init.headers?.Range || '');
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start > end) return new Response(null, { status: 416 });
    return new Response(
      Readable.toWeb(createReadStream(local, { start, end })) as any,
      {
        status: 206,
        headers: {
          ...headers,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${size}`,
        },
      }
    );
  }
  return new Response(Readable.toWeb(createReadStream(local)) as any, {
    status: 200,
    headers,
  });
}
