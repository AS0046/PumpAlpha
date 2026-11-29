import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeQuantitativeHeuristics } from '../src/lib/heuristics.ts';
import {
  calcBlendedTradePnlPct,
  calcTradeFeeFrictionPct,
  collectWeightedTrainingData,
  computeAutoOutcome,
  computeStrategyAllocations,
  createDefaultProfilesMap,
  createDefaultRiskControls,
  DEFAULT_RISK_CONTROLS,
  evaluateDailyDrawdown,
  evaluateOpenTradeExit,
  evaluatePostExitOutcome,
  normalizeWeights,
  runStrategySelfImprovement,
  scoreCandidateForAutoPaper,
  STRATEGY_PROFILE_IDS,
  STRATEGY_PROFILE_META,
} from '../src/lib/strategyEngine.ts';
import { fetchContractSecurity } from './forensics.ts';
import {
  fetchConvictionRunners,
  fetchCreatorReputation,
  fetchFreshGenesisTokens,
  fetchPumpFunCurveTokens,
  fetchSinglePumpFunCoinPrice,
  lookupPumpFunCreatorForMint,
  scanLiveKolActivity,
} from './advanced.ts';
import type {
  AutoBotLogEntry,
  AutoPaperRiskControls,
  AutoPaperStrategyConfig,
  ChainFilter,
  ConvictionRunnerToken,
  KolEntry,
  LabeledTrainingExample,
  PaperTradeEntry,
  PumpFunCurveToken,
  QuantitativeHeuristics,
  SmartWalletEntry,
  StrategyImprovementRecord,
  StrategyProfileId,
  StrategyProfilesMap,
  SupportedChain,
  TokenMarketData,
} from '../src/types/alphascope.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE_PATH = path.resolve(__dirname, '../.alphascope-autopaper.json');
const DEXSCREENER_BASE = 'https://api.dexscreener.com';

const MAX_TRADES = 120;
const MAX_LOGS = 80;
const MAX_HISTORY = 40;
const MAX_EXAMPLES = 180;
const POST_EXIT_WINDOW_MS = 12 * 3_600_000;

export type EmergingScannerFn = (
  chain: ChainFilter,
  minLiq: number,
  maxMcap: number
) => Promise<{
  items: Array<{ token: TokenMarketData; heuristics: QuantitativeHeuristics }>;
}>;

interface PersistedServerBotState {
  profiles: StrategyProfilesMap;
  riskControls: AutoPaperRiskControls;
  paperTrades: PaperTradeEntry[];
  strategyHistory: StrategyImprovementRecord[];
  trainingExamples: LabeledTrainingExample[];
  activityLog: AutoBotLogEntry[];
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  stickyBlockedMints: Record<string, { reason: string; blockedAt: number }>;
  lastScanAt: number | null;
  lastMonitorAt: number | null;
  updatedAt: number;
}

export interface AutoPaperServerSnapshot {
  profiles: StrategyProfilesMap;
  riskControls: AutoPaperRiskControls;
  paperTrades: PaperTradeEntry[];
  strategyHistory: StrategyImprovementRecord[];
  trainingExamples: LabeledTrainingExample[];
  activityLog: AutoBotLogEntry[];
  lastScanAt: number | null;
  lastMonitorAt: number | null;
  backgroundRunning: boolean;
  updatedAt: number;
}

interface DexPairLite {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  marketCap?: number;
  fdv?: number;
  pairCreatedAt?: number;
  volume?: { m5?: number; h1?: number; h6?: number; h24?: number };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
    h6?: { buys?: number; sells?: number };
    h24?: { buys?: number; sells?: number };
  };
  info?: { imageUrl?: string };
}

let state: PersistedServerBotState = createInitialState();
let emergingScannerRef: EmergingScannerFn | null = null;
let daemonStarted = false;
let isScanningNow = false;
let isMonitoringNow = false;
let cachedHeliusKey: string | undefined;
const STICKY_BLOCK_TTL_MS = 24 * 3_600_000;
const ALLOCATOR_LOG_THROTTLE_MS = 6 * 3_600_000;
const lastAllocatorPauseLogAt = new Map<StrategyProfileId, number>();

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function createInitialState(): PersistedServerBotState {
  return {
    profiles: createDefaultProfilesMap(),
    riskControls: createDefaultRiskControls(),
    paperTrades: [],
    strategyHistory: [],
    trainingExamples: [],
    activityLog: [],
    smartWallets: [],
    kols: [],
    stickyBlockedMints: {},
    lastScanAt: null,
    lastMonitorAt: null,
    updatedAt: Date.now(),
  };
}

function sanitizeRiskControlsServer(
  raw: Partial<AutoPaperRiskControls> | undefined
): AutoPaperRiskControls {
  const d = DEFAULT_RISK_CONTROLS;
  if (!raw || typeof raw !== 'object') return createDefaultRiskControls();
  const numIn = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;

  return {
    dailyDrawdownBreakerEnabled:
      typeof raw.dailyDrawdownBreakerEnabled === 'boolean'
        ? raw.dailyDrawdownBreakerEnabled
        : d.dailyDrawdownBreakerEnabled,
    dailyDrawdownLimitPct: Number(
      numIn(raw.dailyDrawdownLimitPct, 3, 60, d.dailyDrawdownLimitPct).toFixed(1)
    ),
    circuitBreakerPauseHours: Math.round(
      numIn(raw.circuitBreakerPauseHours, 1, 72, d.circuitBreakerPauseHours)
    ),
    circuitBreakerPausedUntil:
      typeof raw.circuitBreakerPausedUntil === 'number' &&
      Number.isFinite(raw.circuitBreakerPausedUntil)
        ? raw.circuitBreakerPausedUntil
        : null,
    circuitBreakerReason:
      typeof raw.circuitBreakerReason === 'string' ? raw.circuitBreakerReason.slice(0, 160) : null,
    autoRotationEnabled:
      typeof raw.autoRotationEnabled === 'boolean'
        ? raw.autoRotationEnabled
        : d.autoRotationEnabled,
    minWinRateForActivePct: Math.round(
      numIn(raw.minWinRateForActivePct, 10, 70, d.minWinRateForActivePct)
    ),
    minTradesForRotation: Math.round(
      numIn(raw.minTradesForRotation, 3, 25, d.minTradesForRotation)
    ),
    feeRealismEnabled:
      typeof raw.feeRealismEnabled === 'boolean' ? raw.feeRealismEnabled : d.feeRealismEnabled,
    roundTripSlippagePct: Number(
      numIn(raw.roundTripSlippagePct, 0, 8, d.roundTripSlippagePct).toFixed(2)
    ),
    priorityTipUsd: Number(numIn(raw.priorityTipUsd, 0, 2, d.priorityTipUsd).toFixed(3)),
  };
}

function sanitizeProfileConfig(
  profileId: StrategyProfileId,
  raw: Partial<AutoPaperStrategyConfig> | undefined
): AutoPaperStrategyConfig {
  const defaults = createDefaultProfilesMap()[profileId];
  if (!raw || typeof raw !== 'object') return defaults;
  const numIn = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;

  const w = raw.weights ?? defaults.weights;
  return {
    ...defaults,
    ...raw,
    profileId,
    label: STRATEGY_PROFILE_META[profileId].label,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    autoImproveEnabled:
      typeof raw.autoImproveEnabled === 'boolean'
        ? raw.autoImproveEnabled
        : defaults.autoImproveEnabled,
    autoImproveEveryNTrades: Math.round(
      numIn(raw.autoImproveEveryNTrades, 2, 30, defaults.autoImproveEveryNTrades)
    ),
    version: Math.round(numIn(raw.version, 1, 999, defaults.version)),
    bankrollUsd: Math.round(numIn(raw.bankrollUsd, 10, 10_000_000, defaults.bankrollUsd)),
    positionSizePct: Number(numIn(raw.positionSizePct, 1, 100, defaults.positionSizePct).toFixed(1)),
    maxOpenPositions: Math.round(numIn(raw.maxOpenPositions, 1, 20, defaults.maxOpenPositions)),
    cooldownMinutes: Math.round(numIn(raw.cooldownMinutes, 1, 720, defaults.cooldownMinutes)),
    minDemandScore: Math.round(numIn(raw.minDemandScore, 15, 95, defaults.minDemandScore)),
    minEntropy: Number(numIn(raw.minEntropy, 0.1, 0.95, defaults.minEntropy).toFixed(2)),
    minLiquidityUsd: Math.round(numIn(raw.minLiquidityUsd, 1_000, 5_000_000, defaults.minLiquidityUsd)),
    minMarketCapUsd: Math.round(numIn(raw.minMarketCapUsd, 1_000, 50_000_000, defaults.minMarketCapUsd)),
    maxMarketCapUsd: Math.round(numIn(raw.maxMarketCapUsd, 10_000, 500_000_000, defaults.maxMarketCapUsd)),
    minLiqToMcPct: Number(numIn(raw.minLiqToMcPct, 1, 80, defaults.minLiqToMcPct).toFixed(1)),
    minBuyShare1hPct: Math.round(numIn(raw.minBuyShare1hPct, 25, 90, defaults.minBuyShare1hPct)),
    minBuys5m: Math.round(numIn(raw.minBuys5m, 0, 200, defaults.minBuys5m)),
    requireSafetyPass:
      typeof raw.requireSafetyPass === 'boolean'
        ? raw.requireSafetyPass
        : defaults.requireSafetyPass,
    requireRugCheckPass:
      typeof raw.requireRugCheckPass === 'boolean'
        ? raw.requireRugCheckPass
        : defaults.requireRugCheckPass,
    minStrategyScore: Math.round(numIn(raw.minStrategyScore, 20, 95, defaults.minStrategyScore)),
    takeProfitPct: Math.round(numIn(raw.takeProfitPct, 10, 1000, defaults.takeProfitPct)),
    stopLossPct: Math.round(numIn(raw.stopLossPct, 5, 70, defaults.stopLossPct)),
    trailingActivationPct: Math.round(
      numIn(raw.trailingActivationPct, 5, 300, defaults.trailingActivationPct)
    ),
    trailingDropPct: Math.round(numIn(raw.trailingDropPct, 3, 50, defaults.trailingDropPct)),
    partialTpEnabled:
      typeof raw.partialTpEnabled === 'boolean' ? raw.partialTpEnabled : defaults.partialTpEnabled,
    partialTpTriggerPct: Math.round(
      numIn(raw.partialTpTriggerPct, 15, 400, defaults.partialTpTriggerPct)
    ),
    partialTpSellPct: Math.round(numIn(raw.partialTpSellPct, 15, 85, defaults.partialTpSellPct)),
    moonbagTrailDropPct: Math.round(
      numIn(raw.moonbagTrailDropPct, 5, 50, defaults.moonbagTrailDropPct)
    ),
    moveSlToBreakevenAfterTp1:
      typeof raw.moveSlToBreakevenAfterTp1 === 'boolean'
        ? raw.moveSlToBreakevenAfterTp1
        : defaults.moveSlToBreakevenAfterTp1,
    maxHoldHours: Math.round(numIn(raw.maxHoldHours, 1, 240, defaults.maxHoldHours)),
    winnerThresholdPct: Math.round(
      numIn(raw.winnerThresholdPct, 5, 300, defaults.winnerThresholdPct)
    ),
    minVolumeSurge: Number(numIn(raw.minVolumeSurge, 1.0, 6.0, defaults.minVolumeSurge).toFixed(2)),
    lastOosProfitFactor:
      typeof raw.lastOosProfitFactor === 'number' && Number.isFinite(raw.lastOosProfitFactor)
        ? Number(Math.max(0, Math.min(20, raw.lastOosProfitFactor)).toFixed(2))
        : undefined,
    lastPassedWalkForward:
      typeof raw.lastPassedWalkForward === 'boolean' ? raw.lastPassedWalkForward : undefined,
    lastImprovedSampleCount:
      typeof raw.lastImprovedSampleCount === 'number' && Number.isFinite(raw.lastImprovedSampleCount)
        ? Math.max(0, Math.round(raw.lastImprovedSampleCount))
        : undefined,
    weights: normalizeWeights({
      demand: numIn(w.demand, 8, 45, defaults.weights.demand),
      entropy: numIn(w.entropy, 8, 45, defaults.weights.entropy),
      buyFlow: numIn(w.buyFlow, 8, 45, defaults.weights.buyFlow),
      liqDepth: numIn(w.liqDepth, 8, 45, defaults.weights.liqDepth),
      momentum: numIn(w.momentum, 8, 45, defaults.weights.momentum),
    }),
  };
}

function loadStateFromDisk(): void {
  try {
    if (!fs.existsSync(STATE_FILE_PATH)) return;
    const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Partial<PersistedServerBotState>;
    const defaults = createDefaultProfilesMap();
    const profiles = {} as StrategyProfilesMap;
    for (const pid of STRATEGY_PROFILE_IDS) {
      profiles[pid] = sanitizeProfileConfig(pid, parsed.profiles?.[pid] ?? defaults[pid]);
    }
    const nowMs = Date.now();
    const rawSticky = parsed.stickyBlockedMints;
    const stickyBlockedMints: Record<string, { reason: string; blockedAt: number }> = {};
    if (rawSticky && typeof rawSticky === 'object') {
      for (const [k, v] of Object.entries(rawSticky)) {
        if (
          v &&
          typeof v.reason === 'string' &&
          typeof v.blockedAt === 'number' &&
          nowMs - v.blockedAt < STICKY_BLOCK_TTL_MS
        ) {
          stickyBlockedMints[k] = { reason: v.reason.slice(0, 180), blockedAt: v.blockedAt };
        }
      }
    }
    state = {
      profiles,
      riskControls: sanitizeRiskControlsServer(parsed.riskControls),
      paperTrades: Array.isArray(parsed.paperTrades) ? parsed.paperTrades.slice(0, MAX_TRADES) : [],
      strategyHistory: Array.isArray(parsed.strategyHistory)
        ? parsed.strategyHistory.slice(0, MAX_HISTORY)
        : [],
      trainingExamples: Array.isArray(parsed.trainingExamples)
        ? parsed.trainingExamples.slice(0, MAX_EXAMPLES)
        : [],
      activityLog: Array.isArray(parsed.activityLog) ? parsed.activityLog.slice(0, MAX_LOGS) : [],
      smartWallets: Array.isArray(parsed.smartWallets) ? parsed.smartWallets.slice(0, 80) : [],
      kols: Array.isArray(parsed.kols) ? parsed.kols.slice(0, 60) : [],
      stickyBlockedMints,
      lastScanAt: typeof parsed.lastScanAt === 'number' ? parsed.lastScanAt : null,
      lastMonitorAt: typeof parsed.lastMonitorAt === 'number' ? parsed.lastMonitorAt : null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : nowMs,
    };
  } catch {
    // Start fresh if disk JSON is unreadable
  }
}

function saveStateToDisk(): void {
  state.updatedAt = Date.now();
  try {
    fs.writeFileSync(STATE_FILE_PATH, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore disk write errors gracefully
  }
}

function appendLog(
  profileId: StrategyProfileId,
  type: AutoBotLogEntry['type'],
  symbol: string,
  message: string
): void {
  const entry: AutoBotLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    profileId,
    type,
    symbol: symbol.slice(0, 20),
    message: message.slice(0, 220),
  };
  state.activityLog = [entry, ...state.activityLog].slice(0, MAX_LOGS);
}

async function fetchDexBatchByChain(
  chain: SupportedChain,
  addresses: string[]
): Promise<Map<string, DexPairLite>> {
  const result = new Map<string, DexPairLite>();
  const unique = Array.from(new Set(addresses.filter(Boolean))).slice(0, 30);
  if (unique.length === 0) return result;

  try {
    const res = await fetch(
      `${DEXSCREENER_BASE}/tokens/v1/${encodeURIComponent(chain)}/${unique
        .map(encodeURIComponent)
        .join(',')}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-AutoPaper/1.0' },
        signal: AbortSignal.timeout(8_500),
      }
    );
    if (!res.ok) return result;
    const pairs = (await res.json()) as DexPairLite[];
    if (!Array.isArray(pairs)) return result;

    for (const p of pairs) {
      const addr = p.baseToken?.address?.trim();
      if (!addr) continue;
      const key = addr.toLowerCase();
      const prev = result.get(key);
      if (!prev || toNum(p.liquidity?.usd) > toNum(prev.liquidity?.usd)) {
        result.set(key, p);
      }
    }
  } catch {
    // Ignore transient DexScreener failure
  }
  return result;
}

function dexPairToTokenMarketData(
  p: DexPairLite,
  chain: SupportedChain,
  fallbackSymbol?: string,
  fallbackName?: string
): TokenMarketData | null {
  const addr = p.baseToken?.address?.trim();
  const priceUsd = toNum(p.priceUsd);
  if (!addr || priceUsd <= 0) return null;
  const mcap = toNum(p.marketCap) > 0 ? toNum(p.marketCap) : toNum(p.fdv);
  return {
    address: addr,
    pairAddress: p.pairAddress ?? addr,
    chain,
    dexId: p.dexId ?? 'dex',
    name: (p.baseToken?.name || fallbackName || 'Token').slice(0, 80),
    symbol: (p.baseToken?.symbol || fallbackSymbol || 'TOKEN').slice(0, 24),
    priceUsd,
    marketCapUsd: mcap,
    fdvUsd: toNum(p.fdv) || mcap,
    liquidityUsd: toNum(p.liquidity?.usd),
    pairCreatedAt: typeof p.pairCreatedAt === 'number' ? p.pairCreatedAt : null,
    url: p.url || `https://dexscreener.com/${chain}/${encodeURIComponent(addr)}`,
    imageUrl: p.info?.imageUrl,
    socials: [],
    websites: [],
    source: 'dexscreener',
    volume: {
      m5: toNum(p.volume?.m5),
      h1: toNum(p.volume?.h1),
      h6: toNum(p.volume?.h6),
      h24: toNum(p.volume?.h24),
    },
    priceChange: {
      m5: toNum(p.priceChange?.m5),
      h1: toNum(p.priceChange?.h1),
      h6: toNum(p.priceChange?.h6),
      h24: toNum(p.priceChange?.h24),
    },
    txns: {
      m5: { buys: toNum(p.txns?.m5?.buys), sells: toNum(p.txns?.m5?.sells) },
      h1: { buys: toNum(p.txns?.h1?.buys), sells: toNum(p.txns?.h1?.sells) },
      h6: { buys: toNum(p.txns?.h6?.buys), sells: toNum(p.txns?.h6?.sells) },
      h24: { buys: toNum(p.txns?.h24?.buys), sells: toNum(p.txns?.h24?.sells) },
    },
  };
}

function runnerToTokenMarketData(r: ConvictionRunnerToken): TokenMarketData {
  const approxM5Buys = Math.max(1, Math.round(r.buys1h / 10));
  const approxM5Sells = Math.max(0, Math.round(r.sells1h / 10));
  return {
    address: r.address,
    pairAddress: r.pairAddress,
    chain: r.chain,
    dexId: r.dexId,
    name: r.name,
    symbol: r.symbol,
    priceUsd: r.priceUsd,
    marketCapUsd: r.marketCapUsd,
    fdvUsd: r.marketCapUsd,
    liquidityUsd: r.liquidityUsd,
    pairCreatedAt: r.pairCreatedAt,
    url: r.dexUrl,
    imageUrl: r.imageUrl,
    socials: [],
    websites: [],
    source: 'dexscreener',
    volume: {
      m5: Math.round(r.volume1hUsd / 10),
      h1: r.volume1hUsd,
      h6: r.volume6hUsd,
      h24: r.volume24hUsd,
    },
    priceChange: {
      m5: Number((r.priceChange1h / 6).toFixed(1)),
      h1: r.priceChange1h,
      h6: r.priceChange6h,
      h24: r.priceChange24h,
    },
    txns: {
      m5: { buys: approxM5Buys, sells: approxM5Sells },
      h1: { buys: r.buys1h, sells: r.sells1h },
      h6: { buys: Math.round(r.buys24h / 4), sells: Math.round(r.sells24h / 4) },
      h24: { buys: r.buys24h, sells: r.sells24h },
    },
  };
}

interface SafetyGateResult {
  safe: boolean;
  summary: string;
  blockReason?: string;
}

function recordStickyBlock(chain: SupportedChain, address: string, reason: string): void {
  const key = `${chain}:${address.toLowerCase()}`;
  const nowMs = Date.now();
  state.stickyBlockedMints[key] = { reason: reason.slice(0, 180), blockedAt: nowMs };
  // Prune old entries if map grows large
  const keys = Object.keys(state.stickyBlockedMints);
  if (keys.length > 400) {
    for (const k of keys) {
      if (nowMs - state.stickyBlockedMints[k].blockedAt >= STICKY_BLOCK_TTL_MS) {
        delete state.stickyBlockedMints[k];
      }
    }
  }
}

async function verifyCandidateSafety(
  chain: SupportedChain,
  address: string,
  creatorHint?: string,
  requireRugCheckPass = false
): Promise<SafetyGateResult> {
  const notes: string[] = [];
  const stickyKey = `${chain}:${address.toLowerCase()}`;
  const stickyHit = state.stickyBlockedMints[stickyKey];
  if (stickyHit && Date.now() - stickyHit.blockedAt < STICKY_BLOCK_TTL_MS) {
    return {
      safe: false,
      summary: 'Blocked (24h Sticky Trap)',
      blockReason: `Sticky 24h block: ${stickyHit.reason}`,
    };
  }

  // 1. Live Contract Security (RugCheck on Solana / GoPlus on EVM)
  try {
    const { report } = await fetchContractSecurity(chain, address);
    if (report.status === 'Critical Trap') {
      const topFlag = report.flags.find((f) => f.severity === 'critical')?.label || 'Critical Contract Trap';
      const reason = `${report.provider.toUpperCase()} flagged Critical Trap (${topFlag})`;
      recordStickyBlock(chain, address, reason);
      return {
        safe: false,
        summary: `Blocked: ${topFlag}`,
        blockReason: reason,
      };
    }
    if (report.isHoneypot) {
      const reason = `${report.provider.toUpperCase()} detected Honeypot behavior`;
      recordStickyBlock(chain, address, reason);
      return {
        safe: false,
        summary: 'Blocked: Honeypot',
        blockReason: reason,
      };
    }
    if (report.mintAuthorityActive) {
      const reason = 'Active Mint Authority can dilute supply';
      recordStickyBlock(chain, address, reason);
      return {
        safe: false,
        summary: 'Blocked: Mint Authority Active',
        blockReason: reason,
      };
    }
    if (report.freezeAuthorityEnabled) {
      const reason = 'Freeze Authority enabled — wallets can be frozen';
      recordStickyBlock(chain, address, reason);
      return {
        safe: false,
        summary: 'Blocked: Freeze Authority Enabled',
        blockReason: reason,
      };
    }
    if (report.status === 'Unavailable' && requireRugCheckPass) {
      return {
        safe: false,
        summary: 'Blocked: Security Unavailable',
        blockReason: `${report.provider === 'goplus' ? 'GoPlus' : 'RugCheck'} unavailable — blocked by strict safety gate`,
      };
    }
    notes.push(`${report.provider === 'rugcheck' ? 'RugCheck' : 'GoPlus'}: ${report.status}`);
  } catch {
    if (requireRugCheckPass) {
      return {
        safe: false,
        summary: 'Blocked: Security Timeout',
        blockReason: 'Contract security check timed out — blocked by strict safety gate',
      };
    }
    notes.push('Contract Check: N/A');
  }

  // 2. Solana Dev / Deployer Reputation Check (catches Serial Ruggers & High Churn Devs)
  if (chain === 'solana') {
    try {
      const creator =
        creatorHint && creatorHint.length >= 32
          ? creatorHint
          : await lookupPumpFunCreatorForMint(address);
      if (creator) {
        const rep = await fetchCreatorReputation(creator);
        if (rep) {
          if (rep.verdict === 'Serial Rugger' || rep.verdict === 'High Churn Dev') {
            const reason = `Dev History: ${rep.verdict} (${rep.deadUnder30kCount}/${rep.totalLaunches} dead launches)`;
            recordStickyBlock(chain, address, reason);
            return {
              safe: false,
              summary: `Blocked: ${rep.verdict}`,
              blockReason: reason,
            };
          }
          notes.push(`Dev: ${rep.verdict}`);
        }
      }
    } catch {
      // Non-fatal if creator lookup unavailable
    }
  }

  return {
    safe: true,
    summary: notes.join(' · ') || 'Safety Passed',
  };
}

interface CandidateBundle {
  token: TokenMarketData;
  heuristics: QuantitativeHeuristics;
  feedSource: PaperTradeEntry['feedSource'];
  creatorHint?: string;
  bonusScore?: number;
  preSafetyBlockedReason?: string;
}

async function gatherCandidatesForProfile(
  profileId: StrategyProfileId,
  cfg: AutoPaperStrategyConfig
): Promise<CandidateBundle[]> {
  const bundles: CandidateBundle[] = [];
  const seen = new Set<string>();

  const pushUnique = (b: CandidateBundle) => {
    const key = `${b.token.chain}:${b.token.address.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    bundles.push(b);
  };

  if (profileId === 'emerging') {
    // 1. Emerging DEX Scanner
    if (emergingScannerRef) {
      try {
        const scanRes = await emergingScannerRef(
          cfg.allowedChain,
          Math.max(5_000, Math.min(cfg.minLiquidityUsd, 15_000)),
          Math.max(cfg.maxMarketCapUsd, 1_500_000)
        );
        for (const item of scanRes.items.slice(0, 20)) {
          pushUnique({
            token: item.token,
            heuristics: item.heuristics,
            feedSource: 'scanner',
          });
        }
      } catch {
        // Ignore transient scanner error
      }
    }

    // 2. Pump.fun Graduating (if Solana is allowed)
    if (cfg.allowedChain === 'all' || cfg.allowedChain === 'solana') {
      try {
        const pf = await fetchPumpFunCurveTokens('graduating');
        const mints = pf.tokens.slice(0, 15).map((t) => t.mint);
        const dexMap = await fetchDexBatchByChain('solana', mints);
        for (const t of pf.tokens.slice(0, 15)) {
          const pair = dexMap.get(t.mint.toLowerCase());
          if (!pair) continue;
          const token = dexPairToTokenMarketData(pair, 'solana', t.symbol, t.name);
          if (!token) continue;
          pushUnique({
            token,
            heuristics: computeQuantitativeHeuristics(token),
            feedSource: 'graduating',
            creatorHint: t.creator,
          });
        }
      } catch {
        // Non-fatal
      }
    }
  } else if (profileId === 'runners') {
    try {
      const res = await fetchConvictionRunners({
        chain: cfg.allowedChain,
        smartWallets: state.smartWallets,
        kols: state.kols,
        heliusApiKey: cachedHeliusKey,
      });
      for (const r of res.runners.slice(0, 20)) {
        const token = runnerToTokenMarketData(r);
        const heuristics = computeQuantitativeHeuristics(token);
        const blockedReason =
          r.creatorVerdict === 'Serial Rugger' || r.creatorVerdict === 'High Churn Dev'
            ? `Dev History: ${r.creatorVerdict}`
            : r.securityStatus === 'Critical Trap'
              ? 'Contract flagged Critical Trap'
              : undefined;
        pushUnique({
          token,
          heuristics,
          feedSource: 'runners',
          bonusScore: Math.min(14, Math.round(r.convictionScore * 0.14)),
          preSafetyBlockedReason: blockedReason,
        });
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'mayhem' || profileId === 'rugbounce') {
    const mode = profileId === 'mayhem' ? 'mayhem' : 'degen';
    try {
      const pf = await fetchPumpFunCurveTokens(mode);
      const topTokens: PumpFunCurveToken[] = pf.tokens.slice(0, 18);
      const dexMap = await fetchDexBatchByChain(
        'solana',
        topTokens.map((t) => t.mint)
      );
      for (const t of topTokens) {
        const pair = dexMap.get(t.mint.toLowerCase());
        if (!pair) continue;
        const token = dexPairToTokenMarketData(pair, 'solana', t.symbol, t.name);
        if (!token) continue;
        const bonus =
          profileId === 'mayhem'
            ? t.mayhemState === 'active'
              ? 12
              : 6
            : Math.min(15, Math.round((t.degenScore ?? 0) * 0.16));
        pushUnique({
          token,
          heuristics: computeQuantitativeHeuristics(token),
          feedSource: profileId === 'mayhem' ? 'mayhem' : 'rugbounce',
          creatorHint: t.creator,
          bonusScore: bonus,
        });
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'prebond') {
    // 1. Pre-Bonding Curve Sniper (75%–92% Pump.fun Graduation Front-Run)
    try {
      const pf = await fetchPumpFunCurveTokens('graduating');
      const nearBond = pf.tokens
        .filter((t) => t.bondingProgressPct >= 75 && t.bondingProgressPct <= 94)
        .slice(0, 18);
      const dexMap = await fetchDexBatchByChain(
        'solana',
        nearBond.map((t) => t.mint)
      );
      for (const t of nearBond) {
        const pair = dexMap.get(t.mint.toLowerCase());
        let token: TokenMarketData | null = pair
          ? dexPairToTokenMarketData(pair, 'solana', t.symbol, t.name)
          : null;
        if (!token && t.marketCapUsd >= 18_000) {
          const estPrice = t.marketCapUsd / 1_000_000_000;
          const vol1h = t.volume1hUsd ?? Math.max(4_000, t.velocityUsdPerMin * 30);
          const tx5 = Math.max(10, t.txns5m ?? 12);
          token = {
            address: t.mint,
            pairAddress: t.mint,
            chain: 'solana',
            dexId: 'pumpfun-curve',
            url: `https://pump.fun/coin/${t.mint}`,
            name: t.name,
            symbol: t.symbol,
            priceUsd: estPrice,
            liquidityUsd: Math.max(10_000, t.marketCapUsd * 0.28),
            marketCapUsd: t.marketCapUsd,
            fdvUsd: t.marketCapUsd,
            pairCreatedAt: t.createdAt,
            source: 'pre-dex',
            isPreDex: true,
            volume: {
              m5: Math.max(800, vol1h * 0.18),
              h1: Math.max(4_000, vol1h),
              h6: vol1h * 2.2,
              h24: Math.max(12_000, vol1h * 3.0),
            },
            priceChange: {
              m5: t.priceChange5m ?? 6,
              h1: t.priceChange1h ?? 24,
              h6: Math.max(24, t.priceChange1h ?? 45),
              h24: Math.max(40, (t.priceChange1h ?? 24) * 2),
            },
            txns: {
              m5: { buys: Math.max(7, Math.round(tx5 * 0.68)), sells: Math.max(2, Math.round(tx5 * 0.32)) },
              h1: { buys: Math.max(25, Math.round(tx5 * 3.2)), sells: Math.max(10, Math.round(tx5 * 1.4)) },
              h6: { buys: Math.max(40, Math.round(tx5 * 5)), sells: Math.max(18, Math.round(tx5 * 2.4)) },
              h24: { buys: Math.max(55, Math.round(tx5 * 7)), sells: Math.max(25, Math.round(tx5 * 3.2)) },
            },
            socials: [],
            websites: [],
          };
        }
        if (!token) continue;
        const curveBonus = t.bondingProgressPct >= 82 ? 12 : 8;
        pushUnique({
          token,
          heuristics: computeQuantitativeHeuristics(token),
          feedSource: 'prebond',
          creatorHint: t.creator,
          bonusScore: curveBonus,
        });
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'gradflush') {
    // 2. Post-Migration Dip Sniper (Graduation Flush Reclaim)
    try {
      const pf = await fetchPumpFunCurveTokens('graduated');
      const recentGrads = pf.tokens.slice(0, 22);
      const dexMap = await fetchDexBatchByChain(
        'solana',
        recentGrads.map((t) => t.mint)
      );
      for (const t of recentGrads) {
        const pair = dexMap.get(t.mint.toLowerCase());
        if (!pair) continue;
        const token = dexPairToTokenMarketData(pair, 'solana', t.symbol, t.name);
        if (!token) continue;
        const ageHours = token.pairCreatedAt
          ? (Date.now() - token.pairCreatedAt) / 3_600_000
          : 2;
        const buys5m = token.txns.m5.buys;
        const sells5m = token.txns.m5.sells;
        const buyRatio5m = buys5m / Math.max(1, buys5m + sells5m);
        const flushed = token.priceChange.h1 <= -20 || token.priceChange.h6 <= -30;
        const reclaiming = buyRatio5m >= 0.56 && buys5m >= 5 && token.priceChange.m5 >= -2;
        if (ageHours <= 6 && flushed && reclaiming) {
          pushUnique({
            token,
            heuristics: computeQuantitativeHeuristics(token),
            feedSource: 'gradflush',
            creatorHint: t.creator,
            bonusScore: 12,
          });
        }
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'smartcopy') {
    // 3. Smart Money & KOL Copy-Snipe (<$650K MC Confluence)
    try {
      const mintsToFetch = new Map<string, number>();
      if (state.kols.length > 0 && cachedHeliusKey) {
        try {
          const kolFeed = await scanLiveKolActivity(state.kols, cachedHeliusKey);
          for (const item of kolFeed.items) {
            if (item.status === 'Holding' && item.lastActionSide === 'buy') {
              const k = item.tokenAddress;
              mintsToFetch.set(k, (mintsToFetch.get(k) ?? 0) + 1);
            }
          }
        } catch {
          // Non-fatal
        }
      }
      if (mintsToFetch.size > 0) {
        const dexMap = await fetchDexBatchByChain('solana', Array.from(mintsToFetch.keys()).slice(0, 20));
        for (const [mint, hits] of mintsToFetch.entries()) {
          const pair = dexMap.get(mint.toLowerCase());
          if (!pair) continue;
          const token = dexPairToTokenMarketData(pair, 'solana');
          if (!token) continue;
          const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
          if (mcap <= cfg.maxMarketCapUsd) {
            pushUnique({
              token,
              heuristics: computeQuantitativeHeuristics(token),
              feedSource: 'smartcopy',
              bonusScore: hits >= 2 ? 18 : 10,
            });
          }
        }
      }

      // Also pull runners with verified smart-money / KOL confluence under maxMarketCapUsd
      const runnersRes = await fetchConvictionRunners({
        chain: cfg.allowedChain,
        smartWallets: state.smartWallets,
        kols: state.kols,
        heliusApiKey: cachedHeliusKey,
      });
      for (const r of runnersRes.runners) {
        const confluenceCount = r.matchedSmartWallets.length + r.matchedKols.length;
        if (confluenceCount < 1 || r.marketCapUsd > cfg.maxMarketCapUsd) continue;
        const token = runnerToTokenMarketData(r);
        const blockedReason =
          r.creatorVerdict === 'Serial Rugger' || r.creatorVerdict === 'High Churn Dev'
            ? `Dev History: ${r.creatorVerdict}`
            : r.securityStatus === 'Critical Trap'
              ? 'Contract flagged Critical Trap'
              : undefined;
        pushUnique({
          token,
          heuristics: computeQuantitativeHeuristics(token),
          feedSource: 'smartcopy',
          bonusScore: confluenceCount >= 2 ? 16 : 9,
          preSafetyBlockedReason: blockedReason,
        });
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'cto' || profileId === 'boostbreakout') {
    // 4 & 6. DexScreener Paid Profiles / Boosts (CTO Reversal & Boost Velocity Scalp)
    try {
      const endpoint =
        profileId === 'cto'
          ? `${DEXSCREENER_BASE}/token-profiles/latest/v1`
          : `${DEXSCREENER_BASE}/token-boosts/latest/v1`;
      const topEndpoint = `${DEXSCREENER_BASE}/token-boosts/top/v1`;

      const mints = new Set<string>();
      for (const url of [endpoint, topEndpoint]) {
        try {
          const r = await fetch(url, { headers: { Accept: 'application/json' } });
          if (!r.ok) continue;
          const list = (await r.json()) as Array<{ chainId?: string; tokenAddress?: string }>;
          if (!Array.isArray(list)) continue;
          for (const item of list) {
            if (
              (cfg.allowedChain === 'all' || item.chainId === cfg.allowedChain) &&
              item.chainId === 'solana' &&
              typeof item.tokenAddress === 'string'
            ) {
              mints.add(item.tokenAddress);
              if (mints.size >= 28) break;
            }
          }
        } catch {
          // Ignore single feed failure
        }
      }

      const dexMap = await fetchDexBatchByChain('solana', Array.from(mints));
      for (const pair of dexMap.values()) {
        const token = dexPairToTokenMarketData(pair, 'solana');
        if (!token) continue;
        const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
        if (mcap < cfg.minMarketCapUsd || mcap > cfg.maxMarketCapUsd) continue;

        if (profileId === 'cto') {
          const hadDump = token.priceChange.h6 <= -25 || token.priceChange.h24 <= -35;
          const freshCommunityBid =
            token.txns.m5.buys >= 7 && (token.priceChange.h1 >= 0 || token.priceChange.m5 >= 3);
          if (hadDump && freshCommunityBid) {
            pushUnique({
              token,
              heuristics: computeQuantitativeHeuristics(token),
              feedSource: 'cto',
              bonusScore: 12,
            });
          }
        } else {
          const volSurge5m =
            token.volume.h1 > 0 ? (token.volume.m5 * 12) / token.volume.h1 : 1;
          const notOverextended = token.priceChange.h1 <= 120;
          if (volSurge5m >= 2.0 && notOverextended && token.txns.m5.buys >= 8) {
            pushUnique({
              token,
              heuristics: computeQuantitativeHeuristics(token),
              feedSource: 'boostbreakout',
              bonusScore: volSurge5m >= 3.5 ? 14 : 9,
            });
          }
        }
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'firstmint') {
    // 5. Fresh-Deployer Low-Cap Ignition (<$55K MC, <45m old, high human entropy)
    if (emergingScannerRef) {
      try {
        const scanRes = await emergingScannerRef(cfg.allowedChain, 6_000, 65_000);
        for (const item of scanRes.items) {
          const mcap =
            item.token.marketCapUsd > 0 ? item.token.marketCapUsd : item.token.fdvUsd;
          const ageHours = item.token.pairCreatedAt
            ? (Date.now() - item.token.pairCreatedAt) / 3_600_000
            : 2;
          if (
            ageHours <= 1.25 &&
            mcap >= cfg.minMarketCapUsd &&
            mcap <= cfg.maxMarketCapUsd &&
            item.heuristics.demandBreakdown.buySizeEntropyScore >= 0.54
          ) {
            pushUnique({
              token: item.token,
              heuristics: item.heuristics,
              feedSource: 'firstmint',
              bonusScore: 10,
            });
          }
        }
      } catch {
        // Non-fatal
      }
    }
  } else if (profileId === 'genesis3k') {
    // 8. Genesis $3K Micro-Cap Sniper (Brand-new launches $3K–$28K MC, <25m old)
    try {
      const fresh = await fetchFreshGenesisTokens(cfg.minMarketCapUsd, cfg.maxMarketCapUsd);
      const dexMap = await fetchDexBatchByChain(
        'solana',
        fresh.map((t) => t.mint)
      );
      for (const t of fresh) {
        const pair = dexMap.get(t.mint.toLowerCase());
        let token: TokenMarketData | null = pair
          ? dexPairToTokenMarketData(pair, 'solana', t.symbol, t.name)
          : null;

        if (!token && t.marketCapUsd >= cfg.minMarketCapUsd && t.marketCapUsd <= cfg.maxMarketCapUsd) {
          const estPrice = t.marketCapUsd / 1_000_000_000;
          const ageMin = Math.max(1, (Date.now() - t.createdAt) / 60_000);
          const estVol5m = Math.max(600, t.velocityUsdPerMin * Math.min(5, ageMin) * 1.4);
          const estVol1h = Math.max(2_200, estVol5m * 3.2);
          const estBuys5m = Math.max(6, Math.round(estVol5m / 110));
          const estSells5m = Math.max(2, Math.round(estBuys5m * 0.45));
          token = {
            address: t.mint,
            pairAddress: t.mint,
            chain: 'solana',
            dexId: 'pumpfun-curve',
            url: `https://pump.fun/coin/${t.mint}`,
            name: t.name,
            symbol: t.symbol,
            priceUsd: estPrice,
            liquidityUsd: Math.max(2_200, Math.round(t.marketCapUsd * 0.42)),
            marketCapUsd: t.marketCapUsd,
            fdvUsd: t.marketCapUsd,
            pairCreatedAt: t.createdAt,
            source: 'pre-dex',
            isPreDex: true,
            volume: {
              m5: estVol5m,
              h1: estVol1h,
              h6: estVol1h * 1.4,
              h24: estVol1h * 1.8,
            },
            priceChange: {
              m5: t.priceChange5m ?? 12,
              h1: t.priceChange1h ?? 22,
              h6: t.priceChange1h ?? 22,
              h24: t.priceChange1h ?? 22,
            },
            txns: {
              m5: { buys: estBuys5m, sells: estSells5m },
              h1: { buys: estBuys5m * 2, sells: estSells5m * 2 },
              h6: { buys: estBuys5m * 2, sells: estSells5m * 2 },
              h24: { buys: estBuys5m * 2, sells: estSells5m * 2 },
            },
            socials: t.twitterUrl ? [{ type: 'twitter', url: t.twitterUrl }] : [],
            websites: t.websiteUrl ? [t.websiteUrl] : [],
          };
        }
        if (!token) continue;
        const ageMinutes = token.pairCreatedAt
          ? Math.max(0.5, (Date.now() - token.pairCreatedAt) / 60_000)
          : 15;
        const hasSocials = Boolean(t.twitterUrl || t.websiteUrl || token.socials.length > 0);
        const bonus = (ageMinutes <= 10 ? 12 : 7) + (hasSocials ? 6 : 0);
        pushUnique({
          token,
          heuristics: computeQuantitativeHeuristics(token),
          feedSource: 'genesis3k',
          creatorHint: t.creator,
          bonusScore: bonus,
        });
      }
    } catch {
      // Non-fatal
    }
  } else if (profileId === 'zombie') {
    // 7. Second-Wave "Zombie Runner" Awakening (12h–168h dormant coins waking on 2.4x+ 1h volume)
    try {
      const res = await fetchConvictionRunners({
        chain: cfg.allowedChain,
        smartWallets: state.smartWallets,
        kols: state.kols,
        heliusApiKey: cachedHeliusKey,
      });
      for (const r of res.runners) {
        const token = runnerToTokenMarketData(r);
        const ageHours = r.ageDays * 24;
        const wakeRatio =
          token.volume.h24 > 0 ? (token.volume.h1 * 24) / token.volume.h24 : 1;
        if (ageHours >= 12 && ageHours <= 168 && wakeRatio >= 2.2 && token.priceChange.h1 >= 6) {
          const blockedReason =
            r.creatorVerdict === 'Serial Rugger' || r.creatorVerdict === 'High Churn Dev'
              ? `Dev History: ${r.creatorVerdict}`
              : r.securityStatus === 'Critical Trap'
                ? 'Contract flagged Critical Trap'
                : undefined;
          pushUnique({
            token,
            heuristics: computeQuantitativeHeuristics(token),
            feedSource: 'zombie',
            bonusScore: wakeRatio >= 3.2 ? 14 : 9,
            preSafetyBlockedReason: blockedReason,
          });
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return bundles;
}

export interface ScanExecutionResult {
  opened: PaperTradeEntry[];
  blocked: Array<{ profileId: StrategyProfileId; symbol: string; reason: string }>;
  profilesScanned: StrategyProfileId[];
}

export async function scanAndExecuteProfiles(
  target: StrategyProfileId | 'all',
  forceManual: boolean
): Promise<ScanExecutionResult> {
  if (isScanningNow) {
    return { opened: [], blocked: [], profilesScanned: [] };
  }
  isScanningNow = true;

  const opened: PaperTradeEntry[] = [];
  const blocked: Array<{ profileId: StrategyProfileId; symbol: string; reason: string }> = [];
  const profilesScanned: StrategyProfileId[] = [];
  const openedInCycle = new Set<string>();

  try {
    // 1. Daily Drawdown Circuit Breaker Check
    const refBankroll = state.profiles.emerging.bankrollUsd || 100;
    const ddCheck = evaluateDailyDrawdown(
      state.paperTrades,
      refBankroll,
      state.riskControls
    );
    if (ddCheck.isBreached && !ddCheck.isPaused) {
      const pauseMs = Math.max(1, state.riskControls.circuitBreakerPauseHours) * 3_600_000;
      state.riskControls = {
        ...state.riskControls,
        circuitBreakerPausedUntil: Date.now() + pauseMs,
        circuitBreakerReason: `24h loss $${Math.abs(ddCheck.dailyPnlUsd).toFixed(2)} hit -$${ddCheck.limitUsd.toFixed(2)} limit`,
      };
      appendLog(
        'emerging',
        'circuit-breaker',
        'CIRCUIT BREAKER',
        `Paused all auto-entries for ${state.riskControls.circuitBreakerPauseHours}h (${state.riskControls.circuitBreakerReason})`
      );
      saveStateToDisk();
    }

    if (
      state.riskControls.dailyDrawdownBreakerEnabled &&
      (state.riskControls.circuitBreakerPausedUntil ?? 0) > Date.now()
    ) {
      if (forceManual) {
        appendLog(
          target === 'all' ? 'emerging' : target,
          'circuit-breaker',
          'BREAKER ACTIVE',
          `Entries blocked by Daily Drawdown Breaker (${ddCheck.pausedRemainingMinutes}m left). Reset breaker to resume.`
        );
        saveStateToDisk();
      }
      return { opened, blocked, profilesScanned };
    }

    // 2. Strategy Capital Allocator (Auto-Rotation)
    const allocations = computeStrategyAllocations(
      state.profiles,
      state.paperTrades,
      state.riskControls
    );

    const profileIds: StrategyProfileId[] =
      target === 'all' ? STRATEGY_PROFILE_IDS : [target];

    for (const pid of profileIds) {
      const cfg = state.profiles[pid];
      if (!forceManual && !cfg.enabled) continue;
      // On manual "all", scan enabled profiles, or fallback to emerging if none are enabled
      if (forceManual && target === 'all' && !cfg.enabled) {
        const anyEnabled = STRATEGY_PROFILE_IDS.some((id) => state.profiles[id].enabled);
        if (anyEnabled || pid !== 'emerging') continue;
      }

      const alloc = allocations[pid];
      if (state.riskControls.autoRotationEnabled && alloc?.status === 'Paused (Low WR)' && !forceManual) {
        const prevLogged = lastAllocatorPauseLogAt.get(pid) ?? 0;
        if (Date.now() - prevLogged >= ALLOCATOR_LOG_THROTTLE_MS) {
          lastAllocatorPauseLogAt.set(pid, Date.now());
          appendLog(
            pid,
            'allocator',
            STRATEGY_PROFILE_META[pid].shortLabel,
            `Auto-Rotation paused ${STRATEGY_PROFILE_META[pid].shortLabel}: ${alloc.reason}`
          );
          saveStateToDisk();
        }
        continue;
      } else if (alloc?.status !== 'Paused (Low WR)') {
        lastAllocatorPauseLogAt.delete(pid);
      }

      profilesScanned.push(pid);

      const openForProfile = state.paperTrades.filter(
        (t) => t.status === 'open' && (t.profileId ?? 'emerging') === pid
      );
      const effectiveMaxSlots = state.riskControls.autoRotationEnabled && alloc
        ? Math.max(forceManual ? 1 : 0, alloc.effectiveMaxSlots)
        : cfg.maxOpenPositions;
      let availableSlots = effectiveMaxSlots - openForProfile.length;
      if (availableSlots <= 0) continue;

      const nowMs = Date.now();
      const cooldownMs = Math.max(1, cfg.cooldownMinutes) * 60_000;
      const cooldownBlocked = new Set<string>();
      for (const t of state.paperTrades) {
        const k = `${t.chain}:${t.address.toLowerCase()}`;
        if (t.status === 'open') {
          cooldownBlocked.add(k);
        } else if (nowMs - (t.closedAt ?? t.openedAt) < cooldownMs) {
          cooldownBlocked.add(k);
        }
      }

      const candidates = await gatherCandidatesForProfile(pid, cfg);
      const scored = candidates
        .map((c) => {
          const ev = scoreCandidateForAutoPaper(c.token, c.heuristics, cfg);
          const adjustedScore = Math.min(100, ev.score + (c.bonusScore ?? 0));
          // Re-check pass with bonus score only if the sole blocker was strategy score
          const nonScoreBlockers = ev.blockers.filter((b) => !b.startsWith('Strategy score'));
          const pass =
            nonScoreBlockers.length === 0 && adjustedScore >= cfg.minStrategyScore;
          return {
            bundle: c,
            evalRes: {
              ...ev,
              score: adjustedScore,
              pass,
            },
          };
        })
        .filter(({ bundle, evalRes }) => {
          const key = `${bundle.token.chain}:${bundle.token.address.toLowerCase()}`;
          return evalRes.pass && !cooldownBlocked.has(key);
        })
        .sort((a, b) => b.evalRes.score - a.evalRes.score)
        .slice(0, Math.min(6, availableSlots + 3));

      const posSizeUsd = Number(
        Math.max(1, cfg.bankrollUsd * (cfg.positionSizePct / 100)).toFixed(2)
      );

      // Compute free available cash across all currently open positions so we never overspend the bankroll
      const computeAvailableCashUsd = () => {
        let deployedUsd = 0;
        let realizedPnlUsd = 0;
        for (const t of state.paperTrades) {
          const pSize =
            t.positionSizeUsd ??
            Math.max(1, cfg.bankrollUsd * (cfg.positionSizePct / 100));
          if (t.status === 'open') {
            const remFrac = Math.max(0, Math.min(1, (t.remainingPositionPct ?? 100) / 100));
            deployedUsd += pSize * remFrac;
            if (t.tp1Hit) {
              if (typeof t.realizedPartialPnlUsd === 'number') {
                realizedPnlUsd += t.realizedPartialPnlUsd;
              } else if (typeof t.tp1PriceUsd === 'number' && t.entryPriceUsd > 0) {
                const soldFrac = 1 - remFrac;
                realizedPnlUsd +=
                  pSize * soldFrac * ((t.tp1PriceUsd - t.entryPriceUsd) / t.entryPriceUsd);
              }
            }
          } else {
            const pct = calcBlendedTradePnlPct(t);
            realizedPnlUsd += pSize * (pct / 100);
          }
        }
        return Math.max(0, Number((cfg.bankrollUsd + realizedPnlUsd - deployedUsd).toFixed(2)));
      };

      // Batch-verify live DexScreener prices & liquidity for all shortlisted candidates
      // so entry price/liquidity matches the monitor oracle 100% (prevents Gecko vs DexScreener mismatch)
      const verifyByChain = new Map<SupportedChain, string[]>();
      for (const { bundle } of scored) {
        const list = verifyByChain.get(bundle.token.chain) ?? [];
        list.push(bundle.token.address);
        verifyByChain.set(bundle.token.chain, list);
      }
      const dexVerifyMaps = new Map<SupportedChain, Map<string, DexPairLite>>();
      for (const [ch, addrs] of verifyByChain.entries()) {
        dexVerifyMaps.set(ch, await fetchDexBatchByChain(ch, addrs));
      }

      for (const { bundle, evalRes } of scored) {
        if (availableSlots <= 0) break;

        const addrLower = bundle.token.address.toLowerCase();
        const cycleKey = `${bundle.token.chain}:${addrLower}`;
        if (
          openedInCycle.has(cycleKey) ||
          state.paperTrades.some(
            (t) =>
              t.status === 'open' &&
              t.chain === bundle.token.chain &&
              t.address.toLowerCase() === addrLower
          )
        ) {
          continue;
        }

        const freeCashUsd = computeAvailableCashUsd();
        if (freeCashUsd + 0.01 < posSizeUsd) {
          appendLog(
            pid,
            'blocked',
            bundle.token.symbol,
            `Paused entry: free cash $${freeCashUsd.toFixed(2)} < $${posSizeUsd.toFixed(2)} trade size`
          );
          break;
        }

        // Oracle verification against DexScreener (same oracle used by trade monitor)
        let entryPriceUsd = bundle.token.priceUsd;
        let entryLiquidityUsd = bundle.token.liquidityUsd;
        let entryMarketCapUsd =
          bundle.token.marketCapUsd > 0 ? bundle.token.marketCapUsd : bundle.token.fdvUsd;
        let entryPairAddress = bundle.token.pairAddress;

        const dexPair = dexVerifyMaps.get(bundle.token.chain)?.get(addrLower);
        const dexPrice = dexPair ? toNum(dexPair.priceUsd) : 0;
        const dexLiq = dexPair ? toNum(dexPair.liquidity?.usd) : 0;
        const dexMc = dexPair ? toNum(dexPair.marketCap) || toNum(dexPair.fdv) : 0;

        if (dexPrice > 0) {
          if (!bundle.token.isPreDex && entryPriceUsd > 0) {
            const devRatio = Math.abs(dexPrice - entryPriceUsd) / dexPrice;
            if (devRatio > 0.25) {
              const reason = `Oracle price mismatch (${Math.round(devRatio * 100)}% Gecko vs DexScreener)`;
              blocked.push({ profileId: pid, symbol: bundle.token.symbol, reason });
              appendLog(pid, 'blocked', bundle.token.symbol, `Blocked entry: ${reason}`);
              continue;
            }
          }
          if (dexLiq > 0 && dexLiq < cfg.minLiquidityUsd) {
            const reason = `Verified DexScreener LP $${Math.round(dexLiq).toLocaleString()} < $${cfg.minLiquidityUsd.toLocaleString()}`;
            blocked.push({ profileId: pid, symbol: bundle.token.symbol, reason });
            appendLog(pid, 'blocked', bundle.token.symbol, `Blocked entry: ${reason}`);
            continue;
          }
          if (dexMc > 0 && (dexMc < cfg.minMarketCapUsd * 0.7 || dexMc > cfg.maxMarketCapUsd * 1.25)) {
            const reason = `Verified DexScreener MCap $${Math.round(dexMc).toLocaleString()} outside profile band`;
            blocked.push({ profileId: pid, symbol: bundle.token.symbol, reason });
            appendLog(pid, 'blocked', bundle.token.symbol, `Blocked entry: ${reason}`);
            continue;
          }
          entryPriceUsd = dexPrice;
          if (dexLiq > 0) entryLiquidityUsd = dexLiq;
          if (dexMc > 0) entryMarketCapUsd = dexMc;
          if (dexPair?.pairAddress) entryPairAddress = dexPair.pairAddress;
        } else if (bundle.token.source === 'geckoterminal' && !bundle.token.isPreDex) {
          const reason = 'Unindexed on DexScreener — skipped to prevent oracle mismatch';
          blocked.push({ profileId: pid, symbol: bundle.token.symbol, reason });
          appendLog(pid, 'blocked', bundle.token.symbol, `Blocked entry: ${reason}`);
          continue;
        }

        let safetySummary = 'Safety Check Bypassed';
        if (cfg.requireSafetyPass) {
          if (bundle.preSafetyBlockedReason) {
            blocked.push({
              profileId: pid,
              symbol: bundle.token.symbol,
              reason: bundle.preSafetyBlockedReason,
            });
            appendLog(
              pid,
              'blocked',
              bundle.token.symbol,
              `Blocked entry: ${bundle.preSafetyBlockedReason}`
            );
            continue;
          }

          const gate = await verifyCandidateSafety(
            bundle.token.chain,
            bundle.token.address,
            bundle.creatorHint,
            Boolean(cfg.requireRugCheckPass)
          );
          if (!gate.safe) {
            const reason = gate.blockReason || gate.summary;
            blocked.push({
              profileId: pid,
              symbol: bundle.token.symbol,
              reason,
            });
            appendLog(pid, 'blocked', bundle.token.symbol, `Blocked entry: ${reason}`);
            continue;
          }
          safetySummary = gate.summary;
        }

        const feeFrictionPct = calcTradeFeeFrictionPct(posSizeUsd, state.riskControls);
        const estimatedFeeUsd = Number(((posSizeUsd * feeFrictionPct) / 100).toFixed(3));

        const verifiedFeatures = {
          ...evalRes.features,
          marketCapUsd: Math.round(entryMarketCapUsd),
          liquidityUsd: Math.round(entryLiquidityUsd),
          liqToMcPct:
            entryMarketCapUsd > 0
              ? Number(((entryLiquidityUsd / entryMarketCapUsd) * 100).toFixed(1))
              : evalRes.features.liqToMcPct,
        };

        const newTrade: PaperTradeEntry = {
          id: `pt-auto-${Date.now()}-${pid.slice(0, 3)}-${bundle.token.symbol.slice(0, 6)}`,
          address: bundle.token.address,
          pairAddress: entryPairAddress,
          chain: bundle.token.chain,
          symbol: bundle.token.symbol,
          name: bundle.token.name,
          openedAt: Date.now(),
          status: 'open',
          executionMode: 'auto',
          profileId: pid,
          feedSource: bundle.feedSource,
          positionSizeUsd: posSizeUsd,
          feeFrictionPct,
          estimatedFeeUsd,
          remainingPositionPct: 100,
          tp1Hit: false,
          entryPriceUsd,
          entryMarketCapUsd,
          entryLiquidityUsd,
          livePriceUsd: entryPriceUsd,
          liveMarketCapUsd: entryMarketCapUsd,
          peakPriceUsd: entryPriceUsd,
          takeProfitPct: cfg.takeProfitPct,
          stopLossPct: cfg.stopLossPct,
          trailingActivationPct: cfg.trailingActivationPct,
          trailingDropPct: cfg.trailingDropPct,
          partialTpEnabled: cfg.partialTpEnabled,
          partialTpTriggerPct: cfg.partialTpTriggerPct,
          partialTpSellPct: cfg.partialTpSellPct,
          moonbagTrailDropPct: cfg.moonbagTrailDropPct,
          moveSlToBreakevenAfterTp1: cfg.moveSlToBreakevenAfterTp1,
          securityCheckSummary: safetySummary,
          strategyVersion: cfg.version,
          strategyScore: evalRes.score,
          entryFeatures: verifiedFeatures,
          verdict: 'QUANT ONLY',
          confidenceScore: evalRes.score,
          lifecycleStage: bundle.heuristics.lifecycleStage,
          tradeHorizon: bundle.heuristics.tradeHorizon,
          invalidationSummary: cfg.partialTpEnabled
            ? `TP1 +${cfg.partialTpTriggerPct}% (${cfg.partialTpSellPct}%) · Moonbag -${cfg.moonbagTrailDropPct}% · TP2 +${cfg.takeProfitPct}% · SL -${cfg.stopLossPct}%`
            : `Auto TP +${cfg.takeProfitPct}% · SL -${cfg.stopLossPct}% · Trail +${cfg.trailingActivationPct}%/-${cfg.trailingDropPct}%`,
        };

        openedInCycle.add(cycleKey);
        state.paperTrades = [newTrade, ...state.paperTrades].slice(0, MAX_TRADES);
        opened.push(newTrade);
        availableSlots -= 1;

        appendLog(
          pid,
          'entry',
          bundle.token.symbol,
          `Opened $${posSizeUsd} via ${bundle.feedSource} @ $${Math.round(entryMarketCapUsd).toLocaleString()} MC (Score ${evalRes.score}/100 · ${safetySummary})`
        );
      }
    }

    state.lastScanAt = Date.now();
    if (opened.length > 0 || blocked.length > 0) {
      saveStateToDisk();
    }
  } finally {
    isScanningNow = false;
  }

  return { opened, blocked, profilesScanned };
}

export async function monitorTradesAndPostExit(): Promise<void> {
  if (isMonitoringNow) return;
  const nowMs = Date.now();

  const openTrades = state.paperTrades.filter((t) => t.status === 'open');
  const recentClosed = state.paperTrades.filter(
    (t) =>
      t.status !== 'open' &&
      nowMs - (t.closedAt ?? t.openedAt) <= POST_EXIT_WINDOW_MS
  );

  if (openTrades.length === 0 && recentClosed.length === 0) {
    return;
  }

  isMonitoringNow = true;
  try {
    // Group all needed addresses by chain
    const byChain = new Map<SupportedChain, Set<string>>();
    for (const t of [...openTrades, ...recentClosed]) {
      const set = byChain.get(t.chain) ?? new Set<string>();
      set.add(t.address);
      byChain.set(t.chain, set);
    }

    const liveQuotes = new Map<string, { priceUsd: number; liquidityUsd: number; marketCapUsd: number }>();
    for (const [chain, addrSet] of byChain.entries()) {
      const pairsMap = await fetchDexBatchByChain(chain, Array.from(addrSet));
      for (const [addrLower, pair] of pairsMap.entries()) {
        const priceUsd = toNum(pair.priceUsd);
        if (priceUsd <= 0) continue;
        const mcap = toNum(pair.marketCap) > 0 ? toNum(pair.marketCap) : toNum(pair.fdv);
        liveQuotes.set(`${chain}:${addrLower}`, {
          priceUsd,
          liquidityUsd: toNum(pair.liquidity?.usd),
          marketCapUsd: mcap,
        });
      }
    }

    // Bonding-curve fallback for brand-new Solana trades (Genesis $3K / Pre-Bond) not yet indexed on DexScreener
    const missingCurveSolTrades = openTrades
      .filter(
        (t) =>
          t.chain === 'solana' &&
          !liveQuotes.has(`solana:${t.address.toLowerCase()}`) &&
          (t.profileId === 'genesis3k' || t.profileId === 'prebond' || t.feedSource === 'genesis3k' || t.feedSource === 'prebond')
      )
      .slice(0, 6);
    if (missingCurveSolTrades.length > 0) {
      await Promise.all(
        missingCurveSolTrades.map(async (t) => {
          const curveQuote = await fetchSinglePumpFunCoinPrice(t.address);
          if (curveQuote && curveQuote.priceUsd > 0) {
            liveQuotes.set(`solana:${t.address.toLowerCase()}`, curveQuote);
          }
        })
      );
    }

    if (liveQuotes.size === 0) {
      state.lastMonitorAt = nowMs;
      return;
    }

    let changed = false;
    const profilesWithNewClosures = new Set<StrategyProfileId>();

    state.paperTrades = state.paperTrades.map((trade) => {
      const quote = liveQuotes.get(`${trade.chain}:${trade.address.toLowerCase()}`);
      if (!quote || quote.priceUsd <= 0) return trade;

      const pid: StrategyProfileId = trade.profileId ?? 'emerging';
      const cfg = state.profiles[pid];

      // 1. Active open trade monitoring (Partial TP1 + Moonbag Trail + Breakeven + Auto-Close)
      if (trade.status === 'open') {
        const exitEval = evaluateOpenTradeExit(
          trade,
          quote.priceUsd,
          quote.liquidityUsd,
          cfg,
          nowMs
        );

        if (exitEval.tp1Triggered) {
          changed = true;
          appendLog(
            pid,
            'partial-tp',
            trade.symbol,
            `TP1 hit (+${exitEval.pnlPct.toFixed(1)}%): scaled out ${exitEval.nextTp1SellPct}% ($${Math.round(
              exitEval.nextRealizedPartialPnlUsd ?? 0
            )} locked) — ${exitEval.nextRemainingPositionPct}% moonbag free-rolling.`
          );
        }

        if (exitEval.shouldClose && exitEval.exitReason) {
          changed = true;
          profilesWithNewClosures.add(pid);
          const autoOutcome = computeAutoOutcome(
            exitEval.blendedPnlPct,
            exitEval.peakMult,
            cfg.winnerThresholdPct
          );
          const sign = exitEval.blendedPnlPct >= 0 ? '+' : '';
          appendLog(
            pid,
            'exit',
            trade.symbol,
            `Closed (${exitEval.exitReason}) at ${sign}${exitEval.blendedPnlPct.toFixed(1)}% blended (Peak ${exitEval.peakMult.toFixed(2)}x)`
          );
          return {
            ...trade,
            status:
              exitEval.exitReason === 'Invalidation / Liq Drain'
                ? ('invalidated' as const)
                : ('closed' as const),
            closedAt: nowMs,
            livePriceUsd: quote.priceUsd,
            liveMarketCapUsd: quote.marketCapUsd || trade.liveMarketCapUsd,
            peakPriceUsd: exitEval.newPeakPriceUsd,
            exitPriceUsd: quote.priceUsd,
            exitReason: exitEval.exitReason,
            tp1Hit: exitEval.nextTp1Hit,
            tp1HitAt: exitEval.tp1Triggered ? nowMs : trade.tp1HitAt,
            tp1PriceUsd: exitEval.nextTp1PriceUsd,
            tp1SellPct: exitEval.nextTp1SellPct,
            remainingPositionPct: 0,
            realizedPartialPnlUsd: exitEval.nextRealizedPartialPnlUsd,
            autoOutcome,
          };
        }

        const liveAutoOutcome =
          exitEval.blendedPnlPct >= cfg.winnerThresholdPct
            ? ('winner' as const)
            : trade.autoOutcome;

        if (
          quote.priceUsd !== trade.livePriceUsd ||
          exitEval.newPeakPriceUsd !== trade.peakPriceUsd ||
          exitEval.tp1Triggered
        ) {
          changed = true;
        }

        return {
          ...trade,
          livePriceUsd: quote.priceUsd,
          liveMarketCapUsd: quote.marketCapUsd || trade.liveMarketCapUsd,
          peakPriceUsd: exitEval.newPeakPriceUsd,
          tp1Hit: exitEval.nextTp1Hit,
          tp1HitAt: exitEval.tp1Triggered ? nowMs : trade.tp1HitAt,
          tp1PriceUsd: exitEval.nextTp1PriceUsd,
          tp1SellPct: exitEval.nextTp1SellPct,
          remainingPositionPct: exitEval.nextRemainingPositionPct,
          realizedPartialPnlUsd: exitEval.nextRealizedPartialPnlUsd,
          autoOutcome: liveAutoOutcome,
        };
      }

      // 2. Post-Exit Regret / Save Tracking (up to 12h after exit)
      if (nowMs - (trade.closedAt ?? trade.openedAt) <= POST_EXIT_WINDOW_MS) {
        const prevVerdict = trade.postExitVerdict;
        const postPatch = evaluatePostExitOutcome(trade, quote.priceUsd, nowMs);
        if (postPatch.postExitVerdict && postPatch.postExitVerdict !== prevVerdict) {
          changed = true;
          if (postPatch.postExitVerdict === 'Sold Too Early') {
            appendLog(
              pid,
              'post-exit',
              trade.symbol,
              `Post-exit regret: ran +${postPatch.postExitDeltaPct?.toFixed(0)}% after ${trade.exitReason ?? 'exit'}`
            );
          } else if (postPatch.postExitVerdict === 'Good Exit / Saved') {
            appendLog(
              pid,
              'post-exit',
              trade.symbol,
              `Good exit saved: dropped ${postPatch.postExitDeltaPct?.toFixed(0)}% after ${trade.exitReason ?? 'exit'}`
            );
          }
        } else if (quote.priceUsd !== trade.postExitLastPriceUsd) {
          changed = true;
        }
        return {
          ...trade,
          ...postPatch,
        };
      }

      return trade;
    });

    // 3. Per-Profile Auto-Improve trigger after new closures
    for (const pid of profilesWithNewClosures) {
      const cfg = state.profiles[pid];
      if (!cfg.autoImproveEnabled) continue;
      const closedForProfile = state.paperTrades.filter(
        (t) => t.status !== 'open' && (t.profileId ?? 'emerging') === pid
      ).length;
      const interval = Math.max(2, cfg.autoImproveEveryNTrades);
      if (closedForProfile > 0 && closedForProfile % interval === 0) {
        const samples = collectWeightedTrainingData(
          state.paperTrades,
          state.trainingExamples,
          [],
          pid
        );
        const imp = runStrategySelfImprovement(cfg, samples, 'auto-improve');
        if (imp.improved && imp.record) {
          state.profiles[pid] = imp.nextConfig;
          state.strategyHistory = [imp.record, ...state.strategyHistory].slice(0, MAX_HISTORY);
          appendLog(
            pid,
            'improve',
            STRATEGY_PROFILE_META[pid].shortLabel,
            `Auto-improved ${STRATEGY_PROFILE_META[pid].shortLabel} to v${imp.nextConfig.version} (${imp.record.changes.length} updates)`
          );
          changed = true;
        }
      }
    }

    // 4. Re-check Daily Drawdown Circuit Breaker after price ticks & closures
    const refBankroll = state.profiles.emerging.bankrollUsd || 100;
    const ddCheck = evaluateDailyDrawdown(
      state.paperTrades,
      refBankroll,
      state.riskControls,
      nowMs
    );
    if (ddCheck.isBreached && !ddCheck.isPaused) {
      const pauseMs = Math.max(1, state.riskControls.circuitBreakerPauseHours) * 3_600_000;
      state.riskControls = {
        ...state.riskControls,
        circuitBreakerPausedUntil: nowMs + pauseMs,
        circuitBreakerReason: `24h loss $${Math.abs(ddCheck.dailyPnlUsd).toFixed(2)} hit -$${ddCheck.limitUsd.toFixed(2)} limit`,
      };
      appendLog(
        'emerging',
        'circuit-breaker',
        'CIRCUIT BREAKER',
        `Triggered! Paused auto-entries for ${state.riskControls.circuitBreakerPauseHours}h (${state.riskControls.circuitBreakerReason})`
      );
      changed = true;
    }

    state.lastMonitorAt = nowMs;
    if (changed) {
      saveStateToDisk();
    }
  } finally {
    isMonitoringNow = false;
  }
}

export function getAutoPaperServerState(): AutoPaperServerSnapshot {
  return {
    profiles: state.profiles,
    riskControls: state.riskControls,
    paperTrades: state.paperTrades,
    strategyHistory: state.strategyHistory,
    trainingExamples: state.trainingExamples,
    activityLog: state.activityLog,
    lastScanAt: state.lastScanAt,
    lastMonitorAt: state.lastMonitorAt,
    backgroundRunning: daemonStarted,
    updatedAt: state.updatedAt,
  };
}

export interface ClientSyncPayload {
  profiles?: Partial<StrategyProfilesMap>;
  forceProfileOverwrite?: boolean;
  riskControls?: Partial<AutoPaperRiskControls>;
  paperTrades?: PaperTradeEntry[];
  deletedTradeIds?: string[];
  strategyHistory?: StrategyImprovementRecord[];
  trainingExamples?: LabeledTrainingExample[];
  smartWallets?: SmartWalletEntry[];
  kols?: KolEntry[];
  heliusApiKey?: string;
}

export function syncAutoPaperFromClient(payload: ClientSyncPayload): AutoPaperServerSnapshot {
  if (payload.heliusApiKey && typeof payload.heliusApiKey === 'string') {
    cachedHeliusKey = payload.heliusApiKey.trim() || cachedHeliusKey;
  }

  if (payload.profiles && typeof payload.profiles === 'object') {
    for (const pid of STRATEGY_PROFILE_IDS) {
      if (payload.profiles[pid]) {
        const incoming = sanitizeProfileConfig(pid, payload.profiles[pid]);
        const existing = state.profiles[pid];
        // Never allow a stale background sync with a lower version to overwrite a newer server auto-improvement
        if (!payload.forceProfileOverwrite && existing && incoming.version < existing.version) {
          state.profiles[pid] = {
            ...existing,
            enabled: incoming.enabled,
            bankrollUsd: incoming.bankrollUsd,
            positionSizePct: incoming.positionSizePct,
            maxOpenPositions: incoming.maxOpenPositions,
            requireSafetyPass: incoming.requireSafetyPass,
            requireRugCheckPass: incoming.requireRugCheckPass,
          };
        } else {
          state.profiles[pid] = incoming;
        }
      }
    }
  }

  if (payload.riskControls && typeof payload.riskControls === 'object') {
    state.riskControls = sanitizeRiskControlsServer({
      ...state.riskControls,
      ...payload.riskControls,
    });
  }

  const deletedSet = new Set(
    Array.isArray(payload.deletedTradeIds) ? payload.deletedTradeIds : []
  );

  if (Array.isArray(payload.paperTrades)) {
    const serverById = new Map(state.paperTrades.map((t) => [t.id, t]));
    const mergedMap = new Map<string, PaperTradeEntry>();

    // Start with server trades (except explicitly deleted ones)
    for (const st of state.paperTrades) {
      if (!deletedSet.has(st.id)) {
        mergedMap.set(st.id, st);
      }
    }

    // Merge client trades (preserving server live/post-exit fields while honoring user marks & manual closes)
    for (const ct of payload.paperTrades) {
      if (!ct || typeof ct.id !== 'string' || deletedSet.has(ct.id)) continue;
      const st = serverById.get(ct.id);
      if (!st) {
        mergedMap.set(ct.id, ct);
      } else {
        const clientClosed = ct.status !== 'open' && st.status === 'open';
        const serverClosed = st.status !== 'open' && ct.status === 'open';
        const base = serverClosed ? st : clientClosed ? ct : st;
        mergedMap.set(ct.id, {
          ...base,
          userOutcome: ct.userOutcome ?? base.userOutcome,
          peakPriceUsd: Math.max(st.peakPriceUsd, ct.peakPriceUsd),
          tp1Hit: Boolean(st.tp1Hit || ct.tp1Hit),
          tp1HitAt: st.tp1HitAt ?? ct.tp1HitAt,
          tp1PriceUsd: st.tp1PriceUsd ?? ct.tp1PriceUsd,
          tp1SellPct: st.tp1SellPct ?? ct.tp1SellPct,
          remainingPositionPct:
            base.status !== 'open'
              ? 0
              : Math.min(st.remainingPositionPct ?? 100, ct.remainingPositionPct ?? 100),
          realizedPartialPnlUsd: st.realizedPartialPnlUsd ?? ct.realizedPartialPnlUsd,
          postExitPeakPriceUsd: st.postExitPeakPriceUsd ?? ct.postExitPeakPriceUsd,
          postExitLowPriceUsd: st.postExitLowPriceUsd ?? ct.postExitLowPriceUsd,
          postExitLastPriceUsd: st.postExitLastPriceUsd ?? ct.postExitLastPriceUsd,
          postExitCheckedAt: st.postExitCheckedAt ?? ct.postExitCheckedAt,
          postExitDeltaPct: st.postExitDeltaPct ?? ct.postExitDeltaPct,
          postExitVerdict: st.postExitVerdict ?? ct.postExitVerdict,
          securityCheckSummary: st.securityCheckSummary ?? ct.securityCheckSummary,
        });
      }
    }

    state.paperTrades = Array.from(mergedMap.values())
      .sort((a, b) => b.openedAt - a.openedAt)
      .slice(0, MAX_TRADES);
  } else if (deletedSet.size > 0) {
    state.paperTrades = state.paperTrades.filter((t) => !deletedSet.has(t.id));
  }

  if (Array.isArray(payload.strategyHistory)) {
    const map = new Map<string, StrategyImprovementRecord>();
    for (const r of [...payload.strategyHistory, ...state.strategyHistory]) {
      if (r && typeof r.id === 'string' && !map.has(r.id)) {
        map.set(r.id, r);
      }
    }
    state.strategyHistory = Array.from(map.values())
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_HISTORY);
  }

  if (Array.isArray(payload.trainingExamples)) {
    const map = new Map<string, LabeledTrainingExample>();
    for (const ex of [...payload.trainingExamples, ...state.trainingExamples]) {
      if (ex && typeof ex.id === 'string' && !map.has(ex.id)) {
        map.set(ex.id, ex);
      }
    }
    state.trainingExamples = Array.from(map.values())
      .sort((a, b) => b.markedAt - a.markedAt)
      .slice(0, MAX_EXAMPLES);
  }

  if (Array.isArray(payload.smartWallets)) {
    state.smartWallets = payload.smartWallets.slice(0, 80);
  }
  if (Array.isArray(payload.kols)) {
    state.kols = payload.kols.slice(0, 60);
  }

  saveStateToDisk();
  return getAutoPaperServerState();
}

export function mutatePaperTradeOnServer(params: {
  action: 'close' | 'delete' | 'mark';
  id: string;
  outcome?: 'winner' | 'loser' | 'unmarked';
}): AutoPaperServerSnapshot {
  if (params.action === 'delete') {
    state.paperTrades = state.paperTrades.filter((t) => t.id !== params.id);
    saveStateToDisk();
    return getAutoPaperServerState();
  }

  if (params.action === 'close') {
    const nowMs = Date.now();
    state.paperTrades = state.paperTrades.map((t) => {
      if (t.id !== params.id || t.status !== 'open') return t;
      const pid: StrategyProfileId = t.profileId ?? 'emerging';
      const cfg = state.profiles[pid];
      const closedTrade: PaperTradeEntry = {
        ...t,
        status: 'closed',
        closedAt: nowMs,
        exitPriceUsd: t.livePriceUsd,
        exitReason: 'Manual Close',
        remainingPositionPct: 0,
      };
      const pnlPct = calcBlendedTradePnlPct(closedTrade);
      const peakMult = t.entryPriceUsd > 0 ? Math.max(1, t.peakPriceUsd / t.entryPriceUsd) : 1;
      closedTrade.autoOutcome = computeAutoOutcome(pnlPct, peakMult, cfg.winnerThresholdPct);
      appendLog(pid, 'exit', t.symbol, `Manually closed at ${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%`);
      return closedTrade;
    });
    saveStateToDisk();
    return getAutoPaperServerState();
  }

  if (params.action === 'mark' && params.outcome) {
    state.paperTrades = state.paperTrades.map((t) =>
      t.id === params.id ? { ...t, userOutcome: params.outcome } : t
    );
    saveStateToDisk();
  }

  return getAutoPaperServerState();
}

export function resetCircuitBreakerOnServer(): AutoPaperServerSnapshot {
  state.riskControls = {
    ...state.riskControls,
    circuitBreakerPausedUntil: null,
    circuitBreakerReason: null,
  };
  appendLog(
    'emerging',
    'circuit-breaker',
    'BREAKER RESET',
    'Daily Drawdown Circuit Breaker manually reset — auto-entries resumed.'
  );
  saveStateToDisk();
  return getAutoPaperServerState();
}

export function startAutoPaperDaemon(scannerFn: EmergingScannerFn): void {
  emergingScannerRef = scannerFn;
  if (daemonStarted) return;
  daemonStarted = true;
  loadStateFromDisk();

  // Monitor open trades + 12h post-exit regret every 18s (idle no-op when no active/recent trades)
  setInterval(() => {
    void monitorTradesAndPostExit();
  }, 18_000);

  // Auto-scan enabled strategy profiles across all 4 AlphaScope feeds every 60s
  setInterval(() => {
    const anyEnabled = STRATEGY_PROFILE_IDS.some((id) => state.profiles[id].enabled);
    if (!anyEnabled) return;
    void scanAndExecuteProfiles('all', false);
  }, 60_000);
}
