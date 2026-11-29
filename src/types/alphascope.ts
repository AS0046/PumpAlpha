export type SupportedChain = 'solana' | 'base' | 'ethereum' | 'bsc';
export type ChainFilter = 'all' | SupportedChain;

export interface TimeframeTxns {
  buys: number;
  sells: number;
  buyers?: number;
  sellers?: number;
}

export interface TokenSocialLink {
  type: string;
  url: string;
}

export interface DexOrderInfo {
  dexPaid: boolean;
  hasBoosts: boolean;
  activeAdCount: number;
  orders: Array<{
    type: string;
    status: string;
    paymentTimestamp?: number;
  }>;
}

export interface TokenMarketData {
  address: string;
  pairAddress: string;
  chain: SupportedChain;
  dexId: string;
  name: string;
  symbol: string;
  priceUsd: number;
  marketCapUsd: number;
  fdvUsd: number;
  liquidityUsd: number;
  pairCreatedAt: number | null;
  url: string;
  imageUrl?: string;
  socials: TokenSocialLink[];
  websites: string[];
  source: 'dexscreener' | 'geckoterminal' | 'hybrid' | 'pre-dex';
  isPreDex?: boolean;
  dexOrders?: DexOrderInfo | null;
  volume: {
    m5: number;
    h1: number;
    h6: number;
    h24: number;
  };
  priceChange: {
    m5: number;
    h1: number;
    h6: number;
    h24: number;
  };
  txns: {
    m5: TimeframeTxns;
    h1: TimeframeTxns;
    h6: TimeframeTxns;
    h24: TimeframeTxns;
  };
}

export type ContractSecurityStatus = 'Clean' | 'Warning' | 'Critical Trap' | 'Unavailable';

export interface ContractSecurityFlag {
  code: string;
  severity: 'info' | 'warning' | 'critical';
  label: string;
  detail: string;
}

export interface ContractSecurityReport {
  status: ContractSecurityStatus;
  provider: 'rugcheck' | 'goplus' | 'none';
  score?: number | null;
  mintAuthorityActive?: boolean;
  freezeAuthorityEnabled?: boolean;
  lpUnlocked?: boolean;
  isHoneypot?: boolean;
  isProxy?: boolean;
  buyTaxPct?: number | null;
  sellTaxPct?: number | null;
  canBlacklist?: boolean;
  contractVerified?: boolean | null;
  top10HolderPctFromSecurity?: number | null;
  flags: ContractSecurityFlag[];
  checkedAt: number;
}

export interface EarlyBuyerRecord {
  wallet: string;
  amountUsd: number;
  amountNative?: number;
  timestampMs: number;
  txHash?: string;
  side: 'buy' | 'sell';
  fundingParent?: string | null;
}

export interface TopHolderRecord {
  wallet: string;
  pct: number;
  isLp?: boolean;
}

export type DeployerBehaviorStatus =
  | 'Insider Holding / Clean'
  | 'Insider Distributing'
  | 'Creator Outflows Detected'
  | 'Unverified (Add RPC Key)';

export interface BuySizeEntropyMetrics {
  score: number; // 0.00 to 1.00
  sampleCount: number;
  repetitionRatio: number; // 0.00 to 1.00
  uniqueBuyersSampled: number;
  classification: 'Organic Human Flow' | 'Mixed Retail / Bot' | 'Wash-Bot Pattern';
  dataSource: 'trade-tape' | 'helius' | 'statistical-fallback';
}

export interface BlockZeroBundleMetrics {
  launchSlot: number | null;
  bundledBuyerCount: number;
  bundleSupplyPct: number | null;
  bundleWarning: boolean;
  summary: string;
}

export interface CreatorLaunchRecord {
  mint: string;
  symbol: string;
  name: string;
  marketCapUsd: number;
  athMarketCapUsd: number;
  complete: boolean;
  createdAt: number;
}

export type CreatorReputationVerdict =
  | 'Serial Rugger'
  | 'High Churn Dev'
  | 'Proven Builder'
  | 'Clean / First-Time Dev'
  | 'Unavailable';

export interface CreatorReputationReport {
  creatorAddress: string;
  totalLaunches: number;
  graduatedCount: number;
  deadUnder30kCount: number;
  maxAthUsd: number;
  verdict: CreatorReputationVerdict;
  summary: string;
  recentLaunches: CreatorLaunchRecord[];
  checkedAt: number;
}

export interface OnChainForensics {
  providerUsed: 'helius' | 'geckoterminal' | 'moralis' | 'etherscan' | 'security-fallback' | 'none';
  swapSource?: 'helius-enhanced' | 'helius-rpc' | 'geckoterminal' | 'none';
  rpcWarning?: string | null;
  top10NonLpPct: number | null;
  topHolders: TopHolderRecord[];
  earlyBuyers: EarlyBuyerRecord[];
  insiderClusterWarning: boolean;
  clusterDetails: string[];
  sameBlockWindowCount: number;
  sharedFundingParents: Array<{ parent: string; wallets: string[] }>;
  blockZeroBundle?: BlockZeroBundleMetrics | null;
  deployerAddress?: string | null;
  deployerBehavior: DeployerBehaviorStatus;
  deployerDetail: string;
  creatorReputation?: CreatorReputationReport | null;
  contractVerified?: boolean | null;
  buySizeEntropy: BuySizeEntropyMetrics;
  fetchedAt: number;
}

export type HoldStyle = 'Fast Flipper' | 'Multi-Week Moonshot Holder';

export interface SmartWalletEntry {
  id: string;
  address: string;
  alias: string;
  chain: SupportedChain;
  winRatePct: number;
  winnersRecognized: string[];
  winnersCount: number;
  holdStyle: HoldStyle;
  discoveredAt?: number;
}

export interface SmartWalletMatch {
  wallet: SmartWalletEntry;
  role: 'Early Buyer' | 'Top Holder' | 'Early Buyer & Top Holder';
  entryAmountUsd?: number;
}

export type DumpRiskRating = 'Low' | 'Medium' | 'High';

export interface KolEntry {
  id: string;
  name: string;
  handle: string;
  wallets: string[];
  dumpRisk: DumpRiskRating;
  notes?: string;
}

export interface KolMatch {
  kol: KolEntry;
  matchedWallet: string;
  role: 'Early Buyer' | 'Top Holder';
}

export type BenchmarkOutcomeType = 'Multi-Week Moonshot' | 'Short-Term Pump';

export interface HistoricalBenchmark {
  id: string;
  coinName: string;
  outcomeType: BenchmarkOutcomeType;
  snapshotMarketCap: number;
  liquidityRatioPct: number;
  buySellRatio1h: number;
  top10HolderPct: number;
  smartWalletsPresent: number;
  buySizeEntropy: number;
  historicalOutcomeSummary: string;
  keyCatalystNotes: string;
}

export interface HistoricalAnalogMatch {
  benchmark: HistoricalBenchmark;
  similarityPct: number; // 0 to 100
  matchingDrivers: string[];
}

export type HardKillFlagCode =
  | 'LOW_LIQUIDITY'
  | 'THIN_LIQUIDITY_RATIO'
  | 'WASH_TRADING_WARNING'
  | 'CONTRACT_SECURITY_CRITICAL'
  | 'LOW_BUY_SIZE_ENTROPY';

export interface HardKillFlag {
  code: HardKillFlagCode;
  label: string;
  detail: string;
  value: string;
  threshold: string;
}

export type LifecycleStage =
  | 'Stealth Accumulation'
  | 'Smart Money Discovery'
  | 'KOL / Momentum Ignition'
  | 'Late Distribution / Exit Risk';

export type TradeHorizon =
  | 'Short-Term Momentum Trade (1h–24h)'
  | 'Asymmetric Moonshot Candidate (Multi-Day)';

export interface DemandBreakdown {
  txFlowScore: number;
  volumeBalanceScore: number;
  organicSizeScore: number;
  marketHealthScore: number;
  avgTradeSizeUsd: number;
  buyShare5m: number;
  buyShare1h: number;
  buyShare24h: number;
  buySellVolumeRatio: number;
  botSpamRisk: 'Low' | 'Moderate' | 'Elevated';
  buySizeEntropyScore: number;
  organicVsBotScore: number; // 0 to 100 visual meter
}

export interface QuantitativeHeuristics {
  isHighRisk: boolean;
  hardKillFlags: HardKillFlag[];
  liquidityToMcapRatio: number;
  volume24hToLiquidityRatio: number;
  genuineDemandScore: number;
  demandBreakdown: DemandBreakdown;
  lifecycleStage: LifecycleStage;
  lifecycleRationale: string;
  tradeHorizon: TradeHorizon;
  tradeHorizonRationale: string;
}

export type SignalVerdict =
  | 'STRONG BUY SETUP'
  | 'SPECULATIVE WATCH'
  | 'MOMENTUM SCALP ONLY'
  | 'AVOID / HIGH RISK';

export interface GroundingSource {
  title: string;
  url: string;
}

export interface InvalidationTrigger {
  summary: string;
  priceLevel: string;
  liquidityThreshold: string;
  flowCondition: string;
}

export type KolPreShillStatus =
  | 'Organic Pre-KOL Discovery'
  | 'Pre-Shill Trap Warning'
  | 'Active KOL Momentum'
  | 'No Verified KOL Activity';

export interface KolPreShillAssessment {
  status: KolPreShillStatus;
  earliestPublicMention: string;
  timingAnalysis: string;
}

export interface GeminiSignalReport {
  verdict: SignalVerdict;
  confidenceScore: number;
  rawModelConfidence?: number;
  confidencePenaltyReason?: string | null;
  horizonClassification: TradeHorizon;
  narrativeSummary: string;
  kolPreShill: KolPreShillAssessment;
  hardEvidence: string[];
  risksAndRedFlags: string[];
  reasoning: string;
  invalidationTrigger: InvalidationTrigger;
  groundingSources: GroundingSource[];
  searchQueries: string[];
  generatedAt: number;
  model: string;
}

export interface AuditedTokenRecord {
  token: TokenMarketData;
  heuristics: QuantitativeHeuristics;
  security?: ContractSecurityReport | null;
  forensics?: OnChainForensics | null;
  smartWalletMatches?: SmartWalletMatch[];
  kolMatches?: KolMatch[];
  historicalAnalogs?: HistoricalAnalogMatch[];
  signal: GeminiSignalReport | null;
  scannedAt: number;
  markedWinner?: boolean;
}

export interface WatchlistItem {
  address: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  addedAt: number;
  lastPriceUsd?: number;
  lastMarketCapUsd?: number;
  lastDemandScore?: number;
  isHighRisk?: boolean;
}

export interface PinnedMonitorItem {
  address: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  pinnedAt: number;
  initialPriceUsd: number;
  initialLiquidityUsd: number;
  initialMarketCapUsd: number;
  initialLifecycleStage?: LifecycleStage;
  liveLifecycleStage?: LifecycleStage;
  thesisDrift?: string | null;
  invalidationSummary: string;
  livePriceUsd: number;
  liveLiquidityUsd: number;
  liveMarketCapUsd: number;
  liveBuys5m: number;
  liveSells5m: number;
  lastUpdatedAt: number;
  invalidationTriggered: boolean;
  invalidationReasons: string[];
}

export interface LiveTickPoint {
  timestampMs: number;
  priceUsd: number;
  buys5m: number;
  sells5m: number;
}

export interface OhlcvCandle {
  timestampMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export type DegenPlayType =
  | 'Sawtooth Whale Wick'
  | 'Million-ATH Rug Bounce'
  | 'CTO / Floor Revival'
  | 'Rug-Bounce Scalp'
  | 'Micro Volatility Wave';

export interface PumpFunCurveToken {
  mint: string;
  symbol: string;
  name: string;
  description: string;
  imageUrl?: string;
  creator: string;
  pairAddress?: string;
  marketCapUsd: number;
  marketCapSol: number;
  athMarketCapUsd: number;
  bondingProgressPct: number;
  complete: boolean;
  createdAt: number;
  lastTradeAt: number;
  velocityUsdPerMin: number;
  twitterUrl?: string;
  websiteUrl?: string;
  drawdownFromAthPct?: number;
  athMultiple?: number;
  secondsSinceLastTrade?: number;
  degenPlayType?: DegenPlayType;
  degenScore?: number;
  maxCandleSwingX?: number;
  candleLowMcUsd?: number;
  candleHighMcUsd?: number;
  reversalWaves?: number;
  sparklinePoints?: number[];
  volume1hUsd?: number;
  txns5m?: number;
  priceChange5m?: number;
  priceChange1h?: number;
  isMayhemMode?: boolean;
  mayhemState?: 'active' | 'enabled' | 'paused' | 'completed';
  mayhemMode?: 'auto' | 'manual';
  mayhemPauseReason?: string;
}

export type RunnerStage =
  | 'Early Base ($150K–$1M)'
  | 'Mid-Cap Ignition ($1M–$15M)'
  | 'Billion-Cap Contender ($15M+)';

export interface ConvictionRunnerToken {
  address: string;
  pairAddress: string;
  chain: SupportedChain;
  dexId: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  dexUrl: string;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  liqToMcPct: number;
  ageDays: number;
  pairCreatedAt: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  volume1hUsd: number;
  volume6hUsd: number;
  volume24hUsd: number;
  volAccelRatio: number;
  volToLiqRatio: number;
  buys24h: number;
  sells24h: number;
  buyPressurePct24h: number;
  buys1h: number;
  sells1h: number;
  buyPressurePct1h: number;
  txns24h: number;
  dexBoostCount: number;
  hasCommunityProfile: boolean;
  socials: {
    twitterUrl?: string;
    telegramUrl?: string;
    websiteUrl?: string;
  };
  matchedKols: Array<{
    name: string;
    handle: string;
    wallet: string;
    status: KolBagStatus;
    boughtSol: number;
  }>;
  matchedSmartWallets: Array<{
    label: string;
    address: string;
  }>;
  runnerStage: RunnerStage;
  convictionScore: number;
  catalysts: string[];
  securityStatus?: ContractSecurityStatus;
  creatorVerdict?: CreatorReputationVerdict;
  securityWarnings?: string[];
}

export interface NarrativeCluster {
  id: string;
  label: string;
  tokenCount: number;
  avgDemandScore: number;
  avgChange1h: number;
  avgBuyShare1h: number;
  totalLiquidityUsd: number;
  leaderSymbol: string;
  leaderAddress: string;
  leaderChain: SupportedChain;
  betaPlays: Array<{
    symbol: string;
    address: string;
    chain: SupportedChain;
    marketCapUsd: number;
    change1h: number;
  }>;
}

export interface WalletXRayReport {
  address: string;
  chain: SupportedChain;
  solBalance: number | null;
  solUsdValue: number | null;
  fundingParent: string | null;
  recentSwapsCount: number;
  uniqueTokensTraded: number;
  netSolFlow: number;
  creatorReputation: CreatorReputationReport | null;
  currentHoldings: Array<{
    mint: string;
    symbol: string;
    name: string;
    uiAmount: number;
    usdValue: number | null;
  }>;
  recentSwaps: Array<{
    mint: string;
    symbol: string;
    side: 'buy' | 'sell';
    amountSol: number;
    amountUsd: number;
    timestampMs: number;
    txHash?: string;
  }>;
  source: 'helius-enhanced' | 'public-rpc' | 'none';
  warning?: string;
  fetchedAt: number;
}

export type KolBagStatus = 'Holding' | 'Trimming' | 'Dumping' | 'Exited';

export interface KolLiveActivityItem {
  kolName: string;
  kolHandle: string;
  kolWallet: string;
  dumpRisk: DumpRiskRating;
  tokenAddress: string;
  symbol: string;
  name: string;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  priceChangeH1: number;
  boughtSol: number;
  soldSol: number;
  soldPct: number;
  status: KolBagStatus;
  lastActionSide: 'buy' | 'sell';
  lastActionAt: number;
  txHash?: string;
}

export interface CustomAlertRule {
  id: string;
  name: string;
  enabled: boolean;
  chain: ChainFilter;
  maxMarketCapUsd: number;
  minLiquidityUsd: number;
  minEntropy: number;
  minDemandScore: number;
  requireSafetyPass: boolean;
  minBuys5m: number;
  createdAt: number;
}

export interface AlertInboxItem {
  id: string;
  ruleId: string;
  ruleName: string;
  tokenAddress: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  marketCapUsd: number;
  liquidityUsd: number;
  demandScore: number;
  entropy: number;
  reason: string;
  triggeredAt: number;
  read: boolean;
}

export type PaperTradeStatus = 'open' | 'closed' | 'invalidated';
export type TradeOutcomeLabel = 'winner' | 'loser' | 'unmarked';
export type StrategyProfileId =
  | 'emerging'
  | 'runners'
  | 'mayhem'
  | 'rugbounce'
  | 'prebond'
  | 'gradflush'
  | 'smartcopy'
  | 'cto'
  | 'firstmint'
  | 'genesis3k'
  | 'boostbreakout'
  | 'zombie';
export type PostExitVerdict = 'Sold Too Early' | 'Good Exit / Saved' | 'Flat Post-Exit';

export type PaperTradeExitReason =
  | 'Manual Close'
  | 'Take Profit'
  | 'Partial TP + Moonbag Trail'
  | 'Partial TP + Breakeven'
  | 'Stop Loss'
  | 'Trailing Stop'
  | 'Invalidation / Liq Drain'
  | 'Time Stop';

export interface EntryFeatureSnapshot {
  demandScore: number;
  entropy: number;
  buyShare5m: number;
  buyShare1h: number;
  liqToMcPct: number;
  volToLiq: number;
  buys5m: number;
  marketCapUsd: number;
  liquidityUsd: number;
  pairAgeHours: number;
  priceChange5m: number;
  priceChange1h: number;
  volumeSurgeRatio?: number;
}

export interface PaperTradeEntry {
  id: string;
  address: string;
  pairAddress?: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  openedAt: number;
  closedAt?: number;
  status: PaperTradeStatus;
  executionMode?: 'manual' | 'auto';
  profileId?: StrategyProfileId;
  feedSource?:
    | 'scanner'
    | 'graduating'
    | 'runners'
    | 'mayhem'
    | 'rugbounce'
    | 'prebond'
    | 'gradflush'
    | 'smartcopy'
    | 'cto'
    | 'firstmint'
    | 'genesis3k'
    | 'boostbreakout'
    | 'zombie'
    | 'confluence'
    | 'terminal';
  positionSizeUsd?: number;
  feeFrictionPct?: number;
  estimatedFeeUsd?: number;
  remainingPositionPct?: number; // 100 before TP1, e.g. 50 after partial take profit
  tp1Hit?: boolean;
  tp1HitAt?: number;
  tp1PriceUsd?: number;
  tp1SellPct?: number;
  realizedPartialPnlUsd?: number;
  entryPriceUsd: number;
  entryMarketCapUsd: number;
  entryLiquidityUsd: number;
  livePriceUsd: number;
  liveMarketCapUsd: number;
  peakPriceUsd: number;
  exitPriceUsd?: number;
  exitReason?: PaperTradeExitReason;
  takeProfitPct?: number;
  stopLossPct?: number;
  trailingActivationPct?: number;
  trailingDropPct?: number;
  partialTpEnabled?: boolean;
  partialTpTriggerPct?: number;
  partialTpSellPct?: number;
  moonbagTrailDropPct?: number;
  moveSlToBreakevenAfterTp1?: boolean;
  postExitPeakPriceUsd?: number;
  postExitLowPriceUsd?: number;
  postExitLastPriceUsd?: number;
  postExitCheckedAt?: number;
  postExitDeltaPct?: number;
  postExitVerdict?: PostExitVerdict;
  securityCheckSummary?: string;
  autoOutcome?: TradeOutcomeLabel;
  userOutcome?: TradeOutcomeLabel;
  strategyVersion?: number;
  strategyScore?: number;
  entryFeatures?: EntryFeatureSnapshot;
  verdict: SignalVerdict | 'QUANT ONLY';
  confidenceScore: number | null;
  lifecycleStage: LifecycleStage;
  tradeHorizon: TradeHorizon;
  invalidationSummary: string;
}

export interface StrategyFeatureWeights {
  demand: number;
  entropy: number;
  buyFlow: number;
  liqDepth: number;
  momentum: number;
}

export interface AutoPaperStrategyConfig {
  profileId?: StrategyProfileId;
  label?: string;
  enabled: boolean;
  autoImproveEnabled: boolean;
  autoImproveEveryNTrades: number;
  version: number;
  bankrollUsd: number;
  positionSizePct: number;
  maxOpenPositions: number;
  cooldownMinutes: number;
  allowedChain: ChainFilter;
  minDemandScore: number;
  minEntropy: number;
  minLiquidityUsd: number;
  minMarketCapUsd: number;
  maxMarketCapUsd: number;
  minLiqToMcPct: number;
  minBuyShare1hPct: number;
  minBuys5m: number;
  requireSafetyPass: boolean;
  requireRugCheckPass?: boolean;
  minStrategyScore: number;
  takeProfitPct: number;
  stopLossPct: number;
  trailingActivationPct: number;
  trailingDropPct: number;
  partialTpEnabled: boolean;
  partialTpTriggerPct: number;
  partialTpSellPct: number;
  moonbagTrailDropPct: number;
  moveSlToBreakevenAfterTp1: boolean;
  maxHoldHours: number;
  winnerThresholdPct: number;
  minVolumeSurge: number;
  lastOosProfitFactor?: number;
  lastPassedWalkForward?: boolean;
  lastImprovedSampleCount?: number;
  weights: StrategyFeatureWeights;
}

export type StrategyProfilesMap = Record<StrategyProfileId, AutoPaperStrategyConfig>;

export interface AutoPaperRiskControls {
  dailyDrawdownBreakerEnabled: boolean;
  dailyDrawdownLimitPct: number;
  circuitBreakerPauseHours: number;
  circuitBreakerPausedUntil: number | null;
  circuitBreakerReason?: string | null;
  autoRotationEnabled: boolean;
  minWinRateForActivePct: number;
  minTradesForRotation: number;
  feeRealismEnabled: boolean;
  roundTripSlippagePct: number;
  priorityTipUsd: number;
}

export interface StrategyAllocationStatus {
  profileId: StrategyProfileId;
  closedTrades: number;
  winRatePct: number;
  profitFactor: number;
  oosProfitFactor?: number;
  passedWalkForward?: boolean;
  status: 'Boosted' | 'Active' | 'Paused (Low WR)' | 'Warming Up';
  bonusSlots: number;
  effectiveMaxSlots: number;
  reason: string;
}

export interface AutoBotLogEntry {
  id: string;
  timestamp: number;
  profileId: StrategyProfileId;
  type:
    | 'entry'
    | 'partial-tp'
    | 'exit'
    | 'blocked'
    | 'improve'
    | 'post-exit'
    | 'circuit-breaker'
    | 'allocator';
  symbol: string;
  message: string;
}

export interface StrategyParamDiff {
  param: string;
  before: string;
  after: string;
}

export interface StrategyImprovementRecord {
  id: string;
  profileId?: StrategyProfileId;
  fromVersion: number;
  toVersion: number;
  timestamp: number;
  source: 'manual-improve' | 'auto-improve' | 'backtest-optimize';
  sampleWinners: number;
  sampleUserWinners: number;
  sampleLosers: number;
  changes: StrategyParamDiff[];
  insights: string[];
  snapshotConfig: AutoPaperStrategyConfig;
}

export interface LabeledTrainingExample {
  id: string;
  profileId?: StrategyProfileId;
  address: string;
  chain: SupportedChain;
  symbol: string;
  outcome: 'winner' | 'loser';
  source: 'user-terminal' | 'user-backtest' | 'auto-backtest';
  pnlPct?: number;
  peakMult?: number;
  markedAt: number;
  features: EntryFeatureSnapshot;
}

export interface BacktestTradeResult {
  id: string;
  profileId?: StrategyProfileId;
  address: string;
  pairAddress: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  entryTimestampMs: number;
  exitTimestampMs: number;
  entryPriceUsd: number;
  exitPriceUsd: number;
  peakPriceUsd: number;
  tp1Hit?: boolean;
  pnlPct: number;
  pnlUsd: number;
  feeUsd?: number;
  peakMult: number;
  holdCandles: number;
  exitReason: PaperTradeExitReason;
  autoOutcome: 'winner' | 'loser';
  entryFeatures: EntryFeatureSnapshot;
}

export interface WalkForwardValidation {
  trainCandleRatioPct: number;
  testCandleRatioPct: number;
  oosTradesCount: number;
  trainBeforeReturnPct: number;
  trainAfterReturnPct: number;
  oosBeforeWinRatePct: number;
  oosAfterWinRatePct: number;
  oosBeforeReturnPct: number;
  oosAfterReturnPct: number;
  oosBeforeProfitFactor: number;
  oosAfterProfitFactor: number;
  passedWalkForward: boolean;
  overfitRisk: 'Low (Verified OOS)' | 'Moderate' | 'High (Overfit Warning)';
}

export interface BacktestOptimizationSummary {
  improved: boolean;
  testedVariants: number;
  beforeWinRatePct: number;
  afterWinRatePct: number;
  beforeReturnPct: number;
  afterReturnPct: number;
  beforeProfitFactor: number;
  afterProfitFactor: number;
  suggestedParams: {
    takeProfitPct: number;
    stopLossPct: number;
    trailingActivationPct: number;
    trailingDropPct: number;
    partialTpTriggerPct: number;
    moonbagTrailDropPct: number;
    minVolumeSurge: number;
  };
  paramDiffs: StrategyParamDiff[];
  walkForward?: WalkForwardValidation;
}

export interface BacktestRunResult {
  runAt: number;
  profileId?: StrategyProfileId;
  timeframe: '5m' | '15m' | '1h';
  poolsTested: number;
  candlesAnalyzed: number;
  universeLabel: string;
  summary: {
    totalTrades: number;
    winners: number;
    losers: number;
    winRatePct: number;
    totalReturnPct: number;
    startingEquityUsd: number;
    endingEquityUsd: number;
    profitFactor: number;
    maxDrawdownPct: number;
    avgReturnPct: number;
    avgPeakMult: number;
    expectancyPct: number;
    tp1HitCount?: number;
    totalFeesUsd?: number;
    feeFrictionPct?: number;
  };
  equityCurve: Array<{
    timestampMs: number;
    equityUsd: number;
    tradeSymbol?: string;
  }>;
  trades: BacktestTradeResult[];
  optimization?: BacktestOptimizationSummary | null;
}

export interface ConfluenceWalletHit {
  alias: string;
  address: string;
  winRatePct: number;
  holdStyle: HoldStyle;
  winnersRecognized: string[];
  amountUsd: number;
  timestampMs: number;
  txHash?: string;
}

export interface ConfluenceSignal {
  tokenAddress: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  priceChangeH1: number;
  buys5m: number;
  sells5m: number;
  wallets: ConfluenceWalletHit[];
  latestBuyAt: number;
  isMultiWallet: boolean;
}

export type ScannerPresetId =
  | 'all'
  | 'stealth'
  | 'high-entropy'
  | 'safety-pass'
  | 'dex-paid';

export interface AlertSettings {
  soundEnabled: boolean;
  browserNotificationsEnabled: boolean;
  discordWebhookUrl: string;
  telegramBotToken: string;
  telegramChatId: string;
  alertOnInvalidation: boolean;
  alertOnSmartConfluence: boolean;
}

export interface OnChainSettings {
  heliusApiKey: string;
  moralisApiKey: string;
  evmExplorerApiKey: string;
}

export interface UserSettings {
  defaultChain: ChainFilter;
  minLiquidityUsd: number;
  maxMarketCapUsd: number;
  autoAnalyzeOnSelect: boolean;
  scannerPreset?: ScannerPresetId;
  minBuys5mFilter?: number;
  maxPairAgeHoursFilter?: number;
  riskAccountUsd?: number;
  riskPctPerTrade?: number;
}

export interface PersistedState {
  version: 2;
  exportedAt?: number;
  settings: UserSettings;
  onChainSettings: OnChainSettings;
  alertSettings: AlertSettings;
  watchlist: WatchlistItem[];
  scanHistory: AuditedTokenRecord[];
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  benchmarks: HistoricalBenchmark[];
  pinnedMonitor: PinnedMonitorItem[];
  paperTrades: PaperTradeEntry[];
  alertRules: CustomAlertRule[];
  alertInbox: AlertInboxItem[];
  autoPaperConfig: AutoPaperStrategyConfig;
  strategyProfiles: StrategyProfilesMap;
  riskControls: AutoPaperRiskControls;
  botActivityLog: AutoBotLogEntry[];
  strategyHistory: StrategyImprovementRecord[];
  trainingExamples: LabeledTrainingExample[];
  lastBacktest: BacktestRunResult | null;
}
