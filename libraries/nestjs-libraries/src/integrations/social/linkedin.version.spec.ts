import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LinkedinProvider } from './linkedin.provider';
import { LINKEDIN_API_VERSION } from './linkedin.version';

/** Every source file under `src`, without the specs. */
const sources = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.spec.ts') ? [path] : [];
  });

describe('the LinkedIn API version', () => {
  it('is not one LinkedIn has announced the end of for January 2027 or earlier', () => {
    expect(LINKEDIN_API_VERSION).toMatch(/^20\d{2}(0[1-9]|1[0-2])$/);
    expect(Number(LINKEDIN_API_VERSION)).toBeGreaterThan(202601);
  });

  it('is written in one place: no call carries a version of its own', () => {
    const own = sources(resolve(__dirname, '..', '..')).filter((path) =>
      /linkedin-version['"]?\s*:\s*['"`]\d/i.test(readFileSync(path, 'utf8'))
    );
    expect(own).toEqual([]);
  });

  it('goes out with a comment on a post, which used to send a version that ended in 2024', async () => {
    const provider = new LinkedinProvider();
    const sent: { url: string; headers: Record<string, string> }[] = [];
    provider.fetch = (async (url: string, init: { headers: Record<string, string> }) => {
      sent.push({ url, headers: init.headers });
      return { json: async () => ({ object: 'urn:li:activity:1' }) };
    }) as unknown as typeof provider.fetch;
    await (
      provider as unknown as {
        createCommentPost(...args: unknown[]): Promise<string>;
      }
    ).createCommentPost('1', 'token', { message: 'Thank you' }, 'urn:li:share:1', 'company');
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toContain('/rest/socialActions/');
    expect(sent[0].headers['LinkedIn-Version']).toBe(LINKEDIN_API_VERSION);
  });
});
