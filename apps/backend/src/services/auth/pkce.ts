import { createHash, createHmac } from 'crypto';

/**
 * Kerchanshe change (DCC W-07): PKCE for the generic OAuth sign-in. The Group single sign-on refuses an authorization request without it
 * ("Authorization Server policy requires PKCE"), and the stock provider sends none.
 *
 * The code verifier has to be secret and the same at the start and at the token exchange, but this server keeps no per-login storage.
 * So it is derived: HMAC-SHA256 of the login's random `state` under the server's own secret. `state` is bound to the browser by the
 * `oauth_state` cookie, and only the server knows the secret, so the verifier cannot be computed from what travels through the browser
 * (the challenge is a one-way hash of it).
 */
export function pkceVerifier(state: string, secret: string): string {
  return createHmac('sha256', secret).update(`pkce:${state}`).digest('base64url');
}

export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}
