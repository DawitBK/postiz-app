import {
  InboxNetworkError,
  InboxNotSupportedError,
  InboxReplyTarget,
  InboxTokenError,
} from '../inbox/inbox.types';
import { channel, scriptedFetch } from '../inbox/readers/fetch.stub';
import { actionsFor, allNetworkActions, realNetworkActions } from './index';
import { FacebookActions, InstagramActions } from './meta.actions';
import {
  LinkedinActions,
  LinkedinMemberActions,
  TiktokActions,
  XActions,
  YoutubeActions,
} from './other.actions';
import { BlueskyActions, BlueskySession } from './bluesky.actions';
import { PracticeActions } from './practice.actions';

const target = (over: Partial<InboxReplyTarget> = {}): InboxReplyTarget => ({
  networkId: 'C-1',
  kind: 'comment',
  networkPostId: 'P-1',
  parentNetworkId: null,
  threadId: null,
  authorId: 'USER-9',
  replyContext: {},
  ...over,
});
const params = (url: URL) => Object.fromEntries(url.searchParams);

describe('every network says honestly what it can do', () => {
  it('gives a reason for everything it cannot do, and a refusal that matches', async () => {
    for (const actions of allNetworkActions().concat(new PracticeActions())) {
      const support = actions.support();
      expect(Object.keys(support).sort()).toEqual(['blockAuthor', 'deleteComment', 'hideComment', 'removePost']);
      const calls = {
        hideComment: () => actions.hideComment(channel(fetch), target()),
        deleteComment: () => actions.deleteComment(channel(fetch), target()),
        blockAuthor: () => actions.blockAuthor(channel(fetch), target()),
        removePost: () => actions.removePost(channel(fetch), 'P-1'),
      };
      for (const [name, allowance] of Object.entries(support)) {
        if (!allowance.supported) {
          expect(allowance.reason.length).toBeGreaterThan(20);
          await expect(calls[name as keyof typeof calls]()).rejects.toBeInstanceOf(InboxNotSupportedError);
        }
      }
    }
  });

  it('serves every provider identifier Postiz has for the six networks, and the practice network only when it is switched on', () => {
    for (const id of ['facebook', 'instagram', 'instagram-standalone', 'linkedin', 'linkedin-page', 'youtube', 'tiktok', 'x'])
      expect(realNetworkActions.some((a) => a.identifiers.includes(id as never))).toBe(true);
    const before = process.env.POSTIZ_PRACTICE_NETWORK;
    delete process.env.POSTIZ_PRACTICE_NETWORK;
    expect(actionsFor('practice')).toBeUndefined();
    process.env.POSTIZ_PRACTICE_NETWORK = 'true';
    expect(actionsFor('practice')).toBeInstanceOf(PracticeActions);
    if (before === undefined) delete process.env.POSTIZ_PRACTICE_NETWORK;
    else process.env.POSTIZ_PRACTICE_NETWORK = before;
  });
});

describe('Facebook', () => {
  const actions = new FacebookActions();

  it('hides, deletes and blocks through the Graph API and removes a post, with the token in the query and never in a message', async () => {
    const stub = scriptedFetch([
      { assert: (r) => { expect([r.method, r.url.pathname, params(r.url)]).toEqual(['POST', '/v25.0/C-1', { is_hidden: 'true', access_token: 'tok-secret' }]); }, json: { success: true } },
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['DELETE', '/v25.0/C-1']); }, json: { success: true } },
      { assert: (r) => { expect([r.method, r.url.pathname, params(r.url)]).toEqual(['POST', '/v25.0/ACCOUNT-1/blocked', { user: 'USER-9', access_token: 'tok-secret' }]); }, json: { success: true } },
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['DELETE', '/v25.0/PAGE_POST']); }, json: { success: true } },
    ]);
    const ctx = channel(stub.fetchImpl);
    await actions.hideComment(ctx, target());
    await actions.deleteComment(ctx, target());
    await actions.blockAuthor(ctx, target());
    await actions.removePost(ctx, 'PAGE_POST');
    stub.assertDone();
  });

  it('cannot block a person it does not know, and says so', async () => {
    await expect(actions.blockAuthor(channel(fetch), target({ authorId: null }))).rejects.toBeInstanceOf(InboxNotSupportedError);
  });

  it('turns an expired token into a token error and a server error into a retryable one, without the token in the message', async () => {
    const stub = scriptedFetch([
      { status: 401, json: { error: { code: 190, message: 'expired' } } },
      { status: 500, text: 'oops' },
    ]);
    const ctx = channel(stub.fetchImpl);
    await expect(actions.deleteComment(ctx, target())).rejects.toBeInstanceOf(InboxTokenError);
    const error = await actions.deleteComment(ctx, target()).catch((e) => e);
    expect(error).toBeInstanceOf(InboxNetworkError);
    expect(error.retryable).toBe(true);
    expect(error.message).not.toContain('tok-secret');
  });
});

describe('Instagram', () => {
  const actions = new InstagramActions();

  it('hides and deletes a comment on the Facebook host, or on the Instagram host for the Instagram login; no block, no post removal', async () => {
    const stub = scriptedFetch([
      { assert: (r) => { expect([r.url.host, r.method, r.url.pathname, params(r.url)]).toEqual(['graph.facebook.com', 'POST', '/v25.0/C-1', { hide: 'true', access_token: 'page-token' }]); }, json: { success: true } },
      { assert: (r) => { expect([r.url.host, r.method, r.url.pathname]).toEqual(['graph.instagram.com', 'DELETE', '/v25.0/C-1']); }, json: { success: true } },
    ]);
    await actions.hideComment(channel(stub.fetchImpl, { identifier: 'instagram', accessToken: 'page-token___extra' }), target());
    await actions.deleteComment(channel(stub.fetchImpl, { identifier: 'instagram-standalone' }), target());
    stub.assertDone();
    const support = actions.support();
    expect(support.blockAuthor.supported).toBe(false);
    expect(support.removePost.supported).toBe(false);
  });
});

describe('LinkedIn', () => {
  const actions = new LinkedinActions();
  const urn = 'urn:li:comment:(urn:li:activity:7001,8002)';

  it('deletes a comment as the Page, from the comment URN, and removes a post by its URN, with LinkedIn’s version headers', async () => {
    const stub = scriptedFetch([
      {
        assert: (r) => {
          expect(r.method).toBe('DELETE');
          expect(r.url.pathname).toBe('/rest/socialActions/urn%3Ali%3Aactivity%3A7001/comments/8002');
          expect(r.url.searchParams.get('actor')).toBe('urn:li:organization:ACCOUNT-1');
          expect(r.headers['linkedin-version']).toMatch(/^\d{6}$/);
          expect(r.headers.authorization).toBe('Bearer tok-secret');
        },
        text: '',
      },
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['DELETE', '/rest/posts/urn%3Ali%3Ashare%3A55']); }, text: '' },
    ]);
    const ctx = channel(stub.fetchImpl, { identifier: 'linkedin-page' });
    await actions.deleteComment(ctx, target({ networkId: urn }));
    await actions.removePost(ctx, 'urn:li:share:55');
    stub.assertDone();
  });

  it('refuses a comment id it cannot delete, hide and block are not offered, and a personal profile cannot be moderated', async () => {
    await expect(actions.deleteComment(channel(fetch), target({ networkId: 'not-a-urn' }))).rejects.toBeInstanceOf(InboxNotSupportedError);
    await expect(actions.hideComment()).rejects.toBeInstanceOf(InboxNotSupportedError);
    await expect(actions.blockAuthor()).rejects.toBeInstanceOf(InboxNotSupportedError);
    const member = new LinkedinMemberActions();
    await expect(member.deleteComment()).rejects.toBeInstanceOf(InboxNotSupportedError);
    expect(member.support().removePost.supported).toBe(true);
  });
});

describe('YouTube', () => {
  const actions = new YoutubeActions();

  it('holds a comment for review to hide it, rejects and bans to block, deletes a comment and a video', async () => {
    const auth = (r: { headers: Record<string, string> }) => expect(r.headers.authorization).toBe('Bearer tok-secret');
    const stub = scriptedFetch([
      { assert: (r) => { auth(r); expect([r.method, r.url.pathname, params(r.url)]).toEqual(['POST', '/youtube/v3/comments/setModerationStatus', { id: 'C-1', moderationStatus: 'heldForReview' }]); }, text: '' },
      { assert: (r) => { auth(r); expect(params(r.url)).toEqual({ id: 'C-1', moderationStatus: 'rejected', banAuthor: 'true' }); }, text: '' },
      { assert: (r) => { auth(r); expect([r.method, r.url.pathname, params(r.url)]).toEqual(['DELETE', '/youtube/v3/comments', { id: 'C-1' }]); }, text: '' },
      { assert: (r) => { auth(r); expect([r.method, r.url.pathname, params(r.url)]).toEqual(['DELETE', '/youtube/v3/videos', { id: 'VID-1' }]); }, text: '' },
    ]);
    const ctx = channel(stub.fetchImpl, { identifier: 'youtube' });
    await actions.hideComment(ctx, target());
    await actions.blockAuthor(ctx, target());
    await actions.deleteComment(ctx, target());
    await actions.removePost(ctx, 'VID-1');
    stub.assertDone();
  });
});

describe('X', () => {
  const options = { appKey: 'key', appSecret: 'secret', nonce: () => 'nonce1', now: () => new Date('2026-11-29T10:00:00Z') };
  const actions = new XActions(options);
  const oauthHeader = (r: { headers: Record<string, string> }) => {
    expect(r.headers.authorization).toMatch(/^OAuth /);
    expect(r.headers.authorization).toContain('oauth_signature=');
    expect(r.headers.authorization).toContain('oauth_token="tok"');
  };

  it('hides a reply, blocks a person as the account and deletes a post, each signed with the account’s token pair', async () => {
    const stub = scriptedFetch([
      { assert: (r) => { oauthHeader(r); expect([r.method, r.url.pathname, r.body]).toEqual(['PUT', '/2/tweets/C-1/hidden', { hidden: true }]); }, json: { data: { hidden: true } } },
      { assert: (r) => { oauthHeader(r); expect([r.method, r.url.pathname, r.body]).toEqual(['POST', '/2/users/ACCOUNT-1/blocking', { target_user_id: 'USER-9' }]); }, json: { data: { blocking: true } } },
      { assert: (r) => { oauthHeader(r); expect([r.method, r.url.pathname]).toEqual(['DELETE', '/2/tweets/T-5']); }, json: { data: { deleted: true } } },
    ]);
    const ctx = channel(stub.fetchImpl, { identifier: 'x', accessToken: 'tok:sec' });
    await actions.hideComment(ctx, target());
    await actions.blockAuthor(ctx, target());
    await actions.removePost(ctx, 'T-5');
    stub.assertDone();
  });

  it('cannot delete other people’s replies, and says why; asks for the app credentials when they are missing', async () => {
    await expect(actions.deleteComment()).rejects.toBeInstanceOf(InboxNotSupportedError);
    const keep = { k: process.env.X_API_KEY, s: process.env.X_API_SECRET };
    delete process.env.X_API_KEY;
    delete process.env.X_API_SECRET;
    await expect(new XActions().removePost(channel(fetch, { accessToken: 'a:b' }), 'T-1')).rejects.toThrow(/X_API_KEY/);
    if (keep.k !== undefined) process.env.X_API_KEY = keep.k;
    if (keep.s !== undefined) process.env.X_API_SECRET = keep.s;
  });
});

describe('TikTok', () => {
  it('offers nothing and says the same plain reason for every action', async () => {
    const actions = new TiktokActions();
    const reasons = new Set(
      Object.values(actions.support()).map((a) => (a.supported ? '' : a.reason)),
    );
    expect(reasons.size).toBe(1);
    await expect(actions.removePost()).rejects.toBeInstanceOf(InboxNotSupportedError);
  });
});

describe('the practice network', () => {
  it('does every action on the pretend network over plain HTTP', async () => {
    const actions = new PracticeActions();
    const stub = scriptedFetch([
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['POST', '/api/comments/C-1/hide']); } },
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['DELETE', '/api/comments/C-1']); } },
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['POST', '/api/comments/C-1/block']); } },
      { assert: (r) => { expect([r.method, r.url.pathname]).toEqual(['DELETE', '/api/posts/P-9']); } },
    ]);
    const ctx = channel(stub.fetchImpl, { identifier: 'practice' });
    await actions.hideComment(ctx, target());
    await actions.deleteComment(ctx, target());
    await actions.blockAuthor(ctx, target());
    await actions.removePost(ctx, 'P-9');
    stub.assertDone();
  });
});

describe('Bluesky', () => {
  const DETAILS = JSON.stringify({ service: 'https://bsky.social', identifier: 'dawitbk.bsky.social', password: 'app-password' });
  const POST = 'at://did:plc:abc/app.bsky.feed.post/3kxyz';
  const decrypt = (cipher: string) => {
    if (cipher !== 'cipher') throw new Error('bad cipher');
    return DETAILS;
  };
  const session = (log: string[], loginFails = false): BlueskySession => ({
    login: async (credentials) => {
      log.push(`login ${credentials.identifier}/${credentials.password}`);
      if (loginFails) throw new Error('bad password');
    },
    deletePost: async (uri) => {
      log.push(`delete ${uri}`);
    },
  });
  const ctx = (details: string | null) => ({ ...channel(fetch), identifier: 'bluesky', customInstanceDetails: details });

  it('is registered for the bluesky channel type and offers to take a post down', () => {
    expect(actionsFor('bluesky')).toBeInstanceOf(BlueskyActions);
    const support = actionsFor('bluesky')!.support();
    expect(support.removePost.supported).toBe(true);
    expect(support.hideComment.supported).toBe(false);
  });

  it('signs in with the saved details and deletes the post by its address', async () => {
    const log: string[] = [];
    const seen: string[] = [];
    const actions = new BlueskyActions({
      decrypt,
      createSession: (service) => {
        seen.push(service);
        return session(log);
      },
    });
    await actions.removePost(ctx('cipher'), POST);
    expect(seen).toEqual(['https://bsky.social']);
    expect(log).toEqual(['login dawitbk.bsky.social/app-password', `delete ${POST}`]);
  });

  it('refuses without saved sign-in details, and for an id that is not a Bluesky address, and deletes nothing', async () => {
    const log: string[] = [];
    const actions = new BlueskyActions({ decrypt, createSession: () => session(log) });
    await expect(actions.removePost(ctx(null), POST)).rejects.toThrow('no saved sign-in');
    await expect(actions.removePost(ctx('cipher'), 'https://bsky.app/x')).rejects.toThrow('not a Bluesky post address');
    expect(log).toEqual([]);
  });

  it('does not delete when the sign-in is refused, and says so', async () => {
    const log: string[] = [];
    const actions = new BlueskyActions({ decrypt, createSession: () => session(log, true) });
    await expect(actions.removePost(ctx('cipher'), POST)).rejects.toThrow('bad password');
    expect(log).toEqual(['login dawitbk.bsky.social/app-password']);
  });
});
