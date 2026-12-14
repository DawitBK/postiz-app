import { BskyAgent, RichText } from '@atproto/api';
import { InboxChannelContext, InboxNetworkError, InboxTokenError } from './inbox.types';

/** A post as Bluesky names it: its `at://` address and the content id of that exact version. */
export interface BlueskyRef {
  uri: string;
  cid: string;
}

/** One post in a thread, flattened to what the engine reads (the fields of Bluesky's `app.bsky.feed.defs#threadViewPost`). */
export interface BlueskyThreadNode {
  uri: string;
  cid: string;
  authorDid: string;
  authorHandle: string;
  authorName: string | null;
  text: string;
  createdAt: string;
  /** The post this one answers (`record.reply.parent.uri`), when it is a reply. */
  parentUri: string | null;
  replies: BlueskyThreadNode[];
}

/**
 * What the engine needs of a signed-in Bluesky account. A small interface on purpose: the inbox reader and the actions are tested with
 * a fixed implementation, and production uses `BskyAgent` through `openBlueskySession`.
 */
export interface BlueskySession {
  /** The account's DID, once signed in. */
  readonly did: string;
  login(credentials: { identifier: string; password: string }): Promise<unknown>;
  deletePost(uri: string): Promise<unknown>;
  /** The thread under one post, replies nested (`depth` levels). Null when the post is gone. */
  getThread(uri: string, depth: number): Promise<BlueskyThreadNode | null>;
  /** Publishes a reply from the account. Returns the new post's address. */
  reply(text: string, root: BlueskyRef, parent: BlueskyRef): Promise<{ uri: string }>;
  getRecord(collection: string, rkey: string): Promise<Record<string, unknown> | null>;
  putRecord(collection: string, rkey: string, record: Record<string, unknown>): Promise<unknown>;
  /** Blocks an account. Already blocked is not an error. */
  block(did: string): Promise<void>;
}

/** The sign-in details Postiz keeps encrypted on a Bluesky channel (`Integration.customInstanceDetails`). */
export interface BlueskyLogin {
  service: string;
  identifier: string;
  password: string;
}

export interface BlueskyConnectionsOptions {
  /** Opens the cipher text of `customInstanceDetails`. The registry passes Postiz's own `AuthService.fixedDecryption`. */
  decrypt: (cipher: string) => string;
  /** Fixed sessions for tests. Production opens a `BskyAgent` against the account's own service. */
  createSession?: (service: string) => BlueskySession;
  now?: () => number;
}

/** A signed-in session is reused this long, so reading comments every few minutes is not a sign-in every few minutes (Bluesky limits sign-ins per day). */
const SESSION_MS = 20 * 60 * 1000;

/**
 * Signs in to a Bluesky channel with its saved details and keeps the session for a while. One instance serves every Bluesky channel;
 * sessions are kept per account. `run` signs in again once when Bluesky says the session is no longer good.
 */
export class BlueskyConnections {
  private readonly sessions = new Map<string, { session: BlueskySession; at: number }>();
  private readonly signingIn = new Map<string, Promise<BlueskySession>>();

  constructor(private readonly options: BlueskyConnectionsOptions) {}

  private login(ctx: InboxChannelContext): { login: BlueskyLogin; key: string } {
    if (!ctx.customInstanceDetails) {
      throw new Error('This Bluesky channel has no saved sign-in, so the engine cannot act for it.');
    }
    const login = JSON.parse(this.options.decrypt(ctx.customInstanceDetails)) as BlueskyLogin;
    return { login, key: `${login.service}|${login.identifier}` };
  }

  private async open(ctx: InboxChannelContext, fresh: boolean): Promise<BlueskySession> {
    const { login, key } = this.login(ctx);
    const now = (this.options.now ?? Date.now)();
    const kept = this.sessions.get(key);
    if (!fresh && kept && now - kept.at < SESSION_MS) return kept.session;
    // Several calls at the same moment (posts are read a few at a time) share one sign-in instead of each making their own.
    const pending = this.signingIn.get(key);
    if (pending) return pending;
    const signIn = (async () => {
      const session = this.options.createSession?.(login.service) ?? openBlueskySession(login.service);
      try {
        await session.login({ identifier: login.identifier, password: login.password });
      } catch (error) {
        this.sessions.delete(key);
        throw toInboxError(error);
      }
      this.sessions.set(key, { session, at: now });
      return session;
    })().finally(() => this.signingIn.delete(key));
    this.signingIn.set(key, signIn);
    return signIn;
  }

  /** Runs one call as the channel's account. A refused session is replaced once; any other failure is passed on as it is. */
  async run<T>(ctx: InboxChannelContext, call: (session: BlueskySession) => Promise<T>): Promise<T> {
    let session = await this.open(ctx, false);
    try {
      return await call(session);
    } catch (error) {
      if (!(toInboxError(error) instanceof InboxTokenError)) throw error;
      session = await this.open(ctx, true);
      return call(session);
    }
  }
}

/** Bluesky answers 400 `ExpiredToken` / `InvalidToken` and 401 for a session it no longer accepts. */
export function toInboxError(error: unknown): Error {
  const e = error as { status?: number; error?: string; message?: string };
  const message = e?.message ?? 'Bluesky refused the request';
  if (e?.status === 401 || e?.error === 'ExpiredToken' || e?.error === 'InvalidToken' || e?.error === 'AuthenticationRequired') {
    return new InboxTokenError(message);
  }
  if (typeof e?.status === 'number' && e.status >= 400) {
    return new InboxNetworkError(message, e.status, e.status === 429 || e.status >= 500);
  }
  return error instanceof Error ? error : new Error(message);
}

const THREAD_DEPTH_LIMIT = 10;

function flatten(node: any): BlueskyThreadNode | null {
  const post = node?.post;
  if (!post?.uri) return null; // a blocked, not-found or deleted entry has no `post`
  const record = post.record ?? {};
  return {
    uri: post.uri,
    cid: post.cid,
    authorDid: post.author?.did ?? '',
    authorHandle: post.author?.handle ?? '',
    authorName: post.author?.displayName || null,
    text: typeof record.text === 'string' ? record.text : '',
    createdAt: record.createdAt ?? post.indexedAt ?? '',
    parentUri: record.reply?.parent?.uri ?? null,
    replies: Array.isArray(node.replies) ? (node.replies.map(flatten).filter(Boolean) as BlueskyThreadNode[]) : [],
  };
}

/** The real thing: a `BskyAgent` behind the small interface above. */
export function openBlueskySession(service: string): BlueskySession {
  const agent = new BskyAgent({ service });
  const did = () => {
    if (!agent.session) throw new Error('Not signed in to Bluesky.');
    return agent.session.did;
  };
  return {
    get did() {
      return did();
    },
    login: (credentials) => agent.login(credentials),
    deletePost: (uri) => agent.deletePost(uri),
    async getThread(uri, depth) {
      try {
        const out = await agent.getPostThread({ uri, depth: Math.min(depth, THREAD_DEPTH_LIMIT), parentHeight: 0 });
        return flatten(out.data.thread);
      } catch (error) {
        if ((error as { error?: string })?.error === 'NotFound') return null;
        throw error;
      }
    },
    async reply(text, root, parent) {
      const rich = new RichText({ text });
      await rich.detectFacets(agent);
      const out = await agent.post({
        text: rich.text,
        facets: rich.facets,
        reply: { root, parent },
        createdAt: new Date().toISOString(),
      });
      return { uri: out.uri };
    },
    async getRecord(collection, rkey) {
      try {
        const out = await agent.com.atproto.repo.getRecord({ repo: did(), collection, rkey });
        return out.data.value as Record<string, unknown>;
      } catch (error) {
        if ((error as { error?: string })?.error === 'RecordNotFound') return null;
        throw error;
      }
    },
    putRecord: (collection, rkey, record) =>
      agent.com.atproto.repo.putRecord({ repo: did(), collection, rkey, record }),
    async block(target) {
      const profile = await agent.getProfile({ actor: target });
      if (profile.data.viewer?.blocking) return;
      await agent.app.bsky.graph.block.create({ repo: did() }, { subject: target, createdAt: new Date().toISOString() });
    },
  };
}
