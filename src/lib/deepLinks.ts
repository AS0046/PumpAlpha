// All Android package IDs below are verified directly from each app's
// official /.well-known/assetlinks.json manifest.
export const PUMP_FUN_ANDROID_PACKAGE = 'com.batonresearch.pump';
export const GMGN_ANDROID_PACKAGE = 'com.gmgn.app';
export const DEXSCREENER_ANDROID_PACKAGE = 'com.dexscreener';
export const JUPITER_ANDROID_PACKAGE = 'ag.jup.jupiter.android';
export const UNISWAP_ANDROID_PACKAGE = 'com.uniswap.mobile';
export const X_ANDROID_PACKAGE = 'com.twitter.android';
export const TELEGRAM_ANDROID_PACKAGE = 'org.telegram.messenger';
export const DISCORD_ANDROID_PACKAGE = 'com.discord';
export const CMC_ANDROID_PACKAGE = 'com.coinmarketcap.android';
export const REDDIT_ANDROID_PACKAGE = 'com.reddit.frontpage';
export const YOUTUBE_ANDROID_PACKAGE = 'com.google.android.youtube';
export const TIKTOK_ANDROID_PACKAGE = 'com.zhiliaoapp.musically';
export const INSTAGRAM_ANDROID_PACKAGE = 'com.instagram.android';
export const SOLFLARE_ANDROID_PACKAGE = 'com.solflare.mobile';

interface KnownAppEntry {
  packageName: string;
  appName: string;
}

const DOMAIN_TO_ANDROID_APP: Record<string, KnownAppEntry> = {
  'pump.fun': { packageName: PUMP_FUN_ANDROID_PACKAGE, appName: 'Pump.fun' },
  'gmgn.ai': { packageName: GMGN_ANDROID_PACKAGE, appName: 'GMGN' },
  'dexscreener.com': {
    packageName: DEXSCREENER_ANDROID_PACKAGE,
    appName: 'DexScreener',
  },
  'jup.ag': { packageName: JUPITER_ANDROID_PACKAGE, appName: 'Jupiter' },
  'uniswap.org': { packageName: UNISWAP_ANDROID_PACKAGE, appName: 'Uniswap' },
  'x.com': { packageName: X_ANDROID_PACKAGE, appName: 'X' },
  'twitter.com': { packageName: X_ANDROID_PACKAGE, appName: 'X' },
  't.me': { packageName: TELEGRAM_ANDROID_PACKAGE, appName: 'Telegram' },
  'telegram.me': { packageName: TELEGRAM_ANDROID_PACKAGE, appName: 'Telegram' },
  'discord.com': { packageName: DISCORD_ANDROID_PACKAGE, appName: 'Discord' },
  'discord.gg': { packageName: DISCORD_ANDROID_PACKAGE, appName: 'Discord' },
  'coinmarketcap.com': {
    packageName: CMC_ANDROID_PACKAGE,
    appName: 'CoinMarketCap',
  },
  'reddit.com': { packageName: REDDIT_ANDROID_PACKAGE, appName: 'Reddit' },
  'youtube.com': { packageName: YOUTUBE_ANDROID_PACKAGE, appName: 'YouTube' },
  'youtu.be': { packageName: YOUTUBE_ANDROID_PACKAGE, appName: 'YouTube' },
  'tiktok.com': { packageName: TIKTOK_ANDROID_PACKAGE, appName: 'TikTok' },
  'instagram.com': {
    packageName: INSTAGRAM_ANDROID_PACKAGE,
    appName: 'Instagram',
  },
  'solflare.com': { packageName: SOLFLARE_ANDROID_PACKAGE, appName: 'Solflare' },
};

const SAFE_ANDROID_PACKAGE_RE = /^[a-zA-Z0-9._]+$/;

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function lookupAndroidAppForUrl(httpsUrl: string): KnownAppEntry | null {
  try {
    const parsed = new URL(httpsUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (DOMAIN_TO_ANDROID_APP[host]) {
      return DOMAIN_TO_ANDROID_APP[host];
    }
    for (const [domain, entry] of Object.entries(DOMAIN_TO_ANDROID_APP)) {
      if (host.endsWith(`.${domain}`)) {
        return entry;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Converts a validated HTTPS URL into an Android Intent URI targeting the
 * official native app package, with automatic browser fallback via
 * S.browser_fallback_url whenever the app is not installed on the device.
 */
export function buildAndroidIntentUrl(
  httpsUrl: string,
  packageName: string
): string {
  if (!SAFE_ANDROID_PACKAGE_RE.test(packageName)) {
    return httpsUrl;
  }
  try {
    const parsed = new URL(httpsUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return httpsUrl;
    }
    const scheme = parsed.protocol.replace(':', '');
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    const fallback = encodeURIComponent(parsed.toString());
    return `intent://${hostAndPath}#Intent;scheme=${scheme};package=${packageName};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${fallback};end`;
  } catch {
    return httpsUrl;
  }
}

export function resolveExternalLink(
  url: string,
  explicitAndroidPackage?: string
): { href: string; isNativeIntent: boolean; appName?: string } {
  const matched = lookupAndroidAppForUrl(url);
  const pkg = explicitAndroidPackage || matched?.packageName;

  if (pkg && isAndroidDevice()) {
    const intentHref = buildAndroidIntentUrl(url, pkg);
    if (intentHref.startsWith('intent://')) {
      return {
        href: intentHref,
        isNativeIntent: true,
        appName: matched?.appName,
      };
    }
  }

  return {
    href: url,
    isNativeIntent: false,
    appName: matched?.appName,
  };
}
