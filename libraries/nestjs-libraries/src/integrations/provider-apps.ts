/**
 * Which networks have their developer app set up in this engine (DCC task: plug in the developer apps when they arrive).
 *
 * A network lets the engine post for someone only after the Group registers a developer app with it and the app's id and secret are given to the
 * engine as environment values. This table is the one list of those NAMES (read from each provider's source, never a value). `providerApps()`
 * answers, per provider, whether every name is set, and which are missing. It never returns, logs or stores a value.
 */
export interface ProviderApp {
  /** The provider's identifier in the engine, as the channel list shows it. */
  identifier: string;
  /** What a person calls it. */
  label: string;
  /** Environment names that must all be set for the network's authorisation screen to work. */
  required: string[];
  /** The path of the callback the network must be told, after the engine's public address (`FRONTEND_URL`). */
  redirectPath: string;
  /** What the person must know that no name can say. */
  note?: string;
}

export const PROVIDER_APPS: ProviderApp[] = [
  {
    identifier: 'facebook',
    label: 'Facebook pages',
    required: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
    redirectPath: '/integrations/social/facebook',
    note: 'A Meta app of type Business. Going live needs Meta app review for pages_manage_posts and related permissions.',
  },
  {
    identifier: 'instagram',
    label: 'Instagram (through a Facebook page)',
    required: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
    redirectPath: '/integrations/social/instagram',
    note: 'The same Meta app as Facebook. A professional account linked to a Facebook page.',
  },
  {
    identifier: 'instagram-standalone',
    label: 'Instagram (standalone login)',
    required: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
    redirectPath: '/integrations/social/instagram-standalone',
  },
  {
    identifier: 'linkedin',
    label: 'LinkedIn profile',
    required: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
    redirectPath: '/integrations/social/linkedin',
  },
  {
    identifier: 'linkedin-page',
    label: 'LinkedIn company page',
    required: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
    redirectPath: '/integrations/social/linkedin-page',
    note: 'Needs the Community Management API product, which LinkedIn reviews (days).',
  },
  {
    identifier: 'youtube',
    label: 'YouTube',
    required: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
    redirectPath: '/integrations/social/youtube',
    note: 'A Google OAuth client. Publishing to the public needs the consent screen verified by Google; the YouTube Data API quota may need raising.',
  },
  {
    identifier: 'tiktok',
    label: 'TikTok',
    required: ['TIKTOK_CLIENT_ID', 'TIKTOK_CLIENT_SECRET'],
    redirectPath: '/integrations/social/tiktok',
    note: 'The redirect address must be public https. Direct posting needs the audit by TikTok; until then posts are private.',
  },
  {
    identifier: 'x',
    label: 'X',
    required: ['X_API_KEY', 'X_API_SECRET'],
    redirectPath: '/integrations/social/x',
    note: 'App permissions must be Read and write. Posting and reading are billed by X.',
  },
  {
    identifier: 'threads',
    label: 'Threads',
    required: ['THREADS_APP_ID', 'THREADS_APP_SECRET'],
    redirectPath: '/integrations/social/threads',
  },
  {
    identifier: 'pinterest',
    label: 'Pinterest',
    required: ['PINTEREST_CLIENT_ID', 'PINTEREST_CLIENT_SECRET'],
    redirectPath: '/integrations/social/pinterest',
  },
  {
    identifier: 'discord',
    label: 'Discord',
    required: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_BOT_TOKEN_ID'],
    redirectPath: '/integrations/social/discord',
  },
  {
    identifier: 'mastodon',
    label: 'Mastodon',
    required: ['MASTODON_CLIENT_ID', 'MASTODON_CLIENT_SECRET'],
    redirectPath: '/integrations/social/mastodon',
    note: 'MASTODON_URL names the server; it defaults to mastodon.social.',
  },
  {
    identifier: 'telegram',
    label: 'Telegram',
    required: ['TELEGRAM_TOKEN'],
    redirectPath: '/integrations/social/telegram',
    note: 'A bot made with BotFather; the bot is added to the channel as an administrator.',
  },
  {
    identifier: 'bluesky',
    label: 'Bluesky',
    required: [],
    redirectPath: '/integrations/social/bluesky',
    note: 'No developer app: the person gives the account handle and an app password when connecting.',
  },
];

export interface ProviderAppStatus {
  identifier: string;
  label: string;
  /** Every required name is set (a network that needs none is always ready). */
  configured: boolean;
  /** Names still to set. Names only, never a value. */
  missing: string[];
  redirectPath: string;
  note: string | null;
}

export function providerApps(
  env: Record<string, string | undefined> = process.env
): ProviderAppStatus[] {
  return PROVIDER_APPS.map((app) => {
    const missing = app.required.filter((name) => !(env[name] ?? '').trim());
    return {
      identifier: app.identifier,
      label: app.label,
      configured: missing.length === 0,
      missing,
      redirectPath: app.redirectPath,
      note: app.note ?? null,
    };
  });
}
