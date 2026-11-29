import React from 'react';
import {
  AlertTriangle,
  Pause,
  Pin,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import type { PinnedMonitorItem } from '../types/alphascope.ts';
import {
  formatChainShort,
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
} from '../lib/format.ts';

interface ActiveMonitorStripProps {
  items: PinnedMonitorItem[];
  isPaused: boolean;
  isPolling: boolean;
  onTogglePause: () => void;
  onManualRefresh: () => void;
  onUnpin: (address: string, chain: string) => void;
  onSelectPinned: (item: PinnedMonitorItem) => void;
}

export const ActiveMonitorStrip: React.FC<ActiveMonitorStripProps> = ({
  items,
  isPaused,
  isPolling,
  onTogglePause,
  onManualRefresh,
  onUnpin,
  onSelectPinned,
}) => {
  if (items.length === 0) return null;

  return (
    <div className="shrink-0 max-w-full border-b border-slate-800/90 bg-[#0D1424] px-3 sm:px-4 py-2 flex items-center gap-3 overflow-x-auto no-scrollbar">
      <div className="flex items-center gap-2 shrink-0 pr-2 border-r border-slate-800">
        <Pin className="w-3.5 h-3.5 text-emerald-400" />
        <span className="text-xs font-semibold text-slate-200 whitespace-nowrap">
          Active Monitor ({items.length})
        </span>
        <button
          type="button"
          onClick={onTogglePause}
          title={isPaused ? 'Resume live SSE monitoring' : 'Pause live SSE monitoring'}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-slate-300 bg-slate-900 border border-slate-700/80 rounded hover:text-slate-100 hover:border-slate-600 transition-colors cursor-pointer"
        >
          {isPaused ? <Play className="w-3 h-3 text-emerald-400" /> : <Pause className="w-3 h-3 text-emerald-400" />}
          <span>{isPaused ? 'Paused' : 'SSE 6s'}</span>
        </button>
        <button
          type="button"
          onClick={onManualRefresh}
          disabled={isPolling}
          title="Poll pinned positions now"
          className="p-1 text-slate-400 hover:text-slate-100 bg-slate-900 border border-slate-800 rounded disabled:opacity-50 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isPolling ? 'animate-spin text-emerald-400' : ''}`} />
        </button>
      </div>

      <div className="flex items-center gap-2.5 flex-1 min-w-0">
        {items.map((item) => {
          const priceDeltaPct =
            item.initialPriceUsd > 0
              ? ((item.livePriceUsd - item.initialPriceUsd) / item.initialPriceUsd) * 100
              : 0;
          const liqDeltaPct =
            item.initialLiquidityUsd > 0
              ? ((item.liveLiquidityUsd - item.initialLiquidityUsd) / item.initialLiquidityUsd) * 100
              : 0;
          const sellBuyRatio =
            item.liveSells5m / Math.max(1, item.liveBuys5m);

          return (
            <div
              key={`${item.chain}:${item.address}`}
              onClick={() => onSelectPinned(item)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPinned(item);
                }
              }}
              className={`shrink-0 flex items-center gap-3 px-3 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                item.invalidationTriggered
                  ? 'bg-rose-950/45 border-rose-500/60 hover:bg-rose-950/60'
                  : 'bg-[#090E17] border-slate-800 hover:border-slate-700'
              }`}
              title={
                item.invalidationTriggered
                  ? item.invalidationReasons.join(' | ')
                  : item.invalidationSummary
              }
            >
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-100">{item.symbol}</span>
                <span className="text-[10px] font-mono text-slate-400">
                  {formatChainShort(item.chain)}
                </span>
                {item.invalidationTriggered && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[10px] font-mono font-semibold whitespace-nowrap">
                    <AlertTriangle className="w-2.5 h-2.5" />
                    INVALIDATION WARNING
                  </span>
                )}
                {!item.invalidationTriggered && item.thesisDrift && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono whitespace-nowrap">
                    {item.thesisDrift}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 font-mono tabular-nums text-[11px]">
                <span className="text-slate-200">{formatPriceUsd(item.livePriceUsd)}</span>
                <span
                  className={
                    priceDeltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {formatPercent(priceDeltaPct)}
                </span>
                <span className="text-slate-600">·</span>
                <span
                  className={
                    liqDeltaPct <= -20 ? 'text-rose-400 font-semibold' : 'text-slate-400'
                  }
                >
                  Liq {formatUsdCompact(item.liveLiquidityUsd)} ({formatPercent(liqDeltaPct)})
                </span>
                <span className="text-slate-600">·</span>
                <span
                  className={
                    sellBuyRatio > 2.5 ? 'text-rose-400 font-semibold' : 'text-slate-400'
                  }
                >
                  5m S/B {sellBuyRatio.toFixed(1)}x
                </span>
              </div>

              <button
                type="button"
                aria-label={`Unpin ${item.symbol}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onUnpin(item.address, item.chain);
                }}
                className="p-0.5 text-slate-500 hover:text-rose-300 transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
