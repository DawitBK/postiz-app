import {
  InboxAllowance,
  InboxChannelContext,
  InboxReplyTarget,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';

/**
 * What can be done to a comment or a published post after the fact (DCC tasks E-14 and RQ-026): hide a comment, delete it, block the person,
 * take a post down. One implementation per network; an action the network's API does not offer says so, with the reason, and never fakes
 * success. A pure module like the inbox readers: no Nest, no Prisma, `fetch` injectable, so each network is tested on its own with the
 * network mocked.
 */
export interface ActionSupport {
  hideComment: InboxAllowance;
  deleteComment: InboxAllowance;
  blockAuthor: InboxAllowance;
  removePost: InboxAllowance;
}

export interface NetworkActions {
  /** Postiz provider identifiers this implementation serves. */
  readonly identifiers: readonly string[];
  support(): ActionSupport;
  /** Hide a comment from the public. Throws InboxNotSupportedError when the network offers no way. */
  hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void>;
  /** Delete a comment. */
  deleteComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void>;
  /** Block the author of the comment from the account. */
  blockAuthor(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void>;
  /** Take a published post down from the network. `networkPostId` is the network's own id (`Post.releaseId`). */
  removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void>;
}

export type ActionName = 'hide' | 'delete' | 'block';
