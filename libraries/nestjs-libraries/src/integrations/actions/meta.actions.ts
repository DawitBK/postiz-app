import {
  InboxChannelContext,
  InboxNotSupportedError,
  InboxReplyTarget,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';
import {
  GRAPH_FACEBOOK,
  GRAPH_INSTAGRAM,
  graphRequest,
  graphUrl,
} from '@gitroom/nestjs-libraries/integrations/inbox/readers/meta.graph';
import { ActionSupport, NetworkActions } from './actions.types';

const INSTAGRAM_BLOCK_REASON =
  'Instagram offers no way to block a person through its API. Block them in the Instagram app.';
const INSTAGRAM_REMOVE_REASON =
  'Instagram offers no way to delete a post through its API. Delete it in the Instagram app.';

/**
 * Facebook Pages (Graph API). Needs the Page permission pages_manage_engagement; deleting a post needs the Page to have
 * published it through this app.
 */
export class FacebookActions implements NetworkActions {
  readonly identifiers = ['facebook'] as const;

  support(): ActionSupport {
    return {
      hideComment: { supported: true, note: 'Hides the comment from the public; the person and their friends still see it.' },
      deleteComment: { supported: true },
      blockAuthor: { supported: true, note: 'Blocks the person from the Page.' },
      removePost: { supported: true, note: 'Deletes the post from the Page.' },
    };
  }

  async hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await graphRequest(
      ctx,
      graphUrl(GRAPH_FACEBOOK, target.networkId, { is_hidden: 'true', access_token: ctx.accessToken }),
      { method: 'POST' }
    );
  }

  async deleteComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    await graphRequest(
      ctx,
      graphUrl(GRAPH_FACEBOOK, target.networkId, { access_token: ctx.accessToken }),
      { method: 'DELETE' }
    );
  }

  async blockAuthor(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    if (!target.authorId) {
      throw new InboxNotSupportedError(
        'Facebook did not say who wrote this comment, so the person cannot be blocked from here.'
      );
    }
    await graphRequest(
      ctx,
      graphUrl(GRAPH_FACEBOOK, `${ctx.accountId}/blocked`, {
        user: target.authorId,
        access_token: ctx.accessToken,
      }),
      { method: 'POST' }
    );
  }

  async removePost(ctx: InboxChannelContext, networkPostId: string): Promise<void> {
    await graphRequest(
      ctx,
      graphUrl(GRAPH_FACEBOOK, networkPostId, { access_token: ctx.accessToken }),
      { method: 'DELETE' }
    );
  }
}

/** Instagram business and creator accounts, through the Facebook login (`instagram`) or the Instagram login (`instagram-standalone`). */
export class InstagramActions implements NetworkActions {
  readonly identifiers = ['instagram', 'instagram-standalone'] as const;

  support(): ActionSupport {
    return {
      hideComment: { supported: true, note: 'Hides the comment from everybody but the person who wrote it.' },
      deleteComment: { supported: true },
      blockAuthor: { supported: false, reason: INSTAGRAM_BLOCK_REASON },
      removePost: { supported: false, reason: INSTAGRAM_REMOVE_REASON },
    };
  }

  private route(ctx: InboxChannelContext): { host: string; token: string } {
    return ctx.identifier === 'instagram-standalone'
      ? { host: GRAPH_INSTAGRAM, token: ctx.accessToken }
      : { host: GRAPH_FACEBOOK, token: ctx.accessToken.split('___')[0] };
  }

  async hideComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    const { host, token } = this.route(ctx);
    await graphRequest(ctx, graphUrl(host, target.networkId, { hide: 'true', access_token: token }), {
      method: 'POST',
    });
  }

  async deleteComment(ctx: InboxChannelContext, target: InboxReplyTarget): Promise<void> {
    const { host, token } = this.route(ctx);
    await graphRequest(ctx, graphUrl(host, target.networkId, { access_token: token }), {
      method: 'DELETE',
    });
  }

  async blockAuthor(): Promise<void> {
    throw new InboxNotSupportedError(INSTAGRAM_BLOCK_REASON);
  }

  async removePost(): Promise<void> {
    throw new InboxNotSupportedError(INSTAGRAM_REMOVE_REASON);
  }
}
