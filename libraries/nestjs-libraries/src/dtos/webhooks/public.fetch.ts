import { ssrfSafeDispatcher } from './ssrf.safe.dispatcher';
import { isSafePublicUrl } from './webhook.url.validator';

const MAX_REDIRECTS = 5;
const TIMEOUT = 60_000;

/**
 * Reads a page or feed whose address comes from outside (a feed, or a link in
 * one). Every address is checked before it is opened, each redirect included,
 * so the link cannot lead to this machine or its private network. The
 * dispatcher repeats the check on the address the connection really goes to.
 */
export async function fetchPublicText(
  url: string,
  headers: Record<string, string> = {}
): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT);
  let current = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!(await isSafePublicUrl(current))) {
      throw new Error('Blocked URL');
    }

    const response = await fetch(current, {
      headers,
      signal,
      redirect: 'manual',
      // @ts-ignore - undici option, not in lib.dom fetch types
      dispatcher: ssrfSafeDispatcher,
    });

    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) {
      return response.text();
    }

    await response.body?.cancel();
    current = new URL(location, current).toString();
  }

  throw new Error('Too many redirects');
}
