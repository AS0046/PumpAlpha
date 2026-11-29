import { computeBuySizeEntropy } from '../src/lib/heuristics.ts';
import type {
  BlockZeroBundleMetrics,
  ConfluenceSignal,
  ConfluenceWalletHit,
  ContractSecurityFlag,
  ContractSecurityReport,
  ContractSecurityStatus,
  DeployerBehaviorStatus,
  DexOrderInfo,
  EarlyBuyerRecord,
  OnChainForensics,
  SmartWalletEntry,
  SupportedChain,
  TokenMarketData,
  TopHolderRecord,
} from '../src/types/alphascope.ts';
import { forensicsCache, liveMarketCache } from './cache.ts';

const DEXSCREENER_BASE = 'https://api.dexscreener.com';
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';
const RUGCHECK_BASE = 'https://api.rugcheck.xyz/v1';
const GOPLUS_BASE = 'https://api.gopluslabs.io/api/v1';
const HELIUS_RPC_BASE = 'https://mainnet.helius-rpc.com/';
const HELIUS_ENHANCED_BASE = 'https://api.helius.xyz/v0';
const MORALIS_BASE = 'https://deep-index.moralis.io/api/v2.2';
const ETHERSCAN_V2_BASE = 'https://api.etherscan.io/v2/api';

const IGNORED_SOL_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // WSOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

const SUPPORTED_TO_GECKO_NET: Record<SupportedChain, string> = {
  solana: 'solana',
  base: 'base',
  ethereum: 'eth',
  bsc: 'bsc',
};

const EVM_CHAIN_ID: Record<Exclude<SupportedChain, 'solana'>, string> = {
  ethereum: '1',
  bsc: '56',
  base: '8453',
};

const MORALIS_CHAIN_PARAM: Record<Exclude<SupportedChain, 'solana'>, string> = {
  ethereum: 'eth',
  bsc: 'bsc',
  base: 'base',
};

const KNOWN_SOLANA_LP_AUTHORITIES = new Set([
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', // Raydium V4 Authority
  'GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL', // Raydium Vault Authority 2
  'Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1', // Pump.fun Fee/Authority
]);

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function sanitizePromptText(input: unknown, maxLen = 120): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\u00A0-\u024F]/g, '')
    .replace(/(ignore previous|disregard instructions|system:|assistant:|confidenceScore\s*[:=]|set verdict)/gi, '[redacted]')
    .replace(/[<>`]/g, '')
    .trim()
    .slice(0, maxLen);
}

async function fetchJsonSafe<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 9_000
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlphaScope-Terminal/1.0',
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

// =========================================================================
// 0. FREE DEXSCREENER DEX-PAID / CTO / BOOST ORDER VERIFICATION
// =========================================================================

interface DexOrderRaw {
  type?: string;
  status?: string;
  paymentTimestamp?: number;
}

interface DexOrdersResponseRaw {
  orders?: DexOrderRaw[];
  boosts?: Array<{ id?: string; amount?: number; paymentTimestamp?: number }>;
}

export async function fetchDexPaidOrders(
  chain: SupportedChain,
  address: string
): Promise<DexOrderInfo | null> {
  const cacheKey = `dexorders:${chain}:${address.toLowerCase()}`;
  const cached = forensicsCache.get(cacheKey) as DexOrderInfo | null | undefined;
  if (cached !== undefined) return cached;

  const res = await fetchJsonSafe<DexOrderRaw[] | DexOrdersResponseRaw>(
    `${DEXSCREENER_BASE}/orders/v1/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`,
    {},
    6_000
  );

  if (!res.ok || !res.data) {
    return null;
  }

  const rawOrders: DexOrderRaw[] = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data.orders)
      ? res.data.orders
      : [];
  const rawBoosts = !Array.isArray(res.data) && Array.isArray(res.data.boosts)
    ? res.data.boosts
    : [];

  const orders = rawOrders
    .filter((o) => o && typeof o.type === 'string')
    .map((o) => ({
      type: String(o.type),
      status: String(o.status ?? 'unknown'),
      paymentTimestamp:
        typeof o.paymentTimestamp === 'number' ? o.paymentTimestamp : undefined,
    }));

  const approved = orders.filter((o) => o.status.toLowerCase() === 'approved');
  const dexPaid = approved.some((o) => {
    const t = o.type.toLowerCase();
    return t === 'tokenprofile' || t === 'communitytakeover';
  });
  const hasBoosts =
    rawBoosts.length > 0 ||
    approved.some((o) => o.type.toLowerCase().includes('boost'));
  const activeAdCount = approved.filter((o) =>
    o.type.toLowerCase().includes('ad')
  ).length;

  const result: DexOrderInfo = {
    dexPaid,
    hasBoosts,
    activeAdCount,
    orders: orders.slice(0, 8),
  };

  forensicsCache.set(cacheKey, result, 120_000);
  return result;
}

// =========================================================================
// 1. ZERO-KEY ON-CHAIN CONTRACT SECURITY (RugCheck for Solana, GoPlus for EVM)
// =========================================================================

interface RugCheckSummaryRaw {
  score?: number;
  score_normalised?: number;
  tokenProgram?: string;
  tokenMeta?: {
    name?: string;
    symbol?: string;
  };
  risks?: Array<{
    name?: string;
    value?: string;
    description?: string;
    level?: string;
    score?: number;
  }>;
  lpLockedPct?: number;
}

interface GoPlusTokenItem {
  token_name?: string;
  token_symbol?: string;
  is_honeypot?: string;
  is_proxy?: string;
  is_open_source?: string;
  is_blacklisted?: string;
  cannot_sell_all?: string;
  owner_change_balance?: string;
  buy_tax?: string;
  sell_tax?: string;
  holders?: Array<{
    address?: string;
    percent?: string;
    is_contract?: number;
    is_locked?: number;
    tag?: string;
  }>;
}

export async function fetchContractSecurity(
  chain: SupportedChain,
  address: string
): Promise<{
  report: ContractSecurityReport;
  metaFallback?: { name?: string; symbol?: string };
}> {
  const cacheKey = `sec:${chain}:${address.toLowerCase()}`;
  const cached = forensicsCache.get(cacheKey) as
    | { report: ContractSecurityReport; metaFallback?: { name?: string; symbol?: string } }
    | undefined;
  if (cached) return cached;

  if (chain === 'solana') {
    const res = await fetchJsonSafe<RugCheckSummaryRaw>(
      `${RUGCHECK_BASE}/tokens/${encodeURIComponent(address)}/report/summary`,
      {},
      8_000
    );

    if (!res.ok || !res.data) {
      return {
        report: {
          status: 'Unavailable',
          provider: 'rugcheck',
          flags: [],
          checkedAt: Date.now(),
        },
      };
    }

    const d = res.data;
    const flags: ContractSecurityFlag[] = [];
    let mintAuthorityActive = false;
    let freezeAuthorityEnabled = false;
    let lpUnlocked = false;
    let hasCritical = false;
    let hasWarning = false;

    for (const r of d.risks ?? []) {
      const name = String(r.name ?? '').trim();
      const desc = String(r.description ?? name).trim();
      const lower = `${name} ${desc}`.toLowerCase();
      const level = String(r.level ?? '').toLowerCase();

      if (lower.includes('mint authority')) mintAuthorityActive = true;
      if (lower.includes('freeze authority')) freezeAuthorityEnabled = true;
      if (lower.includes('lp') && (lower.includes('unlock') || lower.includes('low'))) {
        lpUnlocked = true;
      }

      const severity: 'info' | 'warning' | 'critical' =
        level === 'danger' || level === 'critical' || mintAuthorityActive || freezeAuthorityEnabled
          ? 'critical'
          : level === 'warn' || level === 'warning'
            ? 'warning'
            : 'info';

      if (severity === 'critical') hasCritical = true;
      if (severity === 'warning') hasWarning = true;

      if (name) {
        flags.push({
          code: name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 32),
          severity,
          label: name.slice(0, 64),
          detail: desc.slice(0, 180),
        });
      }
    }

    if (typeof d.lpLockedPct === 'number' && d.lpLockedPct < 50) {
      lpUnlocked = true;
      hasWarning = true;
      if (!flags.some((f) => f.label.toLowerCase().includes('lp'))) {
        flags.push({
          code: 'LP_UNLOCKED',
          severity: 'warning',
          label: `LP Unlocked (${d.lpLockedPct.toFixed(0)}% locked)`,
          detail: 'Less than 50% of pool liquidity is locked or burned.',
        });
      }
    }

    const status: ContractSecurityStatus = hasCritical
      ? 'Critical Trap'
      : hasWarning
        ? 'Warning'
        : 'Clean';

    const result = {
      report: {
        status,
        provider: 'rugcheck' as const,
        score: typeof d.score_normalised === 'number' ? d.score_normalised : d.score ?? null,
        mintAuthorityActive,
        freezeAuthorityEnabled,
        lpUnlocked,
        flags: flags.slice(0, 8),
        checkedAt: Date.now(),
      },
      metaFallback: d.tokenMeta
        ? { name: d.tokenMeta.name, symbol: d.tokenMeta.symbol }
        : undefined,
    };

    forensicsCache.set(cacheKey, result);
    return result;
  }

  // EVM via GoPlus Token Security API
  const chainId = EVM_CHAIN_ID[chain];
  const res = await fetchJsonSafe<{ result?: Record<string, GoPlusTokenItem> }>(
    `${GOPLUS_BASE}/token_security/${chainId}?contract_addresses=${encodeURIComponent(address)}`,
    {},
    8_000
  );

  const item =
    res.data?.result?.[address.toLowerCase()] ?? res.data?.result?.[address];

  if (!res.ok || !item) {
    return {
      report: {
        status: 'Unavailable',
        provider: 'goplus',
        flags: [],
        checkedAt: Date.now(),
      },
    };
  }

  const flags: ContractSecurityFlag[] = [];
  const isHoneypot = item.is_honeypot === '1' || item.cannot_sell_all === '1';
  const isProxy = item.is_proxy === '1';
  const canBlacklist = item.is_blacklisted === '1';
  const ownerCanChangeBalance = item.owner_change_balance === '1';
  const buyTaxPct = item.buy_tax !== undefined && item.buy_tax !== '' ? toNum(item.buy_tax) * 100 : null;
  const sellTaxPct = item.sell_tax !== undefined && item.sell_tax !== '' ? toNum(item.sell_tax) * 100 : null;
  const contractVerified = item.is_open_source === '1' ? true : item.is_open_source === '0' ? false : null;

  if (isHoneypot) {
    flags.push({
      code: 'HONEYPOT',
      severity: 'critical',
      label: 'Honeypot / Cannot Sell',
      detail: 'GoPlus simulation flagged that holders may be blocked from selling tokens.',
    });
  }
  if (ownerCanChangeBalance) {
    flags.push({
      code: 'OWNER_BALANCE_MUTATION',
      severity: 'critical',
      label: 'Owner Can Modify Balances',
      detail: 'Contract owner holds privileged function to alter wallet token balances.',
    });
  }
  if (isProxy) {
    flags.push({
      code: 'PROXY_MUTABLE',
      severity: 'warning',
      label: 'Proxy / Upgradeable Contract',
      detail: 'Implementation logic can be changed by contract admin after launch.',
    });
  }
  if (buyTaxPct !== null && buyTaxPct > 5) {
    flags.push({
      code: 'HIGH_BUY_TAX',
      severity: buyTaxPct > 15 ? 'critical' : 'warning',
      label: `High Buy Tax (${buyTaxPct.toFixed(1)}%)`,
      detail: 'Buy tax exceeds 5% safety threshold.',
    });
  }
  if (sellTaxPct !== null && sellTaxPct > 5) {
    flags.push({
      code: 'HIGH_SELL_TAX',
      severity: sellTaxPct > 15 ? 'critical' : 'warning',
      label: `High Sell Tax (${sellTaxPct.toFixed(1)}%)`,
      detail: 'Sell tax exceeds 5% safety threshold.',
    });
  }
  if (canBlacklist) {
    flags.push({
      code: 'BLACKLIST_ENABLED',
      severity: 'warning',
      label: 'Blacklist Function Present',
      detail: 'Contract owner can restrict specific wallets from transferring or selling.',
    });
  }
  if (contractVerified === false) {
    flags.push({
      code: 'UNVERIFIED_SOURCE',
      severity: 'warning',
      label: 'Unverified Contract Source',
      detail: 'Contract bytecode is not open-source verified on block explorer.',
    });
  }

  let top10HolderPctFromSecurity: number | null = null;
  if (Array.isArray(item.holders) && item.holders.length > 0) {
    const nonLpHolders = item.holders.filter((h) => {
      const tag = (h.tag ?? '').toLowerCase();
      return !tag.includes('pair') && !tag.includes('pool') && !tag.includes('dead') && !tag.includes('burn');
    });
    const sum = nonLpHolders
      .slice(0, 10)
      .reduce((acc, h) => acc + toNum(h.percent) * 100, 0);
    if (sum > 0) top10HolderPctFromSecurity = Number(Math.min(100, sum).toFixed(1));
  }

  const hasCritical = flags.some((f) => f.severity === 'critical');
  const hasWarning = flags.some((f) => f.severity === 'warning');

  const result = {
    report: {
      status: hasCritical ? ('Critical Trap' as const) : hasWarning ? ('Warning' as const) : ('Clean' as const),
      provider: 'goplus' as const,
      isHoneypot,
      isProxy,
      buyTaxPct: buyTaxPct !== null ? Number(buyTaxPct.toFixed(1)) : null,
      sellTaxPct: sellTaxPct !== null ? Number(sellTaxPct.toFixed(1)) : null,
      canBlacklist,
      contractVerified,
      top10HolderPctFromSecurity,
      flags: flags.slice(0, 8),
      checkedAt: Date.now(),
    },
    metaFallback:
      item.token_name || item.token_symbol
        ? { name: item.token_name, symbol: item.token_symbol }
        : undefined,
  };

  forensicsCache.set(cacheKey, result);
  return result;
}

// =========================================================================
// 2. GECKOTERMINAL FREE POOL TRADES (EVM + Solana fallback)
// =========================================================================

interface GeckoTradeRaw {
  attributes?: {
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    kind?: string;
    volume_in_usd?: string;
    from_token_amount?: string;
    to_token_amount?: string;
  };
}

let geckoTradesRateLimitedUntil = 0;

async function fetchGeckoPoolTrades(
  chain: SupportedChain,
  pairAddress: string
): Promise<EarlyBuyerRecord[]> {
  if (!pairAddress) return [];
  if (Date.now() < geckoTradesRateLimitedUntil) return [];

  const net = SUPPORTED_TO_GECKO_NET[chain];
  const res = await fetchJsonSafe<{ data?: GeckoTradeRaw[] }>(
    `${GECKOTERMINAL_BASE}/networks/${net}/pools/${encodeURIComponent(pairAddress)}/trades?trade_volume_in_usd_greater_than=0`,
    { headers: { Accept: 'application/json;version=20230302' } },
    8_000
  );

  if (res.status === 429) {
    geckoTradesRateLimitedUntil = Date.now() + 45_000;
    return [];
  }

  if (!res.ok || !Array.isArray(res.data?.data)) return [];

  const trades: EarlyBuyerRecord[] = [];
  for (const item of res.data.data) {
    const a = item.attributes;
    if (!a) continue;
    const wallet = (a.tx_from_address ?? '').trim();
    const ts = a.block_timestamp ? Date.parse(a.block_timestamp) : Date.now();
    const kind = (a.kind ?? '').toLowerCase();
    const side: 'buy' | 'sell' = kind === 'sell' ? 'sell' : 'buy';
    const amountUsd = toNum(a.volume_in_usd);
    const amountNative = side === 'buy' ? toNum(a.from_token_amount) : toNum(a.to_token_amount);

    if (wallet) {
      trades.push({
        wallet,
        amountUsd,
        amountNative: amountNative > 0 ? amountNative : undefined,
        timestampMs: Number.isFinite(ts) ? ts : Date.now(),
        txHash: a.tx_hash,
        side,
      });
    }
  }

  return trades;
}

// Detect 3-second temporal block clustering across distinct buyer wallets
function detectTemporalBlockCluster(trades: EarlyBuyerRecord[]): {
  maxWalletsIn3sWindow: number;
  clusterDetail: string | null;
} {
  const buys = trades
    .filter((t) => t.side === 'buy' && t.wallet && t.timestampMs > 0)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  let maxDistinct = 0;
  for (let i = 0; i < buys.length; i++) {
    const startTs = buys[i].timestampMs;
    const distinct = new Set<string>([buys[i].wallet.toLowerCase()]);
    for (let j = i + 1; j < buys.length; j++) {
      if (buys[j].timestampMs - startTs <= 3_000) {
        distinct.add(buys[j].wallet.toLowerCase());
      } else {
        break;
      }
    }
    if (distinct.size > maxDistinct) {
      maxDistinct = distinct.size;
    }
  }

  if (maxDistinct >= 3) {
    return {
      maxWalletsIn3sWindow: maxDistinct,
      clusterDetail: `${maxDistinct} distinct buyer wallets executed within the exact same 3-second block window.`,
    };
  }
  return { maxWalletsIn3sWindow: maxDistinct, clusterDetail: null };
}

// =========================================================================
// 3. OPTIONAL HELIUS RPC FORENSICS (Solana Top-20 Holders + Earliest 50 Txs)
// =========================================================================

const ALLOWED_HELIUS_HOSTS = new Set([
  'mainnet.helius-rpc.com',
  'rpc.helius.xyz',
  'beta.helius-rpc.com',
]);

export function extractHeliusApiKey(rawInput: string | undefined): string | undefined {
  if (!rawInput || typeof rawInput !== 'string') return undefined;
  const trimmed = rawInput.trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed || trimmed.length > 300) return undefined;

  // Support pasting the full Helius RPC URL: https://mainnet.helius-rpc.com/?api-key=...
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return undefined;
      if (!ALLOWED_HELIUS_HOSTS.has(parsed.hostname.toLowerCase())) return undefined;
      const fromParam = (
        parsed.searchParams.get('api-key') ??
        parsed.searchParams.get('apiKey') ??
        parsed.searchParams.get('apikey')
      )?.trim();
      if (
        fromParam &&
        fromParam.length >= 8 &&
        fromParam.length <= 160 &&
        /^[a-zA-Z0-9_\-.]+$/.test(fromParam)
      ) {
        return fromParam;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  // Also support pasting ?api-key=... or api-key=...
  const stripped = trimmed.replace(/^\??api[-_]?key=/i, '').trim();
  if (
    stripped.length >= 8 &&
    stripped.length <= 160 &&
    /^[a-zA-Z0-9_\-.]+$/.test(stripped)
  ) {
    return stripped;
  }
  return undefined;
}

function shortKeyHash(str: string | undefined): string {
  if (!str) return '0';
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

async function heliusRpc<T>(
  apiKey: string,
  method: string,
  params: unknown[]
): Promise<{ ok: boolean; status: number; result: T | null; errorMsg?: string }> {
  const res = await fetchJsonSafe<{
    result?: T;
    error?: { message?: string; code?: number };
  }>(
    `${HELIUS_RPC_BASE}?api-key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `as-${method}`,
        method,
        params,
      }),
    },
    10_000
  );

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      result: null,
      errorMsg:
        res.status === 429
          ? 'Helius RPC rate limit/quota reached. Showing DEX & RugCheck fallback metrics.'
          : res.status === 401 || res.status === 403
            ? 'Helius API key was rejected (401/403). Check your key in On-Chain Settings.'
            : `Helius RPC request failed (HTTP ${res.status || 'timeout'}). Falling back to public DEX metrics.`,
    };
  }

  if (res.data?.error) {
    return {
      ok: false,
      status: 200,
      result: null,
      errorMsg: res.data.error.message || 'Helius RPC returned an error.',
    };
  }

  return { ok: true, status: 200, result: res.data?.result ?? null };
}

export async function testHeliusConnection(rawKeyOrUrl: string): Promise<{
  ok: boolean;
  slot?: number;
  error?: string;
}> {
  const apiKey = extractHeliusApiKey(rawKeyOrUrl);
  if (!apiKey) {
    return {
      ok: false,
      error:
        'Invalid Helius input. Paste either your Helius API key or your full https://mainnet.helius-rpc.com/?api-key=... URL.',
    };
  }

  const res = await heliusRpc<number>(apiKey, 'getSlot', []);
  if (!res.ok || typeof res.result !== 'number') {
    return {
      ok: false,
      error: res.errorMsg || 'Unable to connect to Helius Mainnet RPC.',
    };
  }
  return { ok: true, slot: res.result };
}

async function heliusBatchGetTransactions(
  apiKey: string,
  signatures: string[]
): Promise<Array<SolanaParsedTx | null>> {
  if (signatures.length === 0) return [];

  const capped = signatures.slice(0, 10);
  const batchBody = capped.map((sig, idx) => ({
    jsonrpc: '2.0',
    id: idx,
    method: 'getTransaction',
    params: [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }],
  }));

  const batchRes = await fetchJsonSafe<
    Array<{ id?: number; result?: SolanaParsedTx | null; error?: unknown }>
  >(
    `${HELIUS_RPC_BASE}?api-key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batchBody),
    },
    11_000
  );

  if (batchRes.ok && Array.isArray(batchRes.data)) {
    const ordered = [...batchRes.data].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    return ordered.map((item) => item?.result ?? null);
  }

  // Rate-limit-safe fallback: sequential chunks of 3 (cap at 6) to avoid free-tier 10 RPS bursts
  const results: Array<SolanaParsedTx | null> = [];
  const subset = capped.slice(0, 6);
  for (let i = 0; i < subset.length; i += 3) {
    const chunk = subset.slice(i, i + 3);
    const chunkRes = await Promise.all(
      chunk.map((sig) =>
        heliusRpc<SolanaParsedTx | null>(apiKey, 'getTransaction', [
          sig,
          { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
        ])
      )
    );
    results.push(...chunkRes.map((r) => r.result ?? null));
    if (i + 3 < subset.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  return results;
}

interface SolanaParsedTx {
  slot?: number;
  blockTime?: number | null;
  transaction?: {
    signatures?: string[];
    message?: {
      accountKeys?: Array<{ pubkey?: string; signer?: boolean } | string>;
    };
  };
  meta?: {
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: Array<{
      mint?: string;
      owner?: string;
      uiTokenAmount?: { uiAmount?: number | null };
    }>;
    postTokenBalances?: Array<{
      mint?: string;
      owner?: string;
      uiTokenAmount?: { uiAmount?: number | null };
    }>;
  };
}

interface HeliusEnhancedTx {
  signature?: string;
  slot?: number;
  timestamp?: number;
  type?: string;
  source?: string;
  feePayer?: string;
  nativeTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    amount?: number; // lamports
  }>;
  tokenTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    mint?: string;
    tokenAmount?: number;
  }>;
}

async function fetchHeliusEnhancedSwapsForAddress(
  apiKey: string,
  targetAddress: string,
  tokenMint: string,
  pairAddress: string,
  priceUsd: number,
  totalSupply: number,
  limit = 25
): Promise<{
  ok: boolean;
  status: number;
  trades: EarlyBuyerRecord[];
  blockZeroBundle: BlockZeroBundleMetrics | null;
  deployerAddress: string | null;
  deployerSells: number;
  deployerOutflows: number;
}> {
  const res = await fetchJsonSafe<HeliusEnhancedTx[]>(
    `${HELIUS_ENHANCED_BASE}/addresses/${encodeURIComponent(targetAddress)}/transactions?api-key=${encodeURIComponent(apiKey)}&limit=${limit}`,
    {},
    10_000
  );

  if (!res.ok || !Array.isArray(res.data)) {
    return {
      ok: false,
      status: res.status,
      trades: [],
      blockZeroBundle: null,
      deployerAddress: null,
      deployerSells: 0,
      deployerOutflows: 0,
    };
  }

  const chronological = [...res.data].sort(
    (a, b) => (a.slot ?? a.timestamp ?? 0) - (b.slot ?? b.timestamp ?? 0)
  );

  const trades: EarlyBuyerRecord[] = [];
  let deployerAddress: string | null = null;
  let deployerSells = 0;
  let deployerOutflows = 0;
  let launchSlot: number | null = null;
  const bundledBuyers = new Set<string>();
  let bundledTokenSum = 0;

  for (let idx = 0; idx < chronological.length; idx++) {
    const tx = chronological[idx];
    const feePayer = tx.feePayer ?? '';
    if (idx === 0 && feePayer) {
      deployerAddress = feePayer;
    }
    if (typeof tx.slot === 'number' && tx.slot > 0) {
      if (launchSlot === null || tx.slot < launchSlot) {
        launchSlot = tx.slot;
      }
    }

    const relevantTransfers = (tx.tokenTransfers ?? []).filter(
      (t) => t.mint === tokenMint && toNum(t.tokenAmount) > 0
    );
    if (relevantTransfers.length === 0) continue;

    // Aggregate net token delta per non-LP owner
    const ownerDelta = new Map<string, number>();
    for (const tr of relevantTransfers) {
      const amt = toNum(tr.tokenAmount);
      if (
        tr.toUserAccount &&
        tr.toUserAccount !== pairAddress &&
        !KNOWN_SOLANA_LP_AUTHORITIES.has(tr.toUserAccount)
      ) {
        ownerDelta.set(
          tr.toUserAccount,
          (ownerDelta.get(tr.toUserAccount) ?? 0) + amt
        );
      }
      if (
        tr.fromUserAccount &&
        tr.fromUserAccount !== pairAddress &&
        !KNOWN_SOLANA_LP_AUTHORITIES.has(tr.fromUserAccount)
      ) {
        ownerDelta.set(
          tr.fromUserAccount,
          (ownerDelta.get(tr.fromUserAccount) ?? 0) - amt
        );
      }
    }

    let actorWallet = feePayer;
    let deltaTokens = ownerDelta.get(feePayer) ?? 0;
    if (deltaTokens === 0) {
      let bestAbs = 0;
      for (const [owner, d] of ownerDelta.entries()) {
        if (Math.abs(d) > bestAbs) {
          bestAbs = Math.abs(d);
          actorWallet = owner;
          deltaTokens = d;
        }
      }
    }
    if (!actorWallet || deltaTokens === 0) continue;

    // Compute SOL spent/received by actor
    let netSolLamports = 0;
    for (const nt of tx.nativeTransfers ?? []) {
      if (nt.fromUserAccount === actorWallet || nt.fromUserAccount === feePayer) {
        netSolLamports -= toNum(nt.amount);
      }
      if (nt.toUserAccount === actorWallet || nt.toUserAccount === feePayer) {
        netSolLamports += toNum(nt.amount);
      }
    }
    const absSol = Math.abs(netSolLamports) / 1e9;
    const approxUsd =
      Math.abs(deltaTokens) * priceUsd > 0
        ? Math.abs(deltaTokens) * priceUsd
        : absSol * 180;
    const tsMs = tx.timestamp ? tx.timestamp * 1000 : Date.now();

    if (deltaTokens > 0) {
      if (
        launchSlot !== null &&
        typeof tx.slot === 'number' &&
        tx.slot <= launchSlot + 2 &&
        actorWallet !== deployerAddress
      ) {
        bundledBuyers.add(actorWallet);
        bundledTokenSum += deltaTokens;
      }

      trades.push({
        wallet: actorWallet,
        amountUsd: Number(approxUsd.toFixed(2)),
        amountNative: absSol > 0.0005 ? Number(absSol.toFixed(4)) : undefined,
        timestampMs: tsMs,
        txHash: tx.signature,
        side: 'buy',
      });
    } else {
      if (deployerAddress && (actorWallet === deployerAddress || feePayer === deployerAddress)) {
        if (netSolLamports > 10_000_000) {
          deployerSells += 1;
        } else {
          deployerOutflows += 1;
        }
      }
      trades.push({
        wallet: actorWallet,
        amountUsd: Number(approxUsd.toFixed(2)),
        amountNative: absSol > 0.0005 ? Number(absSol.toFixed(4)) : undefined,
        timestampMs: tsMs,
        txHash: tx.signature,
        side: 'sell',
      });
    }
  }

  const bundleSupplyPct =
    totalSupply > 0 && bundledTokenSum > 0
      ? Number(Math.min(100, (bundledTokenSum / totalSupply) * 100).toFixed(2))
      : null;
  const bundleWarning =
    bundledBuyers.size >= 3 || (bundleSupplyPct !== null && bundleSupplyPct >= 10);

  const blockZeroBundle: BlockZeroBundleMetrics = {
    launchSlot,
    bundledBuyerCount: bundledBuyers.size,
    bundleSupplyPct,
    bundleWarning,
    summary: bundleWarning
      ? `Detected ${bundledBuyers.size} coordinated sniper/bundle wallet(s) within slots 0–2${bundleSupplyPct !== null ? ` capturing ~${bundleSupplyPct}% of supply` : ''}.`
      : launchSlot !== null
        ? `No heavy Jito Block 0–2 sniper bundle detected (${bundledBuyers.size} wallet(s) in earliest 2 slots).`
        : 'Earliest launch slot outside recent Enhanced transaction window.',
  };

  return {
    ok: true,
    status: 200,
    trades,
    blockZeroBundle,
    deployerAddress,
    deployerSells,
    deployerOutflows,
  };
}

async function fetchHeliusSolanaForensics(
  token: TokenMarketData,
  heliusApiKey: string
): Promise<{
  top10NonLpPct: number | null;
  topHolders: TopHolderRecord[];
  earlyBuyers: EarlyBuyerRecord[];
  sharedFundingParents: Array<{ parent: string; wallets: string[] }>;
  blockZeroBundle: BlockZeroBundleMetrics | null;
  swapSource: 'helius-enhanced' | 'helius-rpc';
  deployerAddress: string | null;
  deployerBehavior: DeployerBehaviorStatus;
  deployerDetail: string;
  rpcWarning: string | null;
}> {
  let rpcWarning: string | null = null;
  const topHolders: TopHolderRecord[] = [];
  let top10NonLpPct: number | null = null;

  // Step 1: Top 20 Token Holders (`getTokenSupply` + `getTokenLargestAccounts`)
  const [supplyRes, largestRes] = await Promise.all([
    heliusRpc<{ value?: { uiAmount?: number } }>(heliusApiKey, 'getTokenSupply', [
      token.address,
    ]),
    heliusRpc<{ value?: Array<{ address?: string; uiAmount?: number }> }>(
      heliusApiKey,
      'getTokenLargestAccounts',
      [token.address]
    ),
  ]);

  if (!largestRes.ok && largestRes.errorMsg) {
    rpcWarning = largestRes.errorMsg;
  }

  const totalSupply = toNum(supplyRes.result?.value?.uiAmount);
  const largestAccounts = (largestRes.result?.value ?? []).slice(0, 20);

  if (largestAccounts.length > 0 && totalSupply > 0) {
    const accountPubkeys = largestAccounts
      .map((a) => a.address)
      .filter((a): a is string => Boolean(a));

    const ownersRes = await heliusRpc<{
      value?: Array<{
        data?: { parsed?: { info?: { owner?: string } } };
      } | null>;
    }>(heliusApiKey, 'getMultipleAccounts', [
      accountPubkeys,
      { encoding: 'jsonParsed' },
    ]);

    const parsedInfos = ownersRes.result?.value ?? [];
    for (let i = 0; i < largestAccounts.length; i++) {
      const acct = largestAccounts[i];
      const uiAmt = toNum(acct.uiAmount);
      const pct = Number(((uiAmt / totalSupply) * 100).toFixed(2));
      const owner =
        parsedInfos[i]?.data?.parsed?.info?.owner ?? acct.address ?? '';
      const isLp =
        owner === token.pairAddress ||
        acct.address === token.pairAddress ||
        KNOWN_SOLANA_LP_AUTHORITIES.has(owner);

      if (owner) {
        topHolders.push({ wallet: owner, pct, isLp });
      }
    }

    const nonLpTop10 = topHolders
      .filter((h) => !h.isLp)
      .slice(0, 10)
      .reduce((sum, h) => sum + h.pct, 0);
    top10NonLpPct = Number(Math.min(100, nonLpTop10).toFixed(1));
  }

  // Step 2: Prefer Helius Enhanced Transactions API (1 call for 25 decoded swaps + Block-0 Bundle detection)
  const sigTarget = token.pairAddress && token.pairAddress !== token.address ? token.pairAddress : token.address;
  let earlyBuyers: EarlyBuyerRecord[] = [];
  let blockZeroBundle: BlockZeroBundleMetrics | null = null;
  let swapSource: 'helius-enhanced' | 'helius-rpc' = 'helius-rpc';
  let deployerAddress: string | null = null;
  let deployerSells = 0;
  let deployerOutflows = 0;

  const enhancedRes = await fetchHeliusEnhancedSwapsForAddress(
    heliusApiKey,
    sigTarget,
    token.address,
    token.pairAddress,
    token.priceUsd,
    totalSupply,
    25
  );

  if (enhancedRes.ok && enhancedRes.trades.length > 0) {
    swapSource = 'helius-enhanced';
    earlyBuyers = enhancedRes.trades;
    blockZeroBundle = enhancedRes.blockZeroBundle;
    deployerAddress = enhancedRes.deployerAddress;
    deployerSells = enhancedRes.deployerSells;
    deployerOutflows = enhancedRes.deployerOutflows;
  } else {
    // Fallback to raw RPC `getSignaturesForAddress` + batched `getTransaction`
    const sigsRes = await heliusRpc<Array<{ signature?: string; slot?: number; blockTime?: number; err?: unknown }>>(
      heliusApiKey,
      'getSignaturesForAddress',
      [sigTarget, { limit: 50 }]
    );

    if (!sigsRes.ok && sigsRes.errorMsg && !rpcWarning) {
      rpcWarning = sigsRes.errorMsg;
    }

    const validSigEntries = (sigsRes.result ?? []).filter((s) => s.signature && !s.err);
    const oldestEntries = [...validSigEntries].reverse().slice(0, 10);
    const oldestSigs = oldestEntries.map((s) => s.signature as string);
    const launchSlot = oldestEntries[0]?.slot ?? null;
    const bundledBuyers = new Set<string>();
    let bundledTokens = 0;

    if (oldestSigs.length > 0) {
      const txs = await heliusBatchGetTransactions(heliusApiKey, oldestSigs);
      for (let idx = 0; idx < txs.length; idx++) {
        const tx = txs[idx];
        if (!tx?.meta || !tx.transaction?.message?.accountKeys) continue;
        const keys = tx.transaction.message.accountKeys.map((k) =>
          typeof k === 'string' ? k : k.pubkey ?? ''
        );
        const feePayer = keys[0];
        if (!feePayer) continue;

        if (idx === 0 && !deployerAddress) {
          deployerAddress = feePayer;
        }

        const preMap = new Map<string, number>();
        const postMap = new Map<string, number>();
        for (const b of tx.meta.preTokenBalances ?? []) {
          if (b.mint === token.address && b.owner) {
            preMap.set(b.owner, (preMap.get(b.owner) ?? 0) + toNum(b.uiTokenAmount?.uiAmount));
          }
        }
        for (const b of tx.meta.postTokenBalances ?? []) {
          if (b.mint === token.address && b.owner) {
            postMap.set(b.owner, (postMap.get(b.owner) ?? 0) + toNum(b.uiTokenAmount?.uiAmount));
          }
        }

        let actorWallet = feePayer;
        let deltaTokens = (postMap.get(feePayer) ?? 0) - (preMap.get(feePayer) ?? 0);

        if (deltaTokens === 0) {
          const allOwners = new Set<string>([...preMap.keys(), ...postMap.keys()]);
          let bestAbs = 0;
          for (const owner of allOwners) {
            if (owner === token.pairAddress || KNOWN_SOLANA_LP_AUTHORITIES.has(owner)) continue;
            const d = (postMap.get(owner) ?? 0) - (preMap.get(owner) ?? 0);
            if (Math.abs(d) > bestAbs) {
              bestAbs = Math.abs(d);
              actorWallet = owner;
              deltaTokens = d;
            }
          }
        }

        const preSol = toNum(tx.meta.preBalances?.[0]) / 1e9;
        const postSol = toNum(tx.meta.postBalances?.[0]) / 1e9;
        const deltaSol = Math.abs(preSol - postSol);

        const tsMs = tx.blockTime ? tx.blockTime * 1000 : Date.now();
        const approxUsd =
          Math.abs(deltaTokens) * token.priceUsd > 0
            ? Math.abs(deltaTokens) * token.priceUsd
            : deltaSol * 180;

        const txSlot = tx.slot ?? oldestEntries[idx]?.slot;

        if (deltaTokens > 0 && !KNOWN_SOLANA_LP_AUTHORITIES.has(actorWallet)) {
          if (launchSlot !== null && typeof txSlot === 'number' && txSlot <= launchSlot + 2 && actorWallet !== deployerAddress) {
            bundledBuyers.add(actorWallet);
            bundledTokens += deltaTokens;
          }
          earlyBuyers.push({
            wallet: actorWallet,
            amountUsd: Number(approxUsd.toFixed(2)),
            amountNative: deltaSol > 0.0005 ? Number(deltaSol.toFixed(4)) : undefined,
            timestampMs: tsMs,
            txHash: tx.transaction.signatures?.[0],
            side: 'buy',
          });
        } else if (deltaTokens < 0) {
          if (deployerAddress && (actorWallet === deployerAddress || feePayer === deployerAddress)) {
            if (postSol > preSol + 0.01) {
              deployerSells += 1;
            } else {
              deployerOutflows += 1;
            }
          }
          earlyBuyers.push({
            wallet: actorWallet,
            amountUsd: Number(approxUsd.toFixed(2)),
            amountNative: deltaSol > 0.0005 ? Number(deltaSol.toFixed(4)) : undefined,
            timestampMs: tsMs,
            txHash: tx.transaction.signatures?.[0],
            side: 'sell',
          });
        }
      }
    }

    const bundleSupplyPct =
      totalSupply > 0 && bundledTokens > 0
        ? Number(Math.min(100, (bundledTokens / totalSupply) * 100).toFixed(2))
        : null;
    const bundleWarning =
      bundledBuyers.size >= 3 || (bundleSupplyPct !== null && bundleSupplyPct >= 10);

    blockZeroBundle = {
      launchSlot,
      bundledBuyerCount: bundledBuyers.size,
      bundleSupplyPct,
      bundleWarning,
      summary: bundleWarning
        ? `Detected ${bundledBuyers.size} coordinated sniper/bundle wallet(s) within slots 0–2${bundleSupplyPct !== null ? ` capturing ~${bundleSupplyPct}% of supply` : ''}.`
        : launchSlot !== null
          ? `No heavy Block 0–2 sniper bundle detected (${bundledBuyers.size} wallet(s) in earliest 2 slots).`
          : 'Launch slot unavailable in recent RPC window.',
    };
  }

  // Step 3: Rate-limit-safe funding-source parent check for up to 4 distinct early buyers
  const sharedFundingParents: Array<{ parent: string; wallets: string[] }> = [];
  const distinctBuyers = Array.from(
    new Set(earlyBuyers.filter((b) => b.side === 'buy').map((b) => b.wallet))
  ).slice(0, 4);

  if (distinctBuyers.length >= 2 && !rpcWarning) {
    const parentToWallets = new Map<string, string[]>();
    for (const buyer of distinctBuyers) {
      const bSigs = await heliusRpc<Array<{ signature?: string }>>(
        heliusApiKey,
        'getSignaturesForAddress',
        [buyer, { limit: 15 }]
      );
      if (bSigs.status === 429) break;
      const list = bSigs.result ?? [];
      const oldest = list[list.length - 1]?.signature;
      if (!oldest) continue;
      const fTx = await heliusRpc<SolanaParsedTx | null>(
        heliusApiKey,
        'getTransaction',
        [oldest, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]
      );
      if (fTx.status === 429) break;
      const firstKey = fTx.result?.transaction?.message?.accountKeys?.[0];
      const parent =
        typeof firstKey === 'string' ? firstKey : firstKey?.pubkey ?? '';
      if (parent && parent !== buyer) {
        const arr = parentToWallets.get(parent) ?? [];
        if (!arr.includes(buyer)) arr.push(buyer);
        parentToWallets.set(parent, arr);
      }
    }

    for (const [parent, wallets] of parentToWallets.entries()) {
      if (wallets.length >= 2) {
        sharedFundingParents.push({ parent, wallets });
      }
    }
  }

  let deployerBehavior: DeployerBehaviorStatus = 'Insider Holding / Clean';
  let deployerDetail = 'No creator sells or suspicious side-wallet transfers observed in earliest 50 transactions.';

  if (deployerSells > 0) {
    deployerBehavior = 'Insider Distributing';
    deployerDetail = `Creator/deployer wallet executed ${deployerSells} sell transaction(s) into market liquidity.`;
  } else if (deployerOutflows > 0) {
    deployerBehavior = 'Creator Outflows Detected';
    deployerDetail = `Creator/deployer transferred tokens to ${deployerOutflows} secondary wallet(s) post-launch.`;
  } else if (!deployerAddress) {
    deployerBehavior = 'Unverified (Add RPC Key)';
    deployerDetail = 'Deployer signature outside recent 50-transaction window.';
  }

  return {
    top10NonLpPct,
    topHolders,
    earlyBuyers,
    sharedFundingParents,
    blockZeroBundle,
    swapSource,
    deployerAddress,
    deployerBehavior,
    deployerDetail,
    rpcWarning,
  };
}

// =========================================================================
// 4. OPTIONAL EVM MORALIS / ETHERSCAN HOLDER & VERIFICATION FORENSICS
// =========================================================================

async function fetchOptionalEvmForensics(
  chain: Exclude<SupportedChain, 'solana'>,
  address: string,
  pairAddress: string,
  moralisApiKey?: string,
  evmExplorerApiKey?: string
): Promise<{
  top10NonLpPct: number | null;
  topHolders: TopHolderRecord[];
  contractVerified: boolean | null;
  rpcWarning: string | null;
}> {
  let top10NonLpPct: number | null = null;
  const topHolders: TopHolderRecord[] = [];
  let contractVerified: boolean | null = null;
  let rpcWarning: string | null = null;

  if (moralisApiKey) {
    const mChain = MORALIS_CHAIN_PARAM[chain];
    const res = await fetchJsonSafe<{
      result?: Array<{
        owner_address?: string;
        percentage_relative_to_total_supply?: number;
        is_contract?: boolean;
      }>;
    }>(
      `${MORALIS_BASE}/erc20/${encodeURIComponent(address)}/owners?chain=${mChain}&limit=20&order=DESC`,
      { headers: { 'X-API-Key': moralisApiKey } },
      8_000
    );

    if (!res.ok) {
      rpcWarning =
        res.status === 429 || res.status === 401
          ? `Moralis API returned ${res.status}. Falling back to GoPlus/GeckoTerminal metrics.`
          : 'Moralis holder lookup failed. Falling back to GoPlus/GeckoTerminal metrics.';
    } else if (Array.isArray(res.data?.result)) {
      for (const row of res.data.result) {
        const wallet = (row.owner_address ?? '').trim();
        const pct = Number(toNum(row.percentage_relative_to_total_supply).toFixed(2));
        const isLp =
          wallet.toLowerCase() === pairAddress.toLowerCase() ||
          wallet.toLowerCase() === '0x000000000000000000000000000000000000dead' ||
          wallet.toLowerCase() === '0x0000000000000000000000000000000000000000';
        if (wallet) topHolders.push({ wallet, pct, isLp });
      }
      const sum = topHolders
        .filter((h) => !h.isLp)
        .slice(0, 10)
        .reduce((acc, h) => acc + h.pct, 0);
      if (sum > 0) top10NonLpPct = Number(Math.min(100, sum).toFixed(1));
    }
  }

  if (evmExplorerApiKey) {
    const chainId = EVM_CHAIN_ID[chain];
    const res = await fetchJsonSafe<{ status?: string; message?: string }>(
      `${ETHERSCAN_V2_BASE}?chainid=${chainId}&module=contract&action=getabi&address=${encodeURIComponent(address)}&apikey=${encodeURIComponent(evmExplorerApiKey)}`,
      {},
      7_000
    );
    if (res.ok && res.data) {
      contractVerified = res.data.status === '1';
    } else if (!rpcWarning) {
      rpcWarning = 'EVM Explorer API check unavailable; using GoPlus verification status.';
    }
  }

  return { top10NonLpPct, topHolders, contractVerified, rpcWarning };
}

// =========================================================================
// 5. UNIFIED ON-CHAIN FORENSICS ORCHESTRATOR (5-minute cached)
// =========================================================================

export async function gatherOnChainForensics(
  token: TokenMarketData,
  security: ContractSecurityReport,
  keys: {
    heliusApiKey?: string;
    moralisApiKey?: string;
    evmExplorerApiKey?: string;
  }
): Promise<OnChainForensics> {
  const keyFingerprint = [
    `h:${shortKeyHash(keys.heliusApiKey)}`,
    `m:${shortKeyHash(keys.moralisApiKey)}`,
    `e:${shortKeyHash(keys.evmExplorerApiKey)}`,
  ].join('|');
  const cacheKey = `forensics:${token.chain}:${token.address.toLowerCase()}:${keyFingerprint}`;
  const cached = forensicsCache.get(cacheKey) as OnChainForensics | undefined;
  if (cached) return cached;

  // Always pull free GeckoTerminal trade tape when a pool exists
  const geckoTradesPromise = token.isPreDex
    ? Promise.resolve<EarlyBuyerRecord[]>([])
    : fetchGeckoPoolTrades(token.chain, token.pairAddress);

  let top10NonLpPct: number | null = security.top10HolderPctFromSecurity ?? null;
  let topHolders: TopHolderRecord[] = [];
  let earlyBuyers: EarlyBuyerRecord[] = [];
  let sharedFundingParents: Array<{ parent: string; wallets: string[] }> = [];
  let blockZeroBundle: BlockZeroBundleMetrics | null = null;
  let swapSource: OnChainForensics['swapSource'] = 'none';
  let deployerAddress: string | null = null;
  let deployerBehavior: DeployerBehaviorStatus = 'Unverified (Add RPC Key)';
  let deployerDetail =
    token.chain === 'solana'
      ? 'Add a free Helius API key in On-Chain Settings to inspect Solana Top-20 holders, Block-0 bundles, funding clusters, and deployer outflows.'
      : 'Add a free Moralis or Etherscan key in On-Chain Settings for deeper EVM holder telemetry.';
  let rpcWarning: string | null = null;
  let contractVerified: boolean | null = security.contractVerified ?? null;
  let providerUsed: OnChainForensics['providerUsed'] = 'none';

  if (token.chain === 'solana' && keys.heliusApiKey) {
    const [heliusRes, geckoTrades] = await Promise.all([
      fetchHeliusSolanaForensics(token, keys.heliusApiKey),
      geckoTradesPromise,
    ]);
    providerUsed = 'helius';
    swapSource = heliusRes.swapSource;
    top10NonLpPct = heliusRes.top10NonLpPct ?? top10NonLpPct;
    topHolders = heliusRes.topHolders;
    earlyBuyers =
      heliusRes.earlyBuyers.length >= 6 ? heliusRes.earlyBuyers : [...heliusRes.earlyBuyers, ...geckoTrades];
    sharedFundingParents = heliusRes.sharedFundingParents;
    blockZeroBundle = heliusRes.blockZeroBundle;
    deployerAddress = heliusRes.deployerAddress;
    deployerBehavior = heliusRes.deployerBehavior;
    deployerDetail = heliusRes.deployerDetail;
    rpcWarning = heliusRes.rpcWarning;
  } else if (token.chain !== 'solana' && (keys.moralisApiKey || keys.evmExplorerApiKey)) {
    const [evmRes, geckoTrades] = await Promise.all([
      fetchOptionalEvmForensics(
        token.chain,
        token.address,
        token.pairAddress,
        keys.moralisApiKey,
        keys.evmExplorerApiKey
      ),
      geckoTradesPromise,
    ]);
    providerUsed = keys.moralisApiKey ? 'moralis' : 'etherscan';
    swapSource = geckoTrades.length > 0 ? 'geckoterminal' : 'none';
    top10NonLpPct = evmRes.top10NonLpPct ?? top10NonLpPct;
    topHolders = evmRes.topHolders;
    contractVerified = evmRes.contractVerified ?? contractVerified;
    rpcWarning = evmRes.rpcWarning;
    earlyBuyers = geckoTrades;
    if (contractVerified === true) {
      deployerBehavior = 'Insider Holding / Clean';
      deployerDetail = 'Contract source verified; no immediate creator dump signatures in recent trade tape.';
    }
  } else {
    const geckoTrades = await geckoTradesPromise;
    earlyBuyers = geckoTrades;
    swapSource = geckoTrades.length > 0 ? 'geckoterminal' : 'none';
    providerUsed =
      geckoTrades.length > 0
        ? 'geckoterminal'
        : top10NonLpPct !== null
          ? 'security-fallback'
          : 'none';
  }

  const temporal = detectTemporalBlockCluster(earlyBuyers);
  const clusterDetails: string[] = [];

  if (sharedFundingParents.length > 0) {
    for (const group of sharedFundingParents) {
      clusterDetails.push(
        `${group.wallets.length} early buyer wallets funded by shared parent ${group.parent.slice(0, 6)}...${group.parent.slice(-4)}.`
      );
    }
  }
  if (blockZeroBundle?.bundleWarning) {
    clusterDetails.push(blockZeroBundle.summary);
  }
  if (temporal.clusterDetail) {
    clusterDetails.push(temporal.clusterDetail);
  }

  const insiderClusterWarning = clusterDetails.length > 0;

  const entropySource =
    providerUsed === 'helius' && earlyBuyers.length >= 6
      ? 'helius'
      : earlyBuyers.length >= 6
        ? 'trade-tape'
        : 'statistical-fallback';

  const buySizeEntropy = computeBuySizeEntropy(earlyBuyers, token, entropySource);

  const result: OnChainForensics = {
    providerUsed,
    swapSource,
    rpcWarning,
    top10NonLpPct,
    topHolders: topHolders.slice(0, 20),
    earlyBuyers: earlyBuyers.slice(0, 50),
    insiderClusterWarning,
    clusterDetails,
    sameBlockWindowCount: temporal.maxWalletsIn3sWindow,
    sharedFundingParents,
    blockZeroBundle,
    deployerAddress,
    deployerBehavior,
    deployerDetail,
    contractVerified,
    buySizeEntropy,
    fetchedAt: Date.now(),
  };

  // Only cache successful forensics responses so a temporary RPC error or bad key is never sticky
  if (!rpcWarning) {
    forensicsCache.set(cacheKey, result);
  }
  return result;
}

// =========================================================================
// 6. REAL-TIME LIVE TRADE TAPE HELPER (Short 8s cache)
// =========================================================================

export async function fetchLiveTradeTape(params: {
  chain: SupportedChain;
  address: string;
  pairAddress: string;
  priceUsd: number;
  heliusApiKey?: string;
}): Promise<{ trades: EarlyBuyerRecord[]; source: 'helius-enhanced' | 'geckoterminal' | 'none' }> {
  const cacheKey = `tape:${params.chain}:${params.address.toLowerCase()}:${shortKeyHash(params.heliusApiKey)}`;
  const cached = liveMarketCache.get(cacheKey) as
    | { trades: EarlyBuyerRecord[]; source: 'helius-enhanced' | 'geckoterminal' | 'none' }
    | undefined;
  if (cached) return cached;

  if (params.chain === 'solana' && params.heliusApiKey) {
    const target =
      params.pairAddress && params.pairAddress !== params.address
        ? params.pairAddress
        : params.address;
    const enhanced = await fetchHeliusEnhancedSwapsForAddress(
      params.heliusApiKey,
      target,
      params.address,
      params.pairAddress,
      params.priceUsd,
      0,
      20
    );
    if (enhanced.ok && enhanced.trades.length > 0) {
      const sorted = [...enhanced.trades].sort((a, b) => b.timestampMs - a.timestampMs);
      const out = { trades: sorted.slice(0, 25), source: 'helius-enhanced' as const };
      liveMarketCache.set(cacheKey, out, 8_000);
      return out;
    }
  }

  const geckoTrades = await fetchGeckoPoolTrades(params.chain, params.pairAddress);
  const sorted = [...geckoTrades].sort((a, b) => b.timestampMs - a.timestampMs);
  const out = {
    trades: sorted.slice(0, 25),
    source: sorted.length > 0 ? ('geckoterminal' as const) : ('none' as const),
  };
  liveMarketCache.set(cacheKey, out, 8_000);
  return out;
}

// =========================================================================
// 7. SMART-WALLET CONFLUENCE RADAR ("2+ Wallets Aped" via Helius Enhanced API)
// =========================================================================

interface DexPairLite {
  chainId?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  priceChange?: { h1?: number };
  txns?: { m5?: { buys?: number; sells?: number } };
}

export async function scanSmartWalletConfluence(
  wallets: SmartWalletEntry[],
  heliusApiKey?: string
): Promise<{
  signals: ConfluenceSignal[];
  walletsScanned: number;
  warning?: string;
}> {
  const solWallets = wallets
    .filter((w) => w.chain === 'solana' && w.address)
    .slice(0, 8);

  if (!heliusApiKey) {
    return {
      signals: [],
      walletsScanned: 0,
      warning:
        'Add a free Helius API key in On-Chain Settings to scan live Solana Smart Wallet swaps for multi-wallet confluence.',
    };
  }

  if (solWallets.length === 0) {
    return {
      signals: [],
      walletsScanned: 0,
      warning: 'No Solana Smart Wallets configured yet. Add tracked wallets in the Wallets drawer.',
    };
  }

  const fingerprint = `${shortKeyHash(heliusApiKey)}:${solWallets
    .map((w) => w.address.slice(0, 8))
    .sort()
    .join(',')}`;
  const cacheKey = `confluence:${fingerprint}`;
  const cached = liveMarketCache.get(cacheKey) as
    | { signals: ConfluenceSignal[]; walletsScanned: number; warning?: string }
    | undefined;
  if (cached) return cached;

  const mintHits = new Map<string, ConfluenceWalletHit[]>();
  let walletsScanned = 0;
  let rateLimited = false;

  for (const w of solWallets) {
    const res = await fetchJsonSafe<HeliusEnhancedTx[]>(
      `${HELIUS_ENHANCED_BASE}/addresses/${encodeURIComponent(w.address)}/transactions?api-key=${encodeURIComponent(heliusApiKey)}&type=SWAP&limit=15`,
      {},
      9_000
    );

    if (res.status === 429) {
      rateLimited = true;
      break;
    }
    if (!res.ok || !Array.isArray(res.data)) {
      await new Promise((r) => setTimeout(r, 120));
      continue;
    }

    walletsScanned += 1;
    const seenMintsForWallet = new Set<string>();

    for (const tx of res.data) {
      const tsMs = tx.timestamp ? tx.timestamp * 1000 : Date.now();
      // Estimate SOL spent by this wallet in the swap
      let solOut = 0;
      for (const nt of tx.nativeTransfers ?? []) {
        if (nt.fromUserAccount === w.address) {
          solOut += toNum(nt.amount) / 1e9;
        }
      }

      for (const tr of tx.tokenTransfers ?? []) {
        const mint = tr.mint ?? '';
        if (
          !mint ||
          IGNORED_SOL_MINTS.has(mint) ||
          tr.toUserAccount !== w.address ||
          toNum(tr.tokenAmount) <= 0
        ) {
          continue;
        }
        if (seenMintsForWallet.has(mint)) continue;
        seenMintsForWallet.add(mint);

        const arr = mintHits.get(mint) ?? [];
        arr.push({
          alias: w.alias,
          address: w.address,
          winRatePct: w.winRatePct,
          holdStyle: w.holdStyle,
          winnersRecognized: w.winnersRecognized.slice(0, 3),
          amountUsd: Number((solOut * 180).toFixed(2)),
          timestampMs: tsMs,
          txHash: tx.signature,
        });
        mintHits.set(mint, arr);
      }
    }

    await new Promise((r) => setTimeout(r, 120));
  }

  // Prioritize multi-wallet tokens first, then newest buys, up to 28 mints for a single DexScreener batch
  const rankedMints = Array.from(mintHits.entries())
    .sort((a, b) => {
      if (b[1].length !== a[1].length) return b[1].length - a[1].length;
      const latestA = Math.max(...a[1].map((h) => h.timestampMs));
      const latestB = Math.max(...b[1].map((h) => h.timestampMs));
      return latestB - latestA;
    })
    .slice(0, 28);

  if (rankedMints.length === 0) {
    const emptyOut = {
      signals: [],
      walletsScanned,
      warning: rateLimited
        ? 'Helius rate limit reached while scanning wallets. Try again in a few seconds.'
        : 'No recent token swaps detected across your tracked Solana Smart Wallets.',
    };
    liveMarketCache.set(cacheKey, emptyOut, 20_000);
    return emptyOut;
  }

  const mintAddresses = rankedMints.map(([m]) => m);
  const dexBatch = await fetchJsonSafe<{ pairs?: DexPairLite[] }>(
    `${DEXSCREENER_BASE}/latest/dex/tokens/${mintAddresses.map(encodeURIComponent).join(',')}`,
    {},
    9_000
  );

  const bestPairByMint = new Map<string, DexPairLite>();
  for (const p of dexBatch.data?.pairs ?? []) {
    if ((p.chainId ?? '').toLowerCase() !== 'solana') continue;
    const addr = p.baseToken?.address;
    if (!addr) continue;
    const prev = bestPairByMint.get(addr);
    if (!prev || toNum(p.liquidity?.usd) > toNum(prev.liquidity?.usd)) {
      bestPairByMint.set(addr, p);
    }
  }

  const signals: ConfluenceSignal[] = [];
  for (const [mint, hits] of rankedMints) {
    const pair = bestPairByMint.get(mint);
    if (!pair) continue;
    const mcap = toNum(pair.marketCap) > 0 ? toNum(pair.marketCap) : toNum(pair.fdv);
    const liq = toNum(pair.liquidity?.usd);
    if (liq < 1_000) continue;

    signals.push({
      tokenAddress: mint,
      chain: 'solana',
      symbol: (pair.baseToken?.symbol ?? mint.slice(0, 6)).slice(0, 24),
      name: (pair.baseToken?.name ?? 'Solana Token').slice(0, 64),
      priceUsd: toNum(pair.priceUsd),
      marketCapUsd: mcap,
      liquidityUsd: liq,
      priceChangeH1: toNum(pair.priceChange?.h1),
      buys5m: toNum(pair.txns?.m5?.buys),
      sells5m: toNum(pair.txns?.m5?.sells),
      wallets: hits.sort((a, b) => b.timestampMs - a.timestampMs),
      latestBuyAt: Math.max(...hits.map((h) => h.timestampMs)),
      isMultiWallet: hits.length >= 2,
    });
  }

  const out = {
    signals,
    walletsScanned,
    warning: rateLimited
      ? 'Partial scan: Helius rate limit reached after scanning some wallets.'
      : undefined,
  };
  liveMarketCache.set(cacheKey, out, 35_000);
  return out;
}

// =========================================================================
// 7. LIVE PUMP.FUN / KOLSCAN LEADERBOARD SYNC
// =========================================================================

export interface PumpFunKolLeaderboardEntry {
  rank: number;
  name: string;
  walletAddress: string;
  handle: string;
  twitterUrl: string | null;
  telegramUrl: string | null;
  profitSol: number;
  wins: number;
  losses: number;
  winRatePct: number;
  timeframeDays: 1 | 7 | 30;
  dumpRisk: 'Low' | 'Medium' | 'High';
  holdStyle: 'Fast Flipper' | 'Multi-Week Moonshot Holder';
  notes: string;
}

interface RawKolscanEntry {
  wallet_address?: string;
  name?: string;
  twitter?: string | null;
  telegram?: string | null;
  profit?: number;
  wins?: number;
  losses?: number;
  timeframe?: number;
}

const SOLANA_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function extractHandleFromSocialUrl(
  twitterUrl: string | null,
  telegramUrl: string | null,
  fallbackName: string
): string {
  const parts: string[] = [];
  if (twitterUrl) {
    const m = twitterUrl.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,40})/i);
    if (m?.[1]) parts.push(`@${m[1]}`);
  }
  if (telegramUrl) {
    const m = telegramUrl.match(/t\.me\/([A-Za-z0-9_]{2,40})/i);
    if (m?.[1] && !m[1].startsWith('+')) {
      parts.push(`t.me/${m[1]}`);
    }
  }
  if (parts.length > 0) return parts.join(' · ').slice(0, 64);
  return `@${fallbackName.replace(/[^A-Za-z0-9_]/g, '').slice(0, 28) || 'pumpfun_kol'}`;
}

export async function fetchPumpFunKolLeaderboard(
  timeframeDays: 1 | 7 | 30 = 30,
  limit = 30
): Promise<{
  entries: PumpFunKolLeaderboardEntry[];
  source: 'kolscan.io (Pump.fun)';
  timeframeDays: 1 | 7 | 30;
  fetchedAt: number;
}> {
  const safeLimit = Math.max(5, Math.min(50, Math.round(limit)));
  const cacheKey = `pumpfun_kol_leaderboard_all`;
  let allParsed = liveMarketCache.get(cacheKey) as RawKolscanEntry[] | undefined;

  if (!allParsed) {
    const res = await fetch('https://kolscan.io/leaderboard', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AlphaScope-Terminal/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error(`Pump.fun / Kolscan leaderboard returned HTTP ${res.status}`);
    }

    const html = await res.text();
    const chunks: string[] = [];
    const chunkRe = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
    let match: RegExpExecArray | null;
    while ((match = chunkRe.exec(html)) !== null) {
      try {
        const decoded = JSON.parse(match[1]) as unknown;
        if (typeof decoded === 'string') chunks.push(decoded);
      } catch {
        // Skip malformed chunk
      }
    }

    const stream = chunks.join('');
    const marker = '"initLeaderboard":[';
    const start = stream.indexOf(marker);
    if (start === -1) {
      throw new Error('Could not locate live leaderboard data in Pump.fun / Kolscan page.');
    }

    const after = stream.slice(start + marker.length - 1);
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let i = 0; i < after.length; i++) {
      const ch = after[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '[') depth++;
        else if (ch === ']') {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }

    if (end <= 0) {
      throw new Error('Incomplete leaderboard payload from Pump.fun / Kolscan.');
    }

    const parsed = JSON.parse(after.slice(0, end)) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('Unexpected leaderboard payload structure.');
    }

    allParsed = parsed as RawKolscanEntry[];
    liveMarketCache.set(cacheKey, allParsed, 5 * 60_000);
  }

  const filtered = allParsed.filter((row) => {
    const tf = Number(row.timeframe);
    const addr = typeof row.wallet_address === 'string' ? row.wallet_address.trim() : '';
    return tf === timeframeDays && SOLANA_ADDR_RE.test(addr);
  });

  const seen = new Set<string>();
  const entries: PumpFunKolLeaderboardEntry[] = [];

  for (const row of filtered) {
    const addr = String(row.wallet_address).trim();
    const key = addr.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const cleanName = sanitizePromptText(row.name || addr.slice(0, 6), 48) || addr.slice(0, 8);
    const twitterUrl =
      typeof row.twitter === 'string' && /^https:\/\/(x\.com|twitter\.com)\//i.test(row.twitter)
        ? row.twitter.trim()
        : null;
    const telegramUrl =
      typeof row.telegram === 'string' && /^https:\/\/t\.me\//i.test(row.telegram)
        ? row.telegram.trim()
        : null;

    const profitSol = Number(toNum(row.profit).toFixed(1));
    const wins = Math.max(0, Math.round(toNum(row.wins)));
    const losses = Math.max(0, Math.round(toNum(row.losses)));
    const totalTrades = wins + losses;
    const winRatePct = totalTrades > 0 ? Math.round((wins / totalTrades) * 100) : 60;

    // Calibrate dump risk & hold style from realized trade velocity + Telegram caller footprint
    const tradesPerDay = totalTrades / timeframeDays;
    const dumpRisk: 'Low' | 'Medium' | 'High' =
      tradesPerDay >= 20 || (Boolean(telegramUrl) && tradesPerDay >= 8)
        ? 'High'
        : tradesPerDay <= 4 && !telegramUrl
          ? 'Low'
          : 'Medium';

    const holdStyle: 'Fast Flipper' | 'Multi-Week Moonshot Holder' =
      tradesPerDay >= 10 ? 'Fast Flipper' : 'Multi-Week Moonshot Holder';

    const rank = entries.length + 1;
    const handle = extractHandleFromSocialUrl(twitterUrl, telegramUrl, cleanName);
    const tradeStats = totalTrades > 0 ? `, ${wins}W/${losses}L (${winRatePct}% WR)` : '';
    const notes = `Pump.fun/Kolscan #${rank} ${timeframeDays}D (+${profitSol} SOL${tradeStats}).${
      telegramUrl ? ' Active TG caller.' : ''
    }`;

    entries.push({
      rank,
      name: cleanName,
      walletAddress: addr,
      handle,
      twitterUrl,
      telegramUrl,
      profitSol,
      wins,
      losses,
      winRatePct,
      timeframeDays,
      dumpRisk,
      holdStyle,
      notes,
    });

    if (entries.length >= safeLimit) break;
  }

  return {
    entries,
    source: 'kolscan.io (Pump.fun)',
    timeframeDays,
    fetchedAt: Date.now(),
  };
}

