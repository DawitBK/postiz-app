import { pkceChallenge, pkceVerifier } from './pkce';

describe('pkce', () => {
  it('derives the same verifier for the same state and secret, and a different one for another state or secret', () => {
    expect(pkceVerifier('login-abc', 's1')).toBe(pkceVerifier('login-abc', 's1'));
    expect(pkceVerifier('login-abc', 's1')).not.toBe(pkceVerifier('login-abd', 's1'));
    expect(pkceVerifier('login-abc', 's1')).not.toBe(pkceVerifier('login-abc', 's2'));
  });

  it('makes a verifier that is valid under RFC 7636 (43 to 128 characters of the unreserved set)', () => {
    const verifier = pkceVerifier('login-abc', 'secret');
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
  });

  it('computes the S256 challenge of the RFC 7636 appendix B example', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
    );
  });

  it('never exposes the verifier in the challenge', () => {
    const verifier = pkceVerifier('login-abc', 'secret');
    expect(pkceChallenge(verifier)).not.toContain(verifier);
  });
});
