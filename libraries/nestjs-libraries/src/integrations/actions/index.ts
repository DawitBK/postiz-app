import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { NetworkActions } from './actions.types';
import { BlueskyActions } from './bluesky.actions';
import { FacebookActions, InstagramActions } from './meta.actions';
import {
  LinkedinActions,
  LinkedinMemberActions,
  TiktokActions,
  XActions,
  YoutubeActions,
} from './other.actions';
import { PracticeActions } from './practice.actions';

export * from './actions.types';

/** One implementation for each real network Postiz holds tokens for. */
export const realNetworkActions: NetworkActions[] = [
  new FacebookActions(),
  new InstagramActions(),
  new LinkedinActions(),
  new LinkedinMemberActions(),
  new YoutubeActions(),
  new TiktokActions(),
  new XActions(),
  new BlueskyActions({ decrypt: (cipher) => AuthService.fixedDecryption(cipher) }),
];

/** The implementations in use; the practice network's exists only when POSTIZ_PRACTICE_NETWORK=true, like its channel type. */
export const allNetworkActions = (): NetworkActions[] =>
  process.env.POSTIZ_PRACTICE_NETWORK === 'true'
    ? [...realNetworkActions, new PracticeActions()]
    : realNetworkActions;

export const actionsFor = (identifier: string): NetworkActions | undefined =>
  allNetworkActions().find((actions) => actions.identifiers.includes(identifier));
