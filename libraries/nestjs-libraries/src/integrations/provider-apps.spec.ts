import { providerApps, PROVIDER_APPS } from './provider-apps';

describe('providerApps', () => {
  it('says which names are missing and never returns a value', () => {
    const all = providerApps({
      X_API_KEY: 'secret-key',
      X_API_SECRET: '  ',
      FACEBOOK_APP_ID: 'id',
      FACEBOOK_APP_SECRET: 'sec',
    });
    const x = all.find((a) => a.identifier === 'x')!;
    expect(x).toMatchObject({ configured: false, missing: ['X_API_SECRET'] });
    expect(JSON.stringify(all)).not.toContain('secret-key');
    expect(all.find((a) => a.identifier === 'facebook')!.configured).toBe(true);
    // Instagram through a page shares the Meta app with Facebook.
    expect(all.find((a) => a.identifier === 'instagram')!.configured).toBe(true);
  });

  it('a network that needs no developer app is always ready, and every provider is listed once', () => {
    const all = providerApps({});
    expect(all.find((a) => a.identifier === 'bluesky')).toMatchObject({
      configured: true,
      missing: [],
    });
    expect(new Set(PROVIDER_APPS.map((a) => a.identifier)).size).toBe(PROVIDER_APPS.length);
    expect(all.every((a) => a.redirectPath.startsWith('/integrations/social/'))).toBe(true);
  });
});
