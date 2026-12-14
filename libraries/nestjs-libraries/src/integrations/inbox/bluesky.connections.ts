import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { BlueskyConnections } from './bluesky.session';

/**
 * The one set of signed-in Bluesky sessions the engine keeps, shared by the inbox reader and the actions so that a comment read and a
 * comment hidden a minute later use the same sign-in. Kept apart from `bluesky.session.ts` so that file stays free of Postiz imports.
 */
export const blueskyConnections = new BlueskyConnections({
  decrypt: (cipher) => AuthService.fixedDecryption(cipher),
});
