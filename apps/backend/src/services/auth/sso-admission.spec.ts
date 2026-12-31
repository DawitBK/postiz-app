import { SSO_NO_ACCESS, ssoAdmission } from './sso-admission';

describe('ssoAdmission', () => {
  it('admits a verified address, lower-cased and trimmed', () => {
    expect(
      ssoAdmission({ email: '  Admin@Company.example ', emailVerified: true, allowList: undefined })
    ).toEqual({ ok: true, email: 'admin@company.example', message: '' });
  });

  it.each([false, undefined])('refuses an address the identity provider did not verify (%s)', (verified) => {
    expect(ssoAdmission({ email: 'admin@company.example', emailVerified: verified, allowList: undefined })).toEqual({
      ok: false,
      email: '',
      message: SSO_NO_ACCESS,
    });
  });

  it('refuses a missing or blank address', () => {
    for (const email of [undefined, '', '   ']) {
      expect(ssoAdmission({ email, emailVerified: true, allowList: undefined }).ok).toBe(false);
    }
  });

  it('with an allow list, admits only the people on it (any case, spaces around the commas)', () => {
    const allowList = 'a@company.example , B@Company.example';
    expect(ssoAdmission({ email: 'b@company.example', emailVerified: true, allowList }).ok).toBe(true);
    expect(ssoAdmission({ email: 'c@company.example', emailVerified: true, allowList }).ok).toBe(false);
  });

  it('an empty allow list means no extra restriction', () => {
    expect(ssoAdmission({ email: 'c@company.example', emailVerified: true, allowList: ' , ' }).ok).toBe(true);
  });

  it('never gives a different reason for a refusal (no way to tell who has an account)', () => {
    const reasons = [
      ssoAdmission({ email: 'x@y.z', emailVerified: false, allowList: undefined }),
      ssoAdmission({ email: 'x@y.z', emailVerified: true, allowList: 'other@y.z' }),
      ssoAdmission({ email: '', emailVerified: true, allowList: undefined }),
    ].map((r) => (r.ok ? 'ok' : r.message));
    expect(new Set(reasons).size).toBe(1);
  });
});
