import { BlueskyConnections } from '../inbox/bluesky.session';
import {
  InboxChannelContext,
  InboxNotSupportedError,
  InboxReplyTarget,
} from '../inbox/inbox.types';
import { ActionSupport, NetworkActions } from './actions.types';

const NO_DELETE =
  'Bluesky does not let an account delete other people’s replies. Hide the reply instead, or block the person.';

const THREADGATE = 'app.bsky.feed.threadgate';

/**
 * Bluesky (AT Protocol). Sessions come from `BlueskyConnections` (the channel's saved service, handle and app password; there is no OAuth
 * token, so `ctx.accessToken` is not used). The network's own id of a post is its `at://` address (`Post.releaseId`).
 *
 * - Take a post down: delete the post record. Deleting a record that is already gone is not an error on Bluesky.
 * - Hide a reply: add it to `hiddenReplies` of the thread gate of the account's own post (the gate record has the post's own key). An
 *   existing gate keeps who may reply and which replies were already hidden; without a gate everyone may reply, as before.
 * - Block: a `graph.block` record for the person's DID.
 * - Delete a comment: not offered. Bluesky only deletes an account's own posts.
 */
export class BlueskyActions implements NetworkActions {
  readonly identifiers = ['bluesky'] as const;

  constructor(private readonly connections: BlueskyConnections) {}

  support(): ActionSupport {
    return {
      hideComment: {
        supported: true,
        note: 'Hides the reply under the post (Bluesky calls it a hidden reply). The reply stays on its author’s own profile.',
      },
      deleteComment: { supported: false, reason: NO_DELETE },
      blockAuthor: {
        supported: true,
        note: 'Blocks the person from the account: they can no longer reply to it or follow it.',
      },
      removePost: { supported: true, note: 'Deletes the post from the account.' },
    };
  }

  async hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    const postUri = target.networkPostId;
    if (!postUri?.startsWith('at://') || !target.networkId.startsWith('at://')) {
      throw new Error('That is not a Bluesky reply address, so it cannot be hidden here.');
    }
    const rkey = postUri.split('/').pop() as string;
    await this.connections.run(ctx, async (session) => {
      const gate = (await session.getRecord(THREADGATE, rkey)) ?? {
        $type: THREADGATE,
        post: postUri,
        createdAt: new Date().toISOString(),
      };
      const hidden = Array.isArray(gate.hiddenReplies) ? (gate.hiddenReplies as string[]) : [];
      if (hidden.includes(target.networkId)) return; // already hidden
      await session.putRecord(THREADGATE, rkey, {
        ...gate,
        $type: THREADGATE,
        post: postUri,
        hiddenReplies: [...hidden, target.networkId],
      });
    });
  }

  async deleteComment(): Promise<void> {
    throw new InboxNotSupportedError(NO_DELETE);
  }

  async blockAuthor(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    if (!target.authorId?.startsWith('did:')) {
      throw new Error('The engine does not know who wrote this reply, so it cannot block them.');
    }
    const did = target.authorId;
    await this.connections.run(ctx, async (session) => {
      if (did === session.did) throw new Error('That reply was written by the account itself; it will not block itself.');
      await session.block(did);
    });
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    if (!networkPostId.startsWith('at://')) {
      throw new Error('That is not a Bluesky post address, so it cannot be deleted here.');
    }
    await this.connections.run(ctx, (session) => session.deletePost(networkPostId));
  }
}
