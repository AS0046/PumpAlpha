import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Megaphone,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react';
import type {
  KolEntry,
  KolLiveActivityItem,
  SupportedChain,
} from '../types/alphascope.ts';
import {
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
  truncateAddress,
} from '../lib/format.ts';

type KolFilterMode = 'all' | 'holding' | 'dumping' | 'low-risk';

interface KolFeedViewProps {
  kols: KolEntry[];
  hasHeliusKey: boolean;
  buildRpcHeaders: () => Record<string, string>;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onInspectWallet: (address: string, chain: SupportedChain) => void;
  onOpenOnChainSettings: () => void;
  onOpenKolsDrawer: () => void;
}

export const KolFeedView: React.FC<KolFeedViewProps> = ({
  kols,
  hasHeliusKey,
  buildRpcHeaders,
  onAuditToken,
  onInspectWallet,
  onOpenOnChainSettings,
  onOpenKolsDrawer,
}) => {
  const [items, setItems] = useState<KolLiveActivityItem[]>([]);
  const [kolsScanned, setKolsScanned] = useState(0);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [filter, setFilter] = useState<KolFilterMode>('all');

  const runScan = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setWarning(null);
    try {
      const res = await fetch('/api/kols/feed', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildRpcHeaders(),
        },
        body: JSON.stringify({ kols }),
      });
      const data = (await res.json()) as {
        items?: KolLiveActivityItem[];
        kolsScanned?: number;
        warning?: string;
        error?: string;
        fetchedAt?: number;
      };
      if (!res.ok) {
        throw new Error(data.error || 'KOL live feed scan failed.');
      }
      setItems(Array.isArray(data.items) ? data.items : []);
      setKolsScanned(data.kolsScanned ?? 0);
      setWarning(data.warning ?? null);
      setLastFetchedAt(data.fetchedAt ?? Date.now());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to scan live KOL swaps.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [buildRpcHeaders, kols]);

  useEffect(() => {
    void runScan();
  }, [runScan]);

  useEffect(() => {
    if (!autoRefresh || !hasHeliusKey) return;
    const id = window.setInterval(() => {
      void runScan();
    }, 45_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, hasHeliusKey, runScan]);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (filter === 'holding') return item.status === 'Holding' || item.status === 'Trimming';
      if (filter === 'dumping') return item.status === 'Dumping' || item.status === 'Exited';
      if (filter === 'low-risk') return item.dumpRisk === 'Low';
      return true;
    });
  }, [filter, items]);

  const holdingCount = items.filter((i) => i.status === 'Holding').length;
  const dumpingCount = items.filter(
    (i) => i.status === 'Dumping' || i.status === 'Exited'
  ).length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Megaphone className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-bold text-slate-100">
              Live KOL Feed — Holding vs. Dumping
            </h2>
            {holdingCount > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                {holdingCount} Holding
              </span>
            )}
            {dumpingCount > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-rose-500/15 border border-rose-500/40 text-rose-300">
                {dumpingCount} Dumping/Exited
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Tracks live Solana swaps across your synced Pump.fun / Kolscan KOL wallets to verify whether callers are still holding their bags or dumping into buyers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              disabled={!hasHeliusKey}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-emerald-400 cursor-pointer"
            />
            <span>Auto (45s)</span>
          </label>
          <button
            type="button"
            onClick={onOpenKolsDrawer}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-700 hover:text-slate-100 rounded-md cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Manage KOLs ({kols.length})</span>
          </button>
          <button
            type="button"
            onClick={() => void runScan()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isLoading ? 'Scanning KOLs...' : 'Scan KOL Bags'}</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${items.length})` },
              { id: 'holding', label: 'Holding / Trimming' },
              { id: 'dumping', label: 'Dumping / Exited' },
              { id: 'low-risk', label: 'Low Dump Risk KOLs' },
            ] as Array<{ id: KolFilterMode; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 rounded-md border text-xs font-mono transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 font-semibold'
                  : 'bg-[#0F172A] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {hasHeliusKey && (
          <div className="text-xs font-mono text-slate-400">
            KOLs Scanned: <strong className="text-slate-200">{kolsScanned}</strong>
            {lastFetchedAt && (
              <span className="ml-2">
                · {new Date(lastFetchedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        )}
      </div>

      {!hasHeliusKey && (
        <div className="bg-[#0F172A] border border-amber-500/40 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="text-sm font-semibold text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Free Helius API Key Required for Live KOL Bag Tracking</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Live KOL Feed inspects real-time swaps across your synced Pump.fun leaderboard KOL wallets via Helius Enhanced Transactions and computes exact % Sold so you never serve as exit liquidity.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenOnChainSettings}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md cursor-pointer shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Configure Helius Key</span>
          </button>
        </div>
      )}

      {warning && hasHeliusKey && (
        <div className="px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{warning}</span>
        </div>
      )}

      {error && (
        <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300">
          {error}
        </div>
      )}

      {isLoading && items.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-36 bg-[#0F172A] border border-slate-800 rounded-lg"
            />
          ))}
        </div>
      ) : visibleItems.length === 0 && hasHeliusKey ? (
        <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-8 text-center text-xs text-slate-400">
          No KOL swap positions matched the current filter. Sync the Pump.fun leaderboard in Known KOLs or switch to All.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {visibleItems.map((item) => {
            const statusStyle =
              item.status === 'Holding'
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : item.status === 'Trimming'
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                  : item.status === 'Dumping'
                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400';

            const barColor =
              item.soldPct >= 55
                ? 'bg-rose-400'
                : item.soldPct >= 15
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';

            return (
              <article
                key={`${item.kolWallet}-${item.tokenAddress}`}
                className={`bg-[#0F172A] border rounded-lg p-4 space-y-3 ${
                  item.status === 'Holding'
                    ? 'border-emerald-500/35'
                    : item.status === 'Dumping'
                      ? 'border-rose-500/35'
                      : 'border-slate-800/90'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-100">
                        ${item.symbol}
                      </span>
                      <span className="text-xs text-slate-400 truncate max-w-[150px]">
                        {item.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase ${statusStyle}`}
                      >
                        {item.status} ({item.soldPct}% SOLD)
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-xs flex-wrap">
                      <button
                        type="button"
                        onClick={() => onInspectWallet(item.kolWallet, 'solana')}
                        className="font-semibold text-amber-300 hover:text-amber-200 underline decoration-amber-500/40 cursor-pointer"
                      >
                        {item.kolName} ({item.kolHandle})
                      </button>
                      <span className="text-[11px] font-mono text-slate-500">
                        {truncateAddress(item.kolWallet)} · {item.dumpRisk} Dump Risk
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onAuditToken(item.tokenAddress, 'solana')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors shrink-0 cursor-pointer"
                  >
                    <span>Audit</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Sold % Progress Bar */}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                    <span className="text-emerald-300">
                      Bought {item.boughtSol.toFixed(2)} SOL
                    </span>
                    <span className="text-slate-400">
                      Last: {item.lastActionSide.toUpperCase()}{' '}
                      {new Date(item.lastActionAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="text-rose-300">
                      Sold {item.soldSol.toFixed(2)} SOL ({item.soldPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded bg-slate-900 overflow-hidden">
                    <div
                      className={`h-full rounded ${barColor}`}
                      style={{ width: `${Math.max(4, item.soldPct)}%` }}
                    />
                  </div>
                </div>

                {/* Token Market Telemetry */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#090E17] border border-slate-800 rounded-md p-2 text-[11px] font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500">Price</div>
                    <div className="text-slate-100">{formatPriceUsd(item.priceUsd)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">MCap</div>
                    <div className="text-slate-100">{formatUsdCompact(item.marketCapUsd)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Liquidity</div>
                    <div className="text-slate-100">{formatUsdCompact(item.liquidityUsd)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">1h Change</div>
                    <div
                      className={
                        item.priceChangeH1 >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {formatPercent(item.priceChangeH1)}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
