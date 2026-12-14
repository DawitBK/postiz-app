import { BlueskyConnections, BlueskyThreadNode } from '../bluesky.session';
import {
  InboxChannelContext,
  InboxNotSupportedError,
  InboxPostRef,
  InboxReader,
  InboxReplyTarget,
  InboxSupport,
  NetworkMessage,
} from '../inbox.types';
import { isOnOrAfter, parseDate } from './shared';

/** Replies are read this many levels down under each of the account's posts. */
const THREAD_DEPTH = 6;
/** How many posts are read from Bluesky at the same time. */
const READ_AT_ONCE = 5;

const NO_MESSAGES =
  'Bluesky direct messages go through a separate chat service that the engine does not read yet. Use the Bluesky app.';

/**
 * Bluesky (AT Protocol): the replies under the account's own posts, and answers to them. `ctx.accountId` is the account's DID
 * (`Integration.internalId`), which is how the account's own replies are told apart. Every post is read as the signed-in account, from the
 * thread under the post's `at://` address (`Post.releaseId`).
 */
export class BlueskyInboxReader implements InboxReader {
  readonly identifiers = ['bluesky'] as const;

  constructor(private readonly connections: BlueskyConnections) {}

  support(): InboxSupport {
    return {
      comments: {
        supported: true,
        note: 'Reads the replies under the posts of the last days, up to six levels deep, and answers them as the account. Bluesky does not tell the engine who is a customer: every reply is shown.',
      },
      directMessages: { supported: false, reason: NO_MESSAGES },
    };
  }

  async listComments(
    ctx: InboxChannelContext,
    posts: InboxPostRef[],
    since: Date | null
  ): Promise<NetworkMessage[]> {
    const readable = posts.filter((post) => post.networkPostId.startsWith('at://'));
    // Each post is one call to Bluesky (about half a second). A person waiting on the inbox, or on "hide" (which finds the reply again over
    // the last 90 days of posts), must not wait for them one after the other: a few at a time, results kept in the order of the posts.
    const threads: Array<BlueskyThreadNode | null> = [];
    for (let i = 0; i < readable.length; i += READ_AT_ONCE) {
      threads.push(
        ...(await Promise.all(
          readable
            .slice(i, i + READ_AT_ONCE)
            .map((post) =>
              this.connections.run(ctx, (session) => session.getThread(post.networkPostId, THREAD_DEPTH))
            )
        ))
      );
    }
    const out: NetworkMessage[] = [];
    readable.forEach((post, index) => {
      const root = threads[index];
      if (!root) return; // the post was deleted on Bluesky
      const walk = (node: BlueskyThreadNode) => {
        for (const reply of node.replies) {
          const receivedAt = parseDate(reply.createdAt);
          if (receivedAt && isOnOrAfter(receivedAt, since)) {
            out.push({
              networkId: reply.uri,
              kind: 'comment',
              networkPostId: post.networkPostId,
              // A reply straight under the post is a top-level comment, like on the other networks.
              parentNetworkId: node.uri === post.networkPostId ? null : node.uri,
              threadId: null,
              authorId: reply.authorDid,
              authorName: reply.authorName || reply.authorHandle || reply.authorDid,
              text: reply.text,
              receivedAt,
              fromSelf: reply.authorDid === ctx.accountId,
              replyContext: { rootUri: root.uri, rootCid: root.cid, cid: reply.cid },
            });
          }
          walk(reply);
        }
      };
      walk(root);
    });
    return out;
  }

  async reply(
    ctx: InboxChannelContext,
    target: InboxReplyTarget,
    text: string
  ): Promise<{ replyId: string | null }> {
    if (target.kind !== 'comment') throw new InboxNotSupportedError(NO_MESSAGES);
    const { rootUri, rootCid, cid } = target.replyContext;
    if (!rootUri || !rootCid || !cid) {
      throw new InboxNotSupportedError(
        'The engine no longer has what Bluesky needs to answer this reply. Open the post in the Bluesky app.'
      );
    }
    const made = await this.connections.run(ctx, (session) =>
      session.reply(text, { uri: rootUri, cid: rootCid }, { uri: target.networkId, cid })
    );
    return { replyId: made.uri };
  }
}
