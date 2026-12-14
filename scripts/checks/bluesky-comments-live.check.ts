/**
 * A live check of the Bluesky inbox and actions against a REAL account. It posts, in public, one short labelled post with one reply
 * under it, then removes everything it made. Run only on an account you own:
 *
 *   I_UNDERSTAND_THIS_POSTS_PUBLICLY=bluesky BLUESKY_CIPHER=<Integration.customInstanceDetails> JWT_SECRET=<the engine's> \
 *     pnpm check:bluesky-live
 *
 * It goes through the same objects the engine uses (`blueskyConnections`, `BlueskyInboxReader`, `BlueskyActions`), so the sign-in
 * decryption, the thread reading, the answer, the thread gate and the clean-up are all the real thing. One account cannot be a second
 * person, so the "comment" is the account's own reply: it is read as a comment, answered, and hidden. Blocking a person is not run
 * here, because that would act on somebody else's account; it is covered by the unit tests only. The sign-in details are never printed.
 */
import { BskyAgent } from '@atproto/api';
import { blueskyConnections } from '@gitroom/nestjs-libraries/integrations/inbox/bluesky.connections';
import { BlueskyInboxReader } from '@gitroom/nestjs-libraries/integrations/inbox/readers/bluesky.inbox';
import { BlueskyActions } from '@gitroom/nestjs-libraries/integrations/actions/bluesky.actions';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import type {
  InboxChannelContext,
  InboxReplyTarget,
} from '@gitroom/nestjs-libraries/integrations/inbox/inbox.types';

if (process.env.I_UNDERSTAND_THIS_POSTS_PUBLICLY !== 'bluesky') {
  console.error('Refusing: set I_UNDERSTAND_THIS_POSTS_PUBLICLY=bluesky to post on a real account.');
  process.exit(2);
}
const cipher = process.env.BLUESKY_CIPHER;
if (!cipher || !process.env.JWT_SECRET) {
  console.error('Needs BLUESKY_CIPHER (the channel customInstanceDetails) and JWT_SECRET (the engine secret).');
  process.exit(2);
}

let failed = 0;
const check = (ok: boolean, what: string, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`);
  if (!ok) failed++;
};

async function main() {
  const { service, identifier, password } = JSON.parse(AuthService.fixedDecryption(cipher!));
  const agent = new BskyAgent({ service });
  await agent.login({ identifier, password });
  const did = agent.session!.did;
  const ctx: InboxChannelContext = {
    identifier: 'bluesky',
    accountId: did,
    profile: identifier,
    accessToken: '',
    customInstanceDetails: cipher,
  };
  const reader = new BlueskyInboxReader(blueskyConnections);
  const actions = new BlueskyActions(blueskyConnections);
  const made: string[] = [];
  let rootKey: string | undefined;
  const stamp = new Date().toISOString();
  try {
    const root = await agent.post({ text: `Engine check ${stamp}: comments. This post removes itself.` });
    made.push(root.uri);
    rootKey = root.uri.split('/').pop();
    const rootRef = { uri: root.uri, cid: root.cid };
    const comment = await agent.post({
      text: 'A comment for the engine to read.',
      reply: { root: rootRef, parent: rootRef },
    });
    made.push(comment.uri);
    const refs = [{ networkPostId: root.uri, releaseUrl: null, publishedAt: new Date() }];

    const read = await reader.listComments(ctx, refs, null);
    check(read.length === 1 && read[0].networkId === comment.uri, 'the reader finds the comment under the post', `${read.length} found`);
    const first = read[0];
    check(
      first?.parentNetworkId === null && first?.fromSelf === true,
      'it is a top-level comment, and the account’s own is recognised as its own'
    );
    check(
      first?.replyContext?.rootCid === root.cid && first?.replyContext?.cid === comment.cid,
      'it carries the thread details Bluesky needs for an answer'
    );

    const target: InboxReplyTarget = {
      networkId: first.networkId,
      kind: 'comment',
      networkPostId: root.uri,
      parentNetworkId: first.parentNetworkId,
      threadId: null,
      authorId: first.authorId,
      replyContext: first.replyContext ?? {},
    };
    const answer = await reader.reply(ctx, target, 'An answer posted by the engine.');
    if (answer.replyId) made.push(answer.replyId);
    const after = await reader.listComments(ctx, refs, null);
    const mine = after.find((m) => m.networkId === answer.replyId);
    check(
      !!mine && mine.parentNetworkId === comment.uri && mine.fromSelf,
      'the answer is on Bluesky, under the comment, written by the account',
      answer.replyId ?? 'no id'
    );

    await actions.hideComment(ctx, target);
    const gate = await agent.com.atproto.repo.getRecord({ repo: did, collection: 'app.bsky.feed.threadgate', rkey: rootKey! });
    const hidden = (gate.data.value as { hiddenReplies?: string[] }).hiddenReplies ?? [];
    check(hidden.includes(comment.uri), 'hiding the comment put it in the post’s thread gate on Bluesky', JSON.stringify(hidden));
    await actions.hideComment(ctx, target);
    const gate2 = await agent.com.atproto.repo.getRecord({ repo: did, collection: 'app.bsky.feed.threadgate', rkey: rootKey! });
    check(
      ((gate2.data.value as { hiddenReplies?: string[] }).hiddenReplies ?? []).length === 1,
      'hiding it again changes nothing'
    );

    await actions.blockAuthor(ctx, target).then(
      () => check(false, 'blocking the account itself must be refused'),
      (e: Error) => check(/block itself/.test(e.message), 'blocking the account itself is refused', e.message)
    );
    await actions.deleteComment().then(
      () => check(false, 'deleting someone else’s reply must say it cannot'),
      (e: Error) => check(e.name === 'InboxNotSupportedError', 'deleting a reply says plainly that Bluesky does not allow it')
    );
  } finally {
    // Remove everything this run made: the thread gate first, then the posts (the root last).
    if (rootKey) {
      await agent.com.atproto.repo
        .deleteRecord({ repo: did, collection: 'app.bsky.feed.threadgate', rkey: rootKey })
        .catch(() => undefined);
    }
    const created = [...made];
    for (const uri of [...made].reverse()) {
      await actions.removePost(ctx, uri).catch((e: Error) => console.error(`Could not delete ${uri}: ${e.message}`));
    }
    // Ask the account's own record store, not the public feed: the feed is a cache that lags behind a delete by a few seconds.
    let stillThere = 0;
    for (const uri of created) {
      const [, , repo, collection, rkey] = uri.split('/');
      const found = await agent.com.atproto.repo.getRecord({ repo, collection, rkey }).then(
        () => true,
        (e: { error?: string }) => (e?.error === 'RecordNotFound' ? false : true)
      );
      if (found) stillThere++;
    }
    const gateLeft = rootKey
      ? await agent.com.atproto.repo
          .getRecord({ repo: did, collection: 'app.bsky.feed.threadgate', rkey: rootKey })
          .then(
            () => 1,
            (e: { error?: string }) => (e?.error === 'RecordNotFound' ? 0 : 1)
          )
      : 0;
    stillThere += gateLeft;
    check(stillThere === 0, 'nothing this check made is left on the account', `${stillThere} left`);
  }
  console.log(failed === 0 ? 'ALL PASSED' : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : 'failed');
  process.exit(1);
});
