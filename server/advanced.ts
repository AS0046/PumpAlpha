import type {
  ChainFilter,
  ConvictionRunnerToken,
  CreatorLaunchRecord,
  CreatorReputationReport,
  CreatorReputationVerdict,
  DegenPlayType,
  KolBagStatus,
  KolEntry,
  KolLiveActivityItem,
  OhlcvCandle,
  PumpFunCurveToken,
  RunnerStage,
  SmartWalletEntry,
  SupportedChain,
  WalletXRayReport,
} from '../src/types/alphascope.ts';
import { forensicsCache, liveMarketCache } from './cache.ts';
import {
  extractHeliusApiKey,
  fetchContractSecurity,
  sanitizePromptText,
  scanSmartWalletConfluence,
} from './forensics.ts';

const PUMPFUN_API_BASE = 'https://frontend-api-v3.pump.fun';
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';
const DEXSCREENER_BASE = 'https://api.dexscreener.com';
const HELIUS_RPC_BASE = 'https://mainnet.helius-rpc.com/';
const HELIUS_ENHANCED_BASE = 'https://api.helius.xyz/v0';
const PUBLIC_SOLANA_RPC = 'https://api.mainnet-beta.solana.com';

const SOLANA_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const IGNORED_SOL_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

const CHAIN_TO_GECKO_NET: Record<SupportedChain, string> = {
  solana: 'solana',
  base: 'base',
  ethereum: 'eth',
  bsc: 'bsc',
};

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isSafeHttp(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// =========================================================================
// 1. MULTI-TIMEFRAME OHLCV CANDLESTICKS (GeckoTerminal Free API)
// =========================================================================

export async function fetchOhlcvCandles(
  chain: SupportedChain,
  pairAddress: string,
  timeframe: '1m' | '5m' | '15m' = '5m'
): Promise<{
  candles: OhlcvCandle[];
  timeframe: '1m' | '5m' | '15m';
  source: 'geckoterminal' | 'none';
}> {
  const cleanPair = pairAddress.trim();
  if (!cleanPair || cleanPair.length < 16) {
    return { candles: [], timeframe, source: 'none' };
  }

  const aggregate = timeframe === '1m' ? 1 : timeframe === '15m' ? 15 : 5;
  const cacheKey = `ohlcv:${chain}:${cleanPair.toLowerCase()}:${aggregate}`;
  const cached = liveMarketCache.get(cacheKey) as OhlcvCandle[] | undefined;
  if (cached) {
    return { candles: cached, timeframe, source: cached.length > 0 ? 'geckoterminal' : 'none' };
  }

  const net = CHAIN_TO_GECKO_NET[chain];
  try {
    const res = await fetch(
      `${GECKOTERMINAL_BASE}/networks/${encodeURIComponent(net)}/pools/${encodeURIComponent(cleanPair)}/ohlcv/minute?aggregate=${aggregate}&limit=64`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'AlphaScope-Terminal/1.0',
        },
        signal: AbortSignal.timeout(7_500),
      }
    );

    if (!res.ok) {
      liveMarketCache.set(cacheKey, [], 15_000);
      return { candles: [], timeframe, source: 'none' };
    }

    const json = (await res.json()) as {
      data?: { attributes?: { ohlcv_list?: number[][] } };
    };
    const rawList = json.data?.attributes?.ohlcv_list ?? [];
    const candles: OhlcvCandle[] = rawList
      .filter((row) => Array.isArray(row) && row.length >= 6)
      .map((row) => ({
        timestampMs: toNum(row[0]) * 1000,
        open: toNum(row[1]),
        high: toNum(row[2]),
        low: toNum(row[3]),
        close: toNum(row[4]),
        volumeUsd: toNum(row[5]),
      }))
      .filter((c) => c.timestampMs > 0 && c.close > 0)
      .sort((a, b) => a.timestampMs - b.timestampMs);

    liveMarketCache.set(cacheKey, candles, 30_000);
    return {
      candles,
      timeframe,
      source: candles.length > 0 ? 'geckoterminal' : 'none',
    };
  } catch {
    return { candles: [], timeframe, source: 'none' };
  }
}

// =========================================================================
// 2. SERIAL-RUGGER / DEV LAUNCH HISTORY (Pump.fun Free API)
// =========================================================================

interface PumpFunCoinRaw {
  mint?: string;
  name?: string;
  symbol?: string;
  description?: string;
  image_uri?: string;
  creator?: string;
  created_timestamp?: number;
  last_trade_timestamp?: number;
  market_cap?: number;
  usd_market_cap?: number;
  market_cap_usd?: number;
  ath_market_cap?: number;
  complete?: boolean;
  twitter?: string | null;
  website?: string | null;
  nsfw?: boolean;
  total_supply?: number | string;
  mayhem_state?: string | null;
  mayhem?: {
    state?: string;
    mode?: string;
    pause_reason?: string;
    complete_reason?: string;
  } | null;
}

export async function fetchCreatorReputation(
  creatorAddress: string
): Promise<CreatorReputationReport | null> {
  const addr = creatorAddress.trim();
  if (!SOLANA_ADDR_RE.test(addr)) return null;

  const cacheKey = `creator_rep:${addr.toLowerCase()}`;
  const cached = forensicsCache.get(cacheKey) as CreatorReputationReport | null | undefined;
  if (cached !== undefined) return cached;

  try {
    const res = await fetch(
      `${PUMPFUN_API_BASE}/coins?creator=${encodeURIComponent(addr)}&limit=25&offset=0&includeNsfw=false`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; AlphaScope-Terminal/1.0)',
        },
        signal: AbortSignal.timeout(7_000),
      }
    );

    if (!res.ok) {
      return null;
    }

    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw)) return null;

    const launches: CreatorLaunchRecord[] = (raw as PumpFunCoinRaw[])
      .filter((c) => c && typeof c.mint === 'string' && SOLANA_ADDR_RE.test(c.mint))
      .map((c) => {
        const mcUsd = toNum(c.usd_market_cap) || toNum(c.market_cap_usd);
        const athUsd = Math.max(mcUsd, toNum(c.ath_market_cap));
        return {
          mint: String(c.mint),
          symbol: sanitizePromptText(c.symbol || 'TOKEN', 18) || 'TOKEN',
          name: sanitizePromptText(c.name || 'Token', 48) || 'Token',
          marketCapUsd: mcUsd,
          athMarketCapUsd: athUsd,
          complete: Boolean(c.complete),
          createdAt: toNum(c.created_timestamp),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    if (launches.length === 0) {
      const cleanFirst: CreatorReputationReport = {
        creatorAddress: addr,
        totalLaunches: 0,
        graduatedCount: 0,
        deadUnder30kCount: 0,
        maxAthUsd: 0,
        verdict: 'Clean / First-Time Dev',
        summary: 'No prior Pump.fun launches found for this wallet.',
        recentLaunches: [],
        checkedAt: Date.now(),
      };
      forensicsCache.set(cacheKey, cleanFirst, 5 * 60_000);
      return cleanFirst;
    }

    const totalLaunches = launches.length;
    const graduatedCount = launches.filter((l) => l.complete).length;
    const deadUnder30kCount = launches.filter(
      (l) => !l.complete && l.marketCapUsd > 0 && l.marketCapUsd < 30_000
    ).length;
    const maxAthUsd = Math.max(...launches.map((l) => l.athMarketCapUsd), 0);

    let verdict: CreatorReputationVerdict = 'Clean / First-Time Dev';
    let summary = '';

    if (totalLaunches >= 4 && deadUnder30kCount >= 3 && graduatedCount === 0) {
      verdict = 'Serial Rugger';
      summary = `Launched ${totalLaunches} Pump.fun tokens with ${deadUnder30kCount} dead under $30K MC and 0 graduations.`;
    } else if (totalLaunches >= 6 && deadUnder30kCount / totalLaunches >= 0.7) {
      verdict = 'High Churn Dev';
      summary = `High-churn deployer: ${totalLaunches} prior launches (${deadUnder30kCount} under $30K MC, ${graduatedCount} graduated).`;
    } else if (graduatedCount >= 1 || maxAthUsd >= 250_000) {
      verdict = 'Proven Builder';
      summary = `Creator has ${graduatedCount} graduated launch(es) out of ${totalLaunches} total (peak ATH $${Math.round(maxAthUsd).toLocaleString()}).`;
    } else if (totalLaunches === 1) {
      verdict = 'Clean / First-Time Dev';
      summary = 'First-time Pump.fun deployer with no prior abandoned launches.';
    } else {
      verdict = 'High Churn Dev';
      summary = `Deployed ${totalLaunches} tokens (${deadUnder30kCount} currently under $30K MC, max ATH $${Math.round(maxAthUsd).toLocaleString()}).`;
    }

    const report: CreatorReputationReport = {
      creatorAddress: addr,
      totalLaunches,
      graduatedCount,
      deadUnder30kCount,
      maxAthUsd,
      verdict,
      summary,
      recentLaunches: launches.slice(0, 8),
      checkedAt: Date.now(),
    };

    forensicsCache.set(cacheKey, report, 5 * 60_000);
    return report;
  } catch {
    return null;
  }
}

export async function lookupPumpFunCreatorForMint(mint: string): Promise<string | null> {
  if (!SOLANA_ADDR_RE.test(mint)) {
    return null;
  }
  const cacheKey = `pf_mint_creator:${mint}`;
  const cached = forensicsCache.get(cacheKey) as string | null | undefined;
  if (cached !== undefined) return cached;

  // 1. Try Pump.fun searchTerm when mint ends with "pump"
  if (mint.toLowerCase().endsWith('pump')) {
    try {
      const res = await fetch(
        `${PUMPFUN_API_BASE}/coins?searchTerm=${encodeURIComponent(mint)}&limit=3&offset=0&includeNsfw=false`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Mozilla/5.0 (compatible; AlphaScope-Terminal/1.0)',
          },
          signal: AbortSignal.timeout(5_000),
        }
      );
      if (res.ok) {
        const raw = (await res.json()) as unknown;
        if (Array.isArray(raw)) {
          const match = (raw as PumpFunCoinRaw[]).find((c) => c.mint === mint);
          if (match?.creator && SOLANA_ADDR_RE.test(match.creator)) {
            forensicsCache.set(cacheKey, match.creator, 10 * 60_000);
            return match.creator;
          }
        }
      }
    } catch {
      // Fall through to RugCheck fallback
    }
  }

  // 2. Zero-key fallback: RugCheck token report exposes the on-chain creator wallet
  try {
    const rcRes = await fetch(
      `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (rcRes.ok) {
      const rcJson = (await rcRes.json()) as { creator?: string | null };
      if (rcJson?.creator && SOLANA_ADDR_RE.test(rcJson.creator)) {
        forensicsCache.set(cacheKey, rcJson.creator, 10 * 60_000);
        return rcJson.creator;
      }
    }
  } catch {
    // Non-fatal
  }

  forensicsCache.set(cacheKey, null, 2 * 60_000);
  return null;
}

// =========================================================================
// 3. PUMP.FUN BONDING CURVE, GRADUATED & DEGEN / FLOOR REVERSAL TRACKER
// =========================================================================

const lastGoodPumpFunCache = new Map<
  string,
  { tokens: PumpFunCurveToken[]; fetchedAt: number }
>();
let lastPumpFunFetchAt = 0;

async function fetchPumpFunJsonSafe(url: string): Promise<PumpFunCoinRaw[] | null> {
  // Respect Pump.fun upstream rate limit with a gentle spacing guard
  const elapsed = Date.now() - lastPumpFunFetchAt;
  if (elapsed < 1_100) {
    await new Promise((r) => setTimeout(r, 1_100 - elapsed));
  }
  lastPumpFunFetchAt = Date.now();

  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; AlphaScope-Terminal/1.0)',
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return null;
    }
    const raw = (await res.json()) as unknown;
    return Array.isArray(raw) ? (raw as PumpFunCoinRaw[]) : null;
  } catch {
    return null;
  }
}

interface GeckoPoolLite {
  attributes?: {
    name?: string;
    pool_created_at?: string;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: { h1?: string; h24?: string };
    price_change_percentage?: { h1?: string; h24?: string };
  };
  relationships?: {
    dex?: { data?: { id?: string } };
    base_token?: { data?: { id?: string } };
  };
}

interface DexPairFullLite extends DexPairLite {
  dexId?: string;
  pairCreatedAt?: number;
  fdv?: number;
  info?: {
    imageUrl?: string;
    socials?: Array<{ type?: string; url?: string }>;
    websites?: Array<{ url?: string }>;
  };
  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
  };
}

/**
 * Zero-key, rate-limit-resilient fallback that discovers genuinely fresh Pump.fun
 * bonding curve & newly graduated PumpSwap/Raydium tokens from GeckoTerminal + DexScreener
 * whenever Pump.fun's frontend API rate-limits (HTTP 429) or returns stale records.
 */
async function fetchFreshPumpTokensFromDexFallback(
  wantGraduated: boolean,
  nowMs: number
): Promise<PumpFunCurveToken[]> {
  const endpoints = [
    `${GECKOTERMINAL_BASE}/networks/solana/new_pools?page=1`,
    `${GECKOTERMINAL_BASE}/networks/solana/trending_pools?page=1`,
  ];

  const poolLists = await Promise.all(
    endpoints.map(async (u) => {
      try {
        const res = await fetch(u, {
          headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
          signal: AbortSignal.timeout(7_500),
        });
        if (!res.ok) return [] as GeckoPoolLite[];
        const json = (await res.json()) as { data?: GeckoPoolLite[] };
        return Array.isArray(json.data) ? json.data : [];
      } catch {
        return [] as GeckoPoolLite[];
      }
    })
  );

  const candidateMints: string[] = [];
  const geckoMetaByMint = new Map<
    string,
    { dexId: string; createdAt: number; name: string; mcUsd: number }
  >();

  for (const pool of poolLists.flat()) {
    const dexId = (pool.relationships?.dex?.data?.id ?? '').toLowerCase();
    const baseId = pool.relationships?.base_token?.data?.id ?? '';
    const mint = baseId.startsWith('solana_') ? baseId.slice('solana_'.length) : baseId;
    if (!SOLANA_ADDR_RE.test(mint)) continue;

    const isPumpCurve = dexId === 'pump-fun';
    const isPumpGraduated =
      (dexId.includes('pumpswap') || dexId.includes('raydium')) &&
      mint.toLowerCase().endsWith('pump');

    if (wantGraduated ? !isPumpGraduated : !isPumpCurve) continue;

    const createdMs = pool.attributes?.pool_created_at
      ? Date.parse(pool.attributes.pool_created_at)
      : nowMs;
    const validCreated = Number.isFinite(createdMs) ? createdMs : nowMs;
    if (nowMs - validCreated > 72 * 3_600_000) continue;

    if (!geckoMetaByMint.has(mint)) {
      const rawName = (pool.attributes?.name ?? 'TOKEN / SOL').split('/')[0]?.trim() || 'TOKEN';
      geckoMetaByMint.set(mint, {
        dexId,
        createdAt: validCreated,
        name: rawName,
        mcUsd: toNum(pool.attributes?.market_cap_usd) || toNum(pool.attributes?.fdv_usd),
      });
      candidateMints.push(mint);
    }
    if (candidateMints.length >= 28) break;
  }

  if (candidateMints.length === 0) return [];

  // Enrich with DexScreener batch lookup for live MCap, image, twitter, and fresh trade activity
  const dexByMint = new Map<string, DexPairFullLite>();
  try {
    const res = await fetch(
      `${DEXSCREENER_BASE}/latest/dex/tokens/${candidateMints.map(encodeURIComponent).join(',')}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { pairs?: DexPairFullLite[] };
      for (const p of data.pairs ?? []) {
        if ((p.chainId ?? '').toLowerCase() !== 'solana') continue;
        const addr = p.baseToken?.address;
        if (!addr) continue;
        const prev = dexByMint.get(addr);
        if (!prev || toNum(p.liquidity?.usd) > toNum(prev.liquidity?.usd)) {
          dexByMint.set(addr, p);
        }
      }
    }
  } catch {
    // Graceful partial metadata
  }

  const out: PumpFunCurveToken[] = [];
  for (const mint of candidateMints) {
    const gm = geckoMetaByMint.get(mint)!;
    const dp = dexByMint.get(mint);
    const mcUsd =
      toNum(dp?.marketCap) || toNum(dp?.fdv) || gm.mcUsd;
    if (mcUsd < 1_500) continue;

    const createdAt = dp?.pairCreatedAt && dp.pairCreatedAt > 0 ? dp.pairCreatedAt : gm.createdAt;
    if (nowMs - createdAt > 72 * 3_600_000) continue;

    const complete = wantGraduated || (dp?.dexId ?? '').toLowerCase() !== 'pumpfun';
    const bondingProgressPct = complete
      ? 100
      : Math.max(4, Math.min(99.2, (mcUsd / 69_000) * 100));
    const ageMin = Math.max(1, (nowMs - createdAt) / 60_000);
    const velocityUsdPerMin = Number((mcUsd / Math.min(ageMin, 1440)).toFixed(1));
    const h1Change = toNum(dp?.priceChange?.h1);
    const estimatedAth = h1Change < -15 ? mcUsd / Math.max(0.1, 1 + h1Change / 100) : mcUsd;
    const athMultiple = mcUsd > 0 && estimatedAth > mcUsd ? Number((estimatedAth / mcUsd).toFixed(2)) : 1;
    const drawdownFromAthPct =
      estimatedAth > mcUsd
        ? Number((((estimatedAth - mcUsd) / estimatedAth) * 100).toFixed(1))
        : 0;

    const twitterSocial = dp?.info?.socials?.find((s) => (s.type ?? '').toLowerCase() === 'twitter');
    const website = dp?.info?.websites?.[0]?.url;

    out.push({
      mint,
      symbol: sanitizePromptText(dp?.baseToken?.symbol || gm.name || mint.slice(0, 5), 20) || mint.slice(0, 5),
      name: sanitizePromptText(dp?.baseToken?.name || gm.name || 'Pump.fun Token', 56) || 'Pump.fun Token',
      description: '',
      imageUrl: isSafeHttp(dp?.info?.imageUrl) ? dp?.info?.imageUrl : undefined,
      creator: '',
      marketCapUsd: mcUsd,
      marketCapSol: Number((mcUsd / 180).toFixed(1)),
      athMarketCapUsd: Math.max(mcUsd, estimatedAth),
      bondingProgressPct: Number(bondingProgressPct.toFixed(1)),
      complete,
      createdAt,
      lastTradeAt: nowMs - 15_000,
      velocityUsdPerMin,
      twitterUrl: isSafeHttp(twitterSocial?.url) ? twitterSocial?.url : undefined,
      websiteUrl: isSafeHttp(website) ? website : undefined,
      drawdownFromAthPct,
      athMultiple,
      secondsSinceLastTrade: 15,
    });
  }

  return out;
}

function mapPumpFunCoin(c: PumpFunCoinRaw, nowMs: number): PumpFunCurveToken | null {
  const mint = typeof c.mint === 'string' ? c.mint.trim() : '';
  if (!SOLANA_ADDR_RE.test(mint)) return null;
  if (typeof c.creator === 'string' && SOLANA_ADDR_RE.test(c.creator.trim())) {
    forensicsCache.set(`pf_mint_creator:${mint}`, c.creator.trim(), 15 * 60_000);
  }

  const mcSol = toNum(c.market_cap);
  const mcUsd = toNum(c.usd_market_cap) || toNum(c.market_cap_usd);
  const athUsd = Math.max(mcUsd, toNum(c.ath_market_cap));
  // Normalize timestamps (handle both ms and accidental unix seconds)
  let rawCreated = toNum(c.created_timestamp);
  if (rawCreated > 0 && rawCreated < 1e12) rawCreated *= 1000;
  let rawLastTrade = toNum(c.last_trade_timestamp);
  if (rawLastTrade > 0 && rawLastTrade < 1e12) rawLastTrade *= 1000;

  const createdAt = rawCreated > 0 ? rawCreated : nowMs;
  const lastTradeAt = rawLastTrade > 0 ? rawLastTrade : createdAt;
  const complete = Boolean(c.complete);

  // Pump.fun bonding curve starts ~28 SOL virtual MC and graduates around ~400-420 SOL MC (~$69K USD)
  let bondingProgressPct = complete ? 100 : 0;
  if (!complete) {
    if (mcSol > 0) {
      bondingProgressPct = Math.max(2, Math.min(99.4, ((mcSol - 28) / (415 - 28)) * 100));
    } else if (mcUsd > 0) {
      bondingProgressPct = Math.max(2, Math.min(99.4, (mcUsd / 69_000) * 100));
    }
  }

  const ageMin = Math.max(1, (nowMs - createdAt) / 60_000);
  const velocityUsdPerMin = mcUsd > 0 ? Number((mcUsd / Math.min(ageMin, 1440)).toFixed(1)) : 0;
  const secondsSinceLastTrade = Math.max(0, Math.round((nowMs - lastTradeAt) / 1000));

  const athMultiple = mcUsd > 0 && athUsd > mcUsd ? Number((athUsd / mcUsd).toFixed(2)) : 1;
  const drawdownFromAthPct =
    athUsd > 0 && mcUsd < athUsd
      ? Number((((athUsd - mcUsd) / athUsd) * 100).toFixed(1))
      : 0;

  const rawMayhemState = (
    c.mayhem?.state ||
    c.mayhem_state ||
    ''
  )
    .toLowerCase()
    .trim();
  const isMayhemMode = Boolean(
    rawMayhemState || c.mayhem || toNum(c.total_supply) > 1.5e15
  );
  const mayhemState: PumpFunCurveToken['mayhemState'] =
    rawMayhemState === 'active' ||
    rawMayhemState === 'enabled' ||
    rawMayhemState === 'paused' ||
    rawMayhemState === 'completed'
      ? rawMayhemState
      : isMayhemMode
        ? complete
          ? 'completed'
          : 'active'
        : undefined;
  const rawMayhemMode = (c.mayhem?.mode || '').toLowerCase().trim();
  const mayhemMode: PumpFunCurveToken['mayhemMode'] =
    rawMayhemMode === 'auto' || rawMayhemMode === 'manual'
      ? rawMayhemMode
      : undefined;
  const mayhemPauseReason =
    typeof c.mayhem?.pause_reason === 'string' && c.mayhem.pause_reason.trim()
      ? sanitizePromptText(c.mayhem.pause_reason.replace(/_/g, ' '), 40)
      : undefined;

  return {
    mint,
    symbol: sanitizePromptText(c.symbol || mint.slice(0, 5), 20) || mint.slice(0, 5),
    name: sanitizePromptText(c.name || 'Pump.fun Token', 56) || 'Pump.fun Token',
    description: sanitizePromptText(c.description || '', 140),
    imageUrl: isSafeHttp(c.image_uri) ? c.image_uri : undefined,
    creator: typeof c.creator === 'string' && SOLANA_ADDR_RE.test(c.creator) ? c.creator : '',
    marketCapUsd: mcUsd,
    marketCapSol: mcSol,
    athMarketCapUsd: athUsd,
    bondingProgressPct: Number(bondingProgressPct.toFixed(1)),
    complete,
    createdAt,
    lastTradeAt,
    velocityUsdPerMin,
    twitterUrl: isSafeHttp(c.twitter) ? c.twitter : undefined,
    websiteUrl: isSafeHttp(c.website) ? c.website : undefined,
    drawdownFromAthPct,
    athMultiple,
    secondsSinceLastTrade,
    isMayhemMode,
    mayhemState,
    mayhemMode,
    mayhemPauseReason,
  };
}

function dedupeMappedPumpCoins(
  rawList: PumpFunCoinRaw[],
  nowMs: number
): PumpFunCurveToken[] {
  const out: PumpFunCurveToken[] = [];
  const seen = new Set<string>();
  for (const row of rawList) {
    if (row.nsfw) continue;
    const item = mapPumpFunCoin(row, nowMs);
    if (!item || seen.has(item.mint)) continue;
    seen.add(item.mint);
    out.push(item);
  }
  return out;
}

interface DexSwingEnrich {
  pairAddress?: string;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  volume1hUsd: number;
  txns5m: number;
  priceChange5m: number;
  priceChange1h: number;
  imageUrl?: string;
  twitterUrl?: string;
  websiteUrl?: string;
  symbol?: string;
  name?: string;
  pairCreatedAt?: number;
}

async function fetchDexSwingEnrichBatch(
  mints: string[]
): Promise<Map<string, DexSwingEnrich>> {
  const out = new Map<string, DexSwingEnrich>();
  const unique = Array.from(new Set(mints.filter((m) => SOLANA_ADDR_RE.test(m)))).slice(0, 28);
  if (unique.length === 0) return out;

  try {
    const res = await fetch(
      `${DEXSCREENER_BASE}/latest/dex/tokens/${unique.map(encodeURIComponent).join(',')}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!res.ok) return out;
    const data = (await res.json()) as {
      pairs?: Array<
        DexPairFullLite & {
          pairAddress?: string;
          volume?: { m5?: number; h1?: number; h24?: number };
          priceChange?: { m5?: number; h1?: number; h24?: number };
        }
      >;
    };
    for (const p of data.pairs ?? []) {
      if ((p.chainId ?? '').toLowerCase() !== 'solana') continue;
      const addr = p.baseToken?.address;
      if (!addr) continue;
      const liq = toNum(p.liquidity?.usd);
      const prev = out.get(addr);
      if (prev && liq <= prev.liquidityUsd) continue;

      const mc = toNum(p.marketCap) || toNum(p.fdv);
      const twitter = p.info?.socials?.find((s) => (s.type ?? '').toLowerCase() === 'twitter')?.url;
      const website = p.info?.websites?.[0]?.url;
      out.set(addr, {
        pairAddress: p.pairAddress,
        priceUsd: toNum(p.priceUsd),
        marketCapUsd: mc,
        liquidityUsd: liq,
        volume1hUsd: toNum(p.volume?.h1),
        txns5m: toNum(p.txns?.m5?.buys) + toNum(p.txns?.m5?.sells),
        priceChange5m: toNum(p.priceChange?.m5),
        priceChange1h: toNum(p.priceChange?.h1),
        imageUrl: isSafeHttp(p.info?.imageUrl) ? p.info?.imageUrl : undefined,
        twitterUrl: isSafeHttp(twitter) ? twitter : undefined,
        websiteUrl: isSafeHttp(website) ? website : undefined,
        symbol: p.baseToken?.symbol,
        name: p.baseToken?.name,
        pairCreatedAt: p.pairCreatedAt,
      });
    }
  } catch {
    // Graceful partial enrichment
  }
  return out;
}

async function fetchVolatileSolanaDexSwingers(nowMs: number): Promise<PumpFunCurveToken[]> {
  const candidates = new Map<string, DexSwingEnrich & { mint: string }>();

  // 1. DexScreener search for active pump / pumpswap volatile pairs + GeckoTerminal trending/new pools
  const [searchRes, geckoTrendRes, geckoNewRes] = await Promise.all([
    fetch(`${DEXSCREENER_BASE}/latest/dex/search?q=pump`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
      signal: AbortSignal.timeout(7_500),
    }).catch(() => null),
    fetch(`${GECKOTERMINAL_BASE}/networks/solana/trending_pools?page=1`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
      signal: AbortSignal.timeout(7_500),
    }).catch(() => null),
    fetch(`${GECKOTERMINAL_BASE}/networks/solana/new_pools?page=1`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
      signal: AbortSignal.timeout(7_500),
    }).catch(() => null),
  ]);

  if (searchRes?.ok) {
    try {
      const dj = (await searchRes.json()) as {
        pairs?: Array<
          DexPairFullLite & {
            pairAddress?: string;
            volume?: { h1?: number; h24?: number };
            priceChange?: { m5?: number; h1?: number; h24?: number };
          }
        >;
      };
      for (const p of dj.pairs ?? []) {
        if ((p.chainId ?? '').toLowerCase() !== 'solana') continue;
        const mint = p.baseToken?.address;
        if (!mint || !SOLANA_ADDR_RE.test(mint)) continue;
        const created = p.pairCreatedAt ?? 0;
        if (created > 0 && nowMs - created > 10 * 86_400_000) continue;
        const mc = toNum(p.marketCap) || toNum(p.fdv);
        if (mc < 1_000 || mc > 5_000_000) continue;
        const m5 = Math.abs(toNum(p.priceChange?.m5));
        const h1 = Math.abs(toNum(p.priceChange?.h1));
        const vol1h = toNum(p.volume?.h1);
        const liq = toNum(p.liquidity?.usd);
        const churn = liq > 0 ? vol1h / liq : 0;
        if (m5 < 12 && h1 < 35 && churn < 2) continue;

        const twitter = p.info?.socials?.find((s) => (s.type ?? '').toLowerCase() === 'twitter')?.url;
        const website = p.info?.websites?.[0]?.url;
        candidates.set(mint, {
          mint,
          pairAddress: p.pairAddress,
          priceUsd: toNum(p.priceUsd),
          marketCapUsd: mc,
          liquidityUsd: liq,
          volume1hUsd: vol1h,
          txns5m: toNum(p.txns?.m5?.buys) + toNum(p.txns?.m5?.sells),
          priceChange5m: toNum(p.priceChange?.m5),
          priceChange1h: toNum(p.priceChange?.h1),
          imageUrl: isSafeHttp(p.info?.imageUrl) ? p.info?.imageUrl : undefined,
          twitterUrl: isSafeHttp(twitter) ? twitter : undefined,
          websiteUrl: isSafeHttp(website) ? website : undefined,
          symbol: p.baseToken?.symbol,
          name: p.baseToken?.name,
          pairCreatedAt: created || nowMs,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  const geckoMints: string[] = [];
  for (const res of [geckoTrendRes, geckoNewRes]) {
    if (!res?.ok) continue;
    try {
      const gj = (await res.json()) as { data?: GeckoPoolLite[] };
      for (const pool of gj.data ?? []) {
        const baseId = pool.relationships?.base_token?.data?.id ?? '';
        const mint = baseId.startsWith('solana_') ? baseId.slice('solana_'.length) : baseId;
        if (!SOLANA_ADDR_RE.test(mint) || candidates.has(mint)) continue;
        const createdMs = pool.attributes?.pool_created_at
          ? Date.parse(pool.attributes.pool_created_at)
          : nowMs;
        if (Number.isFinite(createdMs) && nowMs - createdMs > 10 * 86_400_000) continue;
        const m5 = Math.abs(toNum(pool.attributes?.price_change_percentage?.h1));
        const h24 = Math.abs(toNum(pool.attributes?.price_change_percentage?.h24));
        const vol1h = toNum(pool.attributes?.volume_usd?.h1);
        const liq = toNum(pool.attributes?.reserve_in_usd);
        if (m5 >= 20 || h24 >= 80 || (liq > 0 && vol1h / liq >= 2.5)) {
          geckoMints.push(mint);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  if (geckoMints.length > 0) {
    const enriched = await fetchDexSwingEnrichBatch(geckoMints);
    for (const [mint, info] of enriched.entries()) {
      if (!candidates.has(mint) && info.marketCapUsd >= 1_000 && info.marketCapUsd <= 5_000_000) {
        candidates.set(mint, { ...info, mint });
      }
    }
  }

  const out: PumpFunCurveToken[] = [];
  for (const c of candidates.values()) {
    const createdAt = c.pairCreatedAt && c.pairCreatedAt > 0 ? c.pairCreatedAt : nowMs;
    const h1 = c.priceChange1h;
    const estPeak = h1 < -20 ? c.marketCapUsd / Math.max(0.05, 1 + h1 / 100) : c.marketCapUsd * (1 + Math.max(0, h1) / 100);
    const athMc = Math.max(c.marketCapUsd, estPeak);
    out.push({
      mint: c.mint,
      symbol: sanitizePromptText(c.symbol || c.mint.slice(0, 5), 20) || c.mint.slice(0, 5),
      name: sanitizePromptText(c.name || 'Solana Token', 56) || 'Solana Token',
      description: '',
      imageUrl: c.imageUrl,
      creator: '',
      pairAddress: c.pairAddress,
      marketCapUsd: c.marketCapUsd,
      marketCapSol: Number((c.marketCapUsd / 180).toFixed(1)),
      athMarketCapUsd: athMc,
      bondingProgressPct: c.marketCapUsd >= 69_000 ? 100 : Number(Math.min(99.2, (c.marketCapUsd / 69_000) * 100).toFixed(1)),
      complete: c.marketCapUsd >= 69_000,
      createdAt,
      lastTradeAt: nowMs - 10_000,
      velocityUsdPerMin: Number((c.volume1hUsd / 60).toFixed(1)),
      twitterUrl: c.twitterUrl,
      websiteUrl: c.websiteUrl,
      drawdownFromAthPct: athMc > c.marketCapUsd ? Number((((athMc - c.marketCapUsd) / athMc) * 100).toFixed(1)) : 0,
      athMultiple: c.marketCapUsd > 0 && athMc > c.marketCapUsd ? Number((athMc / c.marketCapUsd).toFixed(2)) : 1,
      secondsSinceLastTrade: 10,
      volume1hUsd: c.volume1hUsd,
      txns5m: c.txns5m,
      priceChange5m: c.priceChange5m,
      priceChange1h: c.priceChange1h,
    });
  }
  return out;
}

const candleSwingCache = new Map<
  string,
  {
    ts: number;
    data: {
      maxCandleSwingX: number;
      candleLowMcUsd: number;
      candleHighMcUsd: number;
      reversalWaves: number;
      sparklinePoints: number[];
    };
  }
>();

async function analyzeCandleSwings(
  token: PumpFunCurveToken,
  priceUsd: number
): Promise<{
  maxCandleSwingX: number;
  candleLowMcUsd: number;
  candleHighMcUsd: number;
  reversalWaves: number;
  sparklinePoints: number[];
} | null> {
  if (!token.pairAddress || priceUsd <= 0 || token.marketCapUsd <= 0) return null;

  const cached = candleSwingCache.get(token.pairAddress);
  if (cached && Date.now() - cached.ts < 120_000) {
    return cached.data;
  }

  const ageHours = (Date.now() - token.createdAt) / 3_600_000;
  const tf: '1m' | '5m' = ageHours <= 3 ? '1m' : '5m';
  const { candles } = await fetchOhlcvCandles('solana', token.pairAddress, tf);
  if (candles.length < 3) return cached ? cached.data : null;

  const recent = candles.slice(-36);
  const mcPerDollar = token.marketCapUsd / priceUsd;

  let maxCandleSwingX = 1;
  let minLow = Infinity;
  let maxHigh = 0;

  // Build alternating high/low zig-zag points so violent wicks show vividly on mini-chart
  const rawPoints: number[] = [];
  for (const c of recent) {
    if (c.low > 0 && c.high > 0) {
      maxCandleSwingX = Math.max(maxCandleSwingX, c.high / c.low);
      minLow = Math.min(minLow, c.low);
      maxHigh = Math.max(maxHigh, c.high);
      if (c.close >= c.open) {
        rawPoints.push(c.low, c.high);
      } else {
        rawPoints.push(c.high, c.low);
      }
    }
  }

  if (!Number.isFinite(minLow) || maxHigh <= 0) return cached ? cached.data : null;

  // Count distinct dip-and-rip reversal waves (>= 1.35x swing per leg)
  let reversalWaves = 0;
  let dir = 0;
  let pivot = rawPoints[0] || priceUsd;
  for (const p of rawPoints) {
    if (p <= 0) continue;
    if (dir <= 0 && p >= pivot * 1.35) {
      reversalWaves += 1;
      dir = 1;
      pivot = p;
    } else if (dir >= 0 && p <= pivot / 1.35) {
      reversalWaves += 1;
      dir = -1;
      pivot = p;
    } else if (dir === 1 && p > pivot) {
      pivot = p;
    } else if (dir === -1 && p < pivot) {
      pivot = p;
    }
  }

  // Downsample to max 28 sparkline points while preserving local spikes/dips
  const step = Math.max(1, Math.floor(rawPoints.length / 28));
  const sparklinePoints: number[] = [];
  for (let i = 0; i < rawPoints.length; i += step) {
    sparklinePoints.push(rawPoints[i]);
  }
  if (rawPoints.length > 0 && sparklinePoints[sparklinePoints.length - 1] !== rawPoints[rawPoints.length - 1]) {
    sparklinePoints.push(rawPoints[rawPoints.length - 1]);
  }

  const result = {
    maxCandleSwingX: Number(maxCandleSwingX.toFixed(2)),
    candleLowMcUsd: Math.round(minLow * mcPerDollar),
    candleHighMcUsd: Math.round(maxHigh * mcPerDollar),
    reversalWaves,
    sparklinePoints,
  };
  candleSwingCache.set(token.pairAddress, { ts: Date.now(), data: result });
  return result;
}

export async function fetchPumpFunCurveTokens(
  mode: 'graduating' | 'graduated' | 'mayhem' | 'degen' = 'graduating'
): Promise<{
  tokens: PumpFunCurveToken[];
  mode: 'graduating' | 'graduated' | 'mayhem' | 'degen';
  fetchedAt: number;
}> {
  const cacheKey = `pumpfun_curve:${mode}`;
  const cached = liveMarketCache.get(cacheKey) as PumpFunCurveToken[] | undefined;
  if (cached && cached.length > 0) {
    return { tokens: cached, mode, fetchedAt: Date.now() };
  }

  const nowMs = Date.now();
  const MAX_GRADUATING_AGE_MS = 72 * 3_600_000; // Strictly <= 72h old (no 527-day-old legacy bugs)
  const MAX_GRADUATED_AGE_MS = 48 * 3_600_000; // Strictly <= 48h old freshly graduated
  const MAX_MAYHEM_AGE_MS = 72 * 3_600_000; // Strictly <= 72h old active & graduated Mayhem Mode coins
  const MAX_DEGEN_AGE_MS = 10 * 86_400_000; // Strictly <= 10 days old active rug-bounce & sawtooth waves

  let combined: PumpFunCurveToken[] = [];
  const seenMints = new Set<string>();
  const addTokens = (list: PumpFunCurveToken[]) => {
    for (const t of list) {
      if (!seenMints.has(t.mint)) {
        seenMints.add(t.mint);
        combined.push(t);
      }
    }
  };

  if (mode === 'graduating') {
    const liveRaw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins/currently-live?offset=0&limit=50&includeNsfw=false`
    );
    if (liveRaw) addTokens(dedupeMappedPumpCoins(liveRaw, nowMs));

    const activeCurveRaw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=last_trade_timestamp&order=DESC&includeNsfw=false&complete=false`
    );
    if (activeCurveRaw) addTokens(dedupeMappedPumpCoins(activeCurveRaw, nowMs));

    const activeCurvePage2Raw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins?offset=50&limit=50&sort=last_trade_timestamp&order=DESC&includeNsfw=false&complete=false`
    );
    if (activeCurvePage2Raw) addTokens(dedupeMappedPumpCoins(activeCurvePage2Raw, nowMs));

    if (combined.filter((t) => !t.complete && !t.isMayhemMode).length < 12) {
      const dexFallback = await fetchFreshPumpTokensFromDexFallback(false, nowMs);
      addTokens(dexFallback);
    }

    const recentOnCurve = combined.filter(
      (t) =>
        !t.complete &&
        !t.isMayhemMode &&
        nowMs - t.createdAt <= MAX_GRADUATING_AGE_MS &&
        t.marketCapUsd >= 3_000 &&
        t.marketCapUsd <= 95_000
    );

    combined = recentOnCurve
      .sort(
        (a, b) =>
          b.bondingProgressPct - a.bondingProgressPct ||
          b.lastTradeAt - a.lastTradeAt ||
          b.createdAt - a.createdAt
      )
      .slice(0, 30);
  } else if (mode === 'graduated') {
    const gradRaw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=created_timestamp&order=DESC&includeNsfw=false&complete=true`
    );
    if (gradRaw) addTokens(dedupeMappedPumpCoins(gradRaw, nowMs));

    if (combined.filter((t) => !t.isMayhemMode).length < 8) {
      const dexFallback = await fetchFreshPumpTokensFromDexFallback(true, nowMs);
      addTokens(dexFallback);
    }

    combined = combined
      .filter(
        (t) =>
          t.complete &&
          !t.isMayhemMode &&
          nowMs - t.createdAt <= MAX_GRADUATED_AGE_MS
      )
      .sort((a, b) => b.createdAt - a.createdAt || b.lastTradeAt - a.lastTradeAt)
      .slice(0, 30);
  } else if (mode === 'mayhem') {
    // Dedicated Pump.fun Mayhem Mode feed (autonomous AI trading agent coins: active, paused, and graduated)
    const liveRaw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins/currently-live?offset=0&limit=50&includeNsfw=false`
    );
    if (liveRaw) addTokens(dedupeMappedPumpCoins(liveRaw, nowMs));

    const recentCurveRaw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=created_timestamp&order=DESC&includeNsfw=false&complete=false`
    );
    if (recentCurveRaw) addTokens(dedupeMappedPumpCoins(recentCurveRaw, nowMs));

    const gradMayhemRaw = await fetchPumpFunJsonSafe(
      `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=created_timestamp&order=DESC&includeNsfw=false&complete=true`
    );
    if (gradMayhemRaw) addTokens(dedupeMappedPumpCoins(gradMayhemRaw, nowMs));

    const stateRank = (s: PumpFunCurveToken['mayhemState']): number => {
      if (s === 'active') return 4;
      if (s === 'enabled') return 3;
      if (s === 'paused') return 2;
      return 1;
    };

    combined = combined
      .filter(
        (t) =>
          Boolean(t.isMayhemMode) &&
          nowMs - t.createdAt <= MAX_MAYHEM_AGE_MS &&
          (t.marketCapUsd > 0 || t.athMarketCapUsd > 0)
      )
      .sort(
        (a, b) =>
          stateRank(b.mayhemState) - stateRank(a.mayhemState) ||
          b.marketCapUsd - a.marketCapUsd ||
          b.athMarketCapUsd - a.athMarketCapUsd ||
          b.lastTradeAt - a.lastTradeAt
      )
      .slice(0, 36);
  } else {
    // RUG-BOUNCE & SAWTOOTH WICK RADAR:
    // Captures BOTH graduated million/six-figure-ATH crashers AND active curve/PumpSwap coins
    // exhibiting violent single-candle dips & rips (e.g., $40K -> $500K / $3K -> $1M+ sawtooth waves)
    const [gradCrashRaw, activeLiveRaw, volatileDex] = await Promise.all([
      fetchPumpFunJsonSafe(
        `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=created_timestamp&order=DESC&includeNsfw=false&complete=true`
      ),
      fetchPumpFunJsonSafe(
        `${PUMPFUN_API_BASE}/coins/currently-live?offset=0&limit=50&includeNsfw=false`
      ),
      fetchVolatileSolanaDexSwingers(nowMs),
    ]);

    if (gradCrashRaw) addTokens(dedupeMappedPumpCoins(gradCrashRaw, nowMs));
    if (activeLiveRaw) addTokens(dedupeMappedPumpCoins(activeLiveRaw, nowMs));
    addTokens(volatileDex);

    // Filter to strictly recent (<= 10 days) volatile / high-ATH-drawdown coins (allow up to $3M MC mid-bounce!)
    const preCandidates = combined.filter((t) => {
      if (nowMs - t.createdAt > MAX_DEGEN_AGE_MS) return false;
      if (t.marketCapUsd < 1_000 || t.marketCapUsd > 3_500_000) return false;
      const athMult = t.athMultiple ?? 1;
      const dd = t.drawdownFromAthPct ?? 0;
      const bigMove =
        Math.abs(t.priceChange5m ?? 0) >= 12 || Math.abs(t.priceChange1h ?? 0) >= 35;
      const bigAthBounce =
        (t.athMarketCapUsd >= 65_000 && athMult >= 2.2) || (dd >= 45 && athMult >= 2);
      const activeFloor = t.marketCapUsd <= 60_000 && (t.secondsSinceLastTrade ?? 9999) <= 1_800;
      return bigAthBounce || bigMove || activeFloor;
    });

    // Prioritize high-ATH / high-volume / active-pair candidates BEFORE batch-enriching so DEX sawtooth coins are never truncated
    const prioritizedPre = [...preCandidates].sort(
      (a, b) =>
        (b.pairAddress ? 1 : 0) - (a.pairAddress ? 1 : 0) ||
        (b.volume1hUsd ?? 0) - (a.volume1hUsd ?? 0) ||
        b.athMarketCapUsd - a.athMarketCapUsd ||
        (b.athMultiple ?? 1) - (a.athMultiple ?? 1)
    );

    // Batch-enrich top 28 prioritized candidates with DexScreener live pairAddress, priceUsd, 5m/1h swings, and volume
    const enrichMap = await fetchDexSwingEnrichBatch(
      prioritizedPre.slice(0, 28).map((t) => t.mint)
    );

    const enrichedList = prioritizedPre.map((t) => {
      const dex = enrichMap.get(t.mint);
      if (!dex) return { token: t, priceUsd: 0 };
      const liveMc = dex.marketCapUsd > 0 ? dex.marketCapUsd : t.marketCapUsd;
      const athMc = Math.max(t.athMarketCapUsd, liveMc);
      const athMult = liveMc > 0 && athMc > liveMc ? Number((athMc / liveMc).toFixed(2)) : 1;
      const dd =
        athMc > liveMc ? Number((((athMc - liveMc) / athMc) * 100).toFixed(1)) : 0;
      return {
        priceUsd: dex.priceUsd,
        token: {
          ...t,
          pairAddress: t.pairAddress || dex.pairAddress,
          marketCapUsd: liveMc,
          athMarketCapUsd: athMc,
          athMultiple: athMult,
          drawdownFromAthPct: dd,
          volume1hUsd: dex.volume1hUsd || t.volume1hUsd,
          txns5m: dex.txns5m || t.txns5m,
          priceChange5m: dex.priceChange5m || t.priceChange5m,
          priceChange1h: dex.priceChange1h || t.priceChange1h,
          imageUrl: t.imageUrl || dex.imageUrl,
          twitterUrl: t.twitterUrl || dex.twitterUrl,
          websiteUrl: t.websiteUrl || dex.websiteUrl,
        },
      };
    });

    // Prioritize top 8 pairs with active DEX pools for real 1m/5m OHLCV single-candle swing & wave detection (paced to avoid 429)
    const sortedForOhlcv = [...enrichedList].sort(
      (a, b) =>
        (b.token.athMarketCapUsd >= 100_000 ? 1 : 0) - (a.token.athMarketCapUsd >= 100_000 ? 1 : 0) ||
        (b.token.volume1hUsd ?? 0) - (a.token.volume1hUsd ?? 0) ||
        (b.token.athMultiple ?? 1) - (a.token.athMultiple ?? 1)
    );

    const ohlcvTargets = sortedForOhlcv
      .filter((x) => Boolean(x.token.pairAddress) && x.priceUsd > 0)
      .slice(0, 8);

    const swingByMint = new Map<
      string,
      {
        maxCandleSwingX: number;
        candleLowMcUsd: number;
        candleHighMcUsd: number;
        reversalWaves: number;
        sparklinePoints: number[];
      }
    >();
    for (let i = 0; i < ohlcvTargets.length; i += 2) {
      const batch = ohlcvTargets.slice(i, i + 2);
      const batchRes = await Promise.all(
        batch.map(async (x) => ({
          mint: x.token.mint,
          swing: await analyzeCandleSwings(x.token, x.priceUsd),
        }))
      );
      for (const r of batchRes) {
        if (r.swing) swingByMint.set(r.mint, r.swing);
      }
      if (i + 2 < ohlcvTargets.length) {
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
    }

    combined = enrichedList
      .map(({ token: t }) => {
        const swing = swingByMint.get(t.mint);
        const maxCandleSwingX = swing?.maxCandleSwingX ?? 1;
        const reversalWaves = swing?.reversalWaves ?? 0;
        const candleHighMcUsd = Math.max(
          t.athMarketCapUsd,
          swing?.candleHighMcUsd ?? 0
        );
        const candleLowMcUsd =
          swing && swing.candleLowMcUsd > 0
            ? Math.min(t.marketCapUsd, swing.candleLowMcUsd)
            : undefined;

        const peakMc = Math.max(t.athMarketCapUsd, candleHighMcUsd);
        const athMult =
          t.marketCapUsd > 0 && peakMc > t.marketCapUsd
            ? Number((peakMc / t.marketCapUsd).toFixed(2))
            : t.athMultiple ?? 1;
        const dd =
          peakMc > t.marketCapUsd
            ? Number((((peakMc - t.marketCapUsd) / peakMc) * 100).toFixed(1))
            : t.drawdownFromAthPct ?? 0;

        let playType: DegenPlayType = 'Micro Volatility Wave';
        if (maxCandleSwingX >= 2.0 || reversalWaves >= 3) {
          playType = 'Sawtooth Whale Wick';
        } else if (peakMc >= 200_000 && dd >= 65) {
          playType = 'Million-ATH Rug Bounce';
        } else if (athMult >= 5 && dd >= 75 && t.marketCapUsd <= 45_000) {
          playType = 'CTO / Floor Revival';
        } else if (athMult >= 2.2 && dd >= 45) {
          playType = 'Rug-Bounce Scalp';
        }

        // Score heavily rewards real 1-candle wick rips + multi-wave reversals + massive ATH-to-floor asymmetry + live volume
        const wickScore = Math.min(34, Math.max(0, (maxCandleSwingX - 1) * 11));
        const waveScore = Math.min(20, reversalWaves * 4.5);
        const athScore = Math.min(
          26,
          Math.log2(Math.max(1, athMult)) * 5.5 + (peakMc >= 500_000 ? 10 : peakMc >= 150_000 ? 6 : 0)
        );
        const flowScore =
          (t.volume1hUsd ?? 0) >= 100_000 || (t.txns5m ?? 0) >= 30
            ? 19
            : (t.volume1hUsd ?? 0) >= 20_000 || (t.txns5m ?? 0) >= 10
              ? 13
              : (t.secondsSinceLastTrade ?? 9999) <= 60
                ? 10
                : 4;

        const degenScore = Math.min(
          99,
          Math.max(18, Math.round(wickScore + waveScore + athScore + flowScore))
        );

        return {
          ...t,
          athMarketCapUsd: peakMc,
          athMultiple: athMult,
          drawdownFromAthPct: dd,
          maxCandleSwingX: swing ? maxCandleSwingX : undefined,
          candleLowMcUsd,
          candleHighMcUsd: swing ? swing.candleHighMcUsd : undefined,
          reversalWaves: swing ? reversalWaves : undefined,
          sparklinePoints: swing?.sparklinePoints,
          degenPlayType: playType,
          degenScore,
        };
      })
      .sort(
        (a, b) =>
          (b.degenScore ?? 0) - (a.degenScore ?? 0) ||
          (b.maxCandleSwingX ?? 1) - (a.maxCandleSwingX ?? 1) ||
          b.athMarketCapUsd - a.athMarketCapUsd
      )
      .slice(0, 30);
  }

  // If upstream transiently rate-limited and returned 0 items, gracefully serve last good snapshot
  if (combined.length === 0) {
    const stale = lastGoodPumpFunCache.get(cacheKey);
    if (stale && stale.tokens.length > 0) {
      return { tokens: stale.tokens, mode, fetchedAt: stale.fetchedAt };
    }
  } else {
    lastGoodPumpFunCache.set(cacheKey, { tokens: combined, fetchedAt: nowMs });
    liveMarketCache.set(cacheKey, combined, 35_000);
  }

  return { tokens: combined, mode, fetchedAt: nowMs };
}

/**
 * Fetches brand-new Solana launches right after creation starting around $3K MC
 * (Pump.fun newest coins + GeckoTerminal Solana new_pools) for the Genesis $3K Sniper.
 */
export async function fetchFreshGenesisTokens(
  minMcUsd = 3_000,
  maxMcUsd = 28_000
): Promise<PumpFunCurveToken[]> {
  const nowMs = Date.now();
  const MAX_GENESIS_AGE_MS = 25 * 60_000; // <= 25 minutes since creation
  const cacheKey = `genesis_3k:${minMcUsd}:${maxMcUsd}`;
  const cached = liveMarketCache.get(cacheKey) as PumpFunCurveToken[] | undefined;
  if (cached && cached.length > 0) return cached;

  const combined: PumpFunCurveToken[] = [];
  const seen = new Set<string>();
  const addUnique = (list: PumpFunCurveToken[]) => {
    for (const t of list) {
      if (!seen.has(t.mint)) {
        seen.add(t.mint);
        combined.push(t);
      }
    }
  };

  // 1. Pump.fun newest coins & actively trading brand-new launches
  const newestRaw = await fetchPumpFunJsonSafe(
    `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=created_timestamp&order=DESC&includeNsfw=false&complete=false`
  );
  if (newestRaw) addUnique(dedupeMappedPumpCoins(newestRaw, nowMs));

  const activeNewRaw = await fetchPumpFunJsonSafe(
    `${PUMPFUN_API_BASE}/coins?offset=0&limit=50&sort=last_trade_timestamp&order=DESC&includeNsfw=false&complete=false`
  );
  if (activeNewRaw) addUnique(dedupeMappedPumpCoins(activeNewRaw, nowMs));

  // 2. GeckoTerminal Solana brand-new pools (catches fresh Raydium / PumpSwap / LaunchLab micro-caps)
  try {
    const res = await fetch(`${GECKOTERMINAL_BASE}/networks/solana/new_pools?page=1`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
      signal: AbortSignal.timeout(7_500),
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: GeckoPoolLite[] };
      for (const pool of Array.isArray(json.data) ? json.data : []) {
        const baseId = pool.relationships?.base_token?.data?.id ?? '';
        const mint = baseId.startsWith('solana_') ? baseId.slice('solana_'.length) : baseId;
        if (!SOLANA_ADDR_RE.test(mint) || seen.has(mint)) continue;
        const createdMs = pool.attributes?.pool_created_at
          ? Date.parse(pool.attributes.pool_created_at)
          : NaN;
        if (!Number.isFinite(createdMs) || nowMs - createdMs > MAX_GENESIS_AGE_MS) continue;
        const mcUsd = toNum(pool.attributes?.market_cap_usd) || toNum(pool.attributes?.fdv_usd);
        if (mcUsd < minMcUsd || mcUsd > maxMcUsd) continue;
        const rawName = (pool.attributes?.name ?? 'TOKEN / SOL').split('/')[0]?.trim() || 'TOKEN';
        seen.add(mint);
        combined.push({
          mint,
          symbol: sanitizePromptText(rawName, 20) || mint.slice(0, 5),
          name: sanitizePromptText(rawName, 56) || 'Fresh Launch',
          description: '',
          creator: '',
          marketCapUsd: mcUsd,
          marketCapSol: Number((mcUsd / 180).toFixed(1)),
          athMarketCapUsd: mcUsd,
          bondingProgressPct: Math.min(99, Number(((mcUsd / 69_000) * 100).toFixed(1))),
          complete: (pool.relationships?.dex?.data?.id ?? '').toLowerCase() !== 'pump-fun',
          createdAt: createdMs,
          lastTradeAt: nowMs - 15_000,
          velocityUsdPerMin: Number((mcUsd / Math.max(1, (nowMs - createdMs) / 60_000)).toFixed(1)),
          secondsSinceLastTrade: 15,
        });
      }
    }
  } catch {
    // Non-fatal
  }

  const fresh = combined
    .filter((t) => {
      const ageMs = nowMs - t.createdAt;
      const recentlyTraded = (t.secondsSinceLastTrade ?? 999) <= 150;
      return (
        ageMs >= 0 &&
        ageMs <= MAX_GENESIS_AGE_MS &&
        t.marketCapUsd >= Math.max(2_500, minMcUsd) &&
        t.marketCapUsd <= maxMcUsd &&
        recentlyTraded
      );
    })
    .sort((a, b) => b.velocityUsdPerMin - a.velocityUsdPerMin || b.lastTradeAt - a.lastTradeAt)
    .slice(0, 24);

  if (fresh.length > 0) {
    liveMarketCache.set(cacheKey, fresh, 20_000);
  }
  return fresh;
}

/**
 * Fetches live bonding-curve market cap & derived price for a single Pump.fun mint
 * when DexScreener has not yet indexed a brand-new pre-DEX coin.
 */
export async function fetchSinglePumpFunCoinPrice(
  mint: string
): Promise<{ priceUsd: number; marketCapUsd: number; liquidityUsd: number } | null> {
  if (!SOLANA_ADDR_RE.test(mint)) return null;
  try {
    const res = await fetch(`${PUMPFUN_API_BASE}/coins/${encodeURIComponent(mint)}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; AlphaScope-Terminal/1.0)',
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    const c = (await res.json()) as PumpFunCoinRaw;
    const mcUsd = toNum(c?.usd_market_cap) || toNum(c?.market_cap_usd);
    if (mcUsd <= 0) return null;
    return {
      priceUsd: mcUsd / 1_000_000_000,
      marketCapUsd: mcUsd,
      liquidityUsd: Math.max(2_000, mcUsd * 0.42),
    };
  } catch {
    return null;
  }
}

// =========================================================================
// 4. CLICKABLE WALLET X-RAY PROFILER
// =========================================================================

interface HeliusEnhancedTxLite {
  signature?: string;
  timestamp?: number;
  type?: string;
  feePayer?: string;
  nativeTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    amount?: number;
  }>;
  tokenTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    mint?: string;
    tokenAmount?: number;
  }>;
}

interface DexPairLite {
  chainId?: string;
  baseToken?: { address?: string; symbol?: string; name?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  priceChange?: { h1?: number };
}

async function fetchDexMetaBatch(mints: string[]): Promise<Map<string, DexPairLite>> {
  const out = new Map<string, DexPairLite>();
  const unique = Array.from(new Set(mints.filter((m) => SOLANA_ADDR_RE.test(m)))).slice(0, 28);
  if (unique.length === 0) return out;

  try {
    const res = await fetch(
      `${DEXSCREENER_BASE}/latest/dex/tokens/${unique.map(encodeURIComponent).join(',')}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!res.ok) return out;
    const data = (await res.json()) as { pairs?: DexPairLite[] };
    for (const p of data.pairs ?? []) {
      if ((p.chainId ?? '').toLowerCase() !== 'solana') continue;
      const addr = p.baseToken?.address;
      if (!addr) continue;
      const prev = out.get(addr);
      if (!prev || toNum(p.liquidity?.usd) > toNum(prev.liquidity?.usd)) {
        out.set(addr, p);
      }
    }
  } catch {
    // Graceful partial metadata
  }
  return out;
}

export async function fetchWalletXRay(
  address: string,
  chain: SupportedChain,
  rawHeliusKey?: string
): Promise<WalletXRayReport> {
  const addr = address.trim();
  const heliusKey = extractHeliusApiKey(rawHeliusKey);
  const cacheKey = `wallet_xray:${chain}:${addr.toLowerCase()}:${heliusKey ? 'h' : 'p'}`;
  const cached = liveMarketCache.get(cacheKey) as WalletXRayReport | undefined;
  if (cached) return cached;

  if (chain !== 'solana' || !SOLANA_ADDR_RE.test(addr)) {
    return {
      address: addr,
      chain,
      solBalance: null,
      solUsdValue: null,
      fundingParent: null,
      recentSwapsCount: 0,
      uniqueTokensTraded: 0,
      netSolFlow: 0,
      creatorReputation: null,
      currentHoldings: [],
      recentSwaps: [],
      source: 'none',
      warning: 'Deep Wallet X-Ray is currently optimized for Solana wallets (use Explorer link for EVM).',
      fetchedAt: Date.now(),
    };
  }

  // Always check Pump.fun creator launch history (zero-key)
  const creatorRepPromise = fetchCreatorReputation(addr);

  const rpcUrl = heliusKey
    ? `${HELIUS_RPC_BASE}?api-key=${encodeURIComponent(heliusKey)}`
    : PUBLIC_SOLANA_RPC;

  let solBalance: number | null = null;
  let fundingParent: string | null = null;
  const holdingsRaw: Array<{ mint: string; uiAmount: number }> = [];
  const swapsRaw: Array<{
    mint: string;
    side: 'buy' | 'sell';
    amountSol: number;
    timestampMs: number;
    txHash?: string;
  }> = [];

  try {
    const balRes = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getBalance',
        params: [addr],
      }),
      signal: AbortSignal.timeout(7_000),
    });
    if (balRes.ok) {
      const balJson = (await balRes.json()) as { result?: { value?: number } };
      if (typeof balJson.result?.value === 'number') {
        solBalance = Number((balJson.result.value / 1e9).toFixed(3));
      }
    }
  } catch {
    // Non-fatal
  }

  if (heliusKey) {
    // Fetch current SPL token accounts + Enhanced Swaps in parallel
    const [tokRes, swapRes] = await Promise.all([
      fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'getTokenAccountsByOwner',
          params: [
            addr,
            { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
            { encoding: 'jsonParsed' },
          ],
        }),
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null),
      fetch(
        `${HELIUS_ENHANCED_BASE}/addresses/${encodeURIComponent(addr)}/transactions?api-key=${encodeURIComponent(heliusKey)}&limit=28`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(9_000),
        }
      ).catch(() => null),
    ]);

    if (tokRes?.ok) {
      try {
        const tokJson = (await tokRes.json()) as {
          result?: {
            value?: Array<{
              account?: {
                data?: {
                  parsed?: {
                    info?: {
                      mint?: string;
                      tokenAmount?: { uiAmount?: number };
                    };
                  };
                };
              };
            }>;
          };
        };
        for (const acc of tokJson.result?.value ?? []) {
          const mint = acc.account?.data?.parsed?.info?.mint;
          const uiAmount = toNum(acc.account?.data?.parsed?.info?.tokenAmount?.uiAmount);
          if (mint && uiAmount > 0 && !IGNORED_SOL_MINTS.has(mint)) {
            holdingsRaw.push({ mint, uiAmount });
          }
        }
      } catch {
        // Ignore parse error
      }
    }

    if (swapRes?.ok) {
      try {
        const txs = (await swapRes.json()) as HeliusEnhancedTxLite[];
        if (Array.isArray(txs)) {
          for (const tx of txs) {
            const tsMs = toNum(tx.timestamp) * 1000;
            if (!tsMs) continue;

            // Detect funding parent from largest inbound SOL transfer
            if (!fundingParent && tx.type === 'TRANSFER') {
              for (const nt of tx.nativeTransfers ?? []) {
                if (
                  nt.toUserAccount === addr &&
                  nt.fromUserAccount &&
                  nt.fromUserAccount !== addr &&
                  toNum(nt.amount) >= 0.1 * 1e9
                ) {
                  fundingParent = nt.fromUserAccount;
                  break;
                }
              }
            }

            if (tx.type !== 'SWAP') continue;
            let solOut = 0;
            let solIn = 0;
            for (const nt of tx.nativeTransfers ?? []) {
              if (nt.fromUserAccount === addr) solOut += toNum(nt.amount) / 1e9;
              if (nt.toUserAccount === addr) solIn += toNum(nt.amount) / 1e9;
            }
            for (const tt of tx.tokenTransfers ?? []) {
              const mint = tt.mint;
              if (!mint || IGNORED_SOL_MINTS.has(mint)) continue;
              if (tt.toUserAccount === addr && toNum(tt.tokenAmount) > 0) {
                swapsRaw.push({
                  mint,
                  side: 'buy',
                  amountSol: Number(Math.max(0, solOut - solIn).toFixed(3)),
                  timestampMs: tsMs,
                  txHash: tx.signature,
                });
                break;
              }
              if (tt.fromUserAccount === addr && toNum(tt.tokenAmount) > 0) {
                swapsRaw.push({
                  mint,
                  side: 'sell',
                  amountSol: Number(Math.max(0, solIn - solOut).toFixed(3)),
                  timestampMs: tsMs,
                  txHash: tx.signature,
                });
                break;
              }
            }
          }
        }
      } catch {
        // Ignore
      }
    }
  }

  const allMints = [
    ...holdingsRaw.slice(0, 14).map((h) => h.mint),
    ...swapsRaw.slice(0, 18).map((s) => s.mint),
  ];
  const [dexMeta, creatorReputation] = await Promise.all([
    fetchDexMetaBatch(allMints),
    creatorRepPromise,
  ]);

  const currentHoldings = holdingsRaw
    .map((h) => {
      const p = dexMeta.get(h.mint);
      const price = toNum(p?.priceUsd);
      const usdVal = price > 0 ? Number((h.uiAmount * price).toFixed(2)) : null;
      return {
        mint: h.mint,
        symbol: (p?.baseToken?.symbol ?? h.mint.slice(0, 5)).slice(0, 18),
        name: (p?.baseToken?.name ?? 'SPL Token').slice(0, 48),
        uiAmount: h.uiAmount,
        usdValue: usdVal,
      };
    })
    .sort((a, b) => (b.usdValue ?? 0) - (a.usdValue ?? 0))
    .slice(0, 10);

  const recentSwaps = swapsRaw.slice(0, 16).map((s) => {
    const p = dexMeta.get(s.mint);
    return {
      mint: s.mint,
      symbol: (p?.baseToken?.symbol ?? s.mint.slice(0, 5)).slice(0, 18),
      side: s.side,
      amountSol: s.amountSol,
      amountUsd: Number((s.amountSol * 180).toFixed(2)),
      timestampMs: s.timestampMs,
      txHash: s.txHash,
    };
  });

  const uniqueTokensTraded = new Set(recentSwaps.map((s) => s.mint)).size;
  const netSolFlow = Number(
    recentSwaps
      .reduce((acc, s) => acc + (s.side === 'sell' ? s.amountSol : -s.amountSol), 0)
      .toFixed(2)
  );

  const report: WalletXRayReport = {
    address: addr,
    chain: 'solana',
    solBalance,
    solUsdValue: solBalance !== null ? Number((solBalance * 180).toFixed(2)) : null,
    fundingParent,
    recentSwapsCount: recentSwaps.length,
    uniqueTokensTraded,
    netSolFlow,
    creatorReputation,
    currentHoldings,
    recentSwaps,
    source: heliusKey ? 'helius-enhanced' : 'public-rpc',
    warning: heliusKey
      ? undefined
      : 'Showing public SOL balance & Pump.fun creator launch history. Add a free Helius key in Settings to unlock live SPL holdings & swap history.',
    fetchedAt: Date.now(),
  };

  liveMarketCache.set(cacheKey, report, 30_000);
  return report;
}

// =========================================================================
// 5. LIVE KOL FEED ("HOLDING VS. DUMPING")
// =========================================================================

export async function scanLiveKolActivity(
  kols: KolEntry[],
  rawHeliusKey?: string
): Promise<{
  items: KolLiveActivityItem[];
  kolsScanned: number;
  warning?: string;
  fetchedAt: number;
}> {
  const heliusKey = extractHeliusApiKey(rawHeliusKey);
  if (!heliusKey) {
    return {
      items: [],
      kolsScanned: 0,
      warning:
        'Add a free Helius API key in On-Chain Settings to stream live Holding vs. Dumping activity from your synced Pump.fun KOL wallets.',
      fetchedAt: Date.now(),
    };
  }

  const targets: Array<{ kol: KolEntry; wallet: string }> = [];
  const seenW = new Set<string>();
  for (const k of kols) {
    for (const w of k.wallets) {
      if (!SOLANA_ADDR_RE.test(w)) continue;
      const key = w.toLowerCase();
      if (seenW.has(key)) continue;
      seenW.add(key);
      targets.push({ kol: k, wallet: w });
      break; // primary wallet per KOL to stay crisp & within Helius rate limits
    }
    if (targets.length >= 12) break;
  }

  if (targets.length === 0) {
    return {
      items: [],
      kolsScanned: 0,
      warning: 'No Solana KOL wallets found. Open Known KOLs and click Sync Pump.fun Leaderboard.',
      fetchedAt: Date.now(),
    };
  }

  const cacheKey = `kol_live_feed:${targets.map((t) => t.wallet.slice(0, 6)).join(',')}`;
  const cached = liveMarketCache.get(cacheKey) as
    | { items: KolLiveActivityItem[]; kolsScanned: number; warning?: string }
    | undefined;
  if (cached) {
    return { ...cached, fetchedAt: Date.now() };
  }

  interface AggBag {
    kol: KolEntry;
    wallet: string;
    mint: string;
    boughtSol: number;
    soldSol: number;
    boughtTokens: number;
    soldTokens: number;
    lastActionSide: 'buy' | 'sell';
    lastActionAt: number;
    txHash?: string;
  }

  const bagMap = new Map<string, AggBag>();
  let kolsScanned = 0;
  let rateLimited = false;

  for (const { kol, wallet } of targets) {
    try {
      const res = await fetch(
        `${HELIUS_ENHANCED_BASE}/addresses/${encodeURIComponent(wallet)}/transactions?api-key=${encodeURIComponent(heliusKey)}&type=SWAP&limit=18`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(7_500),
        }
      );
      if (res.status === 429) {
        rateLimited = true;
        break;
      }
      if (!res.ok) continue;
      const txs = (await res.json()) as HeliusEnhancedTxLite[];
      if (!Array.isArray(txs)) continue;
      kolsScanned += 1;

      for (const tx of txs) {
        const tsMs = toNum(tx.timestamp) * 1000;
        if (!tsMs) continue;
        let solOut = 0;
        let solIn = 0;
        for (const nt of tx.nativeTransfers ?? []) {
          if (nt.fromUserAccount === wallet) solOut += toNum(nt.amount) / 1e9;
          if (nt.toUserAccount === wallet) solIn += toNum(nt.amount) / 1e9;
        }
        for (const tt of tx.tokenTransfers ?? []) {
          const mint = tt.mint;
          const tokAmt = toNum(tt.tokenAmount);
          if (!mint || IGNORED_SOL_MINTS.has(mint) || tokAmt <= 0) continue;

          const isBuy = tt.toUserAccount === wallet;
          const isSell = tt.fromUserAccount === wallet;
          if (!isBuy && !isSell) continue;

          const bKey = `${wallet}:${mint}`;
          const agg: AggBag = bagMap.get(bKey) ?? {
            kol,
            wallet,
            mint,
            boughtSol: 0,
            soldSol: 0,
            boughtTokens: 0,
            soldTokens: 0,
            lastActionSide: isBuy ? 'buy' : 'sell',
            lastActionAt: tsMs,
            txHash: tx.signature,
          };

          if (isBuy) {
            agg.boughtSol += Math.max(0, solOut - solIn);
            agg.boughtTokens += tokAmt;
          } else {
            agg.soldSol += Math.max(0, solIn - solOut);
            agg.soldTokens += tokAmt;
          }

          if (tsMs >= agg.lastActionAt) {
            agg.lastActionAt = tsMs;
            agg.lastActionSide = isBuy ? 'buy' : 'sell';
            agg.txHash = tx.signature;
          }

          bagMap.set(bKey, agg);
          break;
        }
      }
    } catch {
      // Skip transient error
    }
    await new Promise((r) => setTimeout(r, 110));
  }

  const rankedBags = Array.from(bagMap.values())
    .sort((a, b) => b.lastActionAt - a.lastActionAt)
    .slice(0, 28);

  const dexMeta = await fetchDexMetaBatch(rankedBags.map((b) => b.mint));
  const items: KolLiveActivityItem[] = [];

  for (const bag of rankedBags) {
    const pair = dexMeta.get(bag.mint);
    if (!pair) continue;
    const liq = toNum(pair.liquidity?.usd);
    if (liq < 500) continue;

    let soldPct = 0;
    if (bag.boughtTokens > 0) {
      soldPct = Math.min(100, Math.round((bag.soldTokens / bag.boughtTokens) * 100));
    } else if (bag.soldTokens > 0) {
      soldPct = 100;
    }

    let status: KolBagStatus = 'Holding';
    if (soldPct >= 90) status = 'Exited';
    else if (soldPct >= 55) status = 'Dumping';
    else if (soldPct >= 15) status = 'Trimming';

    const mcap = toNum(pair.marketCap) > 0 ? toNum(pair.marketCap) : toNum(pair.fdv);

    items.push({
      kolName: bag.kol.name,
      kolHandle: bag.kol.handle,
      kolWallet: bag.wallet,
      dumpRisk: bag.kol.dumpRisk,
      tokenAddress: bag.mint,
      symbol: (pair.baseToken?.symbol ?? bag.mint.slice(0, 5)).slice(0, 20),
      name: (pair.baseToken?.name ?? 'Solana Token').slice(0, 56),
      priceUsd: toNum(pair.priceUsd),
      marketCapUsd: mcap,
      liquidityUsd: liq,
      priceChangeH1: toNum(pair.priceChange?.h1),
      boughtSol: Number(bag.boughtSol.toFixed(2)),
      soldSol: Number(bag.soldSol.toFixed(2)),
      soldPct,
      status,
      lastActionSide: bag.lastActionSide,
      lastActionAt: bag.lastActionAt,
      txHash: bag.txHash,
    });
  }

  const out = {
    items,
    kolsScanned,
    warning: rateLimited
      ? 'Partial KOL feed: Helius rate limit reached after scanning top KOLs.'
      : items.length === 0
        ? 'No recent DEX swaps matched across tracked KOL wallets.'
        : undefined,
  };
  liveMarketCache.set(cacheKey, out, 35_000);
  return { ...out, fetchedAt: Date.now() };
}

// =========================================================================
// 7. MULTI-DAY CONVICTION RUNNERS (Smart Money, KOL Gathering & Inflows)
// =========================================================================

const RUNNER_EXCLUDED_SYMBOLS = new Set([
  'SOL',
  'WSOL',
  'USDC',
  'USDT',
  'ETH',
  'WETH',
  'WBTC',
  'BTC',
  'BNB',
  'WBNB',
  'DAI',
  'BUSD',
  'USDE',
  'PYUSD',
  'FDUSD',
  'CBETH',
  'CBBTC',
  'STETH',
  'WSTETH',
  'JITOSOL',
  'MSOL',
  'BSOL',
  'JLP',
  'USD1',
  'EURC',
]);

function normalizeDexChain(raw: unknown): SupportedChain | null {
  const s = typeof raw === 'string' ? raw.toLowerCase().trim() : '';
  if (s === 'solana') return 'solana';
  if (s === 'base') return 'base';
  if (s === 'ethereum' || s === 'eth') return 'ethereum';
  if (s === 'bsc' || s === 'bnb') return 'bsc';
  return null;
}

interface RawDexPairFull {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string | number;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  volume?: { m5?: number; h1?: number; h6?: number; h24?: number };
  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
    h6?: { buys?: number; sells?: number };
    h24?: { buys?: number; sells?: number };
  };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  pairCreatedAt?: number;
  boosts?: { active?: number };
  info?: {
    imageUrl?: string;
    websites?: Array<{ url?: string }>;
    socials?: Array<{ type?: string; url?: string }>;
  };
}

export async function fetchConvictionRunners(params: {
  chain: ChainFilter;
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  heliusApiKey?: string;
}): Promise<{
  runners: ConvictionRunnerToken[];
  fetchedAt: number;
  heliusEnriched: boolean;
  kolsMatchedTotal: number;
  smartWalletsMatchedTotal: number;
  filteredOutCount: number;
}> {
  const chainFilter: ChainFilter = params.chain || 'all';
  const cleanHeliusKey = extractHeliusApiKey(params.heliusApiKey);
  const cacheKey = `conviction_runners:v2:${chainFilter}:${cleanHeliusKey ? 'helius' : 'public'}`;

  const cached = liveMarketCache.get(cacheKey) as
    | {
        runners: ConvictionRunnerToken[];
        heliusEnriched: boolean;
        kolsMatchedTotal: number;
        smartWalletsMatchedTotal: number;
        filteredOutCount: number;
      }
    | undefined;
  if (cached && cached.runners.length > 0) {
    return { ...cached, fetchedAt: Date.now() };
  }

  const nowMs = Date.now();
  const boostByKey = new Map<string, number>();
  const profileSet = new Set<string>();
  const candidateAddressesByChain: Record<SupportedChain, Set<string>> = {
    solana: new Set(),
    base: new Set(),
    ethereum: new Set(),
    bsc: new Set(),
  };
  const directPairs = new Map<string, RawDexPairFull>();

  const allowChain = (c: SupportedChain): boolean =>
    chainFilter === 'all' || chainFilter === c;

  const addCandidate = (c: SupportedChain, address: string) => {
    const clean = address.trim();
    if (!clean || clean.length < 20 || !allowChain(c)) return;
    if (c === 'solana' && IGNORED_SOL_MINTS.has(clean)) return;
    candidateAddressesByChain[c].add(clean);
  };

  // 1. Live KOL & Smart Wallet on-chain accumulation (when Helius key is configured)
  const kolByMint = new Map<
    string,
    Array<{
      name: string;
      handle: string;
      wallet: string;
      status: KolBagStatus;
      boughtSol: number;
    }>
  >();
  const smartWalletsByMint = new Map<
    string,
    Array<{ label: string; address: string }>
  >();

  let heliusEnriched = false;
  const heliusPromise =
    cleanHeliusKey && allowChain('solana')
      ? Promise.allSettled([
          scanLiveKolActivity(params.kols, cleanHeliusKey),
          scanSmartWalletConfluence(params.smartWallets, cleanHeliusKey),
        ])
      : Promise.resolve(null);

  // 2. Multi-source live discovery (DexScreener Top Boosts, Latest Boosts, Profiles, CTOs, Multi-Day Search)
  const dexQueries =
    chainFilter === 'all'
      ? [
          'pumpswap',
          'raydium',
          'bonk',
          'virtual',
          'aerodrome',
          'pepe',
          'ai',
          'agent',
          'cat',
          'dog',
          'meme',
          'coin',
        ]
      : chainFilter === 'solana'
        ? ['pumpswap', 'raydium', 'bonk', 'pump', 'ai', 'cat', 'dog', 'meme', 'coin']
        : chainFilter === 'base'
          ? ['base', 'virtual', 'aerodrome', 'clanker', 'ai', 'agent', 'meme']
          : chainFilter === 'ethereum'
            ? ['pepe', 'uniswap', 'ai', 'eth', 'meme', 'dog', 'cat']
            : ['bsc', 'pancake', 'bnb', 'four', 'meme', 'ai', 'coin'];

  const fetchJson = async (url: string): Promise<unknown> => {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'AlphaScope-Terminal/1.0',
        },
        signal: AbortSignal.timeout(7_500),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  const [
    topBoostsRaw,
    latestBoostsRaw,
    latestProfilesRaw,
    ctoRaw,
    searchResults,
    heliusRes,
  ] = await Promise.all([
    fetchJson(`${DEXSCREENER_BASE}/token-boosts/top/v1`),
    fetchJson(`${DEXSCREENER_BASE}/token-boosts/latest/v1`),
    fetchJson(`${DEXSCREENER_BASE}/token-profiles/latest/v1`),
    fetchJson(`${DEXSCREENER_BASE}/community-takeovers/latest/v1`),
    Promise.all(
      dexQueries.map((q) =>
        fetchJson(
          `${DEXSCREENER_BASE}/latest/dex/search?q=${encodeURIComponent(q)}`
        )
      )
    ),
    heliusPromise,
  ]);

  // Parse live Helius KOL + Smart Wallet accumulation hits
  if (heliusRes) {
    heliusEnriched = true;
    const [kolOutcome, smartOutcome] = heliusRes;
    if (kolOutcome.status === 'fulfilled' && Array.isArray(kolOutcome.value.items)) {
      for (const item of kolOutcome.value.items) {
        if (item.status === 'Exited' || item.status === 'Dumping') continue;
        const list = kolByMint.get(item.tokenAddress) ?? [];
        if (!list.some((k) => k.wallet === item.kolWallet)) {
          list.push({
            name: item.kolName,
            handle: item.kolHandle,
            wallet: item.kolWallet,
            status: item.status,
            boughtSol: item.boughtSol,
          });
        }
        kolByMint.set(item.tokenAddress, list);
        addCandidate('solana', item.tokenAddress);
      }
    }
    if (smartOutcome.status === 'fulfilled' && Array.isArray(smartOutcome.value.signals)) {
      for (const sig of smartOutcome.value.signals) {
        const list = smartWalletsByMint.get(sig.tokenAddress) ?? [];
        for (const w of sig.wallets) {
          if (!list.some((x) => x.address === w.address)) {
            list.push({ label: w.alias, address: w.address });
          }
        }
        smartWalletsByMint.set(sig.tokenAddress, list);
        addCandidate('solana', sig.tokenAddress);
      }
    }
  }

  // Parse DexScreener boosts & community profiles / CTOs
  const ingestBoostArray = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const item of raw as Array<{
      chainId?: string;
      tokenAddress?: string;
      totalAmount?: number;
      amount?: number;
    }>) {
      const c = normalizeDexChain(item.chainId);
      const addr = typeof item.tokenAddress === 'string' ? item.tokenAddress.trim() : '';
      if (!c || !addr || !allowChain(c)) continue;
      const key = `${c}:${addr.toLowerCase()}`;
      const amt = Math.max(toNum(item.totalAmount), toNum(item.amount), 10);
      boostByKey.set(key, Math.max(boostByKey.get(key) ?? 0, amt));
      addCandidate(c, addr);
    }
  };
  ingestBoostArray(topBoostsRaw);
  ingestBoostArray(latestBoostsRaw);

  const ingestProfileArray = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const item of raw as Array<{
      chainId?: string;
      tokenAddress?: string;
    }>) {
      const c = normalizeDexChain(item.chainId);
      const addr = typeof item.tokenAddress === 'string' ? item.tokenAddress.trim() : '';
      if (!c || !addr || !allowChain(c)) continue;
      profileSet.add(`${c}:${addr.toLowerCase()}`);
      addCandidate(c, addr);
    }
  };
  ingestProfileArray(latestProfilesRaw);
  ingestProfileArray(ctoRaw);

  // Parse DexScreener search pairs directly (already have full pair telemetry!)
  for (const res of searchResults) {
    const pairs = (res as { pairs?: RawDexPairFull[] } | null)?.pairs;
    if (!Array.isArray(pairs)) continue;
    for (const p of pairs) {
      const c = normalizeDexChain(p.chainId);
      const addr = p.baseToken?.address?.trim();
      if (!c || !addr || !allowChain(c)) continue;
      const key = `${c}:${addr.toLowerCase()}`;
      const prev = directPairs.get(key);
      if (!prev || toNum(p.liquidity?.usd) > toNum(prev.liquidity?.usd)) {
        directPairs.set(key, p);
      }
    }
  }

  // Batch-enrich candidate token addresses from Boosts, Profiles, CTOs, KOLs & Smart Wallets (chunks of 28)
  const toEnrich: string[] = [];
  for (const c of ['solana', 'base', 'ethereum', 'bsc'] as SupportedChain[]) {
    if (!allowChain(c)) continue;
    for (const addr of candidateAddressesByChain[c]) {
      const key = `${c}:${addr.toLowerCase()}`;
      if (!directPairs.has(key)) {
        toEnrich.push(addr);
      }
    }
  }

  const uniqueToEnrich = Array.from(new Set(toEnrich)).slice(0, 112);
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueToEnrich.length; i += 28) {
    chunks.push(uniqueToEnrich.slice(i, i + 28));
  }

  const enrichedBatches = await Promise.all(
    chunks.map((chunk) =>
      fetchJson(
        `${DEXSCREENER_BASE}/latest/dex/tokens/${chunk.map((a) => encodeURIComponent(a)).join(',')}`
      )
    )
  );

  for (const batch of enrichedBatches) {
    const pairs = (batch as { pairs?: RawDexPairFull[] } | null)?.pairs;
    if (!Array.isArray(pairs)) continue;
    for (const p of pairs) {
      const c = normalizeDexChain(p.chainId);
      const addr = p.baseToken?.address?.trim();
      if (!c || !addr || !allowChain(c)) continue;
      const key = `${c}:${addr.toLowerCase()}`;
      const prev = directPairs.get(key);
      if (!prev || toNum(p.liquidity?.usd) > toNum(prev.liquidity?.usd)) {
        directPairs.set(key, p);
      }
    }
  }

  // Score & qualify Multi-Day Conviction Runners
  const runners: ConvictionRunnerToken[] = [];
  let kolsMatchedTotal = 0;
  let smartWalletsMatchedTotal = 0;

  for (const [key, p] of directPairs.entries()) {
    const chain = normalizeDexChain(p.chainId);
    const address = p.baseToken?.address?.trim();
    const pairAddress = p.pairAddress?.trim();
    if (!chain || !address || !pairAddress) continue;

    const symbol = sanitizePromptText(p.baseToken?.symbol || '', 20).trim();
    if (!symbol || RUNNER_EXCLUDED_SYMBOLS.has(symbol.toUpperCase())) continue;
    if (chain === 'solana' && IGNORED_SOL_MINTS.has(address)) continue;

    const name = sanitizePromptText(p.baseToken?.name || symbol, 56).trim() || symbol;
    const priceUsd = toNum(p.priceUsd);
    const marketCapUsd = toNum(p.marketCap) > 0 ? toNum(p.marketCap) : toNum(p.fdv);
    const liquidityUsd = toNum(p.liquidity?.usd);
    const volume1hUsd = toNum(p.volume?.h1);
    const volume6hUsd = toNum(p.volume?.h6);
    const volume24hUsd = toNum(p.volume?.h24);
    const buys24h = toNum(p.txns?.h24?.buys);
    const sells24h = toNum(p.txns?.h24?.sells);
    const buys1h = toNum(p.txns?.h1?.buys);
    const sells1h = toNum(p.txns?.h1?.sells);
    const txns24h = buys24h + sells24h;
    const priceChange1h = toNum(p.priceChange?.h1);
    const priceChange6h = toNum(p.priceChange?.h6);
    const priceChange24h = toNum(p.priceChange?.h24);

    const pairCreatedAt = toNum(p.pairCreatedAt);
    if (pairCreatedAt <= 0) continue;
    const ageDays = Number(((nowMs - pairCreatedAt) / 86_400_000).toFixed(1));

    const matchedKols = chain === 'solana' ? kolByMint.get(address) ?? [] : [];
    const matchedSmartWallets =
      chain === 'solana' ? smartWalletsByMint.get(address) ?? [] : [];
    const hasWalletGathering = matchedKols.length > 0 || matchedSmartWallets.length > 0;

    // Multi-day survival & expansion filter (1.0d to 365d, or >= 0.5d if KOL/Smart Wallet gathering)
    const minAgeDays = hasWalletGathering ? 0.5 : 1.0;
    if (ageDays < minAgeDays || ageDays > 365) continue;
    if (marketCapUsd < 100_000 || marketCapUsd > 500_000_000) continue;
    if (liquidityUsd < 25_000) continue;
    if (volume24hUsd < 35_000 || txns24h < 60) continue;

    // Filter out extreme dead-cat crashes (e.g. -65% 24h rug collapses)
    if (priceChange24h <= -65 && priceChange6h < 5 && !hasWalletGathering) continue;

    const liqToMcPct = Number(((liquidityUsd / Math.max(1, marketCapUsd)) * 100).toFixed(1));
    const volToLiqRatio = Number((volume24hUsd / Math.max(1, liquidityUsd)).toFixed(2));
    const buyPressurePct24h =
      txns24h > 0 ? Number(((buys24h / txns24h) * 100).toFixed(1)) : 50;
    const txns1h = buys1h + sells1h;
    const buyPressurePct1h =
      txns1h > 0 ? Number(((buys1h / txns1h) * 100).toFixed(1)) : buyPressurePct24h;

    // Smart Money Inflow Acceleration: compare current 1h / 6h run-rate against 24h baseline
    const runRate1h = volume24hUsd > 0 ? (volume1hUsd * 24) / volume24hUsd : 1;
    const runRate6h = volume24hUsd > 0 ? (volume6hUsd * 4) / volume24hUsd : 1;
    const volAccelRatio = Number(Math.max(runRate1h, runRate6h).toFixed(2));

    const dexBoostCount = Math.max(
      boostByKey.get(key) ?? 0,
      toNum(p.boosts?.active)
    );

    const socialsRaw = Array.isArray(p.info?.socials) ? p.info.socials : [];
    const websitesRaw = Array.isArray(p.info?.websites) ? p.info.websites : [];
    const twitterUrl = socialsRaw.find(
      (s) => s.type?.toLowerCase() === 'twitter' && isSafeHttp(s.url)
    )?.url;
    const telegramUrl = socialsRaw.find(
      (s) => s.type?.toLowerCase() === 'telegram' && isSafeHttp(s.url)
    )?.url;
    const websiteUrl = websitesRaw.find((w) => isSafeHttp(w.url))?.url;
    const socialCount = [twitterUrl, telegramUrl, websiteUrl].filter(Boolean).length;
    const hasCommunityProfile = profileSet.has(key) || socialCount >= 2 || dexBoostCount > 0;

    let runnerStage: RunnerStage = 'Early Base ($150K–$1M)';
    if (marketCapUsd >= 15_000_000) {
      runnerStage = 'Billion-Cap Contender ($15M+)';
    } else if (marketCapUsd >= 1_000_000) {
      runnerStage = 'Mid-Cap Ignition ($1M–$15M)';
    }

    // Transparent multi-factor Conviction Score (0–99)
    // 1. Smart Money Inflow Acceleration (0–24)
    const accelPts =
      volAccelRatio >= 2.2
        ? 24
        : volAccelRatio >= 1.5
          ? 19
          : volAccelRatio >= 1.15
            ? 14
            : volAccelRatio >= 0.85
              ? 8
              : 3;

    // 2. Organic Buy Pressure & Transaction Breadth (0–22)
    const buyPts =
      (buyPressurePct24h >= 58 ? 12 : buyPressurePct24h >= 53 ? 9 : buyPressurePct24h >= 50 ? 5 : 1) +
      (txns24h >= 2_500 ? 10 : txns24h >= 800 ? 7 : txns24h >= 250 ? 4 : 2);

    // 3. Multi-Day Survival, Liquidity Depth & Constructive Trend (0–22)
    const agePts = ageDays >= 3 && ageDays <= 45 ? 8 : ageDays >= 1.5 ? 5 : 3;
    const depthPts = liqToMcPct >= 8 ? 7 : liqToMcPct >= 4 ? 5 : 2;
    const trendPts =
      priceChange24h > 10 && priceChange6h > 0
        ? 7
        : priceChange24h > 0 || priceChange6h > 5
          ? 5
          : 2;

    // 4. KOL Gathering, Smart Wallet Inflow & Community Capital Backing (0–31)
    const kolPts = Math.min(16, matchedKols.length * 8 + matchedSmartWallets.length * 6);
    const boostPts =
      dexBoostCount >= 500
        ? 11
        : dexBoostCount >= 100
          ? 8
          : dexBoostCount >= 10
            ? 5
            : 0;
    const communityPts = socialCount >= 3 ? 6 : socialCount === 2 ? 4 : socialCount === 1 ? 2 : 0;
    const gatheringPts = Math.min(31, kolPts + boostPts + communityPts);

    const convictionScore = Math.min(
      99,
      Math.max(15, Math.round(accelPts + buyPts + agePts + depthPts + trendPts + gatheringPts))
    );

    const catalysts: string[] = [];
    if (matchedKols.length > 0) {
      catalysts.push(
        `${matchedKols.length} tracked KOL${matchedKols.length > 1 ? 's' : ''} holding (${matchedKols
          .slice(0, 2)
          .map((k) => k.handle)
          .join(', ')})`
      );
    }
    if (matchedSmartWallets.length > 0) {
      catalysts.push(
        `${matchedSmartWallets.length} smart wallet${matchedSmartWallets.length > 1 ? 's' : ''} accumulating`
      );
    }
    if (volAccelRatio >= 1.35) {
      catalysts.push(`${volAccelRatio}x inflow acceleration vs 24h pace`);
    }
    if (buyPressurePct24h >= 54) {
      catalysts.push(`${buyPressurePct24h}% buy dominance across ${txns24h.toLocaleString()} txns`);
    }
    if (dexBoostCount >= 10) {
      catalysts.push(`${dexBoostCount.toLocaleString()} active DexScreener boosts`);
    }
    if (ageDays >= 3 && liqToMcPct >= 6) {
      catalysts.push(`${ageDays}d multi-day base · ${liqToMcPct}% liquidity depth`);
    }
    if (catalysts.length === 0) {
      catalysts.push(`${ageDays}d active market · ${volToLiqRatio}x 24h turnover`);
    }

    kolsMatchedTotal += matchedKols.length;
    smartWalletsMatchedTotal += matchedSmartWallets.length;

    runners.push({
      address,
      pairAddress,
      chain,
      dexId: p.dexId || 'dex',
      symbol,
      name,
      imageUrl: isSafeHttp(p.info?.imageUrl) ? p.info.imageUrl : undefined,
      dexUrl: isSafeHttp(p.url)
        ? p.url
        : `https://dexscreener.com/${chain}/${encodeURIComponent(pairAddress)}`,
      priceUsd,
      marketCapUsd,
      liquidityUsd,
      liqToMcPct,
      ageDays,
      pairCreatedAt,
      priceChange1h,
      priceChange6h,
      priceChange24h,
      volume1hUsd,
      volume6hUsd,
      volume24hUsd,
      volAccelRatio,
      volToLiqRatio,
      buys24h,
      sells24h,
      buyPressurePct24h,
      buys1h,
      sells1h,
      buyPressurePct1h,
      txns24h,
      dexBoostCount,
      hasCommunityProfile,
      socials: { twitterUrl, telegramUrl, websiteUrl },
      matchedKols,
      matchedSmartWallets,
      runnerStage,
      convictionScore,
      catalysts: catalysts.slice(0, 3),
    });
  }

  runners.sort(
    (a, b) =>
      b.convictionScore - a.convictionScore ||
      b.volAccelRatio - a.volAccelRatio ||
      b.volume24hUsd - a.volume24hUsd
  );

  // Security & Creator Rug-History Gate on top 22 candidates:
  // Reject Critical Traps, honeypots, mint/freeze traps, Serial Ruggers, and High Churn Devs
  // so no rugger dev ever appears as a top conviction runner.
  const auditPool = runners.slice(0, 22);
  const verifiedRunners: ConvictionRunnerToken[] = [];
  let filteredOutCount = 0;

  // Run contract security + creator reputation checks in paced batches of 6
  for (let i = 0; i < auditPool.length; i += 6) {
    const batch = auditPool.slice(i, i + 6);
    const auditedBatch = await Promise.all(
      batch.map(async (r) => {
        const [secOutcome, creatorOutcome] = await Promise.allSettled([
          fetchContractSecurity(r.chain, r.address),
          r.chain === 'solana'
            ? (async () => {
                const creator = await lookupPumpFunCreatorForMint(r.address);
                if (!creator) return null;
                return await fetchCreatorReputation(creator);
              })()
            : Promise.resolve(null),
        ]);

        const sec = secOutcome.status === 'fulfilled' ? secOutcome.value.report : null;
        const rep = creatorOutcome.status === 'fulfilled' ? creatorOutcome.value : null;

        // Hard-reject contract traps & honeypots
        const hasCriticalSec =
          sec &&
          (sec.status === 'Critical Trap' ||
            sec.isHoneypot ||
            sec.mintAuthorityActive ||
            sec.freezeAuthorityEnabled ||
            sec.flags.some((f) => f.severity === 'critical') ||
            (typeof sec.top10HolderPctFromSecurity === 'number' &&
              sec.top10HolderPctFromSecurity >= 68));
        if (hasCriticalSec) {
          return { rejected: true as const };
        }

        // Hard-reject Serial Ruggers and High Churn Devs (devs with history of rugging)
        const isRuggerDev =
          rep &&
          (rep.verdict === 'Serial Rugger' ||
            rep.verdict === 'High Churn Dev' ||
            (rep.totalLaunches >= 3 && rep.deadUnder30kCount >= 2));
        if (isRuggerDev) {
          return { rejected: true as const };
        }

        let adjustedScore = r.convictionScore;
        const extraCatalysts: string[] = [];
        const securityWarnings: string[] = [];

        if (sec) {
          for (const f of sec.flags) {
            if (f.severity === 'warning') {
              securityWarnings.push(f.label);
            }
          }
          if (sec.status === 'Clean') {
            adjustedScore += 4;
          } else if (sec.status === 'Warning') {
            adjustedScore -= 12;
          }
          if (sec.lpUnlocked) {
            adjustedScore -= 10;
            if (!securityWarnings.some((w) => /lp/i.test(w))) {
              securityWarnings.push('LP Unlocked');
            }
          }
        }

        if (rep?.verdict === 'Proven Builder') {
          adjustedScore += 6;
          extraCatalysts.push(
            `Proven builder (${rep.graduatedCount}/${rep.totalLaunches} graduated)`
          );
        } else if (rep?.verdict === 'Clean / First-Time Dev' && sec?.status === 'Clean') {
          extraCatalysts.push('Clean contract & deployer history');
        }

        // Cap any Warning-status token below clean top-conviction leaders
        const maxCap = sec?.status === 'Warning' || securityWarnings.length > 0 ? 68 : 99;
        const finalScore = Math.min(maxCap, Math.max(15, Math.round(adjustedScore)));

        return {
          rejected: false as const,
          token: {
            ...r,
            convictionScore: finalScore,
            securityStatus: sec?.status ?? 'Unavailable',
            creatorVerdict: rep?.verdict ?? 'Unavailable',
            securityWarnings: securityWarnings.slice(0, 2),
            catalysts: [...extraCatalysts, ...r.catalysts].slice(0, 3),
          },
        };
      })
    );

    for (const res of auditedBatch) {
      if (res.rejected) {
        filteredOutCount += 1;
      } else {
        verifiedRunners.push(res.token);
      }
    }
  }

  verifiedRunners.sort(
    (a, b) =>
      b.convictionScore - a.convictionScore ||
      (a.securityStatus === 'Clean' ? -1 : 0) - (b.securityStatus === 'Clean' ? -1 : 0) ||
      b.volAccelRatio - a.volAccelRatio ||
      b.volume24hUsd - a.volume24hUsd
  );

  const payload = {
    runners: verifiedRunners,
    heliusEnriched,
    kolsMatchedTotal,
    smartWalletsMatchedTotal,
    filteredOutCount,
  };
  if (verifiedRunners.length > 0) {
    liveMarketCache.set(cacheKey, payload, 60_000);
  }
  return { ...payload, fetchedAt: Date.now() };
}

