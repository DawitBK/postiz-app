import {
  InboxChannelContext,
  InboxNotSupportedError,
  InboxReplyTarget,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';
import { inboxRequest } from '@gitroom/nestjs-libraries/integrations/inbox/inbox.http';
import { jsonRequest } from '@gitroom/nestjs-libraries/integrations/inbox/readers/shared';
import { LINKEDIN_API_VERSION } from '@gitroom/nestjs-libraries/integrations/inbox/readers/linkedin.inbox';
import {
  OAuth1Credentials,
  signOAuth1,
} from '@gitroom/nestjs-libraries/integrations/inbox/readers/oauth1';
import { ActionSupport, NetworkActions } from './actions.types';

/* ------------------------------------------------------------------------------------------------ LinkedIn */

const LINKEDIN_REST = 'https://api.linkedin.com/rest';
const linkedinHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'LinkedIn-Version': LINKEDIN_API_VERSION,
  'X-Restli-Protocol-Version': '2.0.0',
});
/** Rest.li 2.0 wants the URN in the path percent-encoded, brackets and commas included. */
const urnInPath = (urn: string) =>
  encodeURIComponent(urn).replace(/\(/g, '%28').replace(/\)/g, '%29');

const LINKEDIN_HIDE_REASON =
  'LinkedIn offers no way to hide a comment through its API. Delete it instead, or hide it on LinkedIn.';
const LINKEDIN_BLOCK_REASON =
  'LinkedIn offers no way to block a person from a Page through its API. Do it on LinkedIn.';
const LINKEDIN_MEMBER_REASON =
  'A personal LinkedIn profile cannot be moderated here: LinkedIn closed the comment permissions it needs. Use a Company Page.';

/** `urn:li:comment:(urn:li:activity:123,456)` is comment 456 on the object `urn:li:activity:123`. */
const parseCommentUrn = (urn: string): { object: string; commentId: string } | null => {
  const match = urn.match(/^urn:li:comment:\((.+),(\d+)\)$/);
  return match ? { object: match[1], commentId: match[2] } : null;
};

/** LinkedIn Company Pages (Community Management API). */
export class LinkedinActions implements NetworkActions {
  readonly identifiers = ['linkedin-page'] as const;

  support(): ActionSupport {
    return {
      hideComment: { supported: false, reason: LINKEDIN_HIDE_REASON },
      deleteComment: { supported: true, note: 'Deletes a comment on a post of the Page, as the Page.' },
      blockAuthor: { supported: false, reason: LINKEDIN_BLOCK_REASON },
      removePost: { supported: true, note: 'Deletes the post from the Page.' },
    };
  }

  async hideComment(): Promise<void> {
    throw new InboxNotSupportedError(LINKEDIN_HIDE_REASON);
  }

  async deleteComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    const parsed = parseCommentUrn(target.networkId);
    if (!parsed) {
      throw new InboxNotSupportedError(
        'LinkedIn did not give this comment in a form that can be deleted; read the inbox again and retry.'
      );
    }
    const actor = encodeURIComponent(`urn:li:organization:${ctx.accountId}`);
    await inboxRequest(
      ctx,
      `${LINKEDIN_REST}/socialActions/${urnInPath(parsed.object)}/comments/${parsed.commentId}?actor=${actor}`,
      { method: 'DELETE', headers: linkedinHeaders(ctx.accessToken) }
    );
  }

  async blockAuthor(): Promise<void> {
    throw new InboxNotSupportedError(LINKEDIN_BLOCK_REASON);
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    await inboxRequest(ctx, `${LINKEDIN_REST}/posts/${urnInPath(networkPostId)}`, {
      method: 'DELETE',
      headers: linkedinHeaders(ctx.accessToken),
    });
  }
}

/** A personal LinkedIn profile: the same refusal for everything, with the reason. */
export class LinkedinMemberActions implements NetworkActions {
  readonly identifiers = ['linkedin'] as const;

  support(): ActionSupport {
    const no = { supported: false, reason: LINKEDIN_MEMBER_REASON } as const;
    return { hideComment: no, deleteComment: no, blockAuthor: no, removePost: { supported: true, note: 'Deletes the post from the profile.' } };
  }
  async hideComment(): Promise<void> { throw new InboxNotSupportedError(LINKEDIN_MEMBER_REASON); }
  async deleteComment(): Promise<void> { throw new InboxNotSupportedError(LINKEDIN_MEMBER_REASON); }
  async blockAuthor(): Promise<void> { throw new InboxNotSupportedError(LINKEDIN_MEMBER_REASON); }
  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    await inboxRequest(ctx, `${LINKEDIN_REST}/posts/${urnInPath(networkPostId)}`, {
      method: 'DELETE',
      headers: linkedinHeaders(ctx.accessToken),
    });
  }
}

/* ------------------------------------------------------------------------------------------------ YouTube */

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const youtubeAuth = (ctx: InboxChannelContext) => ({ Authorization: `Bearer ${ctx.accessToken}` });

/** YouTube channels (Data API v3, the youtube.force-ssl scope). A moderation call costs 50 quota units; a video delete 50. */
export class YoutubeActions implements NetworkActions {
  readonly identifiers = ['youtube'] as const;

  support(): ActionSupport {
    return {
      hideComment: { supported: true, note: 'Holds the comment for review so it is no longer shown; it can be published again in YouTube Studio.' },
      deleteComment: { supported: true },
      blockAuthor: { supported: true, note: 'Rejects the comment and bans the person from commenting on the channel.' },
      removePost: { supported: true, note: 'Deletes the video from the channel.' },
    };
  }

  private moderate(ctx: InboxChannelContext, id: string, status: string, ban = false) {
    const params = new URLSearchParams({ id, moderationStatus: status });
    if (ban) params.set('banAuthor', 'true');
    return inboxRequest(ctx, `${YOUTUBE_API}/comments/setModerationStatus?${params}`, {
      method: 'POST',
      headers: youtubeAuth(ctx),
    });
  }

  async hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await this.moderate(ctx, target.networkId, 'heldForReview');
  }

  async deleteComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await inboxRequest(ctx, `${YOUTUBE_API}/comments?${new URLSearchParams({ id: target.networkId })}`, {
      method: 'DELETE',
      headers: youtubeAuth(ctx),
    });
  }

  async blockAuthor(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await this.moderate(ctx, target.networkId, 'rejected', true);
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    await inboxRequest(ctx, `${YOUTUBE_API}/videos?${new URLSearchParams({ id: networkPostId })}`, {
      method: 'DELETE',
      headers: youtubeAuth(ctx),
    });
  }
}

/* ------------------------------------------------------------------------------------------------ X */

const X_API = 'https://api.x.com/2';
const X_DELETE_COMMENT_REASON =
  'X lets an account delete only its own posts, not other people’s replies. Hide the reply instead, or block the person.';

export interface XActionsOptions {
  /** The X app's API key and secret. Default: the `X_API_KEY` and `X_API_SECRET` variables, as the X provider reads them. */
  appKey?: string;
  appSecret?: string;
  /** Fixed values for tests. */
  nonce?: () => string;
  now?: () => Date;
}

/** X (API v2, OAuth 1.0a user context). `ctx.accountId` is the X user id. */
export class XActions implements NetworkActions {
  readonly identifiers = ['x'] as const;

  constructor(private readonly options: XActionsOptions = {}) {}

  support(): ActionSupport {
    return {
      hideComment: { supported: true, note: 'Hides a reply to the account’s own post.' },
      deleteComment: { supported: false, reason: X_DELETE_COMMENT_REASON },
      blockAuthor: { supported: true, note: 'Blocks the person from the account.' },
      removePost: { supported: true, note: 'Deletes the post from the account.' },
    };
  }

  private credentials(ctx: InboxChannelContext): OAuth1Credentials {
    const consumerKey = this.options.appKey ?? process.env.X_API_KEY;
    const consumerSecret = this.options.appSecret ?? process.env.X_API_SECRET;
    if (!consumerKey || !consumerSecret) {
      throw new Error('X actions need the X_API_KEY and X_API_SECRET of the X app, and they are not set.');
    }
    const [token, tokenSecret] = ctx.accessToken.split(':');
    return { consumerKey, consumerSecret, token, tokenSecret };
  }

  private call<T>(
    ctx: InboxChannelContext,
    method: 'POST' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown
  ): Promise<T> {
    const authorization = signOAuth1({
      method,
      url,
      credentials: this.credentials(ctx),
      nonce: this.options.nonce?.(),
      timestamp: this.options.now ? Math.floor(this.options.now().getTime() / 1000) : undefined,
    });
    return inboxRequest<T>(ctx, url, jsonRequest(method, { Authorization: authorization }, body));
  }

  async hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await this.call(ctx, 'PUT', `${X_API}/tweets/${encodeURIComponent(target.networkId)}/hidden`, { hidden: true });
  }

  async deleteComment(): Promise<void> {
    throw new InboxNotSupportedError(X_DELETE_COMMENT_REASON);
  }

  async blockAuthor(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    if (!target.authorId) {
      throw new InboxNotSupportedError('X did not say who wrote this reply, so the person cannot be blocked from here.');
    }
    await this.call(ctx, 'POST', `${X_API}/users/${encodeURIComponent(ctx.accountId)}/blocking`, {
      target_user_id: target.authorId,
    });
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    await this.call(ctx, 'DELETE', `${X_API}/tweets/${encodeURIComponent(networkPostId)}`);
  }
}

/* ------------------------------------------------------------------------------------------------ TikTok */

const TIKTOK_REASON =
  'TikTok’s posting API offers no comment moderation and no way to delete a post. Do it in the TikTok app.';

/** TikTok: nothing here is offered through the API; the reason is the same for every action and is shown as it is. */
export class TiktokActions implements NetworkActions {
  readonly identifiers = ['tiktok'] as const;

  support(): ActionSupport {
    const no = { supported: false, reason: TIKTOK_REASON } as const;
    return { hideComment: no, deleteComment: no, blockAuthor: no, removePost: no };
  }
  async hideComment(): Promise<void> { throw new InboxNotSupportedError(TIKTOK_REASON); }
  async deleteComment(): Promise<void> { throw new InboxNotSupportedError(TIKTOK_REASON); }
  async blockAuthor(): Promise<void> { throw new InboxNotSupportedError(TIKTOK_REASON); }
  async removePost(): Promise<void> { throw new InboxNotSupportedError(TIKTOK_REASON); }
}
