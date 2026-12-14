import { BskyAgent } from '@atproto/api';
import {
  InboxChannelContext,
  InboxNotSupportedError,
  InboxReplyTarget,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';
import { ActionSupport, NetworkActions } from './actions.types';

/** What the engine needs of a Bluesky session: sign in, then delete one of the account's own posts. */
export interface BlueskySession {
  login(credentials: { identifier: string; password: string }): Promise<unknown>;
  deletePost(uri: string): Promise<unknown>;
}

export interface BlueskyActionsOptions {
  /**
   * Opens the cipher text Postiz stores in `Integration.customInstanceDetails` (service, identifier and app password of the account).
   * The registry passes Postiz's own `AuthService.fixedDecryption`; this module stays free of Postiz imports so it is tested on its own.
   */
  decrypt: (cipher: string) => string;
  /** Fixed sessions for tests. Production opens a `BskyAgent` against the account's own service. */
  createSession?: (service: string) => BlueskySession;
}

const NOT_YET =
  'The engine does not do this on Bluesky yet. Do it in the Bluesky app.';

/**
 * Bluesky (AT Protocol). A Bluesky channel signs in with the account's service address, handle and app password, kept encrypted on
 * the channel; there is no OAuth token, so `ctx.accessToken` is not used. The network's own id of a post is its `at://` address
 * (`Post.releaseId`), which is exactly what `deletePost` takes. Deleting a record that is already gone is not an error on Bluesky.
 */
export class BlueskyActions implements NetworkActions {
  readonly identifiers = ['bluesky'] as const;

  constructor(private readonly options: BlueskyActionsOptions) {}

  support(): ActionSupport {
    const not = { supported: false, reason: NOT_YET } as const;
    return {
      hideComment: not,
      deleteComment: not,
      blockAuthor: not,
      removePost: { supported: true, note: 'Deletes the post from the account.' },
    };
  }

  async hideComment(): Promise<void> {
    throw new InboxNotSupportedError(NOT_YET);
  }

  async deleteComment(): Promise<void> {
    throw new InboxNotSupportedError(NOT_YET);
  }

  async blockAuthor(_ctx: InboxChannelContext, _target: InboxReplyTarget): Promise<void> {
    throw new InboxNotSupportedError(NOT_YET);
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    if (!networkPostId.startsWith('at://')) {
      throw new Error('That is not a Bluesky post address, so it cannot be deleted here.');
    }
    if (!ctx.customInstanceDetails) {
      throw new Error('This Bluesky channel has no saved sign-in, so the engine cannot delete a post for it.');
    }
    const { service, identifier, password } = JSON.parse(
      this.options.decrypt(ctx.customInstanceDetails)
    ) as { service: string; identifier: string; password: string };
    const session =
      this.options.createSession?.(service) ?? (new BskyAgent({ service }) as unknown as BlueskySession);
    await session.login({ identifier, password });
    await session.deletePost(networkPostId);
  }
}
