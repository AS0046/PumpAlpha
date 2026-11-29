import type {
  AuditedTokenRecord,
  AutoPaperRiskControls,
  AutoPaperStrategyConfig,
  EntryFeatureSnapshot,
  LabeledTrainingExample,
  PaperTradeEntry,
  PaperTradeExitReason,
  PostExitVerdict,
  QuantitativeHeuristics,
  StrategyAllocationStatus,
  StrategyFeatureWeights,
  StrategyImprovementRecord,
  StrategyParamDiff,
  StrategyProfileId,
  StrategyProfilesMap,
  TokenMarketData,
  TradeOutcomeLabel,
} from '../types/alphascope.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const STRATEGY_PROFILE_IDS: StrategyProfileId[] = [
  'emerging',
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
];

export const STRATEGY_PROFILE_META: Record<
  StrategyProfileId,
  { label: string; shortLabel: string; description: string; accent: string; group: 'core' | 'sniper' | 'swing' }
> = {
  emerging: {
    label: 'Emerging & Graduating',
    shortLabel: 'Emerging',
    description: 'Fresh DEX pairs & Pump.fun graduating launches with organic demand.',
    accent: 'emerald',
    group: 'core',
  },
  runners: {
    label: 'Multi-Day Runners',
    shortLabel: 'Runners',
    description: 'High-conviction multi-day accumulation plays targeting 3x–20x moonbags.',
    accent: 'sky',
    group: 'swing',
  },
  mayhem: {
    label: 'Mayhem AI Agents',
    shortLabel: 'Mayhem',
    description: 'Active Pump.fun Mayhem Mode coins with autonomous agent volume.',
    accent: 'rose',
    group: 'core',
  },
  rugbounce: {
    label: 'Rug-Bounce Wicks',
    shortLabel: 'Rug-Bounce',
    description: 'Fast sawtooth reversal scalps after steep single-candle drawdowns.',
    accent: 'amber',
    group: 'sniper',
  },
  prebond: {
    label: 'Pre-Bond Sniper (75–92%)',
    shortLabel: 'Pre-Bond',
    description: 'Front-runs Pump.fun curves at 75%–92% progress with organic buyer surge before migration.',
    accent: 'emerald',
    group: 'sniper',
  },
  gradflush: {
    label: 'Graduation Flush Dip',
    shortLabel: 'Grad-Flush',
    description: 'Buys the -35% to -60% post-migration dip once bonding snipers exhaust and 5m buyers reclaim.',
    accent: 'sky',
    group: 'sniper',
  },
  smartcopy: {
    label: 'Smart Money & KOL Copy',
    shortLabel: 'Smart Copy',
    description: 'Triggers when tracked Smart Wallets or KOLs converge on a <$500K Solana play.',
    accent: 'amber',
    group: 'core',
  },
  cto: {
    label: 'Dev-Dump CTO Reversal',
    shortLabel: 'CTO Flip',
    description: 'Targets beaten-down coins after dev exits that ignite fresh socials, boosts, and community volume.',
    accent: 'rose',
    group: 'swing',
  },
  firstmint: {
    label: 'Fresh Deployer (<$45K)',
    shortLabel: 'First Mint',
    description: 'Ultra-early <45m pairs under $45K MC with clean builder history and high human-buy entropy.',
    accent: 'emerald',
    group: 'sniper',
  },
  genesis3k: {
    label: 'Genesis Sniper ($3K+)',
    shortLabel: 'Genesis $3K',
    description: 'Snipes brand-new Solana launches right after creation ($3K–$28K MC, <25m old) with active buyers & dev safety checks.',
    accent: 'emerald',
    group: 'sniper',
  },
  boostbreakout: {
    label: 'Boost Velocity Scalp',
    shortLabel: 'Boost Scalp',
    description: 'Rides DexScreener paid-boost coins hitting sudden 3x–4x 5m volume breakouts before overextension.',
    accent: 'sky',
    group: 'sniper',
  },
  zombie: {
    label: 'Zombie Runner Awakening',
    shortLabel: 'Zombie Wake',
    description: 'Catches dormant 12h–7d coins waking from flat accumulation bases on sudden 3x+ volume.',
    accent: 'amber',
    group: 'swing',
  },
};

export const DEFAULT_RISK_CONTROLS: AutoPaperRiskControls = {
  dailyDrawdownBreakerEnabled: true,
  dailyDrawdownLimitPct: 15, // -$15 on $100 SOL bankroll
  circuitBreakerPauseHours: 12,
  circuitBreakerPausedUntil: null,
  circuitBreakerReason: null,
  autoRotationEnabled: true,
  minWinRateForActivePct: 30,
  minTradesForRotation: 5,
  feeRealismEnabled: true,
  roundTripSlippagePct: 1.2, // 0.6% entry + 0.6% exit on Solana micro-caps
  priorityTipUsd: 0.04, // ~0.00022 SOL round-trip priority/Jito tip
};

export function createDefaultRiskControls(): AutoPaperRiskControls {
  return { ...DEFAULT_RISK_CONTROLS };
}

export const DEFAULT_PROFILE_CONFIGS: StrategyProfilesMap = {
  emerging: {
    profileId: 'emerging',
    label: 'Emerging & Graduating',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 4,
    cooldownMinutes: 25,
    allowedChain: 'solana',
    minDemandScore: 60,
    minEntropy: 0.52,
    minLiquidityUsd: 15_000,
    minMarketCapUsd: 20_000,
    maxMarketCapUsd: 1_500_000,
    minLiqToMcPct: 6,
    minBuyShare1hPct: 52,
    minBuys5m: 4,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 60,
    takeProfitPct: 140,
    stopLossPct: 22,
    trailingActivationPct: 28,
    trailingDropPct: 13,
    partialTpEnabled: true,
    partialTpTriggerPct: 65,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 22,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 12,
    winnerThresholdPct: 20,
    minVolumeSurge: 1.6,
    weights: { demand: 26, entropy: 22, buyFlow: 20, liqDepth: 16, momentum: 16 },
  },
  runners: {
    profileId: 'runners',
    label: 'Multi-Day Runners',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 4,
    cooldownMinutes: 120,
    allowedChain: 'solana',
    minDemandScore: 64,
    minEntropy: 0.56,
    minLiquidityUsd: 35_000,
    minMarketCapUsd: 120_000,
    maxMarketCapUsd: 50_000_000,
    minLiqToMcPct: 7,
    minBuyShare1hPct: 53,
    minBuys5m: 5,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 64,
    takeProfitPct: 450,
    stopLossPct: 32,
    trailingActivationPct: 55,
    trailingDropPct: 22,
    partialTpEnabled: true,
    partialTpTriggerPct: 100,
    partialTpSellPct: 40,
    moonbagTrailDropPct: 30,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 96,
    winnerThresholdPct: 35,
    minVolumeSurge: 1.4,
    weights: { demand: 28, entropy: 20, buyFlow: 20, liqDepth: 18, momentum: 14 },
  },
  mayhem: {
    profileId: 'mayhem',
    label: 'Mayhem AI Agents',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 20,
    allowedChain: 'solana',
    minDemandScore: 54,
    minEntropy: 0.45,
    minLiquidityUsd: 8_000,
    minMarketCapUsd: 12_000,
    maxMarketCapUsd: 2_500_000,
    minLiqToMcPct: 5,
    minBuyShare1hPct: 50,
    minBuys5m: 5,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 56,
    takeProfitPct: 150,
    stopLossPct: 24,
    trailingActivationPct: 24,
    trailingDropPct: 12,
    partialTpEnabled: true,
    partialTpTriggerPct: 55,
    partialTpSellPct: 55,
    moonbagTrailDropPct: 18,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 6,
    winnerThresholdPct: 22,
    minVolumeSurge: 1.5,
    weights: { demand: 22, entropy: 18, buyFlow: 22, liqDepth: 14, momentum: 24 },
  },
  rugbounce: {
    profileId: 'rugbounce',
    label: 'Rug-Bounce Wicks',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 15,
    allowedChain: 'solana',
    minDemandScore: 48,
    minEntropy: 0.4,
    minLiquidityUsd: 6_000,
    minMarketCapUsd: 8_000,
    maxMarketCapUsd: 3_000_000,
    minLiqToMcPct: 4,
    minBuyShare1hPct: 45,
    minBuys5m: 6,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 52,
    takeProfitPct: 95,
    stopLossPct: 18,
    trailingActivationPct: 18,
    trailingDropPct: 10,
    partialTpEnabled: true,
    partialTpTriggerPct: 40,
    partialTpSellPct: 60,
    moonbagTrailDropPct: 15,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 4,
    winnerThresholdPct: 18,
    minVolumeSurge: 1.8,
    weights: { demand: 16, entropy: 14, buyFlow: 24, liqDepth: 14, momentum: 32 },
  },
  prebond: {
    profileId: 'prebond',
    label: 'Pre-Bond Sniper (75–92%)',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 15,
    allowedChain: 'solana',
    minDemandScore: 52,
    minEntropy: 0.48,
    minLiquidityUsd: 8_000,
    minMarketCapUsd: 22_000,
    maxMarketCapUsd: 95_000,
    minLiqToMcPct: 8,
    minBuyShare1hPct: 55,
    minBuys5m: 6,
    requireSafetyPass: true,
    requireRugCheckPass: false,
    minStrategyScore: 56,
    takeProfitPct: 180,
    stopLossPct: 18,
    trailingActivationPct: 22,
    trailingDropPct: 11,
    partialTpEnabled: true,
    partialTpTriggerPct: 50,
    partialTpSellPct: 60,
    moonbagTrailDropPct: 18,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 4,
    winnerThresholdPct: 20,
    minVolumeSurge: 1.7,
    weights: { demand: 20, entropy: 22, buyFlow: 26, liqDepth: 12, momentum: 20 },
  },
  gradflush: {
    profileId: 'gradflush',
    label: 'Graduation Flush Dip',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 20,
    allowedChain: 'solana',
    minDemandScore: 54,
    minEntropy: 0.48,
    minLiquidityUsd: 12_000,
    minMarketCapUsd: 25_000,
    maxMarketCapUsd: 650_000,
    minLiqToMcPct: 8,
    minBuyShare1hPct: 48,
    minBuys5m: 6,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 56,
    takeProfitPct: 220,
    stopLossPct: 18,
    trailingActivationPct: 28,
    trailingDropPct: 12,
    partialTpEnabled: true,
    partialTpTriggerPct: 70,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 20,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 8,
    winnerThresholdPct: 22,
    minVolumeSurge: 1.6,
    weights: { demand: 20, entropy: 18, buyFlow: 26, liqDepth: 18, momentum: 18 },
  },
  smartcopy: {
    profileId: 'smartcopy',
    label: 'Smart Money & KOL Copy',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 4,
    cooldownMinutes: 45,
    allowedChain: 'solana',
    minDemandScore: 56,
    minEntropy: 0.5,
    minLiquidityUsd: 15_000,
    minMarketCapUsd: 25_000,
    maxMarketCapUsd: 650_000,
    minLiqToMcPct: 6,
    minBuyShare1hPct: 52,
    minBuys5m: 4,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 58,
    takeProfitPct: 300,
    stopLossPct: 24,
    trailingActivationPct: 35,
    trailingDropPct: 15,
    partialTpEnabled: true,
    partialTpTriggerPct: 80,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 24,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 24,
    winnerThresholdPct: 25,
    minVolumeSurge: 1.4,
    weights: { demand: 28, entropy: 20, buyFlow: 22, liqDepth: 16, momentum: 14 },
  },
  cto: {
    profileId: 'cto',
    label: 'Dev-Dump CTO Reversal',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 60,
    allowedChain: 'solana',
    minDemandScore: 52,
    minEntropy: 0.5,
    minLiquidityUsd: 12_000,
    minMarketCapUsd: 20_000,
    maxMarketCapUsd: 2_000_000,
    minLiqToMcPct: 6,
    minBuyShare1hPct: 52,
    minBuys5m: 8,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 55,
    takeProfitPct: 400,
    stopLossPct: 20,
    trailingActivationPct: 40,
    trailingDropPct: 16,
    partialTpEnabled: true,
    partialTpTriggerPct: 100,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 28,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 48,
    winnerThresholdPct: 25,
    minVolumeSurge: 1.8,
    weights: { demand: 22, entropy: 20, buyFlow: 24, liqDepth: 14, momentum: 20 },
  },
  firstmint: {
    profileId: 'firstmint',
    label: 'Fresh Deployer (<$45K)',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 15,
    allowedChain: 'solana',
    minDemandScore: 55,
    minEntropy: 0.56,
    minLiquidityUsd: 8_000,
    minMarketCapUsd: 12_000,
    maxMarketCapUsd: 55_000,
    minLiqToMcPct: 10,
    minBuyShare1hPct: 56,
    minBuys5m: 6,
    requireSafetyPass: true,
    requireRugCheckPass: false,
    minStrategyScore: 58,
    takeProfitPct: 300,
    stopLossPct: 20,
    trailingActivationPct: 30,
    trailingDropPct: 14,
    partialTpEnabled: true,
    partialTpTriggerPct: 75,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 22,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 6,
    winnerThresholdPct: 22,
    minVolumeSurge: 1.8,
    weights: { demand: 22, entropy: 28, buyFlow: 22, liqDepth: 12, momentum: 16 },
  },
  genesis3k: {
    profileId: 'genesis3k',
    label: 'Genesis Sniper ($3K+)',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 15,
    allowedChain: 'solana',
    minDemandScore: 36,
    minEntropy: 0.46,
    minLiquidityUsd: 2_000,
    minMarketCapUsd: 3_000,
    maxMarketCapUsd: 28_000,
    minLiqToMcPct: 8,
    minBuyShare1hPct: 54,
    minBuys5m: 5,
    requireSafetyPass: true,
    requireRugCheckPass: false,
    minStrategyScore: 52,
    takeProfitPct: 350,
    stopLossPct: 24,
    trailingActivationPct: 35,
    trailingDropPct: 14,
    partialTpEnabled: true,
    partialTpTriggerPct: 80,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 22,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 3,
    winnerThresholdPct: 25,
    minVolumeSurge: 1.5,
    weights: { demand: 18, entropy: 26, buyFlow: 24, liqDepth: 14, momentum: 18 },
  },
  boostbreakout: {
    profileId: 'boostbreakout',
    label: 'Boost Velocity Scalp',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 15,
    allowedChain: 'solana',
    minDemandScore: 56,
    minEntropy: 0.5,
    minLiquidityUsd: 15_000,
    minMarketCapUsd: 45_000,
    maxMarketCapUsd: 500_000,
    minLiqToMcPct: 6,
    minBuyShare1hPct: 58,
    minBuys5m: 10,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 58,
    takeProfitPct: 110,
    stopLossPct: 16,
    trailingActivationPct: 20,
    trailingDropPct: 10,
    partialTpEnabled: true,
    partialTpTriggerPct: 45,
    partialTpSellPct: 60,
    moonbagTrailDropPct: 14,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 2,
    winnerThresholdPct: 18,
    minVolumeSurge: 2.2,
    weights: { demand: 18, entropy: 16, buyFlow: 26, liqDepth: 12, momentum: 28 },
  },
  zombie: {
    profileId: 'zombie',
    label: 'Zombie Runner Awakening',
    enabled: false,
    autoImproveEnabled: true,
    autoImproveEveryNTrades: 4,
    version: 1,
    bankrollUsd: 100,
    positionSizePct: 5,
    maxOpenPositions: 3,
    cooldownMinutes: 180,
    allowedChain: 'solana',
    minDemandScore: 58,
    minEntropy: 0.54,
    minLiquidityUsd: 20_000,
    minMarketCapUsd: 40_000,
    maxMarketCapUsd: 5_000_000,
    minLiqToMcPct: 7,
    minBuyShare1hPct: 54,
    minBuys5m: 5,
    requireSafetyPass: true,
    requireRugCheckPass: true,
    minStrategyScore: 58,
    takeProfitPct: 450,
    stopLossPct: 26,
    trailingActivationPct: 45,
    trailingDropPct: 20,
    partialTpEnabled: true,
    partialTpTriggerPct: 90,
    partialTpSellPct: 50,
    moonbagTrailDropPct: 28,
    moveSlToBreakevenAfterTp1: true,
    maxHoldHours: 96,
    winnerThresholdPct: 30,
    minVolumeSurge: 2.0,
    weights: { demand: 26, entropy: 20, buyFlow: 20, liqDepth: 18, momentum: 16 },
  },
};

export const DEFAULT_AUTO_PAPER_CONFIG: AutoPaperStrategyConfig = {
  ...DEFAULT_PROFILE_CONFIGS.emerging,
  weights: { ...DEFAULT_PROFILE_CONFIGS.emerging.weights },
};

export function createDefaultProfilesMap(): StrategyProfilesMap {
  const out = {} as StrategyProfilesMap;
  for (const pid of STRATEGY_PROFILE_IDS) {
    out[pid] = {
      ...DEFAULT_PROFILE_CONFIGS[pid],
      weights: { ...DEFAULT_PROFILE_CONFIGS[pid].weights },
    };
  }
  return out;
}

export function normalizeWeights(raw: StrategyFeatureWeights): StrategyFeatureWeights {
  const safe = {
    demand: clamp(raw.demand, 8, 45),
    entropy: clamp(raw.entropy, 8, 45),
    buyFlow: clamp(raw.buyFlow, 8, 45),
    liqDepth: clamp(raw.liqDepth, 8, 45),
    momentum: clamp(raw.momentum, 8, 45),
  };
  const sum = safe.demand + safe.entropy + safe.buyFlow + safe.liqDepth + safe.momentum;
  if (sum <= 0) return { ...DEFAULT_AUTO_PAPER_CONFIG.weights };
  const demand = Math.round((safe.demand / sum) * 100);
  const entropy = Math.round((safe.entropy / sum) * 100);
  const buyFlow = Math.round((safe.buyFlow / sum) * 100);
  const liqDepth = Math.round((safe.liqDepth / sum) * 100);
  const momentum = Math.max(5, 100 - demand - entropy - buyFlow - liqDepth);
  return { demand, entropy, buyFlow, liqDepth, momentum };
}

export function calcTradeFeeFrictionPct(
  sizeUsd: number,
  riskControls?: AutoPaperRiskControls
): number {
  if (!riskControls || !riskControls.feeRealismEnabled) return 0;
  const safeSize = Math.max(1, sizeUsd);
  const slippagePct = clamp(riskControls.roundTripSlippagePct, 0, 10);
  const tipPct = (clamp(riskControls.priorityTipUsd, 0, 5) / safeSize) * 100;
  return Number((slippagePct + tipPct).toFixed(2));
}

export function calcBlendedTradePnlPct(t: PaperTradeEntry): number {
  if (t.entryPriceUsd <= 0) return 0;
  const activePrice = t.status === 'open' ? t.livePriceUsd : t.exitPriceUsd ?? t.livePriceUsd;
  const currentLegPct = ((activePrice - t.entryPriceUsd) / t.entryPriceUsd) * 100;

  let grossPct = currentLegPct;
  if (t.tp1Hit && t.tp1PriceUsd && t.tp1PriceUsd > 0) {
    const soldPct = clamp(t.tp1SellPct ?? t.partialTpSellPct ?? 50, 10, 90);
    const soldFrac = soldPct / 100;
    const remFrac = 1 - soldFrac;
    const tp1LegPct = ((t.tp1PriceUsd - t.entryPriceUsd) / t.entryPriceUsd) * 100;
    grossPct = soldFrac * tp1LegPct + remFrac * currentLegPct;
  }

  const feePct = typeof t.feeFrictionPct === 'number' && t.feeFrictionPct > 0 ? t.feeFrictionPct : 0;
  return Number((grossPct - feePct).toFixed(2));
}

export function calcBlendedTradePnlUsd(t: PaperTradeEntry, fallbackSizeUsd: number): number {
  const size = t.positionSizeUsd ?? fallbackSizeUsd;
  return Number(((size * calcBlendedTradePnlPct(t)) / 100).toFixed(2));
}

export function evaluateDailyDrawdown(
  trades: PaperTradeEntry[],
  bankrollUsd: number,
  riskControls: AutoPaperRiskControls,
  nowMs = Date.now()
): {
  dailyPnlUsd: number;
  dailyDrawdownPct: number;
  limitUsd: number;
  isBreached: boolean;
  isPaused: boolean;
  pausedRemainingMinutes: number;
} {
  const cutoff = nowMs - 24 * 3_600_000;
  let dailyPnlUsd = 0;
  for (const t of trades) {
    const relevantTs = t.status === 'open' ? t.openedAt : t.closedAt ?? t.openedAt;
    if (relevantTs >= cutoff || t.status === 'open') {
      dailyPnlUsd += calcBlendedTradePnlUsd(t, Math.max(1, bankrollUsd * 0.05));
    }
  }
  const safeBankroll = Math.max(10, bankrollUsd);
  const limitUsd = Number(((safeBankroll * riskControls.dailyDrawdownLimitPct) / 100).toFixed(2));
  const dailyDrawdownPct =
    dailyPnlUsd < 0 ? Number(((Math.abs(dailyPnlUsd) / safeBankroll) * 100).toFixed(2)) : 0;
  const isBreached =
    riskControls.dailyDrawdownBreakerEnabled &&
    dailyPnlUsd <= -limitUsd;
  const pausedUntil = riskControls.circuitBreakerPausedUntil ?? 0;
  const isPaused =
    riskControls.dailyDrawdownBreakerEnabled &&
    pausedUntil > nowMs;
  const pausedRemainingMinutes = isPaused ? Math.max(1, Math.ceil((pausedUntil - nowMs) / 60_000)) : 0;

  return {
    dailyPnlUsd: Number(dailyPnlUsd.toFixed(2)),
    dailyDrawdownPct,
    limitUsd,
    isBreached,
    isPaused,
    pausedRemainingMinutes,
  };
}

export function computeStrategyAllocations(
  profiles: StrategyProfilesMap,
  trades: PaperTradeEntry[],
  riskControls: AutoPaperRiskControls
): Record<StrategyProfileId, StrategyAllocationStatus> {
  const result = {} as Record<StrategyProfileId, StrategyAllocationStatus>;

  // First pass: calculate per-profile closed metrics
  const rawStats = STRATEGY_PROFILE_IDS.map((pid) => {
    const cfg = profiles[pid];
    const closed = trades.filter(
      (t) => t.status !== 'open' && (t.profileId ?? 'emerging') === pid
    );
    const defaultSize = Math.max(1, cfg.bankrollUsd * (cfg.positionSizePct / 100));
    let grossWin = 0;
    let grossLoss = 0;
    let wins = 0;

    for (const t of closed) {
      const pnl = calcBlendedTradePnlUsd(t, defaultSize);
      if (pnl > 0) {
        wins += 1;
        grossWin += pnl;
      } else {
        grossLoss += Math.abs(pnl);
      }
    }

    const winRatePct = closed.length > 0 ? Math.round((wins / closed.length) * 100) : 0;
    const profitFactor =
      grossLoss > 0
        ? Number((grossWin / grossLoss).toFixed(2))
        : grossWin > 0
          ? 3.0
          : 0;
    const oosPf = cfg.lastOosProfitFactor;
    const effectivePf =
      typeof oosPf === 'number' && oosPf > 0
        ? Number(((profitFactor > 0 ? profitFactor * 0.55 + oosPf * 0.45 : oosPf)).toFixed(2))
        : profitFactor;

    return {
      pid,
      cfg,
      closedCount: closed.length,
      winRatePct,
      profitFactor,
      oosPf,
      effectivePf,
    };
  });

  // Identify top-performing profile(s) for slot boost
  const qualifiedLeaders = rawStats
    .filter(
      (s) =>
        (s.closedCount >= riskControls.minTradesForRotation &&
          s.winRatePct >= 50 &&
          s.effectivePf >= 1.35) ||
        (s.cfg.lastPassedWalkForward && (s.oosPf ?? 0) >= 1.4)
    )
    .sort((a, b) => b.effectivePf - a.effectivePf);
  const topLeaderIds = new Set(qualifiedLeaders.slice(0, 2).map((s) => s.pid));

  for (const s of rawStats) {
    let status: StrategyAllocationStatus['status'] = 'Active';
    let bonusSlots = 0;
    let reason = 'Standard slot allocation';

    if (!riskControls.autoRotationEnabled) {
      status = 'Active';
      reason = 'Auto-rotation disabled';
    } else if (
      s.closedCount >= riskControls.minTradesForRotation &&
      s.winRatePct < riskControls.minWinRateForActivePct
    ) {
      status = 'Paused (Low WR)';
      bonusSlots = -s.cfg.maxOpenPositions;
      reason = `WR ${s.winRatePct}% < ${riskControls.minWinRateForActivePct}% floor over ${s.closedCount} trades`;
    } else if (topLeaderIds.has(s.pid)) {
      status = 'Boosted';
      bonusSlots = 1;
      reason =
        s.oosPf && s.cfg.lastPassedWalkForward
          ? `Top OOS Profit Factor (${s.oosPf.toFixed(2)}) · +1 bonus slot`
          : `Strong live PF (${s.profitFactor.toFixed(2)}) & ${s.winRatePct}% WR · +1 bonus slot`;
    } else if (s.closedCount < riskControls.minTradesForRotation) {
      status = 'Warming Up';
      reason = `${s.closedCount}/${riskControls.minTradesForRotation} closed trades before rotation`;
    }

    const effectiveMaxSlots =
      status === 'Paused (Low WR)' ? 0 : Math.max(1, Math.min(20, s.cfg.maxOpenPositions + bonusSlots));

    result[s.pid] = {
      profileId: s.pid,
      closedTrades: s.closedCount,
      winRatePct: s.winRatePct,
      profitFactor: s.profitFactor,
      oosProfitFactor: s.oosPf,
      passedWalkForward: s.cfg.lastPassedWalkForward,
      status,
      bonusSlots,
      effectiveMaxSlots,
      reason,
    };
  }

  return result;
}

export function extractEntryFeaturesFromToken(
  token: TokenMarketData,
  heuristics: QuantitativeHeuristics
): EntryFeatureSnapshot {
  const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
  const ageHours =
    token.pairCreatedAt && token.pairCreatedAt > 0
      ? Math.max(0.05, (Date.now() - token.pairCreatedAt) / 3_600_000)
      : 6;

  const rawBs5m = heuristics.demandBreakdown.buyShare5m ?? 50;
  const rawBs1h = heuristics.demandBreakdown.buyShare1h ?? 50;
  const buyShare5m = rawBs5m > 100 ? rawBs5m / 100 : rawBs5m;
  const buyShare1h = rawBs1h > 100 ? rawBs1h / 100 : rawBs1h;

  return {
    demandScore: Math.round(heuristics.genuineDemandScore),
    entropy: Number((heuristics.demandBreakdown.buySizeEntropyScore ?? 0.6).toFixed(2)),
    buyShare5m: Number(clamp(buyShare5m, 0, 100).toFixed(1)),
    buyShare1h: Number(clamp(buyShare1h, 0, 100).toFixed(1)),
    liqToMcPct: Number((heuristics.liquidityToMcapRatio * 100).toFixed(1)),
    volToLiq: Number(heuristics.volume24hToLiquidityRatio.toFixed(2)),
    buys5m: token.txns.m5.buys,
    marketCapUsd: Math.round(mcap),
    liquidityUsd: Math.round(token.liquidityUsd),
    pairAgeHours: Number(ageHours.toFixed(2)),
    priceChange5m: Number((token.priceChange.m5 ?? 0).toFixed(1)),
    priceChange1h: Number((token.priceChange.h1 ?? 0).toFixed(1)),
  };
}

export interface CandidateEvaluation {
  pass: boolean;
  score: number;
  reasons: string[];
  blockers: string[];
  features: EntryFeatureSnapshot;
}

export function scoreCandidateForAutoPaper(
  token: TokenMarketData,
  heuristics: QuantitativeHeuristics,
  config: AutoPaperStrategyConfig
): CandidateEvaluation {
  const features = extractEntryFeaturesFromToken(token, heuristics);
  const blockers: string[] = [];
  const reasons: string[] = [];

  const allowCurvePreDex =
    config.profileId === 'prebond' || config.profileId === 'genesis3k';
  if (token.priceUsd <= 0 || (token.isPreDex && !allowCurvePreDex)) {
    blockers.push('No active DEX price');
  }
  if (config.allowedChain !== 'all' && token.chain !== config.allowedChain) {
    blockers.push(`Chain ${token.chain} excluded`);
  }
  if (config.requireSafetyPass && heuristics.isHighRisk) {
    const blockingFlags = heuristics.hardKillFlags.filter(
      (f) => !(f.code === 'LOW_LIQUIDITY' && config.minLiquidityUsd < 10_000 && features.liquidityUsd >= config.minLiquidityUsd)
    );
    if (blockingFlags.length > 0) {
      blockers.push('Failed hard-kill safety gate');
    }
  }
  if (features.liquidityUsd < config.minLiquidityUsd) {
    blockers.push(`Liquidity $${Math.round(features.liquidityUsd)} < $${config.minLiquidityUsd}`);
  }
  if (features.marketCapUsd < config.minMarketCapUsd || features.marketCapUsd > config.maxMarketCapUsd) {
    blockers.push(`MCap outside $${Math.round(config.minMarketCapUsd / 1000)}K–$${Math.round(config.maxMarketCapUsd / 1000)}K`);
  }
  if (features.demandScore < config.minDemandScore) {
    blockers.push(`Demand ${features.demandScore} < ${config.minDemandScore}`);
  }
  if (features.entropy < config.minEntropy) {
    blockers.push(`Entropy ${features.entropy.toFixed(2)} < ${config.minEntropy.toFixed(2)}`);
  }
  if (features.liqToMcPct < config.minLiqToMcPct) {
    blockers.push(`Liq/MC ${features.liqToMcPct.toFixed(1)}% < ${config.minLiqToMcPct}%`);
  }
  if (features.buyShare1h < config.minBuyShare1hPct) {
    blockers.push(`1h Buy Share ${features.buyShare1h.toFixed(0)}% < ${config.minBuyShare1hPct}%`);
  }
  if (features.buys5m < config.minBuys5m) {
    blockers.push(`5m Buys ${features.buys5m} < ${config.minBuys5m}`);
  }
  if (heuristics.lifecycleStage === 'Late Distribution / Exit Risk') {
    blockers.push('Late Distribution stage');
  }

  const w = normalizeWeights(config.weights);

  const demandNorm = clamp(features.demandScore / 100, 0, 1);
  const entropyNorm = clamp((features.entropy - 0.25) / 0.65, 0, 1);

  let buyFlowNorm = 0.5;
  if (features.buyShare1h >= 54 && features.buyShare1h <= 78) buyFlowNorm = 1;
  else if (features.buyShare1h > 78 && features.buyShare1h <= 88) buyFlowNorm = 0.78;
  else if (features.buyShare1h >= 48 && features.buyShare1h < 54) buyFlowNorm = 0.62;
  else buyFlowNorm = 0.28;

  const liqDepthNorm = clamp(features.liqToMcPct / 24, 0, 1);

  let momentumNorm = 0.55;
  if (features.priceChange1h >= 4 && features.priceChange1h <= 90) momentumNorm = 0.92;
  else if (features.priceChange1h > 90 && features.priceChange1h <= 180) momentumNorm = 0.72;
  else if (features.priceChange1h >= -12 && features.priceChange1h < 4 && features.buyShare5m >= 56) {
    momentumNorm = 0.84;
  } else if (features.priceChange1h < -25) {
    momentumNorm = 0.3;
  }

  const rawScore =
    demandNorm * w.demand +
    entropyNorm * w.entropy +
    buyFlowNorm * w.buyFlow +
    liqDepthNorm * w.liqDepth +
    momentumNorm * w.momentum;

  const score = Math.round(clamp(rawScore, 0, 100));

  if (score >= config.minStrategyScore) {
    reasons.push(`Strategy score ${score}/100 (v${config.version})`);
  } else {
    blockers.push(`Strategy score ${score} < ${config.minStrategyScore}`);
  }
  if (features.entropy >= 0.68) reasons.push(`Organic flow (entropy ${features.entropy.toFixed(2)})`);
  if (features.buyShare1h >= 56 && features.buyShare1h <= 78) {
    reasons.push(`Strong 1h buy pressure (${features.buyShare1h.toFixed(0)}%)`);
  }
  if (features.liqToMcPct >= 12) reasons.push(`Healthy LP depth (${features.liqToMcPct.toFixed(1)}% MC)`);

  return {
    pass: blockers.length === 0,
    score,
    reasons,
    blockers,
    features,
  };
}

export function computeAutoOutcome(
  pnlPct: number,
  peakMult: number,
  winnerThresholdPct: number
): TradeOutcomeLabel {
  const peakGainPct = (peakMult - 1) * 100;
  if (pnlPct >= winnerThresholdPct || (pnlPct > 5 && peakGainPct >= winnerThresholdPct * 1.5)) {
    return 'winner';
  }
  if (pnlPct <= -10) {
    return 'loser';
  }
  if (pnlPct > 0) return 'winner';
  if (pnlPct < 0) return 'loser';
  return 'unmarked';
}

export function getEffectiveOutcome(trade: PaperTradeEntry): TradeOutcomeLabel {
  if (trade.userOutcome && trade.userOutcome !== 'unmarked') {
    return trade.userOutcome;
  }
  if (trade.autoOutcome && trade.autoOutcome !== 'unmarked') {
    return trade.autoOutcome;
  }
  if (trade.status !== 'open' && trade.entryPriceUsd > 0) {
    const pnlPct = calcBlendedTradePnlPct(trade);
    const peakMult = Math.max(1, trade.peakPriceUsd / trade.entryPriceUsd);
    return computeAutoOutcome(pnlPct, peakMult, 20);
  }
  return 'unmarked';
}

export interface OpenTradeExitCheck {
  shouldClose: boolean;
  tp1Triggered: boolean;
  exitReason?: PaperTradeExitReason;
  pnlPct: number;
  blendedPnlPct: number;
  peakMult: number;
  newPeakPriceUsd: number;
  nextTp1Hit: boolean;
  nextTp1PriceUsd?: number;
  nextTp1SellPct?: number;
  nextRemainingPositionPct: number;
  nextRealizedPartialPnlUsd?: number;
}

export function evaluateOpenTradeExit(
  trade: PaperTradeEntry,
  livePriceUsd: number,
  liveLiquidityUsd: number,
  config: AutoPaperStrategyConfig,
  nowMs = Date.now()
): OpenTradeExitCheck {
  const baseRemaining = trade.remainingPositionPct ?? 100;
  if (trade.entryPriceUsd <= 0 || livePriceUsd <= 0) {
    return {
      shouldClose: false,
      tp1Triggered: false,
      pnlPct: 0,
      blendedPnlPct: 0,
      peakMult: 1,
      newPeakPriceUsd: trade.peakPriceUsd,
      nextTp1Hit: Boolean(trade.tp1Hit),
      nextTp1PriceUsd: trade.tp1PriceUsd,
      nextTp1SellPct: trade.tp1SellPct,
      nextRemainingPositionPct: baseRemaining,
      nextRealizedPartialPnlUsd: trade.realizedPartialPnlUsd,
    };
  }

  const newPeakPriceUsd = Math.max(trade.peakPriceUsd, livePriceUsd);
  const rawPnlPct = ((livePriceUsd - trade.entryPriceUsd) / trade.entryPriceUsd) * 100;
  const peakMult = Math.max(1, newPeakPriceUsd / trade.entryPriceUsd);
  const peakGainPct = (peakMult - 1) * 100;

  const hasAutoRules =
    trade.executionMode === 'auto' ||
    typeof trade.takeProfitPct === 'number' ||
    typeof trade.stopLossPct === 'number';

  if (!hasAutoRules) {
    return {
      shouldClose: false,
      tp1Triggered: false,
      pnlPct: rawPnlPct,
      blendedPnlPct: rawPnlPct,
      peakMult,
      newPeakPriceUsd,
      nextTp1Hit: Boolean(trade.tp1Hit),
      nextTp1PriceUsd: trade.tp1PriceUsd,
      nextTp1SellPct: trade.tp1SellPct,
      nextRemainingPositionPct: baseRemaining,
      nextRealizedPartialPnlUsd: trade.realizedPartialPnlUsd,
    };
  }

  const tp = trade.takeProfitPct ?? config.takeProfitPct;
  const sl = trade.stopLossPct ?? config.stopLossPct;
  const trailAct = trade.trailingActivationPct ?? config.trailingActivationPct;
  const trailDrop = trade.trailingDropPct ?? config.trailingDropPct;
  const partialEnabled = trade.partialTpEnabled ?? config.partialTpEnabled;
  const partialTrigger = trade.partialTpTriggerPct ?? config.partialTpTriggerPct;
  const partialSell = clamp(trade.partialTpSellPct ?? config.partialTpSellPct, 15, 85);
  const moonbagDrop = trade.moonbagTrailDropPct ?? config.moonbagTrailDropPct;
  const moveSlBreakeven = trade.moveSlToBreakevenAfterTp1 ?? config.moveSlToBreakevenAfterTp1;
  const maxHoldMs = Math.max(1, config.maxHoldHours) * 3_600_000;

  let tp1Triggered = false;
  let nextTp1Hit = Boolean(trade.tp1Hit);
  let nextTp1PriceUsd = trade.tp1PriceUsd;
  let nextTp1SellPct = trade.tp1SellPct;
  let nextRemainingPositionPct = baseRemaining;
  let nextRealizedPartialPnlUsd = trade.realizedPartialPnlUsd;

  // Step A: Partial Take-Profit (Free-Roll Scale Out) if enabled and not yet hit
  if (partialEnabled && !nextTp1Hit && rawPnlPct >= partialTrigger && partialTrigger < tp) {
    tp1Triggered = true;
    nextTp1Hit = true;
    nextTp1PriceUsd = livePriceUsd;
    nextTp1SellPct = partialSell;
    nextRemainingPositionPct = Math.max(10, 100 - partialSell);
    const posSize = trade.positionSizeUsd ?? config.bankrollUsd * (config.positionSizePct / 100);
    nextRealizedPartialPnlUsd = Number(
      (((posSize * (partialSell / 100)) * rawPnlPct) / 100).toFixed(2)
    );
  }

  const computeBlended = (): number => {
    if (nextTp1Hit && nextTp1PriceUsd) {
      const sFrac = (nextTp1SellPct ?? partialSell) / 100;
      const tp1Gain = ((nextTp1PriceUsd - trade.entryPriceUsd) / trade.entryPriceUsd) * 100;
      return Number((sFrac * tp1Gain + (1 - sFrac) * rawPnlPct).toFixed(2));
    }
    return Number(rawPnlPct.toFixed(2));
  };

  const blendedPnlPct = computeBlended();

  const makeOut = (
    shouldClose: boolean,
    exitReason?: PaperTradeExitReason
  ): OpenTradeExitCheck => ({
    shouldClose,
    tp1Triggered,
    exitReason,
    pnlPct: Number(rawPnlPct.toFixed(2)),
    blendedPnlPct,
    peakMult,
    newPeakPriceUsd,
    nextTp1Hit,
    nextTp1PriceUsd,
    nextTp1SellPct,
    nextRemainingPositionPct,
    nextRealizedPartialPnlUsd,
  });

  // 1. Liquidity drain invalidation (>28% LP pull against verified baseline)
  if (
    trade.entryLiquidityUsd > 0 &&
    liveLiquidityUsd > 0 &&
    liveLiquidityUsd < trade.entryLiquidityUsd * 0.72
  ) {
    return makeOut(true, 'Invalidation / Liq Drain');
  }

  // 2. Full Take-Profit (TP2 / final target)
  if (rawPnlPct >= tp) {
    return makeOut(true, 'Take Profit');
  }

  // 3. If TP1 already hit: manage moonbag with wider moonbag trailing stop + breakeven floor
  if (nextTp1Hit) {
    const dropFromPeakPct =
      newPeakPriceUsd > 0 ? ((newPeakPriceUsd - livePriceUsd) / newPeakPriceUsd) * 100 : 0;
    if (dropFromPeakPct >= moonbagDrop) {
      return makeOut(true, 'Partial TP + Moonbag Trail');
    }
    if (moveSlBreakeven && rawPnlPct <= 0) {
      return makeOut(true, 'Partial TP + Breakeven');
    }
  } else {
    // Standard Trailing Stop before TP1
    if (peakGainPct >= trailAct && newPeakPriceUsd > 0) {
      const dropFromPeakPct = ((newPeakPriceUsd - livePriceUsd) / newPeakPriceUsd) * 100;
      if (dropFromPeakPct >= trailDrop) {
        return makeOut(true, 'Trailing Stop');
      }
    }
    // Standard Stop-Loss
    if (rawPnlPct <= -sl) {
      return makeOut(true, 'Stop Loss');
    }
  }

  // 4. Time Stop if trade exceeds maxHoldHours and hasn't secured TP1
  if (!nextTp1Hit && nowMs - trade.openedAt >= maxHoldMs && rawPnlPct < trailAct * 0.5) {
    return makeOut(true, 'Time Stop');
  }

  return makeOut(false);
}

export function evaluatePostExitOutcome(
  trade: PaperTradeEntry,
  currentPriceUsd: number,
  nowMs = Date.now()
): Partial<PaperTradeEntry> {
  const exitRef = trade.exitPriceUsd ?? trade.livePriceUsd;
  if (exitRef <= 0 || currentPriceUsd <= 0) return {};

  const prevPeak = trade.postExitPeakPriceUsd ?? exitRef;
  const prevLow = trade.postExitLowPriceUsd ?? exitRef;
  const postExitPeakPriceUsd = Math.max(prevPeak, currentPriceUsd);
  const postExitLowPriceUsd = Math.min(prevLow, currentPriceUsd);

  const maxUpsideAfterExitPct = ((postExitPeakPriceUsd - exitRef) / exitRef) * 100;
  const maxDropAfterExitPct = ((postExitLowPriceUsd - exitRef) / exitRef) * 100;
  const currentDeltaPct = ((currentPriceUsd - exitRef) / exitRef) * 100;

  let postExitVerdict: PostExitVerdict = 'Flat Post-Exit';
  let postExitDeltaPct = Number(currentDeltaPct.toFixed(1));

  if (maxUpsideAfterExitPct >= 45) {
    postExitVerdict = 'Sold Too Early';
    postExitDeltaPct = Number(maxUpsideAfterExitPct.toFixed(1));
  } else if (maxDropAfterExitPct <= -20) {
    postExitVerdict = 'Good Exit / Saved';
    postExitDeltaPct = Number(maxDropAfterExitPct.toFixed(1));
  }

  return {
    postExitPeakPriceUsd,
    postExitLowPriceUsd,
    postExitLastPriceUsd: currentPriceUsd,
    postExitCheckedAt: nowMs,
    postExitDeltaPct,
    postExitVerdict,
  };
}

export interface WeightedTrainingSample {
  id: string;
  profileId?: StrategyProfileId;
  symbol: string;
  outcome: 'winner' | 'loser';
  isUserMarked: boolean;
  weight: number;
  pnlPct?: number;
  peakMult?: number;
  exitReason?: PaperTradeExitReason;
  postExitVerdict?: PostExitVerdict;
  postExitDeltaPct?: number;
  features: EntryFeatureSnapshot;
}

export function collectWeightedTrainingData(
  paperTrades: PaperTradeEntry[],
  trainingExamples: LabeledTrainingExample[],
  scanHistory: AuditedTokenRecord[],
  filterProfileId?: StrategyProfileId | 'all'
): WeightedTrainingSample[] {
  const samples: WeightedTrainingSample[] = [];
  const seenKeys = new Set<string>();
  const matchesProfile = (pid?: StrategyProfileId): boolean => {
    if (!filterProfileId || filterProfileId === 'all') return true;
    // Unassigned / terminal-wide examples apply to all profiles; profile-tagged examples match their profile
    return !pid || pid === filterProfileId;
  };

  const repairFeatures = (f: EntryFeatureSnapshot): EntryFeatureSnapshot => ({
    ...f,
    buyShare5m: f.buyShare5m > 100 ? Number((f.buyShare5m / 100).toFixed(1)) : f.buyShare5m,
    buyShare1h: f.buyShare1h > 100 ? Number((f.buyShare1h / 100).toFixed(1)) : f.buyShare1h,
  });

  for (const t of paperTrades) {
    if (!t.entryFeatures) continue;
    if (!matchesProfile(t.profileId)) continue;
    const outcome = getEffectiveOutcome(t);
    if (outcome !== 'winner' && outcome !== 'loser') continue;
    const isUser = t.userOutcome === 'winner' || t.userOutcome === 'loser';
    const pnlPct = calcBlendedTradePnlPct(t);
    const peakMult = t.entryPriceUsd > 0 ? Math.max(1, t.peakPriceUsd / t.entryPriceUsd) : 1;

    const key = `pt:${t.id}`;
    seenKeys.add(key);
    samples.push({
      id: key,
      profileId: t.profileId,
      symbol: t.symbol,
      outcome,
      isUserMarked: isUser,
      weight: isUser ? 2.5 : 1.5,
      pnlPct,
      peakMult,
      exitReason: t.exitReason,
      postExitVerdict: t.postExitVerdict,
      postExitDeltaPct: t.postExitDeltaPct,
      features: repairFeatures(t.entryFeatures),
    });
  }

  for (const ex of trainingExamples) {
    if (!matchesProfile(ex.profileId)) continue;
    const key = `ex:${ex.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const isUser = ex.source === 'user-terminal' || ex.source === 'user-backtest';
    samples.push({
      id: key,
      profileId: ex.profileId,
      symbol: ex.symbol,
      outcome: ex.outcome,
      isUserMarked: isUser,
      weight: isUser ? 2.4 : 1.0,
      pnlPct: ex.pnlPct,
      peakMult: ex.peakMult,
      features: repairFeatures(ex.features),
    });
  }

  const existingUserAddrs = new Set(
    trainingExamples
      .filter((e) => e.source === 'user-terminal')
      .map((e) => `${e.chain}:${e.address.toLowerCase()}`)
  );
  for (const rec of scanHistory) {
    if (!rec.markedWinner) continue;
    const addrKey = `${rec.token.chain}:${rec.token.address.toLowerCase()}`;
    if (existingUserAddrs.has(addrKey)) continue;
    samples.push({
      id: `hist:${addrKey}`,
      symbol: rec.token.symbol,
      outcome: 'winner',
      isUserMarked: true,
      weight: 2.2,
      features: extractEntryFeaturesFromToken(rec.token, rec.heuristics),
    });
  }

  return samples;
}

function weightedMean(items: Array<{ value: number; weight: number }>): number {
  let num = 0;
  let den = 0;
  for (const it of items) {
    if (!Number.isFinite(it.value)) continue;
    num += it.value * it.weight;
    den += it.weight;
  }
  return den > 0 ? num / den : 0;
}

export interface FactorComparisonRow {
  key: keyof StrategyFeatureWeights | 'marketCapUsd' | 'buys5m';
  label: string;
  unit: string;
  winnerAvg: number;
  loserAvg: number;
  deltaPct: number;
  edgeDirection: 'higher-wins' | 'lower-wins' | 'neutral';
}

export function computeFactorComparison(
  samples: WeightedTrainingSample[]
): FactorComparisonRow[] {
  const winners = samples.filter((s) => s.outcome === 'winner');
  const losers = samples.filter((s) => s.outcome === 'loser');

  const buildRow = (
    key: FactorComparisonRow['key'],
    label: string,
    unit: string,
    getter: (f: EntryFeatureSnapshot) => number
  ): FactorComparisonRow => {
    const wAvg = weightedMean(winners.map((w) => ({ value: getter(w.features), weight: w.weight })));
    const lAvg = weightedMean(losers.map((l) => ({ value: getter(l.features), weight: l.weight })));
    const denom = Math.max(Math.abs(lAvg), 0.01);
    const deltaPct = winners.length > 0 && losers.length > 0 ? ((wAvg - lAvg) / denom) * 100 : 0;
    const edgeDirection: FactorComparisonRow['edgeDirection'] =
      Math.abs(deltaPct) < 5 ? 'neutral' : wAvg > lAvg ? 'higher-wins' : 'lower-wins';

    return {
      key,
      label,
      unit,
      winnerAvg: Number(wAvg.toFixed(2)),
      loserAvg: Number(lAvg.toFixed(2)),
      deltaPct: Number(deltaPct.toFixed(1)),
      edgeDirection,
    };
  };

  return [
    buildRow('demand', 'Demand Score', '/100', (f) => f.demandScore),
    buildRow('entropy', 'Buy-Size Entropy', '', (f) => f.entropy),
    buildRow('buyFlow', '1h Buy Share', '%', (f) => f.buyShare1h),
    buildRow('liqDepth', 'Liquidity / MCap', '%', (f) => f.liqToMcPct),
    buildRow('momentum', '1h Momentum', '%', (f) => f.priceChange1h),
    buildRow('buys5m', '5m Buy Velocity', 'txs', (f) => f.buys5m),
    buildRow('marketCapUsd', 'Entry Market Cap', 'USD', (f) => f.marketCapUsd),
  ];
}

export interface SelfImprovementResult {
  improved: boolean;
  nextConfig: AutoPaperStrategyConfig;
  record: StrategyImprovementRecord | null;
  reason?: string;
}

export function runStrategySelfImprovement(
  current: AutoPaperStrategyConfig,
  samples: WeightedTrainingSample[],
  source: StrategyImprovementRecord['source']
): SelfImprovementResult {
  const winners = samples.filter((s) => s.outcome === 'winner');
  const losers = samples.filter((s) => s.outcome === 'loser');
  const userWinnersCount = winners.filter((w) => w.isUserMarked).length;

  if (samples.length < 3 || (winners.length === 0 && losers.length === 0)) {
    return {
      improved: false,
      nextConfig: current,
      record: null,
      reason: 'Need at least 3 labeled trades or marked winners (or run a backtest first) to calibrate strategy parameters.',
    };
  }

  if (
    typeof current.lastImprovedSampleCount === 'number' &&
    samples.length <= current.lastImprovedSampleCount
  ) {
    return {
      improved: false,
      nextConfig: current,
      record: null,
      reason: `Already calibrated on your current ${samples.length} sample(s). Close or mark new trades before improving again to prevent overfitting.`,
    };
  }

  const next: AutoPaperStrategyConfig = {
    ...current,
    weights: { ...current.weights },
  };
  const changes: StrategyParamDiff[] = [];
  const insights: string[] = [];

  const blend = (curr: number, target: number, alpha = 0.35): number =>
    curr + (target - curr) * alpha;

  const wMean = (fn: (f: EntryFeatureSnapshot) => number) =>
    weightedMean(winners.map((s) => ({ value: fn(s.features), weight: s.weight })));
  const lMean = (fn: (f: EntryFeatureSnapshot) => number) =>
    weightedMean(losers.map((s) => ({ value: fn(s.features), weight: s.weight })));

  // 1. Calibrate entry thresholds & weights from Winner vs Loser separation
  if (winners.length > 0 && losers.length > 0) {
    const wDemand = wMean((f) => f.demandScore);
    const lDemand = lMean((f) => f.demandScore);
    if (wDemand > lDemand + 3) {
      const boundary = Math.round(lDemand + (wDemand - lDemand) * 0.45);
      const updated = Math.round(clamp(blend(current.minDemandScore, boundary, 0.4), 40, 86));
      if (updated !== current.minDemandScore) {
        next.minDemandScore = updated;
        changes.push({ param: 'Min Demand Score', before: `${current.minDemandScore}`, after: `${updated}` });
        insights.push(
          `Winners averaged ${wDemand.toFixed(0)}/100 Demand vs ${lDemand.toFixed(0)}/100 on losers — set floor to ${updated}.`
        );
      }
    }

    const wEnt = wMean((f) => f.entropy);
    const lEnt = lMean((f) => f.entropy);
    if (wEnt > lEnt + 0.04) {
      const boundary = lEnt + (wEnt - lEnt) * 0.45;
      const updated = Number(clamp(blend(current.minEntropy, boundary, 0.4), 0.35, 0.82).toFixed(2));
      if (Math.abs(updated - current.minEntropy) >= 0.02) {
        next.minEntropy = updated;
        changes.push({ param: 'Min Entropy', before: current.minEntropy.toFixed(2), after: updated.toFixed(2) });
        insights.push(
          `Winners had cleaner organic buy entropy (${wEnt.toFixed(2)} vs ${lEnt.toFixed(2)}) — raised bot filter to ${updated.toFixed(2)}.`
        );
      }
    }

    const wLiqMc = wMean((f) => f.liqToMcPct);
    const lLiqMc = lMean((f) => f.liqToMcPct);
    if (wLiqMc > lLiqMc + 1.5) {
      const boundary = lLiqMc + (wLiqMc - lLiqMc) * 0.4;
      const updated = Math.round(clamp(blend(current.minLiqToMcPct, boundary, 0.35), 4, 22));
      if (updated !== current.minLiqToMcPct) {
        next.minLiqToMcPct = updated;
        changes.push({ param: 'Min Liq/MC %', before: `${current.minLiqToMcPct}%`, after: `${updated}%` });
      }
    }

    const wBuy1h = wMean((f) => f.buyShare1h);
    const lBuy1h = lMean((f) => f.buyShare1h);
    if (wBuy1h > lBuy1h + 2) {
      const boundary = lBuy1h + (wBuy1h - lBuy1h) * 0.45;
      const updated = Math.round(clamp(blend(current.minBuyShare1hPct, boundary, 0.35), 45, 68));
      if (updated !== current.minBuyShare1hPct) {
        next.minBuyShare1hPct = updated;
        changes.push({ param: 'Min 1h Buy Share', before: `${current.minBuyShare1hPct}%`, after: `${updated}%` });
      }
    }

    const edges = {
      demand: Math.max(-0.2, Math.min(0.4, (wDemand - lDemand) / 40)),
      entropy: Math.max(-0.2, Math.min(0.4, (wEnt - lEnt) / 0.35)),
      buyFlow: Math.max(-0.2, Math.min(0.4, (wBuy1h - lBuy1h) / 25)),
      liqDepth: Math.max(-0.2, Math.min(0.4, (wLiqMc - lLiqMc) / 18)),
      momentum: Math.max(
        -0.2,
        Math.min(0.4, (wMean((f) => f.priceChange1h) - lMean((f) => f.priceChange1h)) / 60)
      ),
    };
    const nextWeights = normalizeWeights({
      demand: current.weights.demand * (1 + edges.demand * 0.45),
      entropy: current.weights.entropy * (1 + edges.entropy * 0.45),
      buyFlow: current.weights.buyFlow * (1 + edges.buyFlow * 0.45),
      liqDepth: current.weights.liqDepth * (1 + edges.liqDepth * 0.45),
      momentum: current.weights.momentum * (1 + edges.momentum * 0.45),
    });

    const weightChanged =
      Math.abs(nextWeights.demand - current.weights.demand) >= 2 ||
      Math.abs(nextWeights.entropy - current.weights.entropy) >= 2 ||
      Math.abs(nextWeights.buyFlow - current.weights.buyFlow) >= 2 ||
      Math.abs(nextWeights.liqDepth - current.weights.liqDepth) >= 2;

    if (weightChanged) {
      next.weights = nextWeights;
      changes.push({
        param: 'Feature Weights',
        before: `D${current.weights.demand}/E${current.weights.entropy}/B${current.weights.buyFlow}/L${current.weights.liqDepth}/M${current.weights.momentum}`,
        after: `D${nextWeights.demand}/E${nextWeights.entropy}/B${nextWeights.buyFlow}/L${nextWeights.liqDepth}/M${nextWeights.momentum}`,
      });
    }
  } else if (winners.length >= 2) {
    const wDemand = wMean((f) => f.demandScore);
    const wEnt = wMean((f) => f.entropy);
    const updatedDemand = Math.round(blend(current.minDemandScore, clamp(wDemand - 6, 44, 82), 0.4));
    if (updatedDemand !== current.minDemandScore) {
      next.minDemandScore = updatedDemand;
      changes.push({ param: 'Min Demand Score', before: `${current.minDemandScore}`, after: `${updatedDemand}` });
    }
    const updatedEnt = Number(blend(current.minEntropy, clamp(wEnt - 0.08, 0.38, 0.78), 0.4).toFixed(2));
    if (Math.abs(updatedEnt - current.minEntropy) >= 0.02) {
      next.minEntropy = updatedEnt;
      changes.push({ param: 'Min Entropy', before: current.minEntropy.toFixed(2), after: updatedEnt.toFixed(2) });
    }
    insights.push(
      `Aligned profile filters toward your ${winners.length} marked winners (avg Demand ${wDemand.toFixed(0)}, Entropy ${wEnt.toFixed(2)}).`
    );
  }

  // 2. Post-Exit Regret Feedback ("Sold Too Early" vs "Good Exit / Saved")
  const soldTooEarlyStops = samples.filter(
    (s) => s.postExitVerdict === 'Sold Too Early' && (s.exitReason === 'Stop Loss' || s.exitReason === 'Trailing Stop')
  );
  const soldTooEarlyWinners = samples.filter(
    (s) =>
      s.postExitVerdict === 'Sold Too Early' &&
      (s.exitReason === 'Take Profit' || s.exitReason === 'Partial TP + Moonbag Trail' || s.exitReason === 'Trailing Stop')
  );
  const goodSaves = samples.filter(
    (s) => s.postExitVerdict === 'Good Exit / Saved' && s.exitReason === 'Stop Loss'
  );

  const maxSafeSl =
    current.profileId === 'runners' || current.profileId === 'zombie' ? 36 : 28;
  if (soldTooEarlyStops.length >= 2) {
    const widenedSl = Math.round(clamp(current.stopLossPct + 3, 10, maxSafeSl));
    if (widenedSl !== current.stopLossPct) {
      next.stopLossPct = widenedSl;
      changes.push({ param: 'Stop Loss (Wick Guard)', before: `-${current.stopLossPct}%`, after: `-${widenedSl}%` });
      insights.push(
        `Post-exit tracking spotted ${soldTooEarlyStops.length} stop-outs that bounced +45%+ afterward — widened Stop-Loss to -${widenedSl}% (capped at -${maxSafeSl}%) to reduce shakeouts.`
      );
    }
  } else if (goodSaves.length >= 2) {
    insights.push(
      `Post-exit tracking confirmed Stop-Loss saved you on ${goodSaves.length} rugs that dropped -20%+ further after exit.`
    );
  }

  if (soldTooEarlyWinners.length >= 2) {
    const widenedMoonbag = Math.round(clamp(current.moonbagTrailDropPct + 4, 12, 40));
    const raisedTp = Math.round(clamp(current.takeProfitPct + 25, 45, 500));
    if (widenedMoonbag !== current.moonbagTrailDropPct) {
      next.moonbagTrailDropPct = widenedMoonbag;
      changes.push({
        param: 'Moonbag Trail',
        before: `-${current.moonbagTrailDropPct}%`,
        after: `-${widenedMoonbag}%`,
      });
    }
    if (raisedTp !== current.takeProfitPct) {
      next.takeProfitPct = raisedTp;
      changes.push({ param: 'Final TP2', before: `+${current.takeProfitPct}%`, after: `+${raisedTp}%` });
    }
    insights.push(
      `${soldTooEarlyWinners.length} winners kept running +45%+ after exit — gave the moonbag wider trailing room (-${widenedMoonbag}%).`
    );
  }

  // 3. Peak Multiple Calibration for Partial TP1 & Final TP2
  const peakSamples = winners
    .filter((w) => typeof w.peakMult === 'number' && w.peakMult > 1.1)
    .map((w) => ({ value: (w.peakMult! - 1) * 100, weight: w.weight }));

  if (peakSamples.length >= 2 && soldTooEarlyWinners.length < 2) {
    const avgPeakGain = weightedMean(peakSamples);
    const targetTp1 = Math.round(clamp(avgPeakGain * 0.55, 25, 160));
    const updatedTp1 = Math.round(blend(current.partialTpTriggerPct, targetTp1, 0.35));
    if (Math.abs(updatedTp1 - current.partialTpTriggerPct) >= 4) {
      next.partialTpTriggerPct = updatedTp1;
      changes.push({
        param: 'Partial TP1 Trigger',
        before: `+${current.partialTpTriggerPct}%`,
        after: `+${updatedTp1}%`,
      });
      insights.push(
        `Winners peaked at +${avgPeakGain.toFixed(0)}% on average — calibrated Partial TP1 scale-out to +${updatedTp1}%.`
      );
    }
  }

  if (changes.length === 0) {
    const winRate = winners.length / Math.max(1, winners.length + losers.length);
    const targetScore =
      winRate < 0.5 ? clamp(current.minStrategyScore + 3, 45, 85) : clamp(current.minStrategyScore - 2, 48, 82);
    if (targetScore !== current.minStrategyScore) {
      next.minStrategyScore = targetScore;
      changes.push({ param: 'Min Strategy Score', before: `${current.minStrategyScore}`, after: `${targetScore}` });
      insights.push(
        winRate < 0.5
          ? `Win rate at ${Math.round(winRate * 100)}% — tightened entry selectivity to ${targetScore}/100.`
          : `Strong ${Math.round(winRate * 100)}% win rate — calibrated entry bar to ${targetScore}/100.`
      );
    }
  }

  if (changes.length === 0) {
    return {
      improved: false,
      nextConfig: current,
      record: null,
      reason: 'Strategy is already aligned with your current labeled winners, losers, and post-exit outcomes.',
    };
  }

  next.version = current.version + 1;
  next.lastImprovedSampleCount = samples.length;

  const record: StrategyImprovementRecord = {
    id: `imp-${Date.now()}-${current.profileId ?? 'emerging'}-v${next.version}`,
    profileId: current.profileId ?? 'emerging',
    fromVersion: current.version,
    toVersion: next.version,
    timestamp: Date.now(),
    source,
    sampleWinners: winners.length,
    sampleUserWinners: userWinnersCount,
    sampleLosers: losers.length,
    changes,
    insights:
      insights.length > 0
        ? insights
        : [`Calibrated v${next.version} from ${winners.length} winners (${userWinnersCount} user-marked) and ${losers.length} losers.`],
    snapshotConfig: { ...next, weights: { ...next.weights } },
  };

  return {
    improved: true,
    nextConfig: next,
    record,
  };
}
