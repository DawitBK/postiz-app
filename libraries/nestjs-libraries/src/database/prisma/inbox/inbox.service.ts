import { Injectable } from '@nestjs/common';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { allInboxReaders } from '@gitroom/nestjs-libraries/integrations/inbox/readers';
import {
  InboxChannelContext,
  InboxKind,
  InboxNotSupportedError,
  InboxPostRef,
  InboxReader,
  InboxReplyTarget,
  NetworkMessage,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';
import {
  actionsFor,
  ActionName,
  ActionSupport,
} from '@gitroom/nestjs-libraries/integrations/actions';
import { InboxAllowance } from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';
import { GetPostsDto } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.dto';

/** One comment or direct message, as the public API shows it. No token, no network secret. */
export interface InboxItem {
  /** `<channel id>:<c|d>:<the network id of the message>`. Give it back to `reply`. */
  id: string;
  integrationId: string;
  kind: InboxKind;
  authorName: string;
  text: string;
  receivedAt: string;
  /** Comments: the network id of the post (`releaseId`). */
  networkPostId: string | null;
  /** True when the channel account already answered this message. */
  replied: boolean;
}

/** What one channel's network lets the engine do. */
export interface ChannelCapabilities {
  integrationId: string;
  identifier: string;
  comments: InboxAllowance;
  directMessages: InboxAllowance;
  actions: ActionSupport;
}

export interface InboxResult {
  messages: InboxItem[];
  /** Channels that could not be read, and why. A channel that failed is never reported as empty. */
  problems: { integrationId: string; reason: string }[];
}

/** How far back published posts are looked at for their comments, and messages for a reply. */
const POST_LOOKBACK_DAYS = 30;
const REPLY_LOOKBACK_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

export class InboxNotFoundError extends Error {}

/**
 * The unified inbox (DCC task W-08): comments under the posts Postiz published, and direct messages, read from each
 * network on request through one reader per network (`integrations/inbox/readers`). Nothing is stored here: the
 * network is the source, and the id of a message carries what is needed to find it again for a reply.
 */
@Injectable()
export class InboxService {
  constructor(
    private _integrationService: IntegrationService,
    private _postsService: PostsService
  ) {}

  private readerFor(identifier: string): InboxReader | undefined {
    return allInboxReaders().find((reader) =>
      reader.identifiers.includes(identifier)
    );
  }

  private contextOf(integration: {
    providerIdentifier: string;
    internalId: string;
    profile: string | null;
    token: string;
    customInstanceDetails?: string | null;
  }): InboxChannelContext {
    return {
      identifier: integration.providerIdentifier,
      accountId: integration.internalId,
      profile: integration.profile,
      accessToken: integration.token,
      customInstanceDetails: integration.customInstanceDetails ?? null,
    };
  }

  private async postRefs(
    orgId: string,
    integrationId: string,
    from: Date,
    to: Date
  ): Promise<InboxPostRef[]> {
    const posts = await this._postsService.getPosts(orgId, {
      startDate: new Date(
        from.getTime() - POST_LOOKBACK_DAYS * DAY
      ).toISOString(),
      endDate: to.toISOString(),
    } as GetPostsDto);
    return posts
      .filter(
        (post: any) =>
          post.integration?.id === integrationId &&
          post.state === 'PUBLISHED' &&
          post.releaseId
      )
      .map((post: any) => ({
        networkPostId: String(post.releaseId),
        releaseUrl: post.releaseURL ?? null,
        publishedAt: new Date(post.publishDate),
      }));
  }

  private async readAll(
    reader: InboxReader,
    ctx: InboxChannelContext,
    refs: InboxPostRef[],
    since: Date
  ): Promise<NetworkMessage[]> {
    const support = reader.support();
    const found: NetworkMessage[] = [];
    if (support.comments.supported && reader.listComments) {
      found.push(...(await reader.listComments(ctx, refs, since)));
    }
    if (support.directMessages.supported && reader.listMessages) {
      found.push(...(await reader.listMessages(ctx, since)));
    }
    return found;
  }

  async list(
    orgId: string,
    from: Date,
    to: Date,
    integrationId?: string
  ): Promise<InboxResult> {
    const integrations = (
      await this._integrationService.getIntegrationsList(orgId)
    ).filter(
      (integration) =>
        !integration.disabled &&
        (!integrationId || integration.id === integrationId)
    );

    const messages: InboxItem[] = [];
    const problems: InboxResult['problems'] = [];
    for (const integration of integrations) {
      const reader = this.readerFor(integration.providerIdentifier);
      if (!reader) {
        continue;
      }
      try {
        const refs = await this.postRefs(orgId, integration.id, from, to);
        const read = await this.readAll(
          reader,
          this.contextOf(integration),
          refs,
          from
        );
        // What the channel account wrote answers what it was written under or in.
        const answeredComments = new Set(
          read
            .filter((m) => m.fromSelf && m.parentNetworkId)
            .map((m) => m.parentNetworkId as string)
        );
        const lastSelfInThread = new Map<string, number>();
        for (const m of read) {
          if (m.fromSelf && m.threadId) {
            lastSelfInThread.set(
              m.threadId,
              Math.max(
                lastSelfInThread.get(m.threadId) ?? 0,
                m.receivedAt.getTime()
              )
            );
          }
        }
        for (const m of read) {
          if (
            m.fromSelf ||
            m.receivedAt.getTime() < from.getTime() ||
            m.receivedAt.getTime() > to.getTime()
          ) {
            continue;
          }
          messages.push({
            id: `${integration.id}:${m.kind === 'comment' ? 'c' : 'd'}:${m.networkId}`,
            integrationId: integration.id,
            kind: m.kind,
            authorName: m.authorName,
            text: m.text,
            receivedAt: m.receivedAt.toISOString(),
            networkPostId: m.networkPostId,
            replied:
              m.kind === 'comment'
                ? answeredComments.has(m.networkId)
                : (lastSelfInThread.get(m.threadId ?? '') ?? 0) >=
                  m.receivedAt.getTime(),
          });
        }
      } catch (error) {
        problems.push({
          integrationId: integration.id,
          reason: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
    messages.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    return { messages, problems };
  }

  /**
   * Finds one message again on its network (its id says which channel and what kind), so that what the network needs to act on it (a
   * thread, a parent, the author) is the network's own. Throws InboxNotFoundError when the id, the channel or the message is not found.
   */
  private async locateMessage(
    orgId: string,
    id: string
  ): Promise<{
    reader: InboxReader;
    ctx: InboxChannelContext;
    target: InboxReplyTarget;
    identifier: string;
  }> {
    const firstColon = id.indexOf(':');
    const secondColon = id.indexOf(':', firstColon + 1);
    if (firstColon < 1 || secondColon < 0) {
      throw new InboxNotFoundError('That message id is not valid.');
    }
    const integrationId = id.slice(0, firstColon);
    const kindCode = id.slice(firstColon + 1, secondColon);
    const networkId = id.slice(secondColon + 1);
    if ((kindCode !== 'c' && kindCode !== 'd') || !networkId) {
      throw new InboxNotFoundError('That message id is not valid.');
    }

    const integration = (
      await this._integrationService.getIntegrationsList(orgId)
    ).find((item) => item.id === integrationId && !item.disabled);
    const reader =
      integration && this.readerFor(integration.providerIdentifier);
    if (!integration || !reader) {
      throw new InboxNotFoundError('That channel has no inbox.');
    }

    const now = new Date();
    const since = new Date(now.getTime() - REPLY_LOOKBACK_DAYS * DAY);
    const ctx = this.contextOf(integration);
    const refs = await this.postRefs(orgId, integration.id, since, now);
    const read = await this.readAll(reader, ctx, refs, since);
    const wanted: InboxKind = kindCode === 'c' ? 'comment' : 'direct_message';
    const message = read.find(
      (m) => m.networkId === networkId && m.kind === wanted && !m.fromSelf
    );
    if (!message) {
      throw new InboxNotFoundError('That message was not found any more.');
    }
    return {
      reader,
      ctx,
      identifier: integration.providerIdentifier,
      target: {
        networkId: message.networkId,
        kind: message.kind,
        networkPostId: message.networkPostId,
        parentNetworkId: message.parentNetworkId,
        threadId: message.threadId,
        authorId: message.authorId,
        replyContext: message.replyContext ?? {},
      },
    };
  }

  /** Answers one message in public, as the channel account. Throws InboxNotFoundError when the id is not found. */
  async reply(
    orgId: string,
    id: string,
    text: string
  ): Promise<{ replyId: string | null }> {
    const { reader, ctx, target } = await this.locateMessage(orgId, id);
    return reader.reply(ctx, target, text);
  }

  /**
   * Hides or deletes a comment, or blocks its author, on the network itself (DCC task E-14). DCC authorises and records the action before
   * it asks; a network that offers no way throws InboxNotSupportedError with its reason, and nothing is faked.
   */
  async moderate(
    orgId: string,
    id: string,
    action: ActionName
  ): Promise<{ done: true }> {
    const { ctx, target, identifier } = await this.locateMessage(orgId, id);
    const actions = actionsFor(identifier);
    if (!actions) {
      throw new InboxNotSupportedError('This channel has no moderation.');
    }
    if (target.kind !== 'comment') {
      throw new InboxNotSupportedError(
        'Only comments can be hidden, deleted or blocked; a direct message cannot.'
      );
    }
    if (action === 'hide') await actions.hideComment(ctx, target);
    else if (action === 'delete') await actions.deleteComment(ctx, target);
    else await actions.blockAuthor(ctx, target);
    return { done: true };
  }

  /**
   * Takes a published post down from its network (DCC task RQ-026). The post must have been published through this engine (it has the
   * network's own id). Throws InboxNotFoundError when it is not found or was never published, InboxNotSupportedError with the network's
   * reason when the network offers no way.
   */
  async removePost(orgId: string, postId: string): Promise<{ removed: true }> {
    const posts = await this._postsService.getPostsRecursively(
      postId,
      true,
      orgId,
      true
    );
    const post: any = posts[0];
    if (!post || !post.integration) {
      throw new InboxNotFoundError('That post was not found.');
    }
    if (post.state !== 'PUBLISHED' || !post.releaseId) {
      throw new InboxNotFoundError(
        'That post has not been published to a network, so there is nothing to take down there.'
      );
    }
    const actions = actionsFor(post.integration.providerIdentifier);
    if (!actions) {
      throw new InboxNotSupportedError(
        'This channel cannot take posts down from here.'
      );
    }
    await actions.removePost(
      this.contextOf(post.integration),
      String(post.releaseId)
    );
    return { removed: true };
  }

  /**
   * What each connected channel's network lets the engine do: read and answer comments and messages, hide, delete, block, take a post down.
   * It is what the network's API offers for this kind of channel, not a promise that the app's permissions were granted: DCC shows it as it is.
   */
  async capabilities(orgId: string): Promise<ChannelCapabilities[]> {
    const channels = (
      await this._integrationService.getIntegrationsList(orgId)
    ).filter((item) => !item.disabled);
    return channels.map((channel) => {
      const reader = this.readerFor(channel.providerIdentifier);
      const actions = actionsFor(channel.providerIdentifier);
      const noInbox = {
        supported: false as const,
        reason: 'This channel has no inbox in the engine.',
      };
      const inbox = reader?.support();
      return {
        integrationId: channel.id,
        identifier: channel.providerIdentifier,
        comments: inbox?.comments ?? noInbox,
        directMessages: inbox?.directMessages ?? noInbox,
        actions: actions?.support() ?? {
          hideComment: noInbox,
          deleteComment: noInbox,
          blockAuthor: noInbox,
          removePost: noInbox,
        },
      };
    });
  }
}
