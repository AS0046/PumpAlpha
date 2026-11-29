import type {
  AlertInboxItem,
  AlertSettings,
  AuditedTokenRecord,
  AutoBotLogEntry,
  AutoPaperRiskControls,
  AutoPaperStrategyConfig,
  BacktestRunResult,
  ChainFilter,
  CustomAlertRule,
  DumpRiskRating,
  EntryFeatureSnapshot,
  HistoricalBenchmark,
  HoldStyle,
  KolEntry,
  LabeledTrainingExample,
  LifecycleStage,
  OnChainSettings,
  PaperTradeEntry,
  PaperTradeExitReason,
  PaperTradeStatus,
  PersistedState,
  PinnedMonitorItem,
  PostExitVerdict,
  ScannerPresetId,
  SignalVerdict,
  SmartWalletEntry,
  StrategyImprovementRecord,
  StrategyProfileId,
  StrategyProfilesMap,
  SupportedChain,
  TradeHorizon,
  TradeOutcomeLabel,
  UserSettings,
  WatchlistItem,
} from '../types/alphascope.ts';
import {
  createDefaultProfilesMap,
  createDefaultRiskControls,
  DEFAULT_AUTO_PAPER_CONFIG,
  DEFAULT_PROFILE_CONFIGS,
  DEFAULT_RISK_CONTROLS,
  normalizeWeights,
  STRATEGY_PROFILE_IDS,
  STRATEGY_PROFILE_META,
} from './strategyEngine.ts';
import {
  DEFAULT_BENCHMARKS,
  DEFAULT_KOLS,
  DEFAULT_SMART_WALLETS,
  LEGACY_PLACEHOLDER_KOL_HANDLES,
  LEGACY_PLACEHOLDER_SOL_WALLET_IDS,
} from './seeds.ts';
import { formatUsdCompact, isSafeHttpUrl } from './format.ts';

const STORAGE_KEY_V2 = 'alphascope_state_v2';
const STORAGE_KEY_V1 = 'alphascope_state_v1';
const MAX_HISTORY_ITEMS = 50;
const MAX_WATCHLIST_ITEMS = 100;
const MAX_SMART_WALLETS = 250;
const MAX_KOLS = 100;
const MAX_BENCHMARKS = 50;
const MAX_PINNED_MONITOR = 12;

const MAX_PAPER_TRADES = 120;

const VALID_CHAINS = new Set<SupportedChain>(['solana', 'base', 'ethereum', 'bsc']);
const VALID_CHAIN_FILTERS = new Set<ChainFilter>(['all', 'solana', 'base', 'ethereum', 'bsc']);
const VALID_HOLD_STYLES = new Set<HoldStyle>([
  'Fast Flipper',
  'Multi-Week Moonshot Holder',
]);
const VALID_DUMP_RISKS = new Set<DumpRiskRating>(['Low', 'Medium', 'High']);
const VALID_PRESETS = new Set<ScannerPresetId>([
  'all',
  'stealth',
  'high-entropy',
  'safety-pass',
  'dex-paid',
]);
const VALID_PAPER_STATUSES = new Set<PaperTradeStatus>(['open', 'closed', 'invalidated']);
const VALID_LIFECYCLES = new Set<LifecycleStage>([
  'Stealth Accumulation',
  'Smart Money Discovery',
  'KOL / Momentum Ignition',
  'Late Distribution / Exit Risk',
]);
const EVM_REGEX = /^0x[a-fA-F0-9]{40}$/;
const SOL_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidWalletAddr(addr: string): boolean {
  return EVM_REGEX.test(addr) || SOL_REGEX.test(addr);
}

export const DEFAULT_SETTINGS: UserSettings = {
  defaultChain: 'solana',
  minLiquidityUsd: 10_000,
  maxMarketCapUsd: 1_000_000,
  autoAnalyzeOnSelect: true,
  scannerPreset: 'all',
  minBuys5mFilter: 0,
  maxPairAgeHoursFilter: 0,
  riskAccountUsd: 100,
  riskPctPerTrade: 5,
};

export const DEFAULT_ALERT_RULES: CustomAlertRule[] = [
  {
    id: 'rule-stealth-alpha',
    name: 'Stealth Organic Runner (<$300K)',
    enabled: true,
    chain: 'all',
    maxMarketCapUsd: 300_000,
    minLiquidityUsd: 18_000,
    minEntropy: 0.65,
    minDemandScore: 68,
    requireSafetyPass: true,
    minBuys5m: 5,
    createdAt: 1730000000000,
  },
  {
    id: 'rule-sol-ignition',
    name: 'Solana Ignition Breakout',
    enabled: false,
    chain: 'solana',
    maxMarketCapUsd: 650_000,
    minLiquidityUsd: 25_000,
    minEntropy: 0.55,
    minDemandScore: 74,
    requireSafetyPass: true,
    minBuys5m: 12,
    createdAt: 1730000000001,
  },
];

export const DEFAULT_ONCHAIN_SETTINGS: OnChainSettings = {
  heliusApiKey: '',
  moralisApiKey: '',
  evmExplorerApiKey: '',
};

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  soundEnabled: true,
  browserNotificationsEnabled: false,
  discordWebhookUrl: '',
  telegramBotToken: '',
  telegramChatId: '',
  alertOnInvalidation: true,
  alertOnSmartConfluence: true,
};

export function getDefaultState(): PersistedState {
  const defaultProfiles = createDefaultProfilesMap();
  return {
    version: 2,
    settings: { ...DEFAULT_SETTINGS },
    onChainSettings: { ...DEFAULT_ONCHAIN_SETTINGS },
    alertSettings: { ...DEFAULT_ALERT_SETTINGS },
    watchlist: [],
    scanHistory: [],
    smartWallets: DEFAULT_SMART_WALLETS.map((w) => ({
      ...w,
      winnersRecognized: [...w.winnersRecognized],
    })),
    kols: DEFAULT_KOLS.map((k) => ({ ...k, wallets: [...k.wallets] })),
    benchmarks: DEFAULT_BENCHMARKS.map((b) => ({ ...b })),
    pinnedMonitor: [],
    paperTrades: [],
    alertRules: DEFAULT_ALERT_RULES.map((r) => ({ ...r })),
    alertInbox: [],
    autoPaperConfig: {
      ...defaultProfiles.emerging,
      weights: { ...defaultProfiles.emerging.weights },
    },
    strategyProfiles: defaultProfiles,
    riskControls: createDefaultRiskControls(),
    botActivityLog: [],
    strategyHistory: [],
    trainingExamples: [],
    lastBacktest: null,
  };
}

function sanitizeSettings(raw: unknown): UserSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const defaultChain = VALID_CHAIN_FILTERS.has(obj.defaultChain as ChainFilter)
    ? (obj.defaultChain as ChainFilter)
    : DEFAULT_SETTINGS.defaultChain;
  const minLiq =
    typeof obj.minLiquidityUsd === 'number' &&
    Number.isFinite(obj.minLiquidityUsd) &&
    obj.minLiquidityUsd >= 10_000 &&
    obj.minLiquidityUsd <= 500_000
      ? obj.minLiquidityUsd
      : DEFAULT_SETTINGS.minLiquidityUsd;
  const maxMcap =
    typeof obj.maxMarketCapUsd === 'number' &&
    Number.isFinite(obj.maxMarketCapUsd) &&
    obj.maxMarketCapUsd >= 50_000 &&
    obj.maxMarketCapUsd <= 1_000_000
      ? obj.maxMarketCapUsd
      : DEFAULT_SETTINGS.maxMarketCapUsd;
  const autoAnalyzeOnSelect =
    typeof obj.autoAnalyzeOnSelect === 'boolean'
      ? obj.autoAnalyzeOnSelect
      : DEFAULT_SETTINGS.autoAnalyzeOnSelect;

  const scannerPreset = VALID_PRESETS.has(obj.scannerPreset as ScannerPresetId)
    ? (obj.scannerPreset as ScannerPresetId)
    : 'all';
  const minBuys5mFilter =
    typeof obj.minBuys5mFilter === 'number' &&
    Number.isFinite(obj.minBuys5mFilter) &&
    obj.minBuys5mFilter >= 0 &&
    obj.minBuys5mFilter <= 500
      ? Math.round(obj.minBuys5mFilter)
      : 0;
  const maxPairAgeHoursFilter =
    typeof obj.maxPairAgeHoursFilter === 'number' &&
    Number.isFinite(obj.maxPairAgeHoursFilter) &&
    obj.maxPairAgeHoursFilter >= 0 &&
    obj.maxPairAgeHoursFilter <= 720
      ? Math.round(obj.maxPairAgeHoursFilter)
      : 0;

  const riskAccountUsd =
    typeof obj.riskAccountUsd === 'number' &&
    Number.isFinite(obj.riskAccountUsd) &&
    obj.riskAccountUsd >= 10 &&
    obj.riskAccountUsd <= 10_000_000
      ? obj.riskAccountUsd
      : DEFAULT_SETTINGS.riskAccountUsd;
  const riskPctPerTrade =
    typeof obj.riskPctPerTrade === 'number' &&
    Number.isFinite(obj.riskPctPerTrade) &&
    obj.riskPctPerTrade >= 0.25 &&
    obj.riskPctPerTrade <= 100
      ? obj.riskPctPerTrade
      : DEFAULT_SETTINGS.riskPctPerTrade;

  return {
    defaultChain,
    minLiquidityUsd: minLiq,
    maxMarketCapUsd: maxMcap,
    autoAnalyzeOnSelect,
    scannerPreset,
    minBuys5mFilter,
    maxPairAgeHoursFilter,
    riskAccountUsd,
    riskPctPerTrade,
  };
}

function sanitizeAlertSettings(raw: unknown): AlertSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ALERT_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const cleanStr = (v: unknown, maxLen: number) =>
    typeof v === 'string' ? v.trim().slice(0, maxLen) : '';
  return {
    soundEnabled:
      typeof obj.soundEnabled === 'boolean'
        ? obj.soundEnabled
        : DEFAULT_ALERT_SETTINGS.soundEnabled,
    browserNotificationsEnabled:
      typeof obj.browserNotificationsEnabled === 'boolean'
        ? obj.browserNotificationsEnabled
        : DEFAULT_ALERT_SETTINGS.browserNotificationsEnabled,
    discordWebhookUrl: cleanStr(obj.discordWebhookUrl, 300),
    telegramBotToken: cleanStr(obj.telegramBotToken, 160),
    telegramChatId: cleanStr(obj.telegramChatId, 64),
    alertOnInvalidation:
      typeof obj.alertOnInvalidation === 'boolean'
        ? obj.alertOnInvalidation
        : DEFAULT_ALERT_SETTINGS.alertOnInvalidation,
    alertOnSmartConfluence:
      typeof obj.alertOnSmartConfluence === 'boolean'
        ? obj.alertOnSmartConfluence
        : DEFAULT_ALERT_SETTINGS.alertOnSmartConfluence,
  };
}

const ALLOWED_HELIUS_HOSTS = new Set([
  'mainnet.helius-rpc.com',
  'rpc.helius.xyz',
  'beta.helius-rpc.com',
]);

export interface HeliusKeyStatus {
  valid: boolean;
  mode: 'empty' | 'url' | 'key' | 'invalid';
  extractedKey?: string;
}

export function parseHeliusKeyStatus(raw: string): HeliusKeyStatus {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) {
    return { valid: false, mode: 'empty' };
  }

  // Case 1: Full Helius RPC URL (e.g. https://mainnet.helius-rpc.com/?api-key=...)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        ALLOWED_HELIUS_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        const paramKey =
          parsed.searchParams.get('api-key') ??
          parsed.searchParams.get('apiKey') ??
          parsed.searchParams.get('apikey');
        if (
          paramKey &&
          paramKey.length >= 8 &&
          paramKey.length <= 160 &&
          /^[a-zA-Z0-9_\-.]+$/.test(paramKey)
        ) {
          return { valid: true, mode: 'url', extractedKey: paramKey };
        }
      }
    } catch {
      return { valid: false, mode: 'invalid' };
    }
    return { valid: false, mode: 'invalid' };
  }

  // Case 2: Query fragment like ?api-key=... or api-key=...
  const stripped = trimmed.replace(/^\??api[-_]?key=/i, '');
  if (
    stripped.length >= 8 &&
    stripped.length <= 160 &&
    /^[a-zA-Z0-9_\-.]+$/.test(stripped)
  ) {
    return {
      valid: true,
      mode: stripped !== trimmed ? 'url' : 'key',
      extractedKey: stripped,
    };
  }

  return { valid: false, mode: 'invalid' };
}

function sanitizeOnChainSettings(raw: unknown): OnChainSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ONCHAIN_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const cleanKey = (v: unknown) =>
    typeof v === 'string' ? v.trim().slice(0, 300) : '';
  return {
    heliusApiKey: cleanKey(obj.heliusApiKey),
    moralisApiKey: cleanKey(obj.moralisApiKey),
    evmExplorerApiKey: cleanKey(obj.evmExplorerApiKey),
  };
}

function sanitizeWatchlist(raw: unknown): WatchlistItem[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: WatchlistItem[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.address !== 'string' ||
      !isValidWalletAddr(obj.address) ||
      !VALID_CHAINS.has(obj.chain as SupportedChain) ||
      typeof obj.symbol !== 'string' ||
      typeof obj.name !== 'string'
    ) {
      continue;
    }
    const key = `${obj.chain}:${obj.address.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    cleaned.push({
      address: obj.address,
      chain: obj.chain as SupportedChain,
      symbol: obj.symbol.slice(0, 32),
      name: obj.name.slice(0, 80),
      addedAt: typeof obj.addedAt === 'number' ? obj.addedAt : Date.now(),
      lastPriceUsd: typeof obj.lastPriceUsd === 'number' ? obj.lastPriceUsd : undefined,
      lastMarketCapUsd:
        typeof obj.lastMarketCapUsd === 'number' ? obj.lastMarketCapUsd : undefined,
      lastDemandScore:
        typeof obj.lastDemandScore === 'number' ? obj.lastDemandScore : undefined,
      isHighRisk: typeof obj.isHighRisk === 'boolean' ? obj.isHighRisk : undefined,
    });

    if (cleaned.length >= MAX_WATCHLIST_ITEMS) break;
  }
  return cleaned;
}

function sanitizeSmartWallets(raw: unknown, fallbackToSeed: boolean): SmartWalletEntry[] {
  if (!Array.isArray(raw)) {
    return fallbackToSeed ? getDefaultState().smartWallets : [];
  }
  const cleaned: SmartWalletEntry[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const address = typeof obj.address === 'string' ? obj.address.trim() : '';
    if (!isValidWalletAddr(address)) continue;
    const key = address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const inferredChain: SupportedChain = address.startsWith('0x') ? 'base' : 'solana';
    const chain = VALID_CHAINS.has(obj.chain as SupportedChain)
      ? (obj.chain as SupportedChain)
      : inferredChain;

    const winners = Array.isArray(obj.winnersRecognized)
      ? obj.winnersRecognized
          .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
          .map((w) => w.trim().slice(0, 120))
          .slice(0, 20)
      : [];

    const winRatePct =
      typeof obj.winRatePct === 'number' && Number.isFinite(obj.winRatePct)
        ? Math.max(0, Math.min(100, Math.round(obj.winRatePct)))
        : 65;

    const winnersCount =
      typeof obj.winnersCount === 'number' && Number.isFinite(obj.winnersCount)
        ? Math.max(winners.length, Math.round(obj.winnersCount))
        : Math.max(1, winners.length);

    cleaned.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : `sw-${key.slice(0, 10)}`,
      address,
      alias:
        typeof obj.alias === 'string' && obj.alias.trim()
          ? obj.alias.trim().slice(0, 64)
          : `Smart Wallet ${address.slice(0, 6)}`,
      chain,
      winRatePct,
      winnersRecognized: winners,
      winnersCount,
      holdStyle: VALID_HOLD_STYLES.has(obj.holdStyle as HoldStyle)
        ? (obj.holdStyle as HoldStyle)
        : 'Multi-Week Moonshot Holder',
      discoveredAt: typeof obj.discoveredAt === 'number' ? obj.discoveredAt : undefined,
    });

    if (cleaned.length >= MAX_SMART_WALLETS) break;
  }

  return cleaned;
}

function sanitizeKols(raw: unknown, fallbackToSeed: boolean): KolEntry[] {
  if (!Array.isArray(raw)) {
    return fallbackToSeed ? getDefaultState().kols : [];
  }
  const cleaned: KolEntry[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const handle = typeof obj.handle === 'string' ? obj.handle.trim() : '';
    if (!name && !handle) continue;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `kol-${cleaned.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const wallets = Array.isArray(obj.wallets)
      ? obj.wallets
          .filter((w): w is string => typeof w === 'string' && isValidWalletAddr(w.trim()))
          .map((w) => w.trim())
          .slice(0, 10)
      : [];

    cleaned.push({
      id,
      name: (name || handle).slice(0, 64),
      handle: (handle || name).slice(0, 64),
      wallets,
      dumpRisk: VALID_DUMP_RISKS.has(obj.dumpRisk as DumpRiskRating)
        ? (obj.dumpRisk as DumpRiskRating)
        : 'Medium',
      notes: typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 220) : undefined,
    });

    if (cleaned.length >= MAX_KOLS) break;
  }
  return cleaned;
}

function sanitizeBenchmarks(raw: unknown, fallbackToSeed: boolean): HistoricalBenchmark[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return fallbackToSeed ? getDefaultState().benchmarks : [];
  }
  const cleaned: HistoricalBenchmark[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const coinName = typeof obj.coinName === 'string' ? obj.coinName.trim() : '';
    if (!coinName) continue;

    cleaned.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : `bench-${cleaned.length + 1}`,
      coinName: coinName.slice(0, 64),
      outcomeType:
        obj.outcomeType === 'Multi-Week Moonshot' || obj.outcomeType === 'Short-Term Pump'
          ? obj.outcomeType
          : 'Multi-Week Moonshot',
      snapshotMarketCap:
        typeof obj.snapshotMarketCap === 'number' && obj.snapshotMarketCap > 0
          ? obj.snapshotMarketCap
          : 250_000,
      liquidityRatioPct:
        typeof obj.liquidityRatioPct === 'number' && obj.liquidityRatioPct >= 0
          ? obj.liquidityRatioPct
          : 15,
      buySellRatio1h:
        typeof obj.buySellRatio1h === 'number' && obj.buySellRatio1h >= 0
          ? obj.buySellRatio1h
          : 1.5,
      top10HolderPct:
        typeof obj.top10HolderPct === 'number' && obj.top10HolderPct >= 0
          ? obj.top10HolderPct
          : 20,
      smartWalletsPresent:
        typeof obj.smartWalletsPresent === 'number' && obj.smartWalletsPresent >= 0
          ? Math.round(obj.smartWalletsPresent)
          : 2,
      buySizeEntropy:
        typeof obj.buySizeEntropy === 'number' &&
        obj.buySizeEntropy >= 0 &&
        obj.buySizeEntropy <= 1
          ? obj.buySizeEntropy
          : 0.75,
      historicalOutcomeSummary:
        typeof obj.historicalOutcomeSummary === 'string' &&
        obj.historicalOutcomeSummary.trim()
          ? obj.historicalOutcomeSummary.trim().slice(0, 260)
          : 'Historical benchmark performance reference.',
      keyCatalystNotes:
        typeof obj.keyCatalystNotes === 'string'
          ? obj.keyCatalystNotes.trim().slice(0, 260)
          : '',
    });

    if (cleaned.length >= MAX_BENCHMARKS) break;
  }

  return cleaned.length > 0 ? cleaned : fallbackToSeed ? getDefaultState().benchmarks : [];
}

function sanitizePinnedMonitor(raw: unknown): PinnedMonitorItem[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: PinnedMonitorItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.address !== 'string' ||
      !isValidWalletAddr(obj.address) ||
      !VALID_CHAINS.has(obj.chain as SupportedChain) ||
      typeof obj.symbol !== 'string'
    ) {
      continue;
    }
    const key = `${obj.chain}:${obj.address.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    cleaned.push({
      address: obj.address,
      chain: obj.chain as SupportedChain,
      symbol: obj.symbol.slice(0, 24),
      name: typeof obj.name === 'string' ? obj.name.slice(0, 80) : obj.symbol,
      pinnedAt: typeof obj.pinnedAt === 'number' ? obj.pinnedAt : Date.now(),
      initialPriceUsd: typeof obj.initialPriceUsd === 'number' ? obj.initialPriceUsd : 0,
      initialLiquidityUsd:
        typeof obj.initialLiquidityUsd === 'number' ? obj.initialLiquidityUsd : 0,
      initialMarketCapUsd:
        typeof obj.initialMarketCapUsd === 'number' ? obj.initialMarketCapUsd : 0,
      initialLifecycleStage: VALID_LIFECYCLES.has(
        obj.initialLifecycleStage as LifecycleStage
      )
        ? (obj.initialLifecycleStage as LifecycleStage)
        : undefined,
      liveLifecycleStage: VALID_LIFECYCLES.has(
        obj.liveLifecycleStage as LifecycleStage
      )
        ? (obj.liveLifecycleStage as LifecycleStage)
        : undefined,
      thesisDrift:
        typeof obj.thesisDrift === 'string' ? obj.thesisDrift.slice(0, 120) : null,
      invalidationSummary:
        typeof obj.invalidationSummary === 'string'
          ? obj.invalidationSummary.slice(0, 220)
          : 'Exit on >20% liquidity drop or 5m sell/buy spike > 2.5x.',
      livePriceUsd: typeof obj.livePriceUsd === 'number' ? obj.livePriceUsd : 0,
      liveLiquidityUsd:
        typeof obj.liveLiquidityUsd === 'number' ? obj.liveLiquidityUsd : 0,
      liveMarketCapUsd:
        typeof obj.liveMarketCapUsd === 'number' ? obj.liveMarketCapUsd : 0,
      liveBuys5m: typeof obj.liveBuys5m === 'number' ? obj.liveBuys5m : 0,
      liveSells5m: typeof obj.liveSells5m === 'number' ? obj.liveSells5m : 0,
      lastUpdatedAt: typeof obj.lastUpdatedAt === 'number' ? obj.lastUpdatedAt : Date.now(),
      invalidationTriggered: Boolean(obj.invalidationTriggered),
      invalidationReasons: Array.isArray(obj.invalidationReasons)
        ? obj.invalidationReasons
            .filter((r): r is string => typeof r === 'string')
            .slice(0, 4)
        : [],
    });

    if (cleaned.length >= MAX_PINNED_MONITOR) break;
  }
  return cleaned;
}

function sanitizeEntryFeatures(raw: unknown): EntryFeatureSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown, fb = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fb;
  const rawBs5m = num(o.buyShare5m, 55);
  const rawBs1h = num(o.buyShare1h, 55);
  return {
    demandScore: num(o.demandScore, 60),
    entropy: num(o.entropy, 0.6),
    buyShare5m: rawBs5m > 100 ? Number((rawBs5m / 100).toFixed(1)) : rawBs5m,
    buyShare1h: rawBs1h > 100 ? Number((rawBs1h / 100).toFixed(1)) : rawBs1h,
    liqToMcPct: num(o.liqToMcPct, 10),
    volToLiq: num(o.volToLiq, 1),
    buys5m: num(o.buys5m, 5),
    marketCapUsd: num(o.marketCapUsd, 100_000),
    liquidityUsd: num(o.liquidityUsd, 15_000),
    pairAgeHours: num(o.pairAgeHours, 4),
    priceChange5m: num(o.priceChange5m, 0),
    priceChange1h: num(o.priceChange1h, 0),
    volumeSurgeRatio: typeof o.volumeSurgeRatio === 'number' ? o.volumeSurgeRatio : undefined,
  };
}

const VALID_OUTCOMES = new Set<TradeOutcomeLabel>(['winner', 'loser', 'unmarked']);
const VALID_PROFILE_IDS = new Set<StrategyProfileId>(STRATEGY_PROFILE_IDS);
const VALID_POST_EXIT_VERDICTS = new Set<PostExitVerdict>([
  'Sold Too Early',
  'Good Exit / Saved',
  'Flat Post-Exit',
]);
const VALID_EXIT_REASONS = new Set<PaperTradeExitReason>([
  'Manual Close',
  'Take Profit',
  'Partial TP + Moonbag Trail',
  'Partial TP + Breakeven',
  'Stop Loss',
  'Trailing Stop',
  'Invalidation / Liq Drain',
  'Time Stop',
]);
const VALID_FEED_SOURCES = new Set<NonNullable<PaperTradeEntry['feedSource']>>([
  'scanner',
  'graduating',
  'runners',
  'mayhem',
  'rugbounce',
  'prebond',
  'gradflush',
  'smartcopy',
  'cto',
  'firstmint',
  'genesis3k',
  'boostbreakout',
  'zombie',
  'confluence',
  'terminal',
]);

function sanitizePaperTrades(raw: unknown): PaperTradeEntry[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: PaperTradeEntry[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.address !== 'string' ||
      !isValidWalletAddr(obj.address) ||
      !VALID_CHAINS.has(obj.chain as SupportedChain) ||
      typeof obj.symbol !== 'string'
    ) {
      continue;
    }
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `pt-${obj.chain}-${obj.address.slice(0, 8)}-${cleaned.length}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const entryPriceUsd =
      typeof obj.entryPriceUsd === 'number' && obj.entryPriceUsd > 0 ? obj.entryPriceUsd : 0;
    const livePriceUsd =
      typeof obj.livePriceUsd === 'number' && obj.livePriceUsd > 0
        ? obj.livePriceUsd
        : entryPriceUsd;
    const peakPriceUsd =
      typeof obj.peakPriceUsd === 'number' && obj.peakPriceUsd > 0
        ? Math.max(obj.peakPriceUsd, entryPriceUsd, livePriceUsd)
        : Math.max(entryPriceUsd, livePriceUsd);

    cleaned.push({
      id,
      address: obj.address,
      pairAddress: typeof obj.pairAddress === 'string' ? obj.pairAddress.slice(0, 80) : undefined,
      chain: obj.chain as SupportedChain,
      symbol: obj.symbol.slice(0, 24),
      name: typeof obj.name === 'string' ? obj.name.slice(0, 80) : obj.symbol,
      openedAt: typeof obj.openedAt === 'number' ? obj.openedAt : Date.now(),
      closedAt: typeof obj.closedAt === 'number' ? obj.closedAt : undefined,
      status: VALID_PAPER_STATUSES.has(obj.status as PaperTradeStatus)
        ? (obj.status as PaperTradeStatus)
        : 'open',
      executionMode: obj.executionMode === 'auto' ? 'auto' : 'manual',
      profileId: VALID_PROFILE_IDS.has(obj.profileId as StrategyProfileId)
        ? (obj.profileId as StrategyProfileId)
        : 'emerging',
      feedSource: VALID_FEED_SOURCES.has(
        obj.feedSource as NonNullable<PaperTradeEntry['feedSource']>
      )
        ? (obj.feedSource as NonNullable<PaperTradeEntry['feedSource']>)
        : undefined,
      positionSizeUsd:
        typeof obj.positionSizeUsd === 'number' && obj.positionSizeUsd > 0
          ? obj.positionSizeUsd
          : undefined,
      feeFrictionPct:
        typeof obj.feeFrictionPct === 'number' && obj.feeFrictionPct >= 0
          ? Math.min(25, obj.feeFrictionPct)
          : undefined,
      estimatedFeeUsd:
        typeof obj.estimatedFeeUsd === 'number' && obj.estimatedFeeUsd >= 0
          ? obj.estimatedFeeUsd
          : undefined,
      remainingPositionPct:
        typeof obj.remainingPositionPct === 'number'
          ? Math.max(0, Math.min(100, obj.remainingPositionPct))
          : undefined,
      tp1Hit: typeof obj.tp1Hit === 'boolean' ? obj.tp1Hit : undefined,
      tp1HitAt: typeof obj.tp1HitAt === 'number' ? obj.tp1HitAt : undefined,
      tp1PriceUsd:
        typeof obj.tp1PriceUsd === 'number' && obj.tp1PriceUsd > 0 ? obj.tp1PriceUsd : undefined,
      tp1SellPct:
        typeof obj.tp1SellPct === 'number' && obj.tp1SellPct > 0 ? obj.tp1SellPct : undefined,
      realizedPartialPnlUsd:
        typeof obj.realizedPartialPnlUsd === 'number' ? obj.realizedPartialPnlUsd : undefined,
      entryPriceUsd,
      entryMarketCapUsd: typeof obj.entryMarketCapUsd === 'number' ? obj.entryMarketCapUsd : 0,
      entryLiquidityUsd: typeof obj.entryLiquidityUsd === 'number' ? obj.entryLiquidityUsd : 0,
      livePriceUsd,
      liveMarketCapUsd: typeof obj.liveMarketCapUsd === 'number' ? obj.liveMarketCapUsd : 0,
      peakPriceUsd,
      exitPriceUsd:
        typeof obj.exitPriceUsd === 'number' && obj.exitPriceUsd > 0 ? obj.exitPriceUsd : undefined,
      exitReason: VALID_EXIT_REASONS.has(obj.exitReason as PaperTradeExitReason)
        ? (obj.exitReason as PaperTradeExitReason)
        : undefined,
      takeProfitPct:
        typeof obj.takeProfitPct === 'number' && obj.takeProfitPct > 0
          ? obj.takeProfitPct
          : undefined,
      stopLossPct:
        typeof obj.stopLossPct === 'number' && obj.stopLossPct > 0 ? obj.stopLossPct : undefined,
      trailingActivationPct:
        typeof obj.trailingActivationPct === 'number' && obj.trailingActivationPct > 0
          ? obj.trailingActivationPct
          : undefined,
      trailingDropPct:
        typeof obj.trailingDropPct === 'number' && obj.trailingDropPct > 0
          ? obj.trailingDropPct
          : undefined,
      partialTpEnabled:
        typeof obj.partialTpEnabled === 'boolean' ? obj.partialTpEnabled : undefined,
      partialTpTriggerPct:
        typeof obj.partialTpTriggerPct === 'number' && obj.partialTpTriggerPct > 0
          ? obj.partialTpTriggerPct
          : undefined,
      partialTpSellPct:
        typeof obj.partialTpSellPct === 'number' && obj.partialTpSellPct > 0
          ? obj.partialTpSellPct
          : undefined,
      moonbagTrailDropPct:
        typeof obj.moonbagTrailDropPct === 'number' && obj.moonbagTrailDropPct > 0
          ? obj.moonbagTrailDropPct
          : undefined,
      moveSlToBreakevenAfterTp1:
        typeof obj.moveSlToBreakevenAfterTp1 === 'boolean'
          ? obj.moveSlToBreakevenAfterTp1
          : undefined,
      postExitPeakPriceUsd:
        typeof obj.postExitPeakPriceUsd === 'number' && obj.postExitPeakPriceUsd > 0
          ? obj.postExitPeakPriceUsd
          : undefined,
      postExitLowPriceUsd:
        typeof obj.postExitLowPriceUsd === 'number' && obj.postExitLowPriceUsd > 0
          ? obj.postExitLowPriceUsd
          : undefined,
      postExitLastPriceUsd:
        typeof obj.postExitLastPriceUsd === 'number' && obj.postExitLastPriceUsd > 0
          ? obj.postExitLastPriceUsd
          : undefined,
      postExitCheckedAt:
        typeof obj.postExitCheckedAt === 'number' ? obj.postExitCheckedAt : undefined,
      postExitDeltaPct:
        typeof obj.postExitDeltaPct === 'number' ? obj.postExitDeltaPct : undefined,
      postExitVerdict: VALID_POST_EXIT_VERDICTS.has(obj.postExitVerdict as PostExitVerdict)
        ? (obj.postExitVerdict as PostExitVerdict)
        : undefined,
      securityCheckSummary:
        typeof obj.securityCheckSummary === 'string'
          ? obj.securityCheckSummary.slice(0, 120)
          : undefined,
      autoOutcome: VALID_OUTCOMES.has(obj.autoOutcome as TradeOutcomeLabel)
        ? (obj.autoOutcome as TradeOutcomeLabel)
        : undefined,
      userOutcome: VALID_OUTCOMES.has(obj.userOutcome as TradeOutcomeLabel)
        ? (obj.userOutcome as TradeOutcomeLabel)
        : undefined,
      strategyVersion:
        typeof obj.strategyVersion === 'number' && obj.strategyVersion >= 1
          ? Math.round(obj.strategyVersion)
          : undefined,
      strategyScore:
        typeof obj.strategyScore === 'number' ? Math.round(obj.strategyScore) : undefined,
      entryFeatures: sanitizeEntryFeatures(obj.entryFeatures),
      verdict:
        typeof obj.verdict === 'string'
          ? (obj.verdict as SignalVerdict | 'QUANT ONLY')
          : 'QUANT ONLY',
      confidenceScore: typeof obj.confidenceScore === 'number' ? obj.confidenceScore : null,
      lifecycleStage: VALID_LIFECYCLES.has(obj.lifecycleStage as LifecycleStage)
        ? (obj.lifecycleStage as LifecycleStage)
        : 'Stealth Accumulation',
      tradeHorizon:
        obj.tradeHorizon === 'Asymmetric Moonshot Candidate (Multi-Day)'
          ? (obj.tradeHorizon as TradeHorizon)
          : 'Short-Term Momentum Trade (1h–24h)',
      invalidationSummary:
        typeof obj.invalidationSummary === 'string'
          ? obj.invalidationSummary.slice(0, 220)
          : 'Exit on >20% liquidity drop or 5m sell/buy spike > 2.5:1.',
    });

    if (cleaned.length >= MAX_PAPER_TRADES) break;
  }

  return cleaned;
}

function sanitizeAutoPaperConfig(
  raw: unknown,
  profileId: StrategyProfileId = 'emerging'
): AutoPaperStrategyConfig {
  const d = DEFAULT_PROFILE_CONFIGS[profileId] ?? DEFAULT_AUTO_PAPER_CONFIG;
  if (!raw || typeof raw !== 'object') {
    return { ...d, profileId, label: STRATEGY_PROFILE_META[profileId].label, weights: { ...d.weights } };
  }
  const o = raw as Record<string, unknown>;
  const numIn = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;

  const rawWeights = (o.weights && typeof o.weights === 'object'
    ? o.weights
    : d.weights) as Record<string, unknown>;

  return {
    profileId,
    label: STRATEGY_PROFILE_META[profileId].label,
    enabled: typeof o.enabled === 'boolean' ? o.enabled : d.enabled,
    autoImproveEnabled:
      typeof o.autoImproveEnabled === 'boolean'
        ? o.autoImproveEnabled
        : d.autoImproveEnabled,
    autoImproveEveryNTrades: Math.round(
      numIn(o.autoImproveEveryNTrades, 2, 30, d.autoImproveEveryNTrades)
    ),
    version: Math.round(numIn(o.version, 1, 999, d.version)),
    bankrollUsd: Math.round(numIn(o.bankrollUsd, 10, 10_000_000, d.bankrollUsd)),
    positionSizePct: Number(numIn(o.positionSizePct, 1, 100, d.positionSizePct).toFixed(1)),
    maxOpenPositions: Math.round(numIn(o.maxOpenPositions, 1, 20, d.maxOpenPositions)),
    cooldownMinutes: Math.round(numIn(o.cooldownMinutes, 1, 720, d.cooldownMinutes)),
    allowedChain: VALID_CHAIN_FILTERS.has(o.allowedChain as ChainFilter)
      ? (o.allowedChain as ChainFilter)
      : d.allowedChain,
    minDemandScore: Math.round(numIn(o.minDemandScore, 15, 95, d.minDemandScore)),
    minEntropy: Number(numIn(o.minEntropy, 0.1, 0.95, d.minEntropy).toFixed(2)),
    minLiquidityUsd: Math.round(numIn(o.minLiquidityUsd, 1_000, 5_000_000, d.minLiquidityUsd)),
    minMarketCapUsd: Math.round(numIn(o.minMarketCapUsd, 1_000, 50_000_000, d.minMarketCapUsd)),
    maxMarketCapUsd: Math.round(numIn(o.maxMarketCapUsd, 10_000, 500_000_000, d.maxMarketCapUsd)),
    minLiqToMcPct: Number(numIn(o.minLiqToMcPct, 1, 80, d.minLiqToMcPct).toFixed(1)),
    minBuyShare1hPct: Math.round(numIn(o.minBuyShare1hPct, 25, 90, d.minBuyShare1hPct)),
    minBuys5m: Math.round(numIn(o.minBuys5m, 0, 200, d.minBuys5m)),
    requireSafetyPass:
      typeof o.requireSafetyPass === 'boolean' ? o.requireSafetyPass : d.requireSafetyPass,
    requireRugCheckPass:
      typeof o.requireRugCheckPass === 'boolean' ? o.requireRugCheckPass : d.requireRugCheckPass,
    minStrategyScore: Math.round(numIn(o.minStrategyScore, 20, 95, d.minStrategyScore)),
    takeProfitPct: Math.round(numIn(o.takeProfitPct, 10, 1000, d.takeProfitPct)),
    stopLossPct: Math.round(numIn(o.stopLossPct, 5, 70, d.stopLossPct)),
    trailingActivationPct: Math.round(
      numIn(o.trailingActivationPct, 5, 300, d.trailingActivationPct)
    ),
    trailingDropPct: Math.round(numIn(o.trailingDropPct, 3, 50, d.trailingDropPct)),
    partialTpEnabled:
      typeof o.partialTpEnabled === 'boolean' ? o.partialTpEnabled : d.partialTpEnabled,
    partialTpTriggerPct: Math.round(
      numIn(o.partialTpTriggerPct, 15, 400, d.partialTpTriggerPct)
    ),
    partialTpSellPct: Math.round(numIn(o.partialTpSellPct, 15, 85, d.partialTpSellPct)),
    moonbagTrailDropPct: Math.round(
      numIn(o.moonbagTrailDropPct, 5, 50, d.moonbagTrailDropPct)
    ),
    moveSlToBreakevenAfterTp1:
      typeof o.moveSlToBreakevenAfterTp1 === 'boolean'
        ? o.moveSlToBreakevenAfterTp1
        : d.moveSlToBreakevenAfterTp1,
    maxHoldHours: Math.round(numIn(o.maxHoldHours, 1, 240, d.maxHoldHours)),
    winnerThresholdPct: Math.round(numIn(o.winnerThresholdPct, 5, 300, d.winnerThresholdPct)),
    minVolumeSurge: Number(numIn(o.minVolumeSurge, 1.0, 6.0, d.minVolumeSurge).toFixed(2)),
    lastOosProfitFactor:
      typeof o.lastOosProfitFactor === 'number' && Number.isFinite(o.lastOosProfitFactor)
        ? Number(Math.max(0, Math.min(20, o.lastOosProfitFactor)).toFixed(2))
        : undefined,
    lastPassedWalkForward:
      typeof o.lastPassedWalkForward === 'boolean' ? o.lastPassedWalkForward : undefined,
    lastImprovedSampleCount:
      typeof o.lastImprovedSampleCount === 'number' && Number.isFinite(o.lastImprovedSampleCount)
        ? Math.max(0, Math.round(o.lastImprovedSampleCount))
        : undefined,
    weights: normalizeWeights({
      demand: numIn(rawWeights.demand, 5, 50, d.weights.demand),
      entropy: numIn(rawWeights.entropy, 5, 50, d.weights.entropy),
      buyFlow: numIn(rawWeights.buyFlow, 5, 50, d.weights.buyFlow),
      liqDepth: numIn(rawWeights.liqDepth, 5, 50, d.weights.liqDepth),
      momentum: numIn(rawWeights.momentum, 5, 50, d.weights.momentum),
    }),
  };
}

function sanitizeStrategyProfiles(
  rawProfiles: unknown,
  legacyAutoConfig: unknown
): StrategyProfilesMap {
  const obj =
    rawProfiles && typeof rawProfiles === 'object'
      ? (rawProfiles as Record<string, unknown>)
      : {};
  const out = {} as StrategyProfilesMap;
  for (const pid of STRATEGY_PROFILE_IDS) {
    out[pid] = sanitizeAutoPaperConfig(
      pid === 'emerging' ? (obj.emerging ?? legacyAutoConfig) : obj[pid],
      pid
    );
  }
  return out;
}

export function sanitizeRiskControls(raw: unknown): AutoPaperRiskControls {
  const d = DEFAULT_RISK_CONTROLS;
  if (!raw || typeof raw !== 'object') return createDefaultRiskControls();
  const o = raw as Record<string, unknown>;
  const numIn = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;

  return {
    dailyDrawdownBreakerEnabled:
      typeof o.dailyDrawdownBreakerEnabled === 'boolean'
        ? o.dailyDrawdownBreakerEnabled
        : d.dailyDrawdownBreakerEnabled,
    dailyDrawdownLimitPct: Number(numIn(o.dailyDrawdownLimitPct, 3, 60, d.dailyDrawdownLimitPct).toFixed(1)),
    circuitBreakerPauseHours: Math.round(
      numIn(o.circuitBreakerPauseHours, 1, 72, d.circuitBreakerPauseHours)
    ),
    circuitBreakerPausedUntil:
      typeof o.circuitBreakerPausedUntil === 'number' && Number.isFinite(o.circuitBreakerPausedUntil)
        ? o.circuitBreakerPausedUntil
        : null,
    circuitBreakerReason:
      typeof o.circuitBreakerReason === 'string' ? o.circuitBreakerReason.slice(0, 160) : null,
    autoRotationEnabled:
      typeof o.autoRotationEnabled === 'boolean' ? o.autoRotationEnabled : d.autoRotationEnabled,
    minWinRateForActivePct: Math.round(
      numIn(o.minWinRateForActivePct, 10, 70, d.minWinRateForActivePct)
    ),
    minTradesForRotation: Math.round(numIn(o.minTradesForRotation, 3, 25, d.minTradesForRotation)),
    feeRealismEnabled:
      typeof o.feeRealismEnabled === 'boolean' ? o.feeRealismEnabled : d.feeRealismEnabled,
    roundTripSlippagePct: Number(
      numIn(o.roundTripSlippagePct, 0, 8, d.roundTripSlippagePct).toFixed(2)
    ),
    priorityTipUsd: Number(numIn(o.priorityTipUsd, 0, 2, d.priorityTipUsd).toFixed(3)),
  };
}

const VALID_BOT_LOG_TYPES = new Set<AutoBotLogEntry['type']>([
  'entry',
  'partial-tp',
  'exit',
  'blocked',
  'improve',
  'post-exit',
  'circuit-breaker',
  'allocator',
]);

function sanitizeBotActivityLog(raw: unknown): AutoBotLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AutoBotLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.message !== 'string') continue;
    out.push({
      id: o.id.slice(0, 64),
      timestamp: typeof o.timestamp === 'number' ? o.timestamp : Date.now(),
      profileId: VALID_PROFILE_IDS.has(o.profileId as StrategyProfileId)
        ? (o.profileId as StrategyProfileId)
        : 'emerging',
      type: VALID_BOT_LOG_TYPES.has(o.type as AutoBotLogEntry['type'])
        ? (o.type as AutoBotLogEntry['type'])
        : 'entry',
      symbol: typeof o.symbol === 'string' ? o.symbol.slice(0, 24) : 'BOT',
      message: o.message.slice(0, 220),
    });
    if (out.length >= 80) break;
  }
  return out;
}

function sanitizeStrategyHistory(raw: unknown): StrategyImprovementRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: StrategyImprovementRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.toVersion !== 'number') continue;
    const pid: StrategyProfileId = VALID_PROFILE_IDS.has(o.profileId as StrategyProfileId)
      ? (o.profileId as StrategyProfileId)
      : 'emerging';
    out.push({
      id: o.id.slice(0, 64),
      profileId: pid,
      fromVersion: typeof o.fromVersion === 'number' ? o.fromVersion : Math.max(1, o.toVersion - 1),
      toVersion: o.toVersion,
      timestamp: typeof o.timestamp === 'number' ? o.timestamp : Date.now(),
      source:
        o.source === 'auto-improve' || o.source === 'backtest-optimize'
          ? o.source
          : 'manual-improve',
      sampleWinners: typeof o.sampleWinners === 'number' ? o.sampleWinners : 0,
      sampleUserWinners: typeof o.sampleUserWinners === 'number' ? o.sampleUserWinners : 0,
      sampleLosers: typeof o.sampleLosers === 'number' ? o.sampleLosers : 0,
      changes: Array.isArray(o.changes)
        ? o.changes
            .filter(
              (c): c is { param: string; before: string; after: string } =>
                Boolean(c) &&
                typeof c === 'object' &&
                typeof (c as Record<string, unknown>).param === 'string'
            )
            .slice(0, 12)
        : [],
      insights: Array.isArray(o.insights)
        ? o.insights.filter((s): s is string => typeof s === 'string').slice(0, 6)
        : [],
      snapshotConfig: sanitizeAutoPaperConfig(o.snapshotConfig, pid),
    });
    if (out.length >= 40) break;
  }
  return out;
}

function sanitizeTrainingExamples(raw: unknown): LabeledTrainingExample[] {
  if (!Array.isArray(raw)) return [];
  const out: LabeledTrainingExample[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const features = sanitizeEntryFeatures(o.features);
    if (
      typeof o.id !== 'string' ||
      typeof o.address !== 'string' ||
      !VALID_CHAINS.has(o.chain as SupportedChain) ||
      (o.outcome !== 'winner' && o.outcome !== 'loser') ||
      !features
    ) {
      continue;
    }
    if (seen.has(o.id)) continue;
    seen.add(o.id);
    out.push({
      id: o.id.slice(0, 80),
      profileId: VALID_PROFILE_IDS.has(o.profileId as StrategyProfileId)
        ? (o.profileId as StrategyProfileId)
        : undefined,
      address: o.address,
      chain: o.chain as SupportedChain,
      symbol: typeof o.symbol === 'string' ? o.symbol.slice(0, 24) : 'TOKEN',
      outcome: o.outcome,
      source:
        o.source === 'user-terminal' || o.source === 'user-backtest'
          ? o.source
          : 'auto-backtest',
      pnlPct: typeof o.pnlPct === 'number' ? o.pnlPct : undefined,
      peakMult: typeof o.peakMult === 'number' ? o.peakMult : undefined,
      markedAt: typeof o.markedAt === 'number' ? o.markedAt : Date.now(),
      features,
    });
    if (out.length >= 180) break;
  }
  return out;
}

function sanitizeLastBacktest(raw: unknown): BacktestRunResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!o.summary || typeof o.summary !== 'object' || !Array.isArray(o.trades)) {
    return null;
  }
  return raw as BacktestRunResult;
}

function sanitizeAlertRules(raw: unknown, fallbackToSeed: boolean): CustomAlertRule[] {
  if (!Array.isArray(raw)) {
    return fallbackToSeed ? DEFAULT_ALERT_RULES.map((r) => ({ ...r })) : [];
  }
  const cleaned: CustomAlertRule[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `rule-${cleaned.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);

    cleaned.push({
      id,
      name: name.slice(0, 64),
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      chain: VALID_CHAIN_FILTERS.has(obj.chain as ChainFilter)
        ? (obj.chain as ChainFilter)
        : 'all',
      maxMarketCapUsd:
        typeof obj.maxMarketCapUsd === 'number' && obj.maxMarketCapUsd >= 10_000
          ? Math.min(10_000_000, obj.maxMarketCapUsd)
          : 350_000,
      minLiquidityUsd:
        typeof obj.minLiquidityUsd === 'number' && obj.minLiquidityUsd >= 1_000
          ? Math.min(5_000_000, obj.minLiquidityUsd)
          : 15_000,
      minEntropy:
        typeof obj.minEntropy === 'number' && obj.minEntropy >= 0 && obj.minEntropy <= 1
          ? Number(obj.minEntropy.toFixed(2))
          : 0.6,
      minDemandScore:
        typeof obj.minDemandScore === 'number' && obj.minDemandScore >= 0 && obj.minDemandScore <= 100
          ? Math.round(obj.minDemandScore)
          : 65,
      requireSafetyPass:
        typeof obj.requireSafetyPass === 'boolean' ? obj.requireSafetyPass : true,
      minBuys5m:
        typeof obj.minBuys5m === 'number' && obj.minBuys5m >= 0
          ? Math.min(500, Math.round(obj.minBuys5m))
          : 3,
      createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    });
    if (cleaned.length >= 20) break;
  }
  return cleaned;
}

function sanitizeAlertInbox(raw: unknown): AlertInboxItem[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: AlertInboxItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.tokenAddress !== 'string' ||
      !isValidWalletAddr(obj.tokenAddress) ||
      !VALID_CHAINS.has(obj.chain as SupportedChain) ||
      typeof obj.symbol !== 'string'
    ) {
      continue;
    }
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `al-${cleaned.length}-${Date.now()}`;
    if (seen.has(id)) continue;
    seen.add(id);

    cleaned.push({
      id,
      ruleId: typeof obj.ruleId === 'string' ? obj.ruleId.slice(0, 64) : 'rule',
      ruleName: typeof obj.ruleName === 'string' ? obj.ruleName.slice(0, 64) : 'Alert Rule',
      tokenAddress: obj.tokenAddress,
      chain: obj.chain as SupportedChain,
      symbol: obj.symbol.slice(0, 24),
      name: typeof obj.name === 'string' ? obj.name.slice(0, 80) : obj.symbol,
      marketCapUsd: typeof obj.marketCapUsd === 'number' ? obj.marketCapUsd : 0,
      liquidityUsd: typeof obj.liquidityUsd === 'number' ? obj.liquidityUsd : 0,
      demandScore: typeof obj.demandScore === 'number' ? obj.demandScore : 0,
      entropy: typeof obj.entropy === 'number' ? obj.entropy : 0,
      reason: typeof obj.reason === 'string' ? obj.reason.slice(0, 220) : '',
      triggeredAt: typeof obj.triggeredAt === 'number' ? obj.triggeredAt : Date.now(),
      read: Boolean(obj.read),
    });
    if (cleaned.length >= 60) break;
  }
  return cleaned;
}

function sanitizeHistory(raw: unknown): AuditedTokenRecord[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: AuditedTokenRecord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const token = obj.token as Record<string, unknown> | undefined;
    const heuristics = obj.heuristics as Record<string, unknown> | undefined;
    if (
      !token ||
      typeof token !== 'object' ||
      typeof token.address !== 'string' ||
      !VALID_CHAINS.has(token.chain as SupportedChain) ||
      typeof token.symbol !== 'string' ||
      !heuristics ||
      typeof heuristics !== 'object' ||
      typeof heuristics.genuineDemandScore !== 'number'
    ) {
      continue;
    }

    const safeToken = {
      ...(token as unknown as AuditedTokenRecord['token']),
      url: isSafeHttpUrl(token.url as string) ? (token.url as string) : '',
      imageUrl: isSafeHttpUrl(token.imageUrl as string)
        ? (token.imageUrl as string)
        : undefined,
      socials: Array.isArray(token.socials)
        ? token.socials.filter(
            (s: unknown) =>
              s &&
              typeof s === 'object' &&
              typeof (s as Record<string, unknown>).type === 'string' &&
              isSafeHttpUrl((s as Record<string, unknown>).url as string)
          )
        : [],
      websites: Array.isArray(token.websites)
        ? token.websites.filter((w: unknown) => isSafeHttpUrl(w as string))
        : [],
    };

    let safeSignal = (obj.signal as AuditedTokenRecord['signal']) ?? null;
    if (safeSignal && typeof safeSignal === 'object') {
      safeSignal = {
        ...safeSignal,
        kolPreShill: safeSignal.kolPreShill ?? {
          status: 'No Verified KOL Activity',
          earliestPublicMention: 'Not checked',
          timingAnalysis: 'Re-run Gemini audit to evaluate KOL pre-shill timing.',
        },
        groundingSources: Array.isArray(safeSignal.groundingSources)
          ? safeSignal.groundingSources.filter(
              (src) => src && typeof src.title === 'string' && isSafeHttpUrl(src.url)
            )
          : [],
      };
    } else {
      safeSignal = null;
    }

    // Backfill entropy fields for migrated v1 history records
    const hTyped = heuristics as unknown as AuditedTokenRecord['heuristics'];
    if (typeof hTyped.demandBreakdown?.buySizeEntropyScore !== 'number') {
      hTyped.demandBreakdown = {
        ...hTyped.demandBreakdown,
        buySizeEntropyScore: 0.62,
        organicVsBotScore: Math.min(100, Math.max(0, hTyped.genuineDemandScore)),
      };
    }

    cleaned.push({
      token: safeToken,
      heuristics: hTyped,
      security: (obj.security as AuditedTokenRecord['security']) ?? null,
      forensics: (obj.forensics as AuditedTokenRecord['forensics']) ?? null,
      smartWalletMatches: Array.isArray(obj.smartWalletMatches)
        ? (obj.smartWalletMatches as AuditedTokenRecord['smartWalletMatches'])
        : [],
      kolMatches: Array.isArray(obj.kolMatches)
        ? (obj.kolMatches as AuditedTokenRecord['kolMatches'])
        : [],
      historicalAnalogs: Array.isArray(obj.historicalAnalogs)
        ? (obj.historicalAnalogs as AuditedTokenRecord['historicalAnalogs'])
        : [],
      signal: safeSignal,
      scannedAt: typeof obj.scannedAt === 'number' ? obj.scannedAt : Date.now(),
      markedWinner: Boolean(obj.markedWinner),
    });

    if (cleaned.length >= MAX_HISTORY_ITEMS) break;
  }
  return cleaned;
}

function migrateLegacyWalletsAndKols(
  smartWallets: SmartWalletEntry[],
  kols: KolEntry[]
): { smartWallets: SmartWalletEntry[]; kols: KolEntry[] } {
  // Replace legacy placeholder Solana sample wallets (including Raydium LP authority) while keeping all user-added/harvested wallets
  const hasLegacyWallets = smartWallets.some((w) =>
    LEGACY_PLACEHOLDER_SOL_WALLET_IDS.has(w.id)
  );
  let nextWallets = smartWallets;
  if (hasLegacyWallets) {
    const kept = smartWallets.filter(
      (w) => !LEGACY_PLACEHOLDER_SOL_WALLET_IDS.has(w.id)
    );
    const existingAddrs = new Set(kept.map((w) => w.address.toLowerCase()));
    const freshDefaults = DEFAULT_SMART_WALLETS.filter(
      (w) => !existingAddrs.has(w.address.toLowerCase())
    ).map((w) => ({ ...w, winnersRecognized: [...w.winnersRecognized] }));
    nextWallets = [...freshDefaults, ...kept].slice(0, MAX_SMART_WALLETS);
  }

  // Replace legacy fictional KOL placeholders while preserving every custom KOL the user created
  const hasLegacyKols = kols.some((k) =>
    LEGACY_PLACEHOLDER_KOL_HANDLES.has(k.handle.trim().toLowerCase())
  );
  let nextKols = kols;
  if (hasLegacyKols) {
    const keptKols = kols.filter(
      (k) => !LEGACY_PLACEHOLDER_KOL_HANDLES.has(k.handle.trim().toLowerCase())
    );
    const existingWalletSet = new Set(
      keptKols.flatMap((k) => k.wallets.map((a) => a.toLowerCase()))
    );
    const freshKols = DEFAULT_KOLS.filter(
      (k) => !k.wallets.some((a) => existingWalletSet.has(a.toLowerCase()))
    ).map((k) => ({ ...k, wallets: [...k.wallets] }));
    nextKols = [...freshKols, ...keptKols].slice(0, MAX_KOLS);
  }

  return { smartWallets: nextWallets, kols: nextKols };
}

const SOL100_PRESET_MIGRATION_KEY = 'alphascope_sol100_5usd_v1';

export function loadPersistedState(): PersistedState {
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
    const raw = rawV2 ?? window.localStorage.getItem(STORAGE_KEY_V1);
    if (!raw) {
      window.localStorage.setItem(SOL100_PRESET_MIGRATION_KEY, '1');
      return getDefaultState();
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const sanitizedWallets = sanitizeSmartWallets(parsed.smartWallets, true);
    const sanitizedKols = sanitizeKols(parsed.kols, true);
    const migrated = migrateLegacyWalletsAndKols(sanitizedWallets, sanitizedKols);
    let strategyProfiles = sanitizeStrategyProfiles(
      parsed.strategyProfiles,
      parsed.autoPaperConfig
    );
    let settings = sanitizeSettings(parsed.settings);

    // One-time migration to $100 SOL bankroll & $5 (5%) per trade across all strategy profiles & execution desk
    if (!window.localStorage.getItem(SOL100_PRESET_MIGRATION_KEY)) {
      settings = {
        ...settings,
        defaultChain: 'solana',
        riskAccountUsd: 100,
        riskPctPerTrade: 5,
      };
      const updatedProfiles = {} as StrategyProfilesMap;
      for (const pid of STRATEGY_PROFILE_IDS) {
        updatedProfiles[pid] = {
          ...strategyProfiles[pid],
          bankrollUsd: 100,
          positionSizePct: 5,
          allowedChain: 'solana',
        };
      }
      strategyProfiles = updatedProfiles;
      window.localStorage.setItem(SOL100_PRESET_MIGRATION_KEY, '1');
    }

    return {
      version: 2,
      settings,
      onChainSettings: sanitizeOnChainSettings(parsed.onChainSettings),
      alertSettings: sanitizeAlertSettings(parsed.alertSettings),
      watchlist: sanitizeWatchlist(parsed.watchlist),
      scanHistory: sanitizeHistory(parsed.scanHistory),
      smartWallets: migrated.smartWallets,
      kols: migrated.kols,
      benchmarks: sanitizeBenchmarks(parsed.benchmarks, true),
      pinnedMonitor: sanitizePinnedMonitor(parsed.pinnedMonitor),
      paperTrades: sanitizePaperTrades(parsed.paperTrades),
      alertRules: sanitizeAlertRules(parsed.alertRules, true),
      alertInbox: sanitizeAlertInbox(parsed.alertInbox),
      autoPaperConfig: strategyProfiles.emerging,
      strategyProfiles,
      riskControls: sanitizeRiskControls(parsed.riskControls),
      botActivityLog: sanitizeBotActivityLog(parsed.botActivityLog),
      strategyHistory: sanitizeStrategyHistory(parsed.strategyHistory),
      trainingExamples: sanitizeTrainingExamples(parsed.trainingExamples),
      lastBacktest: sanitizeLastBacktest(parsed.lastBacktest),
    };
  } catch {
    return getDefaultState();
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    const payload: PersistedState = {
      version: 2,
      settings: state.settings,
      onChainSettings: state.onChainSettings,
      alertSettings: state.alertSettings,
      watchlist: state.watchlist.slice(0, MAX_WATCHLIST_ITEMS),
      scanHistory: state.scanHistory.slice(0, MAX_HISTORY_ITEMS),
      smartWallets: state.smartWallets.slice(0, MAX_SMART_WALLETS),
      kols: state.kols.slice(0, MAX_KOLS),
      benchmarks: state.benchmarks.slice(0, MAX_BENCHMARKS),
      pinnedMonitor: state.pinnedMonitor.slice(0, MAX_PINNED_MONITOR),
      paperTrades: state.paperTrades.slice(0, MAX_PAPER_TRADES),
      alertRules: state.alertRules.slice(0, 20),
      alertInbox: state.alertInbox.slice(0, 60),
      autoPaperConfig: state.strategyProfiles?.emerging ?? state.autoPaperConfig,
      strategyProfiles: state.strategyProfiles ?? createDefaultProfilesMap(),
      riskControls: state.riskControls ?? createDefaultRiskControls(),
      botActivityLog: (state.botActivityLog ?? []).slice(0, 80),
      strategyHistory: state.strategyHistory.slice(0, 40),
      trainingExamples: state.trainingExamples.slice(0, 180),
      lastBacktest: state.lastBacktest,
    };
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function parseImportedState(jsonText: string): PersistedState {
  if (jsonText.length > 3_500_000) {
    throw new Error('Import file exceeds 3.5 MB limit.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid AlphaScope backup structure.');
  }
  const obj = parsed as Record<string, unknown>;
  if (
    !('settings' in obj) &&
    !('watchlist' in obj) &&
    !('scanHistory' in obj) &&
    !('smartWallets' in obj) &&
    !('benchmarks' in obj) &&
    !('paperTrades' in obj)
  ) {
    throw new Error(
      'JSON does not contain AlphaScope settings, watchlist, wallets, benchmarks, paperTrades, or scanHistory.'
    );
  }

  const strategyProfiles = sanitizeStrategyProfiles(obj.strategyProfiles, obj.autoPaperConfig);

  return {
    version: 2,
    settings: sanitizeSettings(obj.settings),
    onChainSettings: sanitizeOnChainSettings(obj.onChainSettings),
    alertSettings: sanitizeAlertSettings(obj.alertSettings),
    watchlist: sanitizeWatchlist(obj.watchlist),
    scanHistory: sanitizeHistory(obj.scanHistory),
    smartWallets: sanitizeSmartWallets(obj.smartWallets, true),
    kols: sanitizeKols(obj.kols, true),
    benchmarks: sanitizeBenchmarks(obj.benchmarks, true),
    pinnedMonitor: sanitizePinnedMonitor(obj.pinnedMonitor),
    paperTrades: sanitizePaperTrades(obj.paperTrades),
    alertRules: sanitizeAlertRules(obj.alertRules, true),
    alertInbox: sanitizeAlertInbox(obj.alertInbox),
    autoPaperConfig: strategyProfiles.emerging,
    strategyProfiles,
    riskControls: sanitizeRiskControls(obj.riskControls),
    botActivityLog: sanitizeBotActivityLog(obj.botActivityLog),
    strategyHistory: sanitizeStrategyHistory(obj.strategyHistory),
    trainingExamples: sanitizeTrainingExamples(obj.trainingExamples),
    lastBacktest: sanitizeLastBacktest(obj.lastBacktest),
  };
}

export function parseSmartWalletsBulkImport(rawText: string): SmartWalletEntry[] {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error('Import content is empty.');
  if (trimmed.length > 1_000_000) throw new Error('Import exceeds 1 MB limit.');

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : (parsed as Record<string, unknown>)?.smartWallets;
    const cleaned = sanitizeSmartWallets(arr, false);
    if (cleaned.length === 0) {
      throw new Error('No valid Solana or EVM wallet entries found in JSON.');
    }
    return cleaned;
  }

  // CSV parser: address,alias,chain,winRatePct,holdStyle,winners(pipe-separated)
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const imported: SmartWalletEntry[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    if (line.toLowerCase().startsWith('address,')) continue;
    const parts = line.split(',').map((p) => p.trim().replace(/^"|"$/g, ''));
    const address = parts[0] ?? '';
    if (!isValidWalletAddr(address)) continue;
    const key = address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const alias = parts[1] || `Imported Wallet ${address.slice(0, 6)}`;
    const rawChain = (parts[2] || '').toLowerCase() as SupportedChain;
    const chain: SupportedChain = VALID_CHAINS.has(rawChain)
      ? rawChain
      : address.startsWith('0x')
        ? 'base'
        : 'solana';
    const winRatePct = Math.max(0, Math.min(100, Number(parts[3]) || 68));
    const holdStyle: HoldStyle =
      parts[4] === 'Fast Flipper' ? 'Fast Flipper' : 'Multi-Week Moonshot Holder';
    const winners = parts[5]
      ? parts[5]
          .split('|')
          .map((w) => w.trim())
          .filter(Boolean)
          .slice(0, 12)
      : [];

    imported.push({
      id: `sw-imp-${Date.now()}-${imported.length}`,
      address,
      alias: alias.slice(0, 64),
      chain,
      winRatePct,
      winnersRecognized: winners,
      winnersCount: Math.max(1, winners.length),
      holdStyle,
      discoveredAt: Date.now(),
    });
  }

  if (imported.length === 0) {
    throw new Error(
      'No valid wallet rows found. Expected CSV: address,alias,chain,winRatePct,holdStyle,winners'
    );
  }
  return imported;
}

export function harvestEarlyBuyersIntoSmartWallets(
  existingWallets: SmartWalletEntry[],
  record: AuditedTokenRecord
): { nextWallets: SmartWalletEntry[]; addedCount: number; updatedCount: number } {
  const earlyBuys = (record.forensics?.earlyBuyers ?? [])
    .filter((b) => b.side === 'buy' && isValidWalletAddr(b.wallet))
    .slice(0, 10);

  // Deduplicate unique early buyer wallets sorted by earliest timestamp
  const uniqueBuyers = new Map<string, (typeof earlyBuys)[number]>();
  for (const b of earlyBuys) {
    const key = b.wallet.toLowerCase();
    const prev = uniqueBuyers.get(key);
    if (!prev || b.timestampMs < prev.timestampMs) {
      uniqueBuyers.set(key, b);
    }
  }

  const mcap = record.token.marketCapUsd > 0 ? record.token.marketCapUsd : record.token.fdvUsd;
  const tag = `Bought $${record.token.symbol} at ${formatUsdCompact(mcap)} MC`;
  const byAddr = new Map<string, SmartWalletEntry>(
    existingWallets.map((w) => [w.address.toLowerCase(), { ...w, winnersRecognized: [...w.winnersRecognized] }])
  );

  let addedCount = 0;
  let updatedCount = 0;

  for (const [key, buyer] of uniqueBuyers.entries()) {
    const existing = byAddr.get(key);
    if (existing) {
      const alreadyTagged = existing.winnersRecognized.some((w) =>
        w.toUpperCase().includes(`$${record.token.symbol.toUpperCase()}`)
      );
      if (!alreadyTagged) {
        existing.winnersRecognized = [tag, ...existing.winnersRecognized].slice(0, 20);
        existing.winnersCount = existing.winnersCount + 1;
        updatedCount += 1;
      }
    } else {
      byAddr.set(key, {
        id: `sw-harv-${Date.now()}-${addedCount}`,
        address: buyer.wallet,
        alias: `Harvested ${record.token.symbol} Buyer #${addedCount + 1}`,
        chain: record.token.chain,
        winRatePct: 70,
        winnersRecognized: [tag],
        winnersCount: 1,
        holdStyle:
          record.heuristics.tradeHorizon.includes('Moonshot')
            ? 'Multi-Week Moonshot Holder'
            : 'Fast Flipper',
        discoveredAt: Date.now(),
      });
      addedCount += 1;
    }
  }

  return {
    nextWallets: Array.from(byAddr.values()).slice(0, MAX_SMART_WALLETS),
    addedCount,
    updatedCount,
  };
}
