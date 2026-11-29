import React, { useMemo, useState } from 'react';
import { Activity, Radio, RefreshCw } from 'lucide-react';
import type {
  EarlyBuyerRecord,
  KolEntry,
  LiveTickPoint,
  PaperTradeEntry,
  SmartWalletEntry,
  SupportedChain,
} from '../types/alphascope.ts';
import { formatPriceUsd, formatUsdCompact, truncateAddress } from '../lib/format.ts';
import { OhlcvChartPanel } from './OhlcvChartPanel.tsx';

interface LiveTapeAndSparklineProps {
  chain: SupportedChain;
  pairAddress: string;
  symbol: string;
  currentPriceUsd: number;
  isPreDex?: boolean;
  liveTicks: LiveTickPoint[];
  trades: EarlyBuyerRecord[];
  tapeSource: 'helius-enhanced' | 'geckoterminal' | 'none';
  isRefreshingTape: boolean;
  isStreamConnected: boolean;
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  activePaperTrade?: PaperTradeEntry | null;
  invalidationPriceLevel?: string | null;
  onRefreshTape: () => void;
  onInspectWallet: (address: string, chain: SupportedChain) => void;
}

export const LiveTapeAndSparkline: React.FC<LiveTapeAndSparklineProps> = ({
  chain,
  pairAddress,
  symbol,
  currentPriceUsd,
  isPreDex,
  liveTicks,
  trades,
  tapeSource,
  isRefreshingTape,
  isStreamConnected,
  smartWallets,
  kols,
  activePaperTrade,
  invalidationPriceLevel,
  onRefreshTape,
  onInspectWallet,
}) => {
  const [chartMode, setChartMode] = useState<'candles' | 'sparkline'>('candles');
  const smartMap = useMemo(() => {
    const m = new Map<string, SmartWalletEntry>();
    for (const w of smartWallets) {
      m.set(w.address.toLowerCase(), w);
    }
    return m;
  }, [smartWallets]);

  const kolMap = useMemo(() => {
    const m = new Map<string, KolEntry>();
    for (const k of kols) {
      for (const addr of k.wallets) {
        m.set(addr.toLowerCase(), k);
      }
    }
    return m;
  }, [kols]);

  // Compute SVG sparkline path from live SSE ticks
  const sparkData = useMemo(() => {
    const valid = liveTicks.filter((t) => t.priceUsd > 0);
    if (valid.length < 2) return null;
    const width = 340;
    const height = 74;
    const padY = 8;
    const prices = valid.map((t) => t.priceUsd);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || min * 0.001 || 1;

    const coords = valid.map((pt, idx) => {
      const x = (idx / (valid.length - 1)) * width;
      const y = height - padY - ((pt.priceUsd - min) / range) * (height - padY * 2);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), pt };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)
      .join(' ');
    const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
    const first = valid[0].priceUsd;
    const last = valid[valid.length - 1].priceUsd;
    const deltaPct = first > 0 ? ((last - first) / first) * 100 : 0;

    return {
      width,
      height,
      linePath,
      areaPath,
      min,
      max,
      last,
      deltaPct,
      lastCoord: coords[coords.length - 1],
      netFlow: valid[valid.length - 1].buys5m - valid[valid.length - 1].sells5m,
    };
  }, [liveTicks]);

  const sortedTrades = useMemo(
    () => [...trades].sort((a, b) => b.timestampMs - a.timestampMs).slice(0, 14),
    [trades]
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
      {/* Left: Interactive Multi-Timeframe OHLCV Candles + SSE Live Sparkline Toggle */}
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100">
              {chartMode === 'candles' && !isPreDex
                ? 'OHLCV Candles & On-Chain Overlays'
                : 'Live Tick Sparkline & 5m Velocity'}
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            {!isPreDex && (
              <div className="inline-flex rounded bg-slate-900 border border-slate-800 p-0.5 text-[10.5px] font-mono">
                <button
                  type="button"
                  onClick={() => setChartMode('candles')}
                  className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                    chartMode === 'candles'
                      ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Candles
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('sparkline')}
                  className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                    chartMode === 'sparkline'
                      ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  SSE Live
                </button>
              </div>
            )}
            <span
              className={`inline-flex items-center gap-1 text-[10.5px] font-mono px-1.5 py-0.5 rounded border ${
                isStreamConnected
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isStreamConnected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span>{isStreamConnected ? 'LIVE' : 'OFF'}</span>
            </span>
          </div>
        </div>

        {chartMode === 'candles' && !isPreDex ? (
          <OhlcvChartPanel
            chain={chain}
            pairAddress={pairAddress}
            symbol={symbol}
            currentPriceUsd={currentPriceUsd}
            trades={trades}
            smartWallets={smartWallets}
            kols={kols}
            activePaperTrade={activePaperTrade}
            invalidationPriceLevel={invalidationPriceLevel}
          />
        ) : sparkData ? (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-xs font-mono tabular-nums">
              <div className="flex items-center gap-2">
                <span className="text-slate-100 font-semibold">
                  {formatPriceUsd(sparkData.last)}
                </span>
                <span
                  className={
                    sparkData.deltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {sparkData.deltaPct >= 0 ? '+' : ''}
                  {sparkData.deltaPct.toFixed(2)}% session
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                5m Net:{' '}
                <strong
                  className={
                    sparkData.netFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {sparkData.netFlow >= 0 ? '+' : ''}
                  {sparkData.netFlow} txns
                </strong>
              </span>
            </div>

            <div className="bg-[#090E17] border border-slate-800 rounded-md p-2">
              <svg
                viewBox={`0 0 ${sparkData.width} ${sparkData.height}`}
                className="w-full h-[120px] overflow-visible"
                role="img"
                aria-label={`${symbol} live price tick chart`}
              >
                <defs>
                  <linearGradient id="as-spark-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={sparkData.deltaPct >= 0 ? '#10b981' : '#f43f5e'}
                      stopOpacity="0.28"
                    />
                    <stop
                      offset="100%"
                      stopColor={sparkData.deltaPct >= 0 ? '#10b981' : '#f43f5e'}
                      stopOpacity="0.0"
                    />
                  </linearGradient>
                </defs>
                <path d={sparkData.areaPath} fill="url(#as-spark-fill)" />
                <path
                  d={sparkData.linePath}
                  fill="none"
                  stroke={sparkData.deltaPct >= 0 ? '#34d399' : '#fb7185'}
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={sparkData.lastCoord.x}
                  cy={sparkData.lastCoord.y}
                  r="3"
                  fill={sparkData.deltaPct >= 0 ? '#34d399' : '#fb7185'}
                />
              </svg>
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 mt-1">
                <span>Low {formatPriceUsd(sparkData.min)}</span>
                <span>High {formatPriceUsd(sparkData.max)}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-[#090E17] border border-slate-800 rounded-md px-3 py-8 text-center text-xs text-slate-400">
            Streaming live DexScreener ticks every 6 seconds — sparkline renders automatically after 2 ticks arrive.
          </div>
        )}
      </section>

      {/* Right: Live Trade Tape with Smart Wallet / KOL / Whale Attribution */}
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100">
              Live Trade Tape
            </h3>
            <span className="text-[10.5px] font-mono text-slate-400 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800">
              {tapeSource === 'helius-enhanced'
                ? 'Helius Enhanced'
                : tapeSource === 'geckoterminal'
                  ? 'GeckoTerminal'
                  : 'Waiting'}
            </span>
          </div>
          <button
            type="button"
            onClick={onRefreshTape}
            disabled={isRefreshingTape}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-700 hover:text-slate-100 rounded disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isRefreshingTape ? 'animate-spin text-emerald-400' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="bg-[#090E17] border border-slate-800 rounded-md overflow-hidden max-h-[208px] overflow-y-auto">
          {sortedTrades.length === 0 ? (
            <div className="px-3 py-5 text-center text-xs text-slate-400">
              {chain === 'solana'
                ? 'No recent swaps returned yet. Add a free Helius key in Settings for instant Solana Enhanced swap tape.'
                : 'No recent pool trades returned by GeckoTerminal yet.'}
            </div>
          ) : (
            <table className="w-full text-left font-mono text-[11px] tabular-nums">
              <thead className="bg-slate-900/90 text-slate-500 border-b border-slate-800 sticky top-0">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Time</th>
                  <th className="px-2 py-1.5 font-medium">Side</th>
                  <th className="px-2 py-1.5 font-medium text-right">Size</th>
                  <th className="px-2.5 py-1.5 font-medium">Wallet / Tag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {sortedTrades.map((tr, idx) => {
                  const key = tr.wallet.toLowerCase();
                  const sw = smartMap.get(key);
                  const kol = kolMap.get(key);
                  const isWhale = tr.amountUsd >= 2_500;
                  const timeStr = new Date(tr.timestampMs).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });

                  return (
                    <tr
                      key={`${tr.txHash ?? tr.wallet}-${tr.timestampMs}-${idx}`}
                      className={
                        sw
                          ? 'bg-emerald-950/25'
                          : kol
                            ? 'bg-amber-950/25'
                            : 'hover:bg-slate-900/50'
                      }
                    >
                      <td className="px-2.5 py-1.5 text-slate-400 whitespace-nowrap">
                        {timeStr}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            tr.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {tr.side === 'buy' ? 'BUY' : 'SELL'}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-200 whitespace-nowrap">
                        {tr.amountUsd > 0
                          ? formatUsdCompact(tr.amountUsd)
                          : tr.amountNative
                            ? `${tr.amountNative.toFixed(2)} SOL`
                            : '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-300 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectWallet(tr.wallet, chain)}
                            title="Open Wallet X-Ray"
                            className="hover:text-emerald-300 underline decoration-slate-700 hover:decoration-emerald-400 transition-colors cursor-pointer"
                          >
                            {truncateAddress(tr.wallet)}
                          </button>
                          {sw && (
                            <span className="px-1 py-0.2 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9.5px] font-semibold">
                              SMART: {sw.alias.slice(0, 12)}
                            </span>
                          )}
                          {kol && (
                            <span className="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[9.5px] font-semibold">
                              KOL: {kol.name.slice(0, 10)}
                            </span>
                          )}
                          {!sw && !kol && isWhale && (
                            <span className="px-1 py-0.2 rounded bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[9.5px]">
                              WHALE
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
