import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ExternalLink,
  Flame,
  Layers,
  RefreshCw,
  Rocket,
  Skull,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  KolEntry,
  PumpFunCurveToken,
  SmartWalletEntry,
  SupportedChain,
} from '../types/alphascope.ts';
import type { ScannedPairItem } from './LeftSidebar.tsx';
import { computeNarrativeClusters } from '../lib/narratives.ts';
import {
  formatAge,
  formatPercent,
  formatUsdCompact,
  isSafeHttpUrl,
  truncateAddress,
} from '../lib/format.ts';
import { ExternalAppLink } from './ExternalAppLink.tsx';
import { ConvictionRunnersView } from './ConvictionRunnersView.tsx';

type CurveMode = 'graduating' | 'graduated' | 'runners' | 'mayhem' | 'degen';
type DegenSubFilter = 'all' | 'sawtooth' | 'big-ath' | 'floor50k';
type MayhemSubFilter = 'all' | 'active' | 'graduated' | 'auto' | 'manual';

interface PumpFunCurveViewProps {
  scannedPairs: ScannedPairItem[];
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  hasHeliusKey: boolean;
  buildRpcHeaders: () => Record<string, string>;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onInspectWallet: (address: string, chain: SupportedChain) => void;
  onOpenOnChainSettings: () => void;
}

function formatSecondsAgo(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return 'Live';
  if (sec < 60) return `${Math.max(1, Math.round(sec))}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

const MiniSawtoothChart: React.FC<{
  points: number[];
  lowMc?: number;
  highMc?: number;
  maxSwingX?: number;
  waves?: number;
}> = ({ points, lowMc, highMc, maxSwingX, waves }) => {
  if (points.length < 3) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, min * 0.01, 1e-12);
  const w = 240;
  const h = 38;
  const coords = points
    .map((val, idx) => {
      const x = (idx / Math.max(1, points.length - 1)) * w;
      const y = h - 4 - ((val - min) / span) * (h - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="bg-[#090E17] border border-amber-500/25 rounded-md px-2.5 py-2 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
        <span className="text-amber-300 font-semibold">
          {lowMc && highMc
            ? `Candle Range: ${formatUsdCompact(lowMc)} ↔ ${formatUsdCompact(highMc)}`
            : 'Live 1m/5m Sawtooth Trajectory'}
        </span>
        <span className="text-emerald-300">
          {maxSwingX && maxSwingX >= 1.2 ? `1-Candle ${maxSwingX.toFixed(1)}x` : ''}
          {waves && waves > 0 ? ` · ${waves} wave${waves > 1 ? 's' : ''}` : ''}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-9 overflow-visible"
        preserveAspectRatio="none"
        aria-label="Live sawtooth price wave sparkline"
      >
        <polyline
          fill="none"
          stroke="#fbbf24"
          strokeWidth="1.75"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={coords}
        />
      </svg>
    </div>
  );
};

export const PumpFunCurveView: React.FC<PumpFunCurveViewProps> = ({
  scannedPairs,
  smartWallets,
  kols,
  hasHeliusKey,
  buildRpcHeaders,
  onAuditToken,
  onInspectWallet,
  onOpenOnChainSettings,
}) => {
  const [mode, setMode] = useState<CurveMode>('graduating');
  const [degenFilter, setDegenFilter] = useState<DegenSubFilter>('all');
  const [mayhemFilter, setMayhemFilter] = useState<MayhemSubFilter>('all');
  const [tokens, setTokens] = useState<PumpFunCurveToken[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const clusters = useMemo(
    () => computeNarrativeClusters(scannedPairs),
    [scannedPairs]
  );

  const fetchCurve = useCallback(
    async (targetMode: 'graduating' | 'graduated' | 'mayhem' | 'degen') => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/pumpfun/curve?mode=${encodeURIComponent(targetMode)}`
        );
        const data = (await res.json()) as {
          tokens?: PumpFunCurveToken[];
          fetchedAt?: number;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load Pump.fun live feed.');
        }
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
        setFetchedAt(data.fetchedAt ?? Date.now());
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to reach Pump.fun API.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (mode === 'runners') return;
    void fetchCurve(mode);
  }, [fetchCurve, mode]);

  useEffect(() => {
    if (!autoRefresh || mode === 'runners') return;
    const id = window.setInterval(() => {
      void fetchCurve(mode);
    }, 45_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, fetchCurve, mode]);

  const visibleTokens = useMemo(() => {
    if (mode === 'mayhem') {
      return tokens.filter((t) => {
        if (mayhemFilter === 'active') {
          return t.mayhemState === 'active' || t.mayhemState === 'enabled';
        }
        if (mayhemFilter === 'graduated') {
          return t.complete;
        }
        if (mayhemFilter === 'auto') {
          return t.mayhemMode === 'auto';
        }
        if (mayhemFilter === 'manual') {
          return t.mayhemMode === 'manual';
        }
        return true;
      });
    }
    if (mode !== 'degen') return tokens;
    return tokens.filter((t) => {
      if (degenFilter === 'sawtooth') {
        return (
          t.degenPlayType === 'Sawtooth Whale Wick' ||
          (t.maxCandleSwingX ?? 1) >= 1.8 ||
          (t.reversalWaves ?? 0) >= 2
        );
      }
      if (degenFilter === 'big-ath') {
        return Math.max(t.athMarketCapUsd, t.candleHighMcUsd ?? 0) >= 150_000;
      }
      if (degenFilter === 'floor50k') {
        return t.marketCapUsd <= 50_000;
      }
      return true;
    });
  }, [degenFilter, mayhemFilter, mode, tokens]);

  return (
    <main className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden bg-[#090E17] p-3.5 sm:p-5 space-y-4">
      {/* Top Strip: Narrative / Meta Trend Clustering */}
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
              Active Narrative / Meta Trend Clusters
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              (Ranked from {scannedPairs.length} live emerging pairs)
            </span>
          </div>
          <span className="text-[10.5px] font-mono text-slate-500">
            Click Leader or Lagging Beta to audit immediately
          </span>
        </div>

        {clusters.length === 0 ? (
          <p className="text-xs text-slate-400">
            Waiting for Emerging Low-Cap Scanner pairs to cluster active market metas.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {clusters.slice(0, 6).map((c) => (
              <div
                key={c.id}
                className="bg-[#090E17] border border-slate-800 rounded-md p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100 truncate">
                    {c.label}
                  </span>
                  <span className="text-[10.5px] font-mono tabular-nums text-emerald-300 shrink-0">
                    {c.tokenCount} pairs · {c.avgBuyShare1h}% buys
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                  <button
                    type="button"
                    onClick={() => onAuditToken(c.leaderAddress, c.leaderChain)}
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer"
                  >
                    <span>Leader: ${c.leaderSymbol}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                  <span
                    className={
                      c.avgChange1h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    1h avg {formatPercent(c.avgChange1h)}
                  </span>
                </div>
                {c.betaPlays.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800/70">
                    <span className="text-[10px] font-mono text-slate-500 mr-0.5">
                      Beta:
                    </span>
                    {c.betaPlays.map((b) => (
                      <button
                        key={`${c.id}-${b.address}`}
                        type="button"
                        onClick={() => onAuditToken(b.address, b.chain)}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-[10px] font-mono text-slate-300 hover:text-emerald-300 transition-colors cursor-pointer"
                      >
                        ${b.symbol} ({formatUsdCompact(b.marketCapUsd)})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Main Header + Mode Switcher */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Rocket className="w-4 h-4 text-emerald-400" />
            <h1 className="text-base font-bold text-slate-100">
              Pump.fun Launchpad, Bonding Velocity & Degen Scalp Radar
            </h1>
            <span className="px-2 py-0.5 text-[10.5px] font-mono rounded bg-emerald-500/12 border border-emerald-500/35 text-emerald-300">
              ZERO-KEY LIVE API
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Track bonding curves approaching Raydium/PumpSwap graduation (70–99%), freshly graduated launches, and active micro-cap floor reversals / rug-bounce waves.
          </p>
        </div>

        {mode !== 'runners' && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-emerald-400 cursor-pointer"
              />
              <span>Auto (45s)</span>
            </label>
            <button
              type="button"
              onClick={() => void fetchCurve(mode)}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isLoading ? 'Loading...' : 'Refresh'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Segmented Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap sm:inline-flex w-full sm:w-auto rounded-lg bg-[#0F172A] border border-slate-800 p-1 gap-1">
          <button
            type="button"
            onClick={() => setMode('graduating')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'graduating'
                ? 'bg-emerald-400 text-slate-950'
                : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/60'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Graduating (Live ≤72h)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('graduated')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'graduated'
                ? 'bg-emerald-400 text-slate-950'
                : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/60'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Just Graduated (≤48h)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('runners')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'runners'
                ? 'bg-sky-400 text-slate-950'
                : 'text-sky-300/90 hover:text-sky-200 hover:bg-sky-500/10'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Runners (Multi-Day)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('mayhem')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'mayhem'
                ? 'bg-rose-400 text-slate-950'
                : 'text-rose-300/90 hover:text-rose-200 hover:bg-rose-500/10'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Mayhem</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('degen')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'degen'
                ? 'bg-amber-400 text-slate-950'
                : 'text-amber-300/90 hover:text-amber-200 hover:bg-amber-500/10'
            }`}
          >
            <Skull className="w-3.5 h-3.5" />
            <span>Rug-Bounce &amp; Sawtooth Wicks</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
          {mode === 'mayhem' && (
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All Mayhem' },
                  { id: 'active', label: 'Active Agent' },
                  { id: 'graduated', label: 'Graduated' },
                  { id: 'auto', label: 'Auto' },
                  { id: 'manual', label: 'Manual' },
                ] as Array<{ id: MayhemSubFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMayhemFilter(f.id)}
                  className={`px-2 py-1 rounded border text-[11px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mayhemFilter === f.id
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-300 font-semibold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
          {mode === 'degen' && (
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All Swings' },
                  { id: 'sawtooth', label: 'Sawtooth Wicks' },
                  { id: 'big-ath', label: '$150K–$1M+ ATH' },
                  { id: 'floor50k', label: '<$50K Dip Floor' },
                ] as Array<{ id: DegenSubFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDegenFilter(f.id)}
                  className={`px-2 py-1 rounded border text-[11px] transition-colors cursor-pointer ${
                    degenFilter === f.id
                      ? 'bg-amber-500/15 border-amber-500/45 text-amber-300 font-semibold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
          {mode !== 'runners' && fetchedAt && (
            <span className="hidden sm:inline">
              Updated {new Date(fetchedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      </div>

      {mode === 'runners' ? (
        <ConvictionRunnersView
          embedded
          smartWallets={smartWallets}
          kols={kols}
          hasHeliusKey={hasHeliusKey}
          buildRpcHeaders={buildRpcHeaders}
          onAuditToken={onAuditToken}
          onInspectWallet={onInspectWallet}
          onOpenOnChainSettings={onOpenOnChainSettings}
        />
      ) : (
        <>
          {/* Dedicated Mayhem Mode Callout */}
          {mode === 'mayhem' && (
            <div className="bg-rose-950/20 border border-rose-500/35 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-rose-200">
              <Zap className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 leading-relaxed">
                <div className="font-semibold text-rose-300">
                  Pump.fun Mayhem Mode Coins (Isolated Feed)
                </div>
                <p className="text-rose-200/85">
                  All Pump.fun launches running the autonomous Mayhem trading agent are routed exclusively here and filtered out of Graduating and Just Graduated. Track active, paused, and completed Mayhem agents in Auto or Manual mode.
                </p>
              </div>
            </div>
          )}

          {/* High-Risk Volatility Callout on Degen / Rug-Scalp Tab */}
          {mode === 'degen' && (
            <div className="bg-amber-950/20 border border-amber-500/40 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 leading-relaxed">
                <div className="font-semibold text-amber-300">
                  Live Sawtooth Wick &amp; Million-ATH Rug-Bounce Radar (1-Candle Dips &amp; Rips)
                </div>
                <p className="text-amber-200/85">
                  Scans BOTH graduated PumpSwap/Raydium pairs and active Pump.fun launches using live 1m/5m OHLCV candles to detect violent sawtooth ping-pong volatility (e.g. dipping to $1K–$50K and ripping back to $250K–$1M+ in single candles) plus massive ATH-to-floor crash revivals. Use strict tiny risk sizing and pull initials fast on 2x–10x wicks.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Token Grid */}
          {isLoading && tokens.length === 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3 animate-pulse">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-44 bg-[#0F172A] border border-slate-800 rounded-lg"
                />
              ))}
            </div>
          ) : visibleTokens.length === 0 ? (
            <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-8 text-center text-xs text-slate-400">
              No live Pump.fun tokens matched the current filter right now. Try switching tabs or clicking Refresh.
            </div>
          ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleTokens.map((t) => {
            const pumpUrl = `https://pump.fun/coin/${encodeURIComponent(t.mint)}`;
            const gmgnUrl = `https://gmgn.ai/sol/token/${encodeURIComponent(t.mint)}`;
            const isDegen = mode === 'degen';
            return (
              <article
                key={t.mint}
                className={`bg-[#0F172A] border rounded-lg p-3.5 flex flex-col justify-between gap-3 ${
                  isDegen && (t.degenScore ?? 0) >= 75
                    ? 'border-amber-500/45'
                    : t.bondingProgressPct >= 90 && !t.complete
                      ? 'border-emerald-500/45'
                      : 'border-slate-800/90'
                }`}
              >
                <div className="space-y-2.5">
                  {/* Top Row: Identity + Action */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isSafeHttpUrl(t.imageUrl) ? (
                        <img
                          src={t.imageUrl}
                          alt={`${t.symbol} icon`}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded object-cover bg-slate-900 border border-slate-800 shrink-0"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="w-8 h-8 rounded bg-slate-900 border border-slate-800 flex items-center justify-center font-mono text-[10px] font-bold text-emerald-400 shrink-0">
                          {t.symbol.slice(0, 3).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-100 truncate">
                            ${t.symbol}
                          </span>
                          <span className="text-[10.5px] font-mono text-slate-500 shrink-0">
                            {formatAge(t.createdAt)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {t.name}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onAuditToken(t.mint, 'solana')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors shrink-0 cursor-pointer"
                    >
                      <span>Audit</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Mode-Specific Play Badge / Curve Progress */}
                  {isDegen ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10.5px] font-mono font-semibold ${
                            t.degenPlayType === 'Sawtooth Whale Wick'
                              ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                              : t.degenPlayType === 'Million-ATH Rug Bounce'
                                ? 'bg-amber-500/20 border-amber-400/55 text-amber-300'
                                : t.degenPlayType === 'CTO / Floor Revival'
                                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                                  : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                          }`}
                        >
                          {t.degenPlayType ?? 'Micro Volatility Wave'}
                        </span>
                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                          {t.txns5m && t.txns5m > 0 ? (
                            <span className="text-emerald-400">
                              {t.txns5m} txns/5m
                            </span>
                          ) : (
                            <span className="text-emerald-400">
                              Trade {formatSecondsAgo(t.secondsSinceLastTrade)}
                            </span>
                          )}
                          <span className="text-amber-300 font-bold">
                            Score {t.degenScore ?? 0}
                          </span>
                        </div>
                      </div>

                      {t.sparklinePoints && t.sparklinePoints.length >= 3 && (
                        <MiniSawtoothChart
                          points={t.sparklinePoints}
                          lowMc={t.candleLowMcUsd}
                          highMc={t.candleHighMcUsd}
                          maxSwingX={t.maxCandleSwingX}
                          waves={t.reversalWaves}
                        />
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {mode === 'mayhem' && (
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                          <span
                            className={
                              t.mayhemState === 'active' || t.mayhemState === 'enabled'
                                ? 'text-rose-300 font-semibold'
                                : t.mayhemState === 'paused'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                            }
                          >
                            Mayhem {t.mayhemState ? t.mayhemState.charAt(0).toUpperCase() + t.mayhemState.slice(1) : 'Active'}
                            {t.mayhemMode ? ` · ${t.mayhemMode.toUpperCase()}` : ''}
                            {t.mayhemPauseReason ? ` (${t.mayhemPauseReason})` : ''}
                          </span>
                          <span className="text-slate-500">
                            Trade {formatSecondsAgo(t.secondsSinceLastTrade)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-slate-400">
                          {t.complete ? 'Bonding Curve Complete' : 'Bonding Curve Fill'}
                        </span>
                        <span
                          className={
                            t.complete
                              ? 'text-emerald-300 font-semibold'
                              : t.bondingProgressPct >= 90
                                ? 'text-emerald-400 font-bold'
                                : 'text-amber-300 font-semibold'
                          }
                        >
                          {t.complete ? 'GRADUATED' : `${t.bondingProgressPct.toFixed(1)}%`}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded bg-slate-900 overflow-hidden">
                        <div
                          className={`h-full rounded ${
                            t.complete || t.bondingProgressPct >= 90
                              ? 'bg-emerald-400'
                              : 'bg-amber-400'
                          }`}
                          style={{
                            width: `${Math.max(4, Math.min(100, t.bondingProgressPct))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Metrics Grid */}
                  <div className="grid grid-cols-3 gap-2 bg-[#090E17] border border-slate-800 rounded-md p-2 text-[11px] font-mono tabular-nums">
                    <div>
                      <div className="text-slate-500">Current MC</div>
                      <div className="text-slate-100 font-semibold">
                        {formatUsdCompact(t.marketCapUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">ATH / Peak MC</div>
                      <div className="text-amber-200 font-semibold">
                        {formatUsdCompact(t.athMarketCapUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">
                        {isDegen
                          ? t.maxCandleSwingX && t.maxCandleSwingX >= 1.5
                            ? '1-Candle / ATH X'
                            : 'Drawdown / X'
                          : 'Velocity'}
                      </div>
                      {isDegen ? (
                        <div className="text-amber-300 font-semibold">
                          {t.maxCandleSwingX && t.maxCandleSwingX >= 1.5
                            ? `${t.maxCandleSwingX.toFixed(1)}x · ${t.athMultiple ?? 1}x`
                            : `-${t.drawdownFromAthPct ?? 0}% · ${t.athMultiple ?? 1}x`}
                        </div>
                      ) : (
                        <div className="text-emerald-400 font-semibold">
                          {formatUsdCompact(t.velocityUsdPerMin)}/m
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Footer: Creator X-Ray + Pump.fun External Link */}
                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono">
                  {t.creator ? (
                    <button
                      type="button"
                      onClick={() => onInspectWallet(t.creator, 'solana')}
                      title="Open Wallet X-Ray to inspect Dev launch history & Serial Rugger verdict"
                      className="text-slate-400 hover:text-emerald-300 transition-colors truncate cursor-pointer"
                    >
                      Dev: <span className="underline decoration-slate-700">{truncateAddress(t.creator)}</span>
                    </button>
                  ) : (
                    <span className="text-slate-500 truncate">
                      CA: {truncateAddress(t.mint)}
                    </span>
                  )}

                  <div className="flex items-center gap-2 shrink-0">
                    <ExternalAppLink
                      url={t.twitterUrl}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      X
                    </ExternalAppLink>
                    <ExternalAppLink
                      url={gmgnUrl}
                      className="inline-flex items-center gap-0.5 text-sky-400/90 hover:text-sky-300"
                    >
                      <span>GMGN</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </ExternalAppLink>
                    <ExternalAppLink
                      url={pumpUrl}
                      className="inline-flex items-center gap-0.5 text-emerald-400/90 hover:text-emerald-300"
                    >
                      <span>Pump.fun</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </ExternalAppLink>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
        </>
      )}
    </main>
  );
};
