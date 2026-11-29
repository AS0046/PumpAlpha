import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bot,
  CheckCircle2,
  FlaskConical,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  Trash2,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import type {
  AuditedTokenRecord,
  AutoBotLogEntry,
  AutoPaperRiskControls,
  AutoPaperStrategyConfig,
  BacktestRunResult,
  BacktestTradeResult,
  ChainFilter,
  LabeledTrainingExample,
  PaperTradeEntry,
  StrategyImprovementRecord,
  StrategyProfileId,
  StrategyProfilesMap,
  SupportedChain,
  TradeOutcomeLabel,
  WatchlistItem,
} from '../types/alphascope.ts';
import type { ScannedPairItem } from './LeftSidebar.tsx';
import {
  formatChainShort,
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
} from '../lib/format.ts';
import {
  calcBlendedTradePnlPct,
  calcBlendedTradePnlUsd,
  calcTradeFeeFrictionPct,
  collectWeightedTrainingData,
  computeFactorComparison,
  computeStrategyAllocations,
  evaluateDailyDrawdown,
  getEffectiveOutcome,
  STRATEGY_PROFILE_IDS,
  STRATEGY_PROFILE_META,
} from '../lib/strategyEngine.ts';

type LedgerSubTab = 'desk' | 'backtest' | 'improve';
type TradeFilter = 'all' | 'open' | 'closed' | 'winners' | 'losers' | 'auto';
type BacktestUniverse = 'scanner' | 'history' | 'winners' | 'trending';

interface PaperTradeLedgerViewProps {
  trades: PaperTradeEntry[];
  isStreamConnected: boolean;
  strategyProfiles: StrategyProfilesMap;
  riskControls: AutoPaperRiskControls;
  botActivityLog: AutoBotLogEntry[];
  serverDaemonStatus: {
    backgroundRunning: boolean;
    lastScanAt: number | null;
    lastMonitorAt: number | null;
  };
  isRunningAutoScan: boolean;
  isRefreshingAutoPaper: boolean;
  strategyHistory: StrategyImprovementRecord[];
  trainingExamples: LabeledTrainingExample[];
  lastBacktest: BacktestRunResult | null;
  scannedPairs: ScannedPairItem[];
  scanHistory: AuditedTokenRecord[];
  watchlist: WatchlistItem[];
  onCloseTrade: (id: string) => void;
  onDeleteTrade: (id: string) => void;
  onMarkTradeOutcome: (id: string, outcome: TradeOutcomeLabel) => void;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onUpdateProfileConfig: (profileId: StrategyProfileId, next: AutoPaperStrategyConfig) => void;
  onUpdateRiskControls: (next: AutoPaperRiskControls) => void;
  onResetCircuitBreaker: () => void;
  onRunAutoScanNow: (target: StrategyProfileId | 'all') => void;
  onRefreshDesk: () => void;
  onSaveBacktestResult: (result: BacktestRunResult) => void;
  onMarkBacktestTrade: (trade: BacktestTradeResult, outcome: 'winner' | 'loser') => void;
  onIngestBacktestOutcomes: (result: BacktestRunResult) => void;
  onApplyBacktestOptimization: (result: BacktestRunResult, profileId: StrategyProfileId) => void;
  onRunSelfImprove: (profileId: StrategyProfileId) => void;
  onRevertStrategyVersion: (record: StrategyImprovementRecord) => void;
  onResetStrategyBaseline: (profileId: StrategyProfileId) => void;
  onRemoveTrainingExample: (id: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

function getEffectiveExitPrice(t: PaperTradeEntry): number {
  return t.status === 'open' ? t.livePriceUsd : t.exitPriceUsd ?? t.livePriceUsd;
}

function calcPeakMult(t: PaperTradeEntry): number {
  if (t.entryPriceUsd <= 0) return 1;
  return Math.max(1, t.peakPriceUsd / t.entryPriceUsd);
}

const EquityCurveChart: React.FC<{
  points: Array<{ timestampMs: number; equityUsd: number; tradeSymbol?: string }>;
  startingEquity: number;
}> = ({ points, startingEquity }) => {
  if (points.length < 2) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-slate-500 border border-slate-800/80 rounded-lg bg-[#090E17]">
        Not enough simulated trades to plot an equity curve. Try switching timeframe or universe.
      </div>
    );
  }

  const width = 680;
  const height = 180;
  const padX = 14;
  const padY = 18;
  const values = points.map((p) => p.equityUsd);
  const minVal = Math.min(startingEquity, ...values);
  const maxVal = Math.max(startingEquity, ...values);
  const range = Math.max(1, maxVal - minVal);

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.equityUsd - minVal) / range) * (height - padY * 2);
    return { x, y, equityUsd: p.equityUsd };
  });

  const baselineY =
    height - padY - ((startingEquity - minVal) / range) * (height - padY * 2);
  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(
    height - padY
  ).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

  const ending = points[points.length - 1].equityUsd;
  const isPositive = ending >= startingEquity;
  const strokeColor = isPositive ? '#34d399' : '#fb7185';
  const fillId = isPositive ? 'bt-eq-pos' : 'bt-eq-neg';

  return (
    <div className="bg-[#090E17] border border-slate-800/80 rounded-lg p-3">
      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-2">
        <span>Simulated Equity Curve ({points.length - 1} closed trades)</span>
        <span className={isPositive ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
          ${startingEquity.toLocaleString('en-US')} → $
          {ending.toLocaleString('en-US', { maximumFractionDigits: 0 })}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40 overflow-visible"
        role="img"
        aria-label="Backtest equity curve"
      >
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={baselineY}
          x2={width - padX}
          y2={baselineY}
          stroke="#334155"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <path d={areaPath} fill={`url(#${fillId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={coords[coords.length - 1].x}
          cy={coords[coords.length - 1].y}
          r="3.5"
          fill={strokeColor}
        />
      </svg>
    </div>
  );
};

export const PaperTradeLedgerView: React.FC<PaperTradeLedgerViewProps> = ({
  trades,
  isStreamConnected,
  strategyProfiles,
  riskControls,
  botActivityLog,
  serverDaemonStatus,
  isRunningAutoScan,
  isRefreshingAutoPaper,
  strategyHistory,
  trainingExamples,
  lastBacktest,
  scannedPairs,
  scanHistory,
  watchlist,
  onCloseTrade,
  onDeleteTrade,
  onMarkTradeOutcome,
  onAuditToken,
  onUpdateProfileConfig,
  onUpdateRiskControls,
  onResetCircuitBreaker,
  onRunAutoScanNow,
  onRefreshDesk,
  onSaveBacktestResult,
  onMarkBacktestTrade,
  onIngestBacktestOutcomes,
  onApplyBacktestOptimization,
  onRunSelfImprove,
  onRevertStrategyVersion,
  onResetStrategyBaseline,
  onRemoveTrainingExample,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<LedgerSubTab>('desk');
  const [selectedProfile, setSelectedProfile] = useState<'all' | StrategyProfileId>('all');
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');
  const [showRulesConfig, setShowRulesConfig] = useState(false);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [showRiskControls, setShowRiskControls] = useState(false);

  // Backtest UI state
  const [btUniverse, setBtUniverse] = useState<BacktestUniverse>('scanner');
  const [btTimeframe, setBtTimeframe] = useState<'5m' | '15m' | '1h'>('15m');
  const [isRunningBacktest, setIsRunningBacktest] = useState(false);
  const [backtestError, setBacktestError] = useState<string | null>(null);

  const activeProfileId: StrategyProfileId =
    selectedProfile === 'all' ? 'emerging' : selectedProfile;
  const activeConfig = strategyProfiles[activeProfileId];

  const enabledProfilesCount = useMemo(
    () => STRATEGY_PROFILE_IDS.filter((id) => strategyProfiles[id].enabled).length,
    [strategyProfiles]
  );

  const dailyDrawdown = useMemo(
    () => evaluateDailyDrawdown(trades, activeConfig.bankrollUsd, riskControls),
    [trades, activeConfig.bankrollUsd, riskControls]
  );

  const allocations = useMemo(
    () => computeStrategyAllocations(strategyProfiles, trades, riskControls),
    [strategyProfiles, trades, riskControls]
  );

  const activeFeeFrictionPct = useMemo(
    () =>
      calcTradeFeeFrictionPct(
        Math.max(1, activeConfig.bankrollUsd * (activeConfig.positionSizePct / 100)),
        riskControls
      ),
    [activeConfig.bankrollUsd, activeConfig.positionSizePct, riskControls]
  );

  // Scope trades to selected profile (or all)
  const profileTrades = useMemo(() => {
    if (selectedProfile === 'all') return trades;
    return trades.filter((t) => (t.profileId ?? 'emerging') === selectedProfile);
  }, [trades, selectedProfile]);

  const profileLogs = useMemo(() => {
    if (selectedProfile === 'all') return botActivityLog;
    return botActivityLog.filter((l) => l.profileId === selectedProfile);
  }, [botActivityLog, selectedProfile]);

  const blockedRuggerCount = useMemo(
    () => profileLogs.filter((l) => l.type === 'blocked').length,
    [profileLogs]
  );

  const profileHistory = useMemo(() => {
    if (selectedProfile === 'all') return strategyHistory;
    return strategyHistory.filter((h) => (h.profileId ?? 'emerging') === selectedProfile);
  }, [strategyHistory, selectedProfile]);

  // Training pool & factor comparison (scoped to activeProfileId on Improve tab, or selectedProfile)
  const trainingSamples = useMemo(
    () =>
      collectWeightedTrainingData(
        trades,
        trainingExamples,
        scanHistory,
        subTab === 'improve' ? activeProfileId : selectedProfile
      ),
    [trades, trainingExamples, scanHistory, subTab, activeProfileId, selectedProfile]
  );

  const factorComparison = useMemo(
    () => computeFactorComparison(trainingSamples),
    [trainingSamples]
  );

  const trainingCounts = useMemo(() => {
    const winners = trainingSamples.filter((s) => s.outcome === 'winner');
    const losers = trainingSamples.filter((s) => s.outcome === 'loser');
    const userWinners = winners.filter((s) => s.isUserMarked);
    const soldTooEarly = trainingSamples.filter((s) => s.postExitVerdict === 'Sold Too Early').length;
    const goodSaves = trainingSamples.filter((s) => s.postExitVerdict === 'Good Exit / Saved').length;
    return {
      total: trainingSamples.length,
      winners: winners.length,
      losers: losers.length,
      userWinners: userWinners.length,
      soldTooEarly,
      goodSaves,
    };
  }, [trainingSamples]);

  const labeledBacktestMap = useMemo(() => {
    const map = new Map<string, 'winner' | 'loser'>();
    for (const ex of trainingExamples) {
      if (ex.source === 'user-backtest' || ex.source === 'auto-backtest') {
        map.set(ex.id, ex.outcome);
      }
    }
    return map;
  }, [trainingExamples]);

  const formatUsdExact = (val: number, showSign = false): string => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : showSign ? '+' : '';
    if (abs < 1000) {
      return `${sign}$${abs.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
    return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
  };

  // Portfolio & Paper Trade Stats (using blended Partial-TP + Moonbag PnL)
  const stats = useMemo(() => {
    const defaultSize = activeConfig.bankrollUsd * (activeConfig.positionSizePct / 100);
    let totalPnlUsd = 0;
    let realizedPnlUsd = 0;
    let deployedOpenUsd = 0;
    let winners = 0;
    let losers = 0;
    let bestPeakMult = 1;
    let pnlSumPct = 0;
    let tp1Hits = 0;
    let soldTooEarlyCount = 0;
    let goodSavedCount = 0;

    for (const t of profileTrades) {
      const pct = calcBlendedTradePnlPct(t);
      const tSize = t.positionSizeUsd ?? defaultSize;
      const tPnlUsd = calcBlendedTradePnlUsd(t, defaultSize);
      totalPnlUsd += tPnlUsd;
      pnlSumPct += pct;
      bestPeakMult = Math.max(bestPeakMult, calcPeakMult(t));
      if (t.tp1Hit) tp1Hits += 1;
      if (t.postExitVerdict === 'Sold Too Early') soldTooEarlyCount += 1;
      if (t.postExitVerdict === 'Good Exit / Saved') goodSavedCount += 1;

      if (t.status === 'open') {
        const remFrac = Math.max(0, Math.min(1, (t.remainingPositionPct ?? 100) / 100));
        deployedOpenUsd += tSize * remFrac;
        if (t.tp1Hit) {
          if (typeof t.realizedPartialPnlUsd === 'number') {
            realizedPnlUsd += t.realizedPartialPnlUsd;
          } else if (typeof t.tp1PriceUsd === 'number' && t.entryPriceUsd > 0) {
            realizedPnlUsd +=
              tSize * (1 - remFrac) * ((t.tp1PriceUsd - t.entryPriceUsd) / t.entryPriceUsd);
          }
        }
      } else {
        realizedPnlUsd += tPnlUsd;
      }

      const outcome = getEffectiveOutcome(t);
      if (outcome === 'winner' || (outcome === 'unmarked' && pct > 0)) {
        winners += 1;
      } else if (outcome === 'loser' || (outcome === 'unmarked' && pct < 0)) {
        losers += 1;
      }
    }

    const virtualEquityUsd = Math.max(0, activeConfig.bankrollUsd + totalPnlUsd);
    const availableCashUsd = Math.max(
      0,
      activeConfig.bankrollUsd + realizedPnlUsd - deployedOpenUsd
    );
    const equityReturnPct =
      activeConfig.bankrollUsd > 0 ? (totalPnlUsd / activeConfig.bankrollUsd) * 100 : 0;

    return {
      total: profileTrades.length,
      openCount: profileTrades.filter((t) => t.status === 'open').length,
      autoCount: profileTrades.filter((t) => t.executionMode === 'auto').length,
      winners,
      losers,
      winRatePct: profileTrades.length > 0 ? Math.round((winners / profileTrades.length) * 100) : 0,
      avgReturnPct: profileTrades.length > 0 ? pnlSumPct / profileTrades.length : 0,
      bestPeakMult,
      totalPnlUsd,
      virtualEquityUsd,
      deployedOpenUsd,
      availableCashUsd,
      equityReturnPct,
      tp1Hits,
      soldTooEarlyCount,
      goodSavedCount,
      tradeSizeUsd: defaultSize,
    };
  }, [profileTrades, activeConfig.bankrollUsd, activeConfig.positionSizePct]);

  const filteredTrades = useMemo(() => {
    return profileTrades.filter((t) => {
      if (tradeFilter === 'open') return t.status === 'open';
      if (tradeFilter === 'closed') return t.status !== 'open';
      if (tradeFilter === 'auto') return t.executionMode === 'auto';
      if (tradeFilter === 'winners') return getEffectiveOutcome(t) === 'winner';
      if (tradeFilter === 'losers') return getEffectiveOutcome(t) === 'loser';
      return true;
    });
  }, [profileTrades, tradeFilter]);

  const handleRunBacktest = async (optimize: boolean) => {
    setIsRunningBacktest(true);
    setBacktestError(null);

    try {
      const pools: Array<{
        address: string;
        pairAddress: string;
        chain: SupportedChain;
        symbol: string;
        name: string;
        marketCapUsd: number;
        liquidityUsd: number;
        demandScore: number;
        entropy: number;
        buyShare1h: number;
        buys5m: number;
        pairAgeHours: number;
      }> = [];

      let universeLabel = `${STRATEGY_PROFILE_META[activeProfileId].shortLabel} · Live Scanner`;

      const normalizeBuySharePct = (raw: number | undefined, fallback = 55): number => {
        if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
        if (raw > 100) return Math.min(100, raw / 100);
        if (raw > 0 && raw <= 1) return raw * 100;
        return Math.max(0, Math.min(100, raw));
      };

      if (btUniverse === 'scanner') {
        for (const item of scannedPairs.slice(0, 10)) {
          if (!item.token.pairAddress || item.token.isPreDex) continue;
          const mcap = item.token.marketCapUsd > 0 ? item.token.marketCapUsd : item.token.fdvUsd;
          const ageH = item.token.pairCreatedAt
            ? Math.max(0.2, (Date.now() - item.token.pairCreatedAt) / 3_600_000)
            : 6;
          pools.push({
            address: item.token.address,
            pairAddress: item.token.pairAddress,
            chain: item.token.chain,
            symbol: item.token.symbol,
            name: item.token.name,
            marketCapUsd: mcap,
            liquidityUsd: item.token.liquidityUsd,
            demandScore: item.heuristics.genuineDemandScore,
            entropy: item.heuristics.demandBreakdown.buySizeEntropyScore ?? 0.62,
            buyShare1h: normalizeBuySharePct(item.heuristics.demandBreakdown.buyShare1h, 55),
            buys5m: item.token.txns.m5.buys,
            pairAgeHours: ageH,
          });
        }
      } else if (btUniverse === 'history') {
        universeLabel = `${STRATEGY_PROFILE_META[activeProfileId].shortLabel} · Audited History`;
        for (const rec of scanHistory.slice(0, 10)) {
          if (!rec.token.pairAddress || rec.token.isPreDex) continue;
          const mcap = rec.token.marketCapUsd > 0 ? rec.token.marketCapUsd : rec.token.fdvUsd;
          const ageH = rec.token.pairCreatedAt
            ? Math.max(0.2, (Date.now() - rec.token.pairCreatedAt) / 3_600_000)
            : 8;
          pools.push({
            address: rec.token.address,
            pairAddress: rec.token.pairAddress,
            chain: rec.token.chain,
            symbol: rec.token.symbol,
            name: rec.token.name,
            marketCapUsd: mcap,
            liquidityUsd: rec.token.liquidityUsd,
            demandScore: rec.heuristics.genuineDemandScore,
            entropy: rec.heuristics.demandBreakdown.buySizeEntropyScore ?? 0.62,
            buyShare1h: normalizeBuySharePct(rec.heuristics.demandBreakdown.buyShare1h, 55),
            buys5m: rec.token.txns.m5.buys,
            pairAgeHours: ageH,
          });
        }
        if (pools.length < 4 && watchlist.length > 0) {
          const watchKeys = new Set(watchlist.map((w) => `${w.chain}:${w.address.toLowerCase()}`));
          for (const item of scannedPairs) {
            if (watchKeys.has(`${item.token.chain}:${item.token.address.toLowerCase()}`)) {
              pools.push({
                address: item.token.address,
                pairAddress: item.token.pairAddress,
                chain: item.token.chain,
                symbol: item.token.symbol,
                name: item.token.name,
                marketCapUsd: item.token.marketCapUsd || item.token.fdvUsd,
                liquidityUsd: item.token.liquidityUsd,
                demandScore: item.heuristics.genuineDemandScore,
                entropy: item.heuristics.demandBreakdown.buySizeEntropyScore ?? 0.62,
                buyShare1h: normalizeBuySharePct(item.heuristics.demandBreakdown.buyShare1h, 55),
                buys5m: item.token.txns.m5.buys,
                pairAgeHours: 6,
              });
            }
          }
        }
      } else if (btUniverse === 'winners') {
        universeLabel = `${STRATEGY_PROFILE_META[activeProfileId].shortLabel} · Marked Winners`;
        for (const rec of scanHistory.filter((r) => r.markedWinner).slice(0, 10)) {
          if (!rec.token.pairAddress || rec.token.isPreDex) continue;
          pools.push({
            address: rec.token.address,
            pairAddress: rec.token.pairAddress,
            chain: rec.token.chain,
            symbol: rec.token.symbol,
            name: rec.token.name,
            marketCapUsd: rec.token.marketCapUsd || rec.token.fdvUsd,
            liquidityUsd: rec.token.liquidityUsd,
            demandScore: rec.heuristics.genuineDemandScore,
            entropy: rec.heuristics.demandBreakdown.buySizeEntropyScore ?? 0.65,
            buyShare1h: normalizeBuySharePct(rec.heuristics.demandBreakdown.buyShare1h, 58),
            buys5m: rec.token.txns.m5.buys,
            pairAgeHours: 6,
          });
        }
        for (const t of trades.filter((x) => getEffectiveOutcome(x) === 'winner' && x.pairAddress)) {
          if (pools.length >= 10) break;
          pools.push({
            address: t.address,
            pairAddress: t.pairAddress!,
            chain: t.chain,
            symbol: t.symbol,
            name: t.name,
            marketCapUsd: t.entryMarketCapUsd,
            liquidityUsd: t.entryLiquidityUsd,
            demandScore: t.entryFeatures?.demandScore ?? 70,
            entropy: t.entryFeatures?.entropy ?? 0.68,
            buyShare1h: normalizeBuySharePct(t.entryFeatures?.buyShare1h, 58),
            buys5m: t.entryFeatures?.buys5m ?? 6,
            pairAgeHours: t.entryFeatures?.pairAgeHours ?? 6,
          });
        }
      } else {
        universeLabel = `${STRATEGY_PROFILE_META[activeProfileId].shortLabel} · Live Trending Pools`;
      }

      const res = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pools,
          timeframe: btTimeframe,
          config: activeConfig,
          riskControls,
          optimize,
          universeLabel,
        }),
      });
      const data = (await res.json()) as BacktestRunResult & { error?: string };
      if (!res.ok || !data.summary) {
        throw new Error(data.error || 'Historical backtest request failed.');
      }
      onSaveBacktestResult(data);
      const wfTxt = data.optimization?.walkForward
        ? ` · OOS Check: ${data.optimization.walkForward.overfitRisk}`
        : '';
      onNotify(
        'success',
        `Backtest complete: ${data.summary.totalTrades} trades across ${data.poolsTested} pools (${data.candlesAnalyzed} real candles)${wfTxt}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backtest failed.';
      setBacktestError(msg);
      onNotify('error', msg);
    } finally {
      setIsRunningBacktest(false);
    }
  };

  const updateCfgField = <K extends keyof AutoPaperStrategyConfig>(
    key: K,
    value: AutoPaperStrategyConfig[K]
  ) => {
    onUpdateProfileConfig(activeProfileId, {
      ...activeConfig,
      [key]: value,
    });
  };

  const toggleProfileEnabled = (pid: StrategyProfileId) => {
    const cfg = strategyProfiles[pid];
    onUpdateProfileConfig(pid, {
      ...cfg,
      enabled: !cfg.enabled,
    });
  };

  return (
    <main className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden bg-[#090E17] p-3.5 sm:p-5 space-y-4">
      {/* Header & Server Daemon Controls */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
            <h1 className="text-base font-bold text-slate-100">
              Auto-Paper Trader, Backtest & Strategy Lab
            </h1>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 font-mono tabular-nums">
            <span className="text-emerald-300 font-semibold">
              {enabledProfilesCount}/{STRATEGY_PROFILE_IDS.length} Strategies Active
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {serverDaemonStatus.backgroundRunning
                ? 'Server Daemon Active'
                : isStreamConnected
                  ? 'Live Stream Active'
                  : 'Connecting...'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              RugCheck &amp; Dev Gate ({blockedRuggerCount} blocked)
            </span>
            {riskControls.feeRealismEnabled && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300">
                  SOL Fees ~{activeFeeFrictionPct.toFixed(1)}%/trade
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => toggleProfileEnabled(activeProfileId)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeConfig.enabled
                ? 'bg-emerald-400 text-slate-950 border-emerald-300 hover:bg-emerald-300'
                : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>
              {STRATEGY_PROFILE_META[activeProfileId].shortLabel}:{' '}
              {activeConfig.enabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            disabled={isRefreshingAutoPaper}
            onClick={onRefreshDesk}
            title="Fetch live DexScreener + Pump.fun curve prices, update open PnL/TP/SL, and sync fresh daemon state"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-sky-400 ${isRefreshingAutoPaper ? 'animate-spin' : ''}`}
            />
            <span>{isRefreshingAutoPaper ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            disabled={isRunningAutoScan}
            onClick={() => onRunAutoScanNow(selectedProfile)}
            title="Scan live feed(s), run RugCheck/GoPlus + Serial-Rugger dev checks, and open qualifying paper trades"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isRunningAutoScan ? (
              <RefreshCw className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>
              {isRunningAutoScan
                ? 'Scanning + Safety Check...'
                : selectedProfile === 'all'
                  ? 'Scan All Feeds Now'
                  : `Scan ${STRATEGY_PROFILE_META[selectedProfile].shortLabel} Now`}
            </span>
          </button>
        </div>
      </div>

      {/* Daily Drawdown Circuit Breaker Active Banner */}
      {dailyDrawdown.isPaused && (
        <div className="bg-rose-500/12 border border-rose-500/45 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-rose-200">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <div>
              <span className="font-semibold text-rose-300">
                Daily Drawdown Circuit Breaker Active ({dailyDrawdown.pausedRemainingMinutes}m left):
              </span>{' '}
              <span>
                {riskControls.circuitBreakerReason ||
                  `24h loss hit -${riskControls.dailyDrawdownLimitPct}% limit. All auto-entries are paused.`}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onResetCircuitBreaker}
            className="px-3 py-1.5 rounded-md text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset &amp; Resume
          </button>
        </div>
      )}

      {/* Strategy Profile Switcher (All 12 Solana Play Styles) */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-2 flex items-center gap-1.5 overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setSelectedProfile('all')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            selectedProfile === 'all'
              ? 'bg-slate-800 text-slate-100 border border-slate-700'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
          }`}
        >
          All {STRATEGY_PROFILE_IDS.length} ({trades.length})
        </button>

        {STRATEGY_PROFILE_IDS.map((pid) => {
          const cfg = strategyProfiles[pid];
          const meta = STRATEGY_PROFILE_META[pid];
          const alloc = allocations[pid];
          const openCount = trades.filter(
            (t) => t.status === 'open' && (t.profileId ?? 'emerging') === pid
          ).length;
          const isSelected = selectedProfile === pid;
          return (
            <button
              key={pid}
              type="button"
              onClick={() => setSelectedProfile(pid)}
              title={`${meta.label} — ${meta.description}${alloc ? ` (${alloc.status}: ${alloc.reason})` : ''}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                isSelected
                  ? 'bg-slate-800 text-slate-100 border-emerald-500/45'
                  : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/50 border-transparent'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  alloc?.status === 'Paused (Low WR)'
                    ? 'bg-rose-400'
                    : cfg.enabled
                      ? 'bg-emerald-400'
                      : 'bg-slate-600'
                }`}
              />
              <span>{meta.shortLabel}</span>
              <span className="font-mono text-[10.5px] text-slate-400">
                v{cfg.version}
                {openCount > 0 ? ` · ${openCount}` : ''}
                {alloc?.status === 'Boosted' ? ' +1' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {/* Workspace Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0F172A] border border-slate-800 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setSubTab('desk')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'desk'
                ? 'bg-emerald-400 text-slate-950'
                : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Auto-Paper Desk ({profileTrades.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('backtest')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'backtest'
                ? 'bg-sky-400 text-slate-950'
                : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Walk-Forward Backtest</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('improve')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'improve'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              Self-Improve ({STRATEGY_PROFILE_META[activeProfileId].shortLabel} v
              {activeConfig.version})
            </span>
          </button>
        </div>

        {subTab === 'desk' && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowRiskControls((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showRiskControls
                  ? 'bg-slate-800 border-amber-500/45 text-amber-300'
                  : 'bg-[#0F172A] border-slate-800 text-slate-300 hover:text-slate-100 hover:bg-slate-800/70'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              <span>Risk, Fees &amp; Allocator</span>
            </button>

            <button
              type="button"
              onClick={() => setShowActivityLog((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showActivityLog
                  ? 'bg-slate-800 border-sky-500/45 text-sky-300'
                  : 'bg-[#0F172A] border-slate-800 text-slate-300 hover:text-slate-100 hover:bg-slate-800/70'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Bot &amp; Safety Log ({profileLogs.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setShowRulesConfig((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showRulesConfig
                  ? 'bg-slate-800 border-emerald-500/45 text-emerald-300'
                  : 'bg-[#0F172A] border-slate-800 text-slate-300 hover:text-slate-100 hover:bg-slate-800/70'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>
                {showRulesConfig
                  ? 'Hide Rules'
                  : `${STRATEGY_PROFILE_META[activeProfileId].shortLabel} Rules`}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Collapsible Risk Guards, SOL Fee Realism & Auto-Rotation Allocator */}
      {subTab === 'desk' && showRiskControls && (
        <div className="bg-[#0F172A] border border-amber-500/30 rounded-lg p-4 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* 1. Daily Drawdown Circuit Breaker */}
            <div className="bg-[#090E17] border border-slate-800 rounded-md p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-rose-300">Daily Drawdown Circuit Breaker</span>
                <input
                  type="checkbox"
                  checked={riskControls.dailyDrawdownBreakerEnabled}
                  onChange={(e) =>
                    onUpdateRiskControls({
                      ...riskControls,
                      dailyDrawdownBreakerEnabled: e.target.checked,
                    })
                  }
                  className="accent-emerald-400 cursor-pointer"
                />
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                24h PnL:{' '}
                <span
                  className={
                    dailyDrawdown.dailyPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {formatUsdExact(dailyDrawdown.dailyPnlUsd, true)}
                </span>{' '}
                / Limit -{formatUsdExact(dailyDrawdown.limitUsd)}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Daily Limit (%)</span>
                  <input
                    type="number"
                    min={3}
                    max={60}
                    step={1}
                    value={riskControls.dailyDrawdownLimitPct}
                    onChange={(e) =>
                      onUpdateRiskControls({
                        ...riskControls,
                        dailyDrawdownLimitPct: Math.max(3, Math.min(60, Number(e.target.value) || 15)),
                      })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Pause Hours</span>
                  <input
                    type="number"
                    min={1}
                    max={72}
                    step={1}
                    value={riskControls.circuitBreakerPauseHours}
                    onChange={(e) =>
                      onUpdateRiskControls({
                        ...riskControls,
                        circuitBreakerPauseHours: Math.max(
                          1,
                          Math.min(72, Math.round(Number(e.target.value) || 12))
                        ),
                      })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </label>
              </div>
            </div>

            {/* 2. SOL Priority Fee & Slippage Realism */}
            <div className="bg-[#090E17] border border-slate-800 rounded-md p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sky-300">SOL Fee &amp; Slippage Realism</span>
                <input
                  type="checkbox"
                  checked={riskControls.feeRealismEnabled}
                  onChange={(e) =>
                    onUpdateRiskControls({
                      ...riskControls,
                      feeRealismEnabled: e.target.checked,
                    })
                  }
                  className="accent-emerald-400 cursor-pointer"
                />
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                Net Friction:{' '}
                <span className="text-sky-300 font-semibold">
                  {activeFeeFrictionPct.toFixed(2)}%
                </span>{' '}
                (~
                {formatUsdExact(
                  (Math.max(1, activeConfig.bankrollUsd * (activeConfig.positionSizePct / 100)) *
                    activeFeeFrictionPct) /
                    100
                )}{' '}
                per {formatUsdExact(activeConfig.bankrollUsd * (activeConfig.positionSizePct / 100))} trade)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Slippage RT (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={8}
                    step={0.1}
                    value={riskControls.roundTripSlippagePct}
                    onChange={(e) =>
                      onUpdateRiskControls({
                        ...riskControls,
                        roundTripSlippagePct: Math.max(0, Math.min(8, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Priority Tip ($)</span>
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.01}
                    value={riskControls.priorityTipUsd}
                    onChange={(e) =>
                      onUpdateRiskControls({
                        ...riskControls,
                        priorityTipUsd: Math.max(0, Math.min(2, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </label>
              </div>
            </div>

            {/* 3. Strategy Capital Allocator (Auto-Rotation) */}
            <div className="bg-[#090E17] border border-slate-800 rounded-md p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">Auto-Rotation Allocator</span>
                <input
                  type="checkbox"
                  checked={riskControls.autoRotationEnabled}
                  onChange={(e) =>
                    onUpdateRiskControls({
                      ...riskControls,
                      autoRotationEnabled: e.target.checked,
                    })
                  }
                  className="accent-emerald-400 cursor-pointer"
                />
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                Boosts top OOS/PF strategies (+1 slot); auto-pauses &lt;
                {riskControls.minWinRateForActivePct}% WR.
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Min WR Floor (%)</span>
                  <input
                    type="number"
                    min={10}
                    max={70}
                    step={5}
                    value={riskControls.minWinRateForActivePct}
                    onChange={(e) =>
                      onUpdateRiskControls({
                        ...riskControls,
                        minWinRateForActivePct: Math.max(
                          10,
                          Math.min(70, Math.round(Number(e.target.value) || 30))
                        ),
                      })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Min Closed Trades</span>
                  <input
                    type="number"
                    min={3}
                    max={25}
                    step={1}
                    value={riskControls.minTradesForRotation}
                    onChange={(e) =>
                      onUpdateRiskControls({
                        ...riskControls,
                        minTradesForRotation: Math.max(
                          3,
                          Math.min(25, Math.round(Number(e.target.value) || 5))
                        ),
                      })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* 11-Strategy Allocation & Quick-Toggle Matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {STRATEGY_PROFILE_IDS.map((pid) => {
              const cfg = strategyProfiles[pid];
              const meta = STRATEGY_PROFILE_META[pid];
              const alloc = allocations[pid];
              return (
                <div
                  key={pid}
                  className="bg-[#090E17] border border-slate-800 rounded-md px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-100 truncate">
                        {meta.shortLabel}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold ${
                          alloc.status === 'Boosted'
                            ? 'text-emerald-400'
                            : alloc.status === 'Paused (Low WR)'
                              ? 'text-rose-400'
                              : alloc.status === 'Warming Up'
                                ? 'text-slate-400'
                                : 'text-sky-300'
                        }`}
                      >
                        {alloc.status}
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-500 truncate">
                      Slots {alloc.effectiveMaxSlots} · {alloc.closedTrades}T · WR {alloc.winRatePct}%
                      {alloc.oosProfitFactor != null
                        ? ` · OOS PF ${alloc.oosProfitFactor.toFixed(2)}`
                        : alloc.profitFactor > 0
                          ? ` · PF ${alloc.profitFactor.toFixed(2)}`
                          : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleProfileEnabled(pid)}
                    className={`px-2 py-1 rounded text-[11px] font-mono font-semibold border whitespace-nowrap shrink-0 cursor-pointer ${
                      cfg.enabled
                        ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cfg.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 1: AUTO-PAPER DESK */}
      {subTab === 'desk' && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
              <div className="text-xs text-slate-400">
                Blended Paper Equity ({formatUsdExact(stats.tradeSizeUsd)}/trade)
              </div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold text-slate-100">
                {formatUsdExact(stats.virtualEquityUsd)}
              </div>
              <div
                className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                  stats.totalPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatUsdExact(stats.totalPnlUsd, true)} ({formatPercent(stats.equityReturnPct)}) ·{' '}
                <span className="text-slate-400">{formatUsdExact(stats.availableCashUsd)} free</span>
              </div>
            </div>

            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
              <div className="text-xs text-slate-400">Open &amp; Free-Roll Positions</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold text-slate-100">
                {stats.openCount}{' '}
                <span className="text-xs font-normal text-slate-400">
                  / {activeConfig.maxOpenPositions} slots
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {stats.tp1Hits} TP1 free-rolls · {stats.autoCount} auto-executed
              </div>
            </div>

            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
              <div className="text-xs text-slate-400">Win Rate &amp; Post-Exit Audit</div>
              <div
                className={`mt-1 font-mono tabular-nums text-lg font-bold ${
                  stats.winRatePct >= 50 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {stats.total > 0 ? `${stats.winRatePct}%` : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {stats.winners}W/{stats.losers}L · {stats.soldTooEarlyCount} early /{' '}
                {stats.goodSavedCount} saved
              </div>
            </div>

            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
              <div className="text-xs text-slate-400">Best Peak &amp; Exit Rules</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold text-emerald-400 flex items-center gap-1">
                <TrendingUp className="w-4 h-4" />
                <span>{stats.total > 0 ? `${stats.bestPeakMult.toFixed(2)}x` : '—'}</span>
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {activeConfig.partialTpEnabled
                  ? `TP1 +${activeConfig.partialTpTriggerPct}% (${activeConfig.partialTpSellPct}%) · Moon -${activeConfig.moonbagTrailDropPct}%`
                  : `TP +${activeConfig.takeProfitPct}% · SL -${activeConfig.stopLossPct}%`}
              </div>
            </div>
          </div>

          {/* Collapsible Server Daemon Activity & Rugger Block Log */}
          {showActivityLog && (
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    Server Daemon Execution &amp; RugCheck/Dev Block Log ({profileLogs.length})
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {serverDaemonStatus.lastMonitorAt
                    ? `Last price check ${new Date(serverDaemonStatus.lastMonitorAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}`
                    : 'Monitoring idle until trades open'}
                </span>
              </div>
              {profileLogs.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-400">
                  No daemon activity logged yet. Click <strong className="text-emerald-300">Scan All Feeds Now</strong> or enable a profile to start server-side scanning &amp; RugCheck gating.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 text-xs">
                  {profileLogs.slice(0, 30).map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[10.5px] font-mono font-semibold uppercase shrink-0 ${
                            entry.type === 'blocked'
                              ? 'text-rose-400'
                              : entry.type === 'partial-tp'
                                ? 'text-sky-400'
                                : entry.type === 'entry'
                                  ? 'text-emerald-400'
                                  : entry.type === 'post-exit'
                                    ? 'text-amber-300'
                                    : entry.type === 'improve'
                                      ? 'text-amber-400'
                                      : 'text-slate-300'
                          }`}
                        >
                          [{entry.type}]
                        </span>
                        <span className="font-mono font-semibold text-slate-100 shrink-0">
                          {entry.symbol}
                        </span>
                        <span className="text-slate-300 truncate">{entry.message}</span>
                      </div>
                      <span className="text-[10.5px] font-mono text-slate-500 shrink-0">
                        {STRATEGY_PROFILE_META[entry.profileId].shortLabel} ·{' '}
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Expandable Profile-Specific Strategy Rules (with Partial TP1 & Moonbag Free-Roll) */}
          {showRulesConfig && (
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    {STRATEGY_PROFILE_META[activeProfileId].label} Rules (v{activeConfig.version})
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {STRATEGY_PROFILE_META[activeProfileId].description} Runs continuously on the server with RugCheck/GoPlus + Serial-Rugger dev gating.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConfig.requireSafetyPass}
                      onChange={(e) => updateCfgField('requireSafetyPass', e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>RugCheck &amp; Serial-Rugger Gate</span>
                  </label>
                  <label
                    className="inline-flex items-center gap-2 cursor-pointer"
                    title="Block entries if RugCheck/GoPlus returns Unavailable (recommended for post-migration strategies; leave off for brand-new $3K genesis launches)"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(activeConfig.requireRugCheckPass)}
                      onChange={(e) => updateCfgField('requireRugCheckPass', e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>Strict RugCheck (Block Unavailable)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConfig.partialTpEnabled}
                      onChange={(e) => updateCfgField('partialTpEnabled', e.target.checked)}
                      className="accent-sky-400"
                    />
                    <span>Partial TP1 + Free-Roll Moonbag</span>
                  </label>
                  {activeConfig.partialTpEnabled && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeConfig.moveSlToBreakevenAfterTp1}
                        onChange={(e) =>
                          updateCfgField('moveSlToBreakevenAfterTp1', e.target.checked)
                        }
                        className="accent-emerald-400"
                      />
                      <span>Move SL to Breakeven after TP1</span>
                    </label>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400 block">Bankroll ($)</span>
                  <input
                    type="number"
                    min={10}
                    step={10}
                    value={activeConfig.bankrollUsd}
                    onChange={(e) =>
                      updateCfgField('bankrollUsd', Math.max(10, Number(e.target.value) || 100))
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">
                    Size / Trade (%) · {formatUsdExact(activeConfig.bankrollUsd * (activeConfig.positionSizePct / 100))}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    value={activeConfig.positionSizePct}
                    onChange={(e) =>
                      updateCfgField(
                        'positionSizePct',
                        Math.max(1, Math.min(100, Number(e.target.value) || 5))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Max Open Slots</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={activeConfig.maxOpenPositions}
                    onChange={(e) =>
                      updateCfgField(
                        'maxOpenPositions',
                        Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 4)))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Final TP2 (+%)</span>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    step={10}
                    value={activeConfig.takeProfitPct}
                    onChange={(e) =>
                      updateCfgField(
                        'takeProfitPct',
                        Math.max(10, Math.min(1000, Number(e.target.value) || 140))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-emerald-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Stop Loss (-%)</span>
                  <input
                    type="number"
                    min={5}
                    max={70}
                    step={1}
                    value={activeConfig.stopLossPct}
                    onChange={(e) =>
                      updateCfgField(
                        'stopLossPct',
                        Math.max(5, Math.min(70, Number(e.target.value) || 22))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-rose-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Pre-TP1 Trail (-%)</span>
                  <input
                    type="number"
                    min={3}
                    max={45}
                    step={1}
                    value={activeConfig.trailingDropPct}
                    onChange={(e) =>
                      updateCfgField(
                        'trailingDropPct',
                        Math.max(3, Math.min(45, Number(e.target.value) || 12))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-amber-300"
                  />
                </label>

                {/* Partial TP1 & Moonbag Row */}
                <label className="space-y-1">
                  <span className="text-sky-300 block">Partial TP1 (+%)</span>
                  <input
                    type="number"
                    min={15}
                    max={400}
                    step={5}
                    disabled={!activeConfig.partialTpEnabled}
                    value={activeConfig.partialTpTriggerPct}
                    onChange={(e) =>
                      updateCfgField(
                        'partialTpTriggerPct',
                        Math.max(15, Math.min(400, Number(e.target.value) || 65))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-sky-300 disabled:opacity-40"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-sky-300 block">TP1 Scale-Out (%)</span>
                  <input
                    type="number"
                    min={15}
                    max={85}
                    step={5}
                    disabled={!activeConfig.partialTpEnabled}
                    value={activeConfig.partialTpSellPct}
                    onChange={(e) =>
                      updateCfgField(
                        'partialTpSellPct',
                        Math.max(15, Math.min(85, Number(e.target.value) || 50))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-sky-300 disabled:opacity-40"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-sky-300 block">Moonbag Trail (-%)</span>
                  <input
                    type="number"
                    min={5}
                    max={50}
                    step={1}
                    disabled={!activeConfig.partialTpEnabled}
                    value={activeConfig.moonbagTrailDropPct}
                    onChange={(e) =>
                      updateCfgField(
                        'moonbagTrailDropPct',
                        Math.max(5, Math.min(50, Number(e.target.value) || 22))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-sky-300 disabled:opacity-40"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Min Demand Score</span>
                  <input
                    type="number"
                    min={15}
                    max={95}
                    value={activeConfig.minDemandScore}
                    onChange={(e) =>
                      updateCfgField(
                        'minDemandScore',
                        Math.max(15, Math.min(95, Number(e.target.value) || 60))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Min Strategy Score</span>
                  <input
                    type="number"
                    min={20}
                    max={95}
                    value={activeConfig.minStrategyScore}
                    onChange={(e) =>
                      updateCfgField(
                        'minStrategyScore',
                        Math.max(20, Math.min(95, Number(e.target.value) || 60))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Min MCap ($)</span>
                  <input
                    type="number"
                    min={1000}
                    max={50000000}
                    step={1000}
                    value={activeConfig.minMarketCapUsd}
                    onChange={(e) =>
                      updateCfgField(
                        'minMarketCapUsd',
                        Math.max(1000, Math.min(50_000_000, Number(e.target.value) || 3000))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Max MCap ($)</span>
                  <input
                    type="number"
                    min={10000}
                    max={500000000}
                    step={5000}
                    value={activeConfig.maxMarketCapUsd}
                    onChange={(e) =>
                      updateCfgField(
                        'maxMarketCapUsd',
                        Math.max(10000, Math.min(500_000_000, Number(e.target.value) || 28000))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Min Liquidity ($)</span>
                  <input
                    type="number"
                    min={500}
                    max={5000000}
                    step={500}
                    value={activeConfig.minLiquidityUsd}
                    onChange={(e) =>
                      updateCfgField(
                        'minLiquidityUsd',
                        Math.max(500, Math.min(5_000_000, Number(e.target.value) || 2000))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Chain Scope</span>
                  <select
                    value={activeConfig.allowedChain}
                    onChange={(e) => updateCfgField('allowedChain', e.target.value as ChainFilter)}
                    className="w-full px-2.5 py-1.5 rounded bg-[#090E17] border border-slate-700 font-mono text-slate-100"
                  >
                    <option value="all">All Chains</option>
                    <option value="solana">Solana</option>
                    <option value="base">Base</option>
                    <option value="ethereum">Ethereum</option>
                    <option value="bsc">BSC</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Filter Row & Positions Table */}
          <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                {(
                  [
                    ['all', `All (${profileTrades.length})`],
                    ['open', `Open (${stats.openCount})`],
                    ['closed', `Closed (${profileTrades.length - stats.openCount})`],
                    ['winners', `Winners (${stats.winners})`],
                    ['losers', `Losers (${stats.losers})`],
                    ['auto', `Auto (${stats.autoCount})`],
                  ] as Array<[TradeFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTradeFilter(key)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      tradeFilter === key
                        ? 'bg-slate-800 text-emerald-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400">
                Closed trades are tracked for 12h post-exit to catch early exits &amp; good stop-loss saves
              </span>
            </div>

            {filteredTrades.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-medium text-slate-200">
                  {profileTrades.length === 0
                    ? `No paper trades yet for ${
                        selectedProfile === 'all'
                          ? 'any profile'
                          : STRATEGY_PROFILE_META[selectedProfile].label
                      }`
                    : 'No trades match this filter'}
                </p>
                <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
                  Enable any profile (<strong className="text-emerald-300">Emerging</strong>,{' '}
                  <strong className="text-sky-300">Runners</strong>,{' '}
                  <strong className="text-rose-300">Mayhem</strong>, or{' '}
                  <strong className="text-amber-300">Rug-Bounce</strong>) or run a manual scan. The server daemon verifies RugCheck/GoPlus &amp; Dev history before opening positions and keeps running even when you close the app.
                </p>
                {profileTrades.length === 0 && (
                  <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      disabled={isRunningAutoScan}
                      onClick={() => onRunAutoScanNow(selectedProfile)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-slate-950 disabled:opacity-50 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Run Verified Multi-Feed Scan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubTab('backtest')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                    >
                      <FlaskConical className="w-3.5 h-3.5 text-sky-400" />
                      <span>Run Walk-Forward Backtest</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#090E17] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Token &amp; Profile</th>
                      <th className="px-3 py-2.5">Safety / Moonbag</th>
                      <th className="px-3 py-2.5 text-right">Entry / Size</th>
                      <th className="px-3 py-2.5 text-right">Live / Exit</th>
                      <th className="px-3 py-2.5 text-right">Blended PnL / Post-Exit</th>
                      <th className="px-3 py-2.5">Outcome (Mark to Train)</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredTrades.map((trade) => {
                      const pid: StrategyProfileId = trade.profileId ?? 'emerging';
                      const pCfg = strategyProfiles[pid] ?? activeConfig;
                      const pnlPct = calcBlendedTradePnlPct(trade);
                      const peakMult = calcPeakMult(trade);
                      const currentPrice = getEffectiveExitPrice(trade);
                      const defaultSize = pCfg.bankrollUsd * (pCfg.positionSizePct / 100);
                      const sizeUsd = trade.positionSizeUsd ?? defaultSize;
                      const pnlUsd = calcBlendedTradePnlUsd(trade, defaultSize);
                      const effectiveOutcome = getEffectiveOutcome(trade);
                      const isUserWinner = trade.userOutcome === 'winner';
                      const isUserLoser = trade.userOutcome === 'loser';

                      return (
                        <tr key={trade.id} className="hover:bg-slate-900/50">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-100">{trade.symbol}</span>
                              <span className="text-[10.5px] font-mono text-slate-400">
                                {formatChainShort(trade.chain)}
                              </span>
                              <span className="text-[10px] font-mono text-sky-300">
                                · {STRATEGY_PROFILE_META[pid].shortLabel}
                              </span>
                              <span
                                className={`text-[10px] font-mono font-semibold ${
                                  trade.executionMode === 'auto'
                                    ? 'text-emerald-400'
                                    : 'text-slate-400'
                                }`}
                              >
                                {trade.executionMode === 'auto'
                                  ? `AUTO v${trade.strategyVersion ?? 1}`
                                  : 'MANUAL'}
                              </span>
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                              {new Date(trade.openedAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                              {trade.exitReason
                                ? ` · ${trade.exitReason}`
                                : trade.status === 'open'
                                  ? ' · Open'
                                  : ''}
                            </div>
                          </td>

                          <td className="px-3 py-3">
                            <div className="text-[11px] font-mono text-slate-200">
                              {trade.strategyScore != null
                                ? `Score ${trade.strategyScore}/100`
                                : trade.verdict}
                              {trade.tp1Hit && (
                                <span className="ml-1.5 text-sky-300 font-semibold">
                                  · TP1 Hit ({trade.status === 'open' ? `${trade.remainingPositionPct ?? 50}% Moonbag` : 'Scaled'})
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-slate-400">
                              {trade.securityCheckSummary
                                ? trade.securityCheckSummary
                                : trade.status === 'open' && trade.takeProfitPct
                                  ? `TP1 +${trade.partialTpTriggerPct ?? pCfg.partialTpTriggerPct}% / TP2 +${trade.takeProfitPct}% / SL -${trade.stopLossPct ?? pCfg.stopLossPct}%`
                                  : trade.lifecycleStage}
                            </div>
                          </td>

                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            <div className="text-slate-200">{formatPriceUsd(trade.entryPriceUsd)}</div>
                            <div className="text-[10.5px] text-slate-500">
                              {formatUsdExact(sizeUsd)} · MC {formatUsdCompact(trade.entryMarketCapUsd)}
                            </div>
                          </td>

                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            <div className="text-slate-100">{formatPriceUsd(currentPrice)}</div>
                            <div className="text-[10.5px] text-slate-500">
                              MC {formatUsdCompact(trade.liveMarketCapUsd)}
                            </div>
                          </td>

                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            <div
                              className={`font-semibold ${
                                pnlPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatPercent(pnlPct)} ({formatUsdExact(pnlUsd, true)})
                            </div>
                            <div className="text-[10.5px] flex items-center justify-end gap-1.5">
                              <span className="text-emerald-300/90">
                                Peak {peakMult.toFixed(2)}x
                              </span>
                              {trade.status !== 'open' && trade.postExitVerdict && (
                                <span
                                  className={
                                    trade.postExitVerdict === 'Sold Too Early'
                                      ? 'text-amber-300 font-semibold'
                                      : trade.postExitVerdict === 'Good Exit / Saved'
                                        ? 'text-emerald-400'
                                        : 'text-slate-500'
                                  }
                                >
                                  · {trade.postExitVerdict}
                                  {typeof trade.postExitDeltaPct === 'number'
                                    ? ` (${trade.postExitDeltaPct >= 0 ? '+' : ''}${trade.postExitDeltaPct.toFixed(0)}%)`
                                    : ''}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onMarkTradeOutcome(
                                    trade.id,
                                    isUserWinner ? 'unmarked' : 'winner'
                                  )
                                }
                                title="Mark as Winner (2.5x learning weight)"
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                                  isUserWinner
                                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                    : effectiveOutcome === 'winner'
                                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                                }`}
                              >
                                <Trophy className="w-3 h-3" />
                                <span>
                                  {isUserWinner
                                    ? 'Winner'
                                    : effectiveOutcome === 'winner'
                                      ? 'Auto Win'
                                      : 'Win'}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  onMarkTradeOutcome(
                                    trade.id,
                                    isUserLoser ? 'unmarked' : 'loser'
                                  )
                                }
                                title="Mark as Loser (teaches bot to avoid similar setups)"
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                                  isUserLoser
                                    ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                                    : effectiveOutcome === 'loser'
                                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 hover:bg-rose-500/20'
                                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                                }`}
                              >
                                <ThumbsDown className="w-3 h-3" />
                                <span>
                                  {isUserLoser
                                    ? 'Loser'
                                    : effectiveOutcome === 'loser'
                                      ? 'Auto Loss'
                                      : 'Loss'}
                                </span>
                              </button>
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {trade.status === 'open' && (
                                <button
                                  type="button"
                                  onClick={() => onCloseTrade(trade.id)}
                                  title="Close paper trade at current live price"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                  <span>Close</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onAuditToken(trade.address, trade.chain)}
                                title="Inspect token in Terminal"
                                className="p-1.5 text-slate-400 hover:text-emerald-300 bg-slate-900 border border-slate-800 rounded cursor-pointer"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteTrade(trade.id)}
                                aria-label={`Delete ${trade.symbol} paper trade`}
                                className="p-1.5 text-slate-500 hover:text-rose-400 bg-slate-900 border border-slate-800 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: REAL HISTORICAL OHLCV WALK-FORWARD BACKTESTER */}
      {subTab === 'backtest' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs space-y-1">
                <span className="text-slate-400 block">Historical Pool Universe</span>
                <select
                  value={btUniverse}
                  onChange={(e) => setBtUniverse(e.target.value as BacktestUniverse)}
                  className="px-3 py-1.5 rounded-md bg-[#090E17] border border-slate-700 text-slate-100 text-xs font-medium"
                >
                  <option value="scanner">Live Scanner Pairs ({scannedPairs.length})</option>
                  <option value="history">Audited History &amp; Watchlist ({scanHistory.length})</option>
                  <option value="winners">Marked Winners &amp; Winning Trades</option>
                  <option value="trending">Live Trending Pools (Auto-Discover)</option>
                </select>
              </label>

              <div className="text-xs space-y-1">
                <span className="text-slate-400 block">Candle Timeframe</span>
                <div className="inline-flex rounded-md bg-[#090E17] border border-slate-700 p-0.5">
                  {(['5m', '15m', '1h'] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setBtTimeframe(tf)}
                      className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer transition-colors ${
                        btTimeframe === tf
                          ? 'bg-sky-400 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-slate-100'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-xs font-mono text-slate-400 pb-1">
                Profile:{' '}
                <span className="text-emerald-300 font-semibold">
                  {STRATEGY_PROFILE_META[activeProfileId].shortLabel} v{activeConfig.version}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isRunningBacktest}
                onClick={() => void handleRunBacktest(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRunningBacktest ? 'animate-spin' : ''}`} />
                <span>{isRunningBacktest ? 'Running Candles...' : 'Run Backtest'}</span>
              </button>

              <button
                type="button"
                disabled={isRunningBacktest}
                onClick={() => void handleRunBacktest(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isRunningBacktest
                    ? 'Running 70/30 OOS Sweep...'
                    : 'Walk-Forward Optimize (70/30 OOS)'}
                </span>
              </button>
            </div>
          </div>

          {backtestError && (
            <div className="bg-rose-500/10 border border-rose-500/35 rounded-lg px-4 py-3 text-xs text-rose-300">
              {backtestError}
            </div>
          )}

          {!lastBacktest ? (
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-8 text-center space-y-2.5">
              <FlaskConical className="w-7 h-7 text-sky-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-100">
                Real Historical OHLCV Walk-Forward Backtester (Partial TP1 + Anti-Overfit Guard)
              </p>
              <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
                Replays up to 160 real GeckoTerminal candles per pool with 0.6% DEX slippage, Partial TP1 scale-outs, breakeven stops, and moonbag trailing. Walk-Forward optimization trains strictly on the first 70% of candles and validates on the unseen last 30% to catch overfitting.
              </p>
            </div>
          ) : (
            <>
              {/* Backtest KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
                  <div className="text-xs text-slate-400">Net Return</div>
                  <div
                    className={`mt-1 font-mono tabular-nums text-lg font-bold ${
                      lastBacktest.summary.totalReturnPct >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatPercent(lastBacktest.summary.totalReturnPct)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {formatUsdExact(lastBacktest.summary.endingEquityUsd)} equity
                    {typeof lastBacktest.summary.totalFeesUsd === 'number' &&
                    lastBacktest.summary.totalFeesUsd > 0
                      ? ` · Fees -${formatUsdExact(lastBacktest.summary.totalFeesUsd)}`
                      : ''}
                  </div>
                </div>

                <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
                  <div className="text-xs text-slate-400">Win Rate &amp; TP1 Hits</div>
                  <div className="mt-1 font-mono tabular-nums text-lg font-bold text-slate-100">
                    {lastBacktest.summary.winRatePct}%
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {lastBacktest.summary.winners}W / {lastBacktest.summary.losers}L ·{' '}
                    {lastBacktest.summary.tp1HitCount ?? 0} TP1
                  </div>
                </div>

                <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
                  <div className="text-xs text-slate-400">Profit Factor</div>
                  <div
                    className={`mt-1 font-mono tabular-nums text-lg font-bold ${
                      lastBacktest.summary.profitFactor >= 1.3
                        ? 'text-emerald-400'
                        : lastBacktest.summary.profitFactor >= 1
                          ? 'text-amber-300'
                          : 'text-rose-400'
                    }`}
                  >
                    {lastBacktest.summary.profitFactor.toFixed(2)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    Expectancy {formatPercent(lastBacktest.summary.expectancyPct)}
                  </div>
                </div>

                <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
                  <div className="text-xs text-slate-400">Max Drawdown</div>
                  <div className="mt-1 font-mono tabular-nums text-lg font-bold text-rose-300">
                    -{lastBacktest.summary.maxDrawdownPct.toFixed(1)}%
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    Avg Peak {lastBacktest.summary.avgPeakMult.toFixed(2)}x
                  </div>
                </div>

                <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 col-span-2 sm:col-span-1">
                  <div className="text-xs text-slate-400">Real Market Data</div>
                  <div className="mt-1 font-mono tabular-nums text-lg font-bold text-sky-300">
                    {lastBacktest.candlesAnalyzed.toLocaleString('en-US')}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {lastBacktest.poolsTested} pools · {lastBacktest.timeframe} candles
                  </div>
                </div>
              </div>

              {/* Equity Curve + Walk-Forward Optimizer Card */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className={lastBacktest.optimization ? 'lg:col-span-2' : 'lg:col-span-3'}>
                  <EquityCurveChart
                    points={lastBacktest.equityCurve}
                    startingEquity={lastBacktest.summary.startingEquityUsd}
                  />
                </div>

                {lastBacktest.optimization && (
                  <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between space-y-3">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Walk-Forward Sweep ({lastBacktest.optimization.testedVariants})</span>
                        </h3>
                        {lastBacktest.optimization.walkForward && (
                          <span
                            className={`text-[10.5px] font-mono font-semibold ${
                              lastBacktest.optimization.walkForward.overfitRisk ===
                              'Low (Verified OOS)'
                                ? 'text-emerald-400'
                                : lastBacktest.optimization.walkForward.overfitRisk === 'Moderate'
                                  ? 'text-amber-300'
                                  : 'text-rose-400'
                            }`}
                          >
                            {lastBacktest.optimization.walkForward.overfitRisk}
                          </span>
                        )}
                      </div>

                      {/* Full-Sample vs Unseen 30% Out-of-Sample Comparison */}
                      <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums bg-[#090E17] border border-slate-800 rounded-md p-2.5">
                        <div>
                          <div className="text-[10px] text-slate-500">Full WR</div>
                          <div className="text-slate-200">
                            {lastBacktest.optimization.beforeWinRatePct}% →{' '}
                            <span className="text-emerald-400 font-semibold">
                              {lastBacktest.optimization.afterWinRatePct}%
                            </span>
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Full Ret</div>
                          <div className="text-slate-200">
                            {lastBacktest.optimization.beforeReturnPct.toFixed(0)}% →{' '}
                            <span className="text-emerald-400 font-semibold">
                              {lastBacktest.optimization.afterReturnPct.toFixed(0)}%
                            </span>
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Full PF</div>
                          <div className="text-slate-200">
                            {lastBacktest.optimization.beforeProfitFactor.toFixed(2)} →{' '}
                            <span className="text-emerald-400 font-semibold">
                              {lastBacktest.optimization.afterProfitFactor.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {lastBacktest.optimization.walkForward && (
                        <div className="bg-[#090E17] border border-slate-800 rounded-md p-2.5 space-y-1.5 text-[11px] font-mono tabular-nums">
                          <div className="flex items-center justify-between text-slate-400">
                            <span>
                              Unseen {lastBacktest.optimization.walkForward.testCandleRatioPct}% Test
                              ({lastBacktest.optimization.walkForward.oosTradesCount} OOS trades)
                            </span>
                            <span
                              className={
                                lastBacktest.optimization.walkForward.passedWalkForward
                                  ? 'text-emerald-400 font-semibold'
                                  : 'text-rose-400 font-semibold'
                              }
                            >
                              {lastBacktest.optimization.walkForward.passedWalkForward
                                ? 'PASS'
                                : 'CAUTION'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-300">
                            <span>OOS Return</span>
                            <span>
                              {lastBacktest.optimization.walkForward.oosBeforeReturnPct.toFixed(1)}%
                              →{' '}
                              <span
                                className={
                                  lastBacktest.optimization.walkForward.oosAfterReturnPct >=
                                  lastBacktest.optimization.walkForward.oosBeforeReturnPct
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-rose-400 font-semibold'
                                }
                              >
                                {lastBacktest.optimization.walkForward.oosAfterReturnPct.toFixed(1)}%
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-300">
                            <span>OOS Profit Factor</span>
                            <span>
                              {lastBacktest.optimization.walkForward.oosBeforeProfitFactor.toFixed(2)}{' '}
                              →{' '}
                              <span
                                className={
                                  lastBacktest.optimization.walkForward.oosAfterProfitFactor >=
                                  lastBacktest.optimization.walkForward.oosBeforeProfitFactor
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-rose-400 font-semibold'
                                }
                              >
                                {lastBacktest.optimization.walkForward.oosAfterProfitFactor.toFixed(2)}
                              </span>
                            </span>
                          </div>
                        </div>
                      )}

                      {lastBacktest.optimization.paramDiffs.length > 0 ? (
                        <div className="space-y-1 text-xs font-mono">
                          {lastBacktest.optimization.paramDiffs.map((d) => (
                            <div
                              key={d.param}
                              className="flex items-center justify-between text-[11px]"
                            >
                              <span className="text-slate-400">{d.param}</span>
                              <span>
                                <span className="text-slate-500">{d.before}</span>{' '}
                                <span className="text-emerald-400 font-semibold">→ {d.after}</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">
                          Current parameters already scored best on the 70% training split.
                        </p>
                      )}
                    </div>

                    {lastBacktest.optimization.improved && (
                      <button
                        type="button"
                        onClick={() =>
                          onApplyBacktestOptimization(lastBacktest, activeProfileId)
                        }
                        className="w-full py-2 px-3 rounded-md text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-colors cursor-pointer"
                      >
                        Apply to {STRATEGY_PROFILE_META[activeProfileId].shortLabel} (v
                        {activeConfig.version + 1})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Backtested Simulated Trades Table */}
              <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-200">
                    Simulated Trades ({lastBacktest.trades.length}) · {lastBacktest.universeLabel}
                  </div>
                  <button
                    type="button"
                    onClick={() => onIngestBacktestOutcomes(lastBacktest)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Feed Results into Learning Pool</span>
                  </button>
                </div>

                {lastBacktest.trades.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No candle entries triggered on this universe with the current volume surge threshold ({activeConfig.minVolumeSurge.toFixed(1)}x). Try running{' '}
                    <strong className="text-sky-300">Walk-Forward Optimize</strong> or switching to 5m candles.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#090E17] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                        <tr>
                          <th className="px-4 py-2">Token / Entry Time</th>
                          <th className="px-3 py-2 text-right">Entry → Exit</th>
                          <th className="px-3 py-2 text-right">Blended Return</th>
                          <th className="px-3 py-2 text-right">Peak</th>
                          <th className="px-3 py-2">Exit Trigger</th>
                          <th className="px-4 py-2 text-right">Mark for Learning</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {lastBacktest.trades.slice(0, 35).map((bt) => {
                          const marked = labeledBacktestMap.get(bt.id);
                          return (
                            <tr key={bt.id} className="hover:bg-slate-900/50">
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onAuditToken(bt.address, bt.chain)}
                                    className="font-semibold text-slate-100 hover:text-emerald-300 cursor-pointer"
                                  >
                                    {bt.symbol}
                                  </button>
                                  <span className="text-[10.5px] font-mono text-slate-400">
                                    {formatChainShort(bt.chain)}
                                  </span>
                                  {bt.tp1Hit && (
                                    <span className="text-[10px] font-mono text-sky-300 font-semibold">
                                      · TP1
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10.5px] font-mono text-slate-500">
                                  {new Date(bt.entryTimestampMs).toLocaleString([], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}{' '}
                                  · {bt.holdCandles} bars
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                                {formatPriceUsd(bt.entryPriceUsd)} → {formatPriceUsd(bt.exitPriceUsd)}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${
                                  bt.pnlPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {formatPercent(bt.pnlPct)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-300">
                                {bt.peakMult.toFixed(2)}x
                              </td>
                              <td className="px-3 py-2.5 text-[11px] font-mono text-slate-300">
                                {bt.exitReason}
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onMarkBacktestTrade(bt, 'winner')}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer ${
                                      marked === 'winner'
                                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-emerald-300'
                                    }`}
                                  >
                                    <Trophy className="w-3 h-3" />
                                    <span>Winner</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onMarkBacktestTrade(bt, 'loser')}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer ${
                                      marked === 'loser'
                                        ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-rose-300'
                                    }`}
                                  >
                                    <ThumbsDown className="w-3 h-3" />
                                    <span>Loser</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: PROFILE-SCOPED SELF-IMPROVE & STRATEGY EVOLUTION STUDIO */}
      {subTab === 'improve' && (
        <div className="space-y-4">
          <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {STRATEGY_PROFILE_META[activeProfileId].label} — Self-Improvement (v
                {activeConfig.version})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Learns from your marked winners (2.5x weight), losers, and 12h post-exit regret/save telemetry ({trainingCounts.soldTooEarly} sold too early · {trainingCounts.goodSaves} good saves).
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#090E17] border border-slate-800 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeConfig.autoImproveEnabled}
                  onChange={(e) => updateCfgField('autoImproveEnabled', e.target.checked)}
                  className="accent-amber-400"
                />
                <span>Auto-Improve every {activeConfig.autoImproveEveryNTrades} trades</span>
              </label>

              <button
                type="button"
                onClick={() => onRunSelfImprove(activeProfileId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Improve {STRATEGY_PROFILE_META[activeProfileId].shortLabel} Now</span>
              </button>

              <button
                type="button"
                onClick={() => onResetStrategyBaseline(activeProfileId)}
                title="Reset this profile's thresholds and weights to v1 defaults"
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md text-xs text-slate-300 hover:text-slate-100 bg-slate-900 border border-slate-700 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset v1</span>
              </button>
            </div>
          </div>

          {/* Learned Weights + Winner vs Loser Factor Separation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Winner vs Loser Factor Edge</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-400">
                  {trainingCounts.winners}W ({trainingCounts.userWinners} user) ·{' '}
                  {trainingCounts.losers}L
                </span>
              </div>

              {trainingCounts.total < 2 ? (
                <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                  <p>
                    Mark at least 2 winners or run a Walk-Forward Backtest &amp; feed its results to see exact factor separation for {STRATEGY_PROFILE_META[activeProfileId].shortLabel}.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubTab('backtest')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-medium cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Open Backtester</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70 text-xs">
                  {factorComparison.map((row) => (
                    <div
                      key={row.key}
                      className="py-2 flex items-center justify-between gap-2 font-mono tabular-nums"
                    >
                      <span className="text-slate-300 font-sans font-medium">{row.label}</span>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="text-emerald-400">
                          W:{' '}
                          {row.unit === 'USD'
                            ? formatUsdCompact(row.winnerAvg)
                            : `${row.winnerAvg}${row.unit}`}
                        </span>
                        <span className="text-rose-400">
                          L:{' '}
                          {trainingCounts.losers > 0
                            ? row.unit === 'USD'
                              ? formatUsdCompact(row.loserAvg)
                              : `${row.loserAvg}${row.unit}`
                            : '—'}
                        </span>
                        {trainingCounts.losers > 0 && (
                          <span
                            className={`w-14 text-right font-semibold ${
                              row.deltaPct > 5
                                ? 'text-emerald-300'
                                : row.deltaPct < -5
                                  ? 'text-amber-300'
                                  : 'text-slate-500'
                            }`}
                          >
                            {row.deltaPct >= 0 ? '+' : ''}
                            {row.deltaPct.toFixed(0)}%
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">
                  Learned Scoring Weights ({STRATEGY_PROFILE_META[activeProfileId].shortLabel} v
                  {activeConfig.version})
                </h3>
                <span className="text-[11px] font-mono text-slate-400">
                  Entry Bar ≥ {activeConfig.minStrategyScore}/100
                </span>
              </div>

              <div className="space-y-2.5 text-xs">
                {(
                  [
                    ['Demand Score', activeConfig.weights.demand, 'bg-emerald-400'],
                    ['Buy-Size Entropy (Anti-Bot)', activeConfig.weights.entropy, 'bg-sky-400'],
                    ['1h Buy Flow Pressure', activeConfig.weights.buyFlow, 'bg-indigo-400'],
                    ['Liquidity Depth (LP/MC)', activeConfig.weights.liqDepth, 'bg-amber-400'],
                    ['Momentum & Dip Reclaim', activeConfig.weights.momentum, 'bg-rose-400'],
                  ] as const
                ).map(([label, pct, barClass]) => (
                  <div key={label} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300">{label}</span>
                      <span className="font-mono tabular-nums text-slate-200 font-semibold">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barClass}`}
                        style={{ width: `${Math.min(100, pct * 2)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-slate-800 grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block">Min Demand</span>
                  <span className="text-slate-200">{activeConfig.minDemandScore}/100</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Min Entropy</span>
                  <span className="text-slate-200">{activeConfig.minEntropy.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Partial TP1</span>
                  <span className="text-sky-300">
                    {activeConfig.partialTpEnabled
                      ? `+${activeConfig.partialTpTriggerPct}% (${activeConfig.partialTpSellPct}%)`
                      : 'Off'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Final TP2</span>
                  <span className="text-emerald-400">+{activeConfig.takeProfitPct}%</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Stop Loss</span>
                  <span className="text-rose-400">-{activeConfig.stopLossPct}%</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Moonbag Trail</span>
                  <span className="text-amber-300">-{activeConfig.moonbagTrailDropPct}%</span>
                </div>
              </div>
            </div>
          </div>

          {/* User-Marked Training Examples */}
          {trainingExamples.length > 0 && (
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">
                  Labeled Training Set ({trainingExamples.length} saved from Terminal &amp; Backtests)
                </h3>
                <span className="text-[11px] text-slate-400">
                  User-marked coins carry 2.4x learning weight
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {trainingExamples.slice(0, 24).map((ex) => (
                  <div
                    key={ex.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono ${
                      ex.outcome === 'winner'
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/35 text-rose-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onAuditToken(ex.address, ex.chain)}
                      className="font-semibold hover:underline cursor-pointer"
                    >
                      ${ex.symbol}
                    </button>
                    <span className="text-[10px] opacity-80">
                      {ex.source === 'user-terminal'
                        ? 'Terminal'
                        : ex.source === 'user-backtest'
                          ? 'User BT'
                          : 'Auto BT'}
                      {typeof ex.pnlPct === 'number' ? ` ${formatPercent(ex.pnlPct)}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveTrainingExample(ex.id)}
                      aria-label={`Remove ${ex.symbol} training sample`}
                      className="text-slate-400 hover:text-slate-100 ml-0.5 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Strategy Version Evolution Changelog */}
          <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                Strategy Evolution Log ({profileHistory.length} upgrades)
              </h3>
              <span className="text-[11px] text-slate-400">
                Per-profile version history — 1-click rollback
              </span>
            </div>

            {profileHistory.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No strategy upgrades yet for{' '}
                {selectedProfile === 'all'
                  ? 'any profile'
                  : STRATEGY_PROFILE_META[selectedProfile].shortLabel}
                . Mark winners/losers or run a Walk-Forward Backtest, then click{' '}
                <strong className="text-amber-300">
                  Improve {STRATEGY_PROFILE_META[activeProfileId].shortLabel} Now
                </strong>
                .
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {profileHistory.map((rec) => {
                  const recPid: StrategyProfileId = rec.profileId ?? 'emerging';
                  return (
                    <div key={rec.id} className="p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className="text-sky-300 font-semibold">
                            {STRATEGY_PROFILE_META[recPid].shortLabel}
                          </span>
                          <span className="font-bold text-amber-300">
                            v{rec.fromVersion} → v{rec.toVersion}
                          </span>
                          <span className="text-slate-400">
                            ·{' '}
                            {rec.source === 'backtest-optimize'
                              ? 'Walk-Forward Optimizer'
                              : rec.source === 'auto-improve'
                                ? 'Auto-Improve'
                                : 'Manual Calibration'}
                          </span>
                          <span className="text-slate-500">
                            ·{' '}
                            {new Date(rec.timestamp).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onRevertStrategyVersion(rec)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore v{rec.toVersion}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono">
                        {rec.changes.map((ch) => (
                          <span key={ch.param} className="text-slate-300">
                            {ch.param}: <span className="text-slate-500">{ch.before}</span>{' '}
                            <span className="text-emerald-400 font-semibold">→ {ch.after}</span>
                          </span>
                        ))}
                      </div>

                      {rec.insights.length > 0 && (
                        <ul className="space-y-0.5 text-xs text-slate-400">
                          {rec.insights.map((ins, i) => (
                            <li key={i}>• {ins}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
};
