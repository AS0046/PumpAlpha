import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ExternalLink,
  RefreshCw,
  Search,
  Settings,
  TrendingUp,
} from 'lucide-react';
import type {
  ChainFilter,
  ConvictionRunnerToken,
  KolEntry,
  SmartWalletEntry,
  SupportedChain,
} from '../types/alphascope.ts';
import {
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
  isSafeHttpUrl,
  truncateAddress,
} from '../lib/format.ts';
import { ExternalAppLink } from './ExternalAppLink.tsx';

type StageFilter = 'all' | 'early' | 'midcap' | 'billion' | 'gathering';
type RunnerSort = 'conviction' | 'inflow' | 'volume24h' | 'buyPressure' | 'ageDays';

interface ConvictionRunnersViewProps {
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  hasHeliusKey: boolean;
  buildRpcHeaders: () => Record<string, string>;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onInspectWallet?: (address: string, chain: SupportedChain) => void;
  onOpenOnChainSettings: () => void;
  embedded?: boolean;
}

const CHAIN_OPTIONS: Array<{ id: ChainFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'solana', label: 'SOL' },
  { id: 'base', label: 'BASE' },
  { id: 'ethereum', label: 'ETH' },
  { id: 'bsc', label: 'BSC' },
];

const STAGE_OPTIONS: Array<{ id: StageFilter; label: string }> = [
  { id: 'all', label: 'All Stages' },
  { id: 'early', label: 'Early Base <$1M' },
  { id: 'midcap', label: 'Mid-Cap $1M–$15M' },
  { id: 'billion', label: 'Billion Track $15M+' },
  { id: 'gathering', label: 'KOL & Boosted' },
];

function gmgnChainSlug(chain: SupportedChain): string {
  switch (chain) {
    case 'solana':
      return 'sol';
    case 'base':
      return 'base';
    case 'ethereum':
      return 'eth';
    case 'bsc':
      return 'bsc';
  }
}

function chainShortLabel(chain: SupportedChain): string {
  switch (chain) {
    case 'solana':
      return 'SOL';
    case 'base':
      return 'BASE';
    case 'ethereum':
      return 'ETH';
    case 'bsc':
      return 'BSC';
  }
}

export const ConvictionRunnersView: React.FC<ConvictionRunnersViewProps> = ({
  smartWallets,
  kols,
  hasHeliusKey,
  buildRpcHeaders,
  onAuditToken,
  onInspectWallet,
  onOpenOnChainSettings,
  embedded = false,
}) => {
  const [chain, setChain] = useState<ChainFilter>('all');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [sortBy, setSortBy] = useState<RunnerSort>('conviction');
  const [query, setQuery] = useState('');

  const [runners, setRunners] = useState<ConvictionRunnerToken[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heliusEnriched, setHeliusEnriched] = useState(false);
  const [filteredOutCount, setFilteredOutCount] = useState(0);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);

  const loadRunners = useCallback(
    async (targetChain: ChainFilter) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/runners/conviction', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildRpcHeaders(),
          },
          body: JSON.stringify({
            chain: targetChain,
            smartWallets,
            kols,
          }),
        });
        const data = (await res.json()) as {
          runners?: ConvictionRunnerToken[];
          heliusEnriched?: boolean;
          filteredOutCount?: number;
          fetchedAt?: number;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load conviction runners.');
        }
        setRunners(Array.isArray(data.runners) ? data.runners : []);
        setHeliusEnriched(Boolean(data.heliusEnriched));
        setFilteredOutCount(typeof data.filteredOutCount === 'number' ? data.filteredOutCount : 0);
        setFetchedAt(data.fetchedAt ?? Date.now());
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to scan multi-day runners.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [buildRpcHeaders, kols, smartWallets]
  );

  useEffect(() => {
    void loadRunners(chain);
  }, [chain, loadRunners]);

  const visibleRunners = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = runners.filter((r) => {
      if (stageFilter === 'early' && r.marketCapUsd >= 1_000_000) return false;
      if (
        stageFilter === 'midcap' &&
        (r.marketCapUsd < 1_000_000 || r.marketCapUsd >= 15_000_000)
      ) {
        return false;
      }
      if (stageFilter === 'billion' && r.marketCapUsd < 15_000_000) return false;
      if (
        stageFilter === 'gathering' &&
        r.matchedKols.length === 0 &&
        r.matchedSmartWallets.length === 0 &&
        r.dexBoostCount < 10
      ) {
        return false;
      }
      if (q) {
        return (
          r.symbol.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.address.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'inflow':
          return b.volAccelRatio - a.volAccelRatio || b.volume24hUsd - a.volume24hUsd;
        case 'volume24h':
          return b.volume24hUsd - a.volume24hUsd;
        case 'buyPressure':
          return b.buyPressurePct24h - a.buyPressurePct24h || b.txns24h - a.txns24h;
        case 'ageDays':
          return b.ageDays - a.ageDays;
        case 'conviction':
        default:
          return (
            b.convictionScore - a.convictionScore ||
            b.volAccelRatio - a.volAccelRatio ||
            b.volume24hUsd - a.volume24hUsd
          );
      }
    });
  }, [query, runners, sortBy, stageFilter]);

  const summary = useMemo(() => {
    const totalVol24h = visibleRunners.reduce((acc, r) => acc + r.volume24hUsd, 0);
    const avgBuyPct =
      visibleRunners.length > 0
        ? visibleRunners.reduce((acc, r) => acc + r.buyPressurePct24h, 0) /
          visibleRunners.length
        : 0;
    const gatheringCount = visibleRunners.filter(
      (r) =>
        r.matchedKols.length > 0 ||
        r.matchedSmartWallets.length > 0 ||
        r.dexBoostCount >= 10
    ).length;
    const avgAccel =
      visibleRunners.length > 0
        ? visibleRunners.reduce((acc, r) => acc + r.volAccelRatio, 0) /
          visibleRunners.length
        : 0;
    return { totalVol24h, avgBuyPct, gatheringCount, avgAccel };
  }, [visibleRunners]);

  const Wrapper = embedded ? 'div' : 'main';

  return (
    <Wrapper
      className={
        embedded
          ? 'space-y-4 min-w-0'
          : 'flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6 space-y-4'
      }
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
            <h1 className="font-display text-lg sm:text-xl font-bold text-slate-50 tracking-tight">
              Multi-Day Conviction Runners
            </h1>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Tokens surviving past initial launch volatility (1d–365d) with accelerating smart-money inflows, sustained buy dominance, deep liquidity, and KOL or community gathering toward multi-million and billion-cap runs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {fetchedAt && (
            <span className="hidden sm:inline font-mono text-[11px] text-slate-500 tabular-nums">
              Updated {new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadRunners(chain)}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700/80 rounded-md hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isLoading ? 'Scanning…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Helius Optional Upgrade Notice (quiet inline bar, never blocks live feed) */}
      {!hasHeliusKey && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#0F172A] border border-slate-800/90 rounded-lg text-xs">
          <span className="text-slate-300">
            Showing live multi-chain inflows, buy dominance, liquidity depth, and DexScreener boosts. Add a Helius RPC key to also overlay live on-chain Solana KOL &amp; Smart Wallet entries onto each runner.
          </span>
          <button
            type="button"
            onClick={onOpenOnChainSettings}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/35 rounded-md hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Connect Helius RPC</span>
          </button>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-1 border-b border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2">
          {/* Chain Segmented Control */}
          <div
            role="group"
            aria-label="Chain filter"
            className="inline-flex items-center p-0.5 bg-[#0F172A] border border-slate-800 rounded-md overflow-x-auto no-scrollbar max-w-full"
          >
            {CHAIN_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChain(opt.id)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chain === opt.id
                    ? 'bg-emerald-400 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Stage Segmented Control */}
          <div
            role="group"
            aria-label="Stage filter"
            className="inline-flex items-center p-0.5 bg-[#0F172A] border border-slate-800 rounded-md overflow-x-auto no-scrollbar max-w-full"
          >
            {STAGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStageFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  stageFilter === opt.id
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search + Sort */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
          <div className="relative flex-1 sm:w-48 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter ticker or CA..."
              aria-label="Filter runners by symbol or address"
              className="w-full bg-[#0F172A] border border-slate-800 rounded-md pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as RunnerSort)}
            aria-label="Sort runners"
            className="bg-[#0F172A] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500/60 cursor-pointer shrink-0"
          >
            <option value="conviction">Sort: Conviction</option>
            <option value="inflow">Sort: Inflow Accel</option>
            <option value="volume24h">Sort: 24h Volume</option>
            <option value="buyPressure">Sort: Buy Pressure</option>
            <option value="ageDays">Sort: Multi-Day Age</option>
          </select>
        </div>
      </div>

      {/* 4-Column Tabular Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">Verified Runners</div>
          <div className="mt-0.5 font-mono text-base font-bold text-slate-50 tabular-nums">
            {visibleRunners.length}
            <span className="ml-1.5 text-[11px] font-normal text-slate-500">
              {filteredOutCount > 0
                ? `· ${filteredOutCount} rugs blocked`
                : heliusEnriched
                  ? '· Helius live'
                  : '· Safety screened'}
            </span>
          </div>
        </div>
        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">24h Aggregate Volume</div>
          <div className="mt-0.5 font-mono text-base font-bold text-emerald-400 tabular-nums">
            {formatUsdCompact(summary.totalVol24h)}
          </div>
        </div>
        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">Avg Buy Pressure / Flow</div>
          <div className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
            {summary.avgBuyPct.toFixed(1)}%
            <span className="ml-1.5 text-[11px] font-normal text-amber-300">
              · {summary.avgAccel.toFixed(2)}x accel
            </span>
          </div>
        </div>
        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">KOL / Boosted Gathering</div>
          <div className="mt-0.5 font-mono text-base font-bold text-sky-300 tabular-nums">
            {summary.gatheringCount}
            <span className="ml-1.5 text-[11px] font-normal text-slate-500">
              active catalysts
            </span>
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex items-center justify-between gap-3 bg-rose-500/10 border border-rose-500/35 rounded-lg p-3.5 text-xs text-rose-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadRunners(chain)}
            className="px-2.5 py-1 rounded bg-rose-500/20 border border-rose-500/40 text-rose-100 hover:bg-rose-500/30 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton State */}
      {isLoading && runners.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-3 animate-pulse"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded bg-slate-800" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-24 bg-slate-800 rounded" />
                    <div className="h-2.5 w-32 bg-slate-800/70 rounded" />
                  </div>
                </div>
                <div className="h-7 w-16 bg-slate-800 rounded" />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/60">
                <div className="h-10 bg-slate-800/60 rounded" />
                <div className="h-10 bg-slate-800/60 rounded" />
              </div>
              <div className="h-8 bg-slate-800/50 rounded" />
            </div>
          ))}
        </div>
      ) : visibleRunners.length === 0 ? (
        /* Empty Filter State */
        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-8 text-center space-y-3">
          <p className="text-sm text-slate-300">
            No multi-day conviction runners matched your current filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setStageFilter('all');
              setQuery('');
              if (chain !== 'all') setChain('all');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        /* Populated Multi-Day Runner Cards */
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleRunners.map((r) => {
            const gmgnUrl = `https://gmgn.ai/${gmgnChainSlug(r.chain)}/token/${encodeURIComponent(r.address)}`;
            const pumpUrl =
              r.chain === 'solana'
                ? `https://pump.fun/coin/${encodeURIComponent(r.address)}`
                : undefined;

            const scoreColor =
              r.convictionScore >= 75
                ? 'text-emerald-400'
                : r.convictionScore >= 55
                  ? 'text-amber-300'
                  : 'text-slate-300';

            const buyColor =
              r.buyPressurePct24h >= 55
                ? 'text-emerald-400'
                : r.buyPressurePct24h >= 49
                  ? 'text-slate-200'
                  : 'text-rose-400';

            return (
              <article
                key={`${r.chain}:${r.address}`}
                className="bg-[#0F172A] border border-slate-800/90 hover:border-slate-700 rounded-lg p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="space-y-3">
                  {/* Top Row: Token Identity + Conviction Score + Audit CTA */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isSafeHttpUrl(r.imageUrl) ? (
                        <img
                          src={r.imageUrl}
                          alt={`${r.symbol} icon`}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded object-cover bg-slate-900 border border-slate-800 shrink-0"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="w-9 h-9 rounded bg-slate-900 border border-slate-800 flex items-center justify-center font-mono text-[11px] font-bold text-emerald-400 shrink-0">
                          {r.symbol.slice(0, 3).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h2 className="text-sm font-bold text-slate-50 truncate">
                            ${r.symbol}
                          </h2>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">
                            {chainShortLabel(r.chain)}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                            {r.ageDays}d
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {r.name}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className={`text-sm font-bold leading-none ${scoreColor}`}>
                          {r.convictionScore}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">Conviction</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAuditToken(r.address, r.chain)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Audit</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Clean Unboxed Stage, Security & Flow Metadata Line */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    <span className="text-slate-200 font-medium">{r.runnerStage}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span
                      className={
                        r.securityStatus === 'Clean'
                          ? 'text-emerald-400'
                          : r.securityStatus === 'Warning'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                      }
                    >
                      {r.securityStatus === 'Clean'
                        ? 'Security Clean'
                        : r.securityStatus === 'Warning'
                          ? `Caution${r.securityWarnings?.[0] ? `: ${r.securityWarnings[0]}` : ''}`
                          : 'Unverified'}
                    </span>
                    {r.creatorVerdict && r.creatorVerdict !== 'Unavailable' && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-emerald-300">{r.creatorVerdict}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>{formatPriceUsd(r.priceUsd)}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className={r.volAccelRatio >= 1.35 ? 'text-amber-300' : 'text-slate-400'}>
                      {r.volAccelRatio}x inflow pace
                    </span>
                  </div>

                  {/* 4-Cell Structured Telemetry Grid (No nested cards, hairline dividers only) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2.5 border-t border-slate-800/80 font-mono tabular-nums">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-500">Market Cap</div>
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {formatUsdCompact(r.marketCapUsd)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-500">24h Volume</div>
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {formatUsdCompact(r.volume24hUsd)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-500">Liquidity</div>
                      <div className="text-xs font-semibold text-slate-200 truncate">
                        {formatUsdCompact(r.liquidityUsd)}
                        <span className="text-[10px] text-slate-500 ml-1">
                          {r.liqToMcPct}%
                        </span>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-500">24h Buys</div>
                      <div className={`text-xs font-semibold truncate ${buyColor}`}>
                        {r.buyPressurePct24h}%
                        <span className="text-[10px] text-slate-500 ml-1">
                          ({r.txns24h.toLocaleString()})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Multi-Timeframe Structure Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70 font-mono text-[11px] tabular-nums">
                    <div className="flex items-center gap-3">
                      <span>
                        <span className="text-slate-500 mr-1">1h</span>
                        <span
                          className={
                            r.priceChange1h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {formatPercent(r.priceChange1h)}
                        </span>
                      </span>
                      <span>
                        <span className="text-slate-500 mr-1">6h</span>
                        <span
                          className={
                            r.priceChange6h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {formatPercent(r.priceChange6h)}
                        </span>
                      </span>
                      <span>
                        <span className="text-slate-500 mr-1">24h</span>
                        <span
                          className={
                            r.priceChange24h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {formatPercent(r.priceChange24h)}
                        </span>
                      </span>
                    </div>
                    <span className="text-slate-500">
                      1h Vol {formatUsdCompact(r.volume1hUsd)}
                    </span>
                  </div>

                  {/* KOL Gathering, Smart Wallets & Live Catalysts */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-800/70 text-[11px]">
                    {(r.matchedKols.length > 0 || r.matchedSmartWallets.length > 0) && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-amber-300">
                        {r.matchedKols.slice(0, 3).map((k) => (
                          <button
                            key={k.wallet}
                            type="button"
                            onClick={() => onInspectWallet?.(k.wallet, r.chain)}
                            className="font-mono hover:text-amber-200 underline decoration-amber-500/40 cursor-pointer"
                          >
                            KOL {k.handle} ({k.status})
                          </button>
                        ))}
                        {r.matchedSmartWallets.slice(0, 2).map((w) => (
                          <button
                            key={w.address}
                            type="button"
                            onClick={() => onInspectWallet?.(w.address, r.chain)}
                            className="font-mono text-emerald-300 hover:text-emerald-200 underline decoration-emerald-500/40 cursor-pointer"
                          >
                            SM {w.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <ul className="space-y-0.5 text-slate-300">
                      {r.catalysts.map((c, idx) => (
                        <li key={idx} className="truncate">
                          <span aria-hidden="true" className="text-slate-600 mr-1.5">·</span>
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Footer: Contract + Socials + Native App Deep-Links */}
                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80 text-[11px] font-mono">
                  <span className="text-slate-500 truncate">
                    CA: {truncateAddress(r.address)}
                  </span>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <ExternalAppLink
                      url={r.socials.twitterUrl}
                      className="text-slate-400 hover:text-slate-100"
                    >
                      X
                    </ExternalAppLink>
                    <ExternalAppLink
                      url={r.socials.telegramUrl}
                      className="text-slate-400 hover:text-slate-100"
                    >
                      TG
                    </ExternalAppLink>
                    <ExternalAppLink
                      url={gmgnUrl}
                      className="inline-flex items-center gap-0.5 text-sky-400 hover:text-sky-300"
                    >
                      <span>GMGN</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </ExternalAppLink>
                    <ExternalAppLink
                      url={pumpUrl}
                      className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300"
                    >
                      <span>Pump.fun</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </ExternalAppLink>
                    <ExternalAppLink
                      url={r.dexUrl}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      DEX
                    </ExternalAppLink>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Wrapper>
  );
};
