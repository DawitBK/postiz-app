import { BlueskyConnections, BlueskySession, BlueskyThreadNode } from '../bluesky.session';
import { InboxNotSupportedError, InboxReplyTarget } from '../inbox.types';
import { BlueskyInboxReader } from './bluesky.inbox';
import { channel } from './fetch.stub';

const ME = 'did:plc:me';
const POST = 'at://did:plc:me/app.bsky.feed.post/3kroot';
const node = (over: Partial<BlueskyThreadNode>): BlueskyThreadNode => ({
  uri: 'at://x',
  cid: 'cid',
  authorDid: 'did:plc:other',
  authorHandle: 'someone.bsky.social',
  authorName: null,
  text: '',
  createdAt: '2026-12-14T10:00:00.000Z',
  parentUri: null,
  replies: [],
  ...over,
});
const THREAD: BlueskyThreadNode = node({
  uri: POST,
  cid: 'cid-root',
  authorDid: ME,
  replies: [
    node({
      uri: 'at://did:plc:other/app.bsky.feed.post/c1',
      cid: 'cid-c1',
      authorName: 'Meseret A.',
      text: 'Is this available in Hawassa?',
      parentUri: POST,
      replies: [
        node({
          uri: 'at://did:plc:me/app.bsky.feed.post/mine',
          cid: 'cid-mine',
          authorDid: ME,
          text: 'Yes, from Monday.',
          parentUri: 'at://did:plc:other/app.bsky.feed.post/c1',
          createdAt: '2026-12-14T11:00:00.000Z',
        }),
      ],
    }),
    node({ uri: 'at://did:plc:o2/app.bsky.feed.post/c2', cid: 'cid-c2', text: 'old', createdAt: '2026-01-01T00:00:00.000Z', parentUri: POST }),
  ],
});

const make = (log: string[]) => {
  const session: BlueskySession = {
    did: ME,
    login: async () => {},
    deletePost: async () => {},
    getThread: async (uri) => {
      log.push(`thread ${uri}`);
      return uri === POST ? THREAD : null;
    },
    reply: async (text, root, parent) => {
      log.push(`reply ${text} root=${root.uri}/${root.cid} parent=${parent.uri}/${parent.cid}`);
      return { uri: 'at://did:plc:me/app.bsky.feed.post/new' };
    },
    getRecord: async () => null,
    putRecord: async () => {},
    block: async () => {},
  };
  const connections = new BlueskyConnections({ decrypt: () => JSON.stringify({ service: 's', identifier: 'i', password: 'p' }), createSession: () => session });
  return new BlueskyInboxReader(connections);
};
const ctx = { ...channel(fetch), identifier: 'bluesky', accountId: ME, customInstanceDetails: 'cipher' };
const ref = (networkPostId: string) => ({ networkPostId, releaseUrl: null, publishedAt: new Date('2026-12-13') });

describe('Bluesky inbox', () => {
  it('reads comments and says plainly that messages are not read', () => {
    const support = make([]).support();
    expect(support.comments.supported).toBe(true);
    expect(support.directMessages).toMatchObject({ supported: false });
  });

  it('lists the replies under a post, tells the account’s own reply apart, and marks which comment it answers', async () => {
    const out = await make([]).listComments(ctx, [ref(POST)], null);
    expect(out.map((m) => m.networkId)).toEqual([
      'at://did:plc:other/app.bsky.feed.post/c1',
      'at://did:plc:me/app.bsky.feed.post/mine',
      'at://did:plc:o2/app.bsky.feed.post/c2',
    ]);
    const [first, mine] = out;
    expect(first).toMatchObject({ kind: 'comment', networkPostId: POST, parentNetworkId: null, authorName: 'Meseret A.', fromSelf: false, authorId: 'did:plc:other' });
    expect(first.replyContext).toEqual({ rootUri: POST, rootCid: 'cid-root', cid: 'cid-c1' });
    expect(mine).toMatchObject({ fromSelf: true, parentNetworkId: first.networkId });
  });

  it('shows the handle when a person has no display name, and honours the start time', async () => {
    const out = await make([]).listComments(ctx, [ref(POST)], new Date('2026-12-01'));
    expect(out.find((m) => m.networkId.endsWith('/c2'))).toBeUndefined();
    const all = await make([]).listComments(ctx, [ref(POST)], null);
    expect(all.find((m) => m.networkId.endsWith('/c2'))!.authorName).toBe('someone.bsky.social');
  });

  it('reads many posts a few at a time, never more than five at once, and keeps the order of the posts', async () => {
    let running = 0;
    let most = 0;
    const slow = (uri: string) => `at://did:plc:me/app.bsky.feed.post/${uri}`;
    const session: BlueskySession = {
      did: ME,
      login: async () => {},
      deletePost: async () => {},
      getThread: async (uri) => {
        running++;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        return node({
          uri,
          cid: 'c',
          authorDid: ME,
          replies: [node({ uri: `${uri}/reply`, cid: 'r', text: uri, parentUri: uri })],
        });
      },
      reply: async () => ({ uri: 'x' }),
      getRecord: async () => null,
      putRecord: async () => {},
      block: async () => {},
    };
    const reader = new BlueskyInboxReader(
      new BlueskyConnections({
        decrypt: () => JSON.stringify({ service: 's', identifier: 'i', password: 'p' }),
        createSession: () => session,
      })
    );
    const uris = Array.from({ length: 23 }, (_, i) => slow(`p${i}`));
    const out = await reader.listComments(ctx, uris.map(ref), null);
    expect(out.map((m) => m.text)).toEqual(uris);
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(5);
  });

  it('skips a post that is gone from Bluesky and an id that is not a Bluesky address', async () => {
    const log: string[] = [];
    const out = await make(log).listComments(ctx, [ref('at://did:plc:me/app.bsky.feed.post/gone'), ref('12345')], null);
    expect(out).toEqual([]);
    expect(log).toEqual(['thread at://did:plc:me/app.bsky.feed.post/gone']);
  });

  it('answers a comment with Bluesky’s thread root and the comment as parent, and returns the new post’s address', async () => {
    const log: string[] = [];
    const [first] = await make(log).listComments(ctx, [ref(POST)], null);
    const target: InboxReplyTarget = {
      networkId: first.networkId,
      kind: 'comment',
      networkPostId: POST,
      parentNetworkId: null,
      threadId: null,
      authorId: first.authorId,
      replyContext: first.replyContext!,
    };
    const done = await make(log).reply(ctx, target, 'Yes, from Monday.');
    expect(done.replyId).toBe('at://did:plc:me/app.bsky.feed.post/new');
    expect(log.at(-1)).toBe(`reply Yes, from Monday. root=${POST}/cid-root parent=${first.networkId}/cid-c1`);
  });

  it('refuses a reply it no longer has the thread details for, and a direct message', async () => {
    const target: InboxReplyTarget = { networkId: 'at://c', kind: 'comment', networkPostId: POST, parentNetworkId: null, threadId: null, authorId: null, replyContext: {} };
    await expect(make([]).reply(ctx, target, 'x')).rejects.toBeInstanceOf(InboxNotSupportedError);
    await expect(make([]).reply(ctx, { ...target, kind: 'direct_message' }, 'x')).rejects.toBeInstanceOf(InboxNotSupportedError);
  });
});
