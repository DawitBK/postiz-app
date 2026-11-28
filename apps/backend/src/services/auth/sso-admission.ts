/**
 * Kerchanshe change (DCC W-07): who may enter the engine through the Group SSO when registration is closed.
 *
 * Upstream lets the generic OAuth sign-in create a new organisation and user for anybody the identity provider knows,
 * even with DISABLE_REGISTRATION=true. In DCC the engine has a handful of administrators, created by hand, so the SSO
 * may only sign in a person who already has an account here. This decides the identity half of that: a verified
 * e-mail address, and (when POSTIZ_OAUTH_ALLOWED_EMAILS is set) one that is on the allow list. The other half, that the
 * person exists and is active, is checked by the caller against the database.
 */
export const SSO_NO_ACCESS =
  'This account has no access to the engine. Ask an engine administrator to create your account first.';

// Not a union on purpose: the fork compiles without strict null checks, where a union on `ok` does not narrow.
export interface SsoAdmission {
  ok: boolean;
  /** The normalised address when ok, otherwise empty. */
  email: string;
  /** Why not, when not ok; otherwise empty. */
  message: string;
}

export function ssoAdmission(input: {
  email: string | undefined;
  /** What the identity provider says. Anything but a clear yes is a no. */
  emailVerified: boolean | undefined;
  /** POSTIZ_OAUTH_ALLOWED_EMAILS: comma separated, optional. */
  allowList: string | undefined;
}): SsoAdmission {
  const email = (input.email ?? '').trim().toLowerCase();
  if (!email || input.emailVerified !== true) {
    return { ok: false, email: '', message: SSO_NO_ACCESS };
  }
  const allowed = (input.allowList ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length > 0 && !allowed.includes(email)) {
    return { ok: false, email: '', message: SSO_NO_ACCESS };
  }
  return { ok: true, email, message: '' };
}
