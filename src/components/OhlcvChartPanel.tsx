import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CandlestickChart, RefreshCw } from 'lucide-react';
import type {
  EarlyBuyerRecord,
  KolEntry,
  OhlcvCandle,
  PaperTradeEntry,
  SmartWalletEntry,
  SupportedChain,
} from '../types/alphascope.ts';
import { formatPriceUsd, formatUsdCompact } from '../lib/format.ts';

type Timeframe = '1m' | '5m' | '15m';

interface OhlcvChartPanelProps {
  chain: SupportedChain;
  pairAddress: string;
  symbol: string;
  currentPriceUsd: number;
  trades: EarlyBuyerRecord[];
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  activePaperTrade?: PaperTradeEntry | null;
  invalidationPriceLevel?: string | null;
}

function parseNumericPriceLevel(
  raw: string | null | undefined,
  currentPrice: number
): number | null {
  if (!raw || currentPrice <= 0) return null;
  const match = raw.match(/\$\s*([0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?)/i);
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  // Sanity guard: ignore market-cap dollar numbers (e.g., $150,000) mistaken for token price
  if (val > currentPrice * 4 || val < currentPrice * 0.05) return null;
  return val;
}

export const OhlcvChartPanel: React.FC<OhlcvChartPanelProps> = ({
  chain,
  pairAddress,
  symbol,
  currentPriceUsd,
  trades,
  smartWallets,
  kols,
  activePaperTrade,
  invalidationPriceLevel,
}) => {
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const fetchCandles = useCallback(async () => {
    if (!pairAddress || pairAddress.length < 16) {
      setCandles([]);
      return;
    }
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        chain,
        pairAddress,
        timeframe,
      });
      const res = await fetch(`/api/tokens/ohlcv?${params.toString()}`);
      if (!res.ok) {
        setCandles([]);
        return;
      }
      const data = (await res.json()) as { candles?: OhlcvCandle[] };
      setCandles(Array.isArray(data.candles) ? data.candles : []);
    } catch {
      setCandles([]);
    } finally {
      setIsLoading(false);
    }
  }, [chain, pairAddress, timeframe]);

  useEffect(() => {
    void fetchCandles();
  }, [fetchCandles]);

  const smartSet = useMemo(
    () => new Set(smartWallets.map((w) => w.address.toLowerCase())),
    [smartWallets]
  );
  const kolSet = useMemo(() => {
    const s = new Set<string>();
    for (const k of kols) {
      for (const w of k.wallets) s.add(w.toLowerCase());
    }
    return s;
  }, [kols]);

  const invalidationPrice = useMemo(
    () => parseNumericPriceLevel(invalidationPriceLevel, currentPriceUsd),
    [invalidationPriceLevel, currentPriceUsd]
  );

  const entryPrice =
    activePaperTrade && activePaperTrade.entryPriceUsd > 0
      ? activePaperTrade.entryPriceUsd
      : null;

  // Map Smart Wallet & KOL trades onto nearest candle bucket
  const markersByIndex = useMemo(() => {
    const map = new Map<
      number,
      Array<{ kind: 'smart' | 'kol'; side: 'buy' | 'sell' }>
    >();
    if (candles.length === 0 || trades.length === 0) return map;

    const bucketMs =
      timeframe === '1m' ? 60_000 : timeframe === '15m' ? 900_000 : 300_000;

    for (const tr of trades) {
      const lower = tr.wallet.toLowerCase();
      const kind: 'smart' | 'kol' | null = smartSet.has(lower)
        ? 'smart'
        : kolSet.has(lower)
          ? 'kol'
          : null;
      if (!kind) continue;

      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < candles.length; i++) {
        const dist = Math.abs(candles[i].timestampMs - tr.timestampMs);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      if (bestIdx !== -1 && bestDist <= bucketMs * 3) {
        const list = map.get(bestIdx) ?? [];
        if (list.length < 2) {
          list.push({ kind, side: tr.side });
          map.set(bestIdx, list);
        }
      }
    }
    return map;
  }, [candles, kolSet, smartSet, timeframe, trades]);

  const chart = useMemo(() => {
    if (candles.length < 2) return null;
    const visible = candles.slice(-48);
    const offset = candles.length - visible.length;

    const width = 460;
    const priceHeight = 122;
    const volHeight = 28;
    const totalHeight = priceHeight + volHeight + 8;
    const padX = 8;
    const padTop = 10;
    const padBottom = 6;

    const lows = visible.map((c) => c.low);
    const highs = visible.map((c) => c.high);
    if (entryPrice) {
      lows.push(entryPrice);
      highs.push(entryPrice);
    }
    if (invalidationPrice) {
      lows.push(invalidationPrice);
      highs.push(invalidationPrice);
    }

    const minP = Math.min(...lows);
    const maxP = Math.max(...highs);
    const rangeP = maxP - minP || minP * 0.01 || 1;
    const maxVol = Math.max(1, ...visible.map((c) => c.volumeUsd));

    const slotW = (width - padX * 2) / visible.length;
    const bodyW = Math.max(2.5, Math.min(8, slotW * 0.62));

    const yForPrice = (p: number) =>
      padTop +
      (1 - (p - minP) / rangeP) * (priceHeight - padTop - padBottom);

    const bars = visible.map((c, idx) => {
      const cx = padX + idx * slotW + slotW / 2;
      const isUp = c.close >= c.open;
      const yHigh = yForPrice(c.high);
      const yLow = yForPrice(c.low);
      const yOpen = yForPrice(c.open);
      const yClose = yForPrice(c.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.2, Math.abs(yClose - yOpen));
      const vH = Math.max(1, (c.volumeUsd / maxVol) * (volHeight - 4));
      const vTop = priceHeight + 4 + (volHeight - vH);
      const markers = markersByIndex.get(idx + offset) ?? [];

      return {
        idx,
        cx,
        isUp,
        yHigh,
        yLow,
        bodyTop,
        bodyH,
        vTop,
        vH,
        candle: c,
        markers,
      };
    });

    return {
      width,
      priceHeight,
      totalHeight,
      bodyW,
      minP,
      maxP,
      bars,
      entryY: entryPrice ? yForPrice(entryPrice) : null,
      invalidationY: invalidationPrice ? yForPrice(invalidationPrice) : null,
    };
  }, [candles, entryPrice, invalidationPrice, markersByIndex]);

  const activeBar =
    chart && hoverIdx !== null && chart.bars[hoverIdx]
      ? chart.bars[hoverIdx]
      : chart
        ? chart.bars[chart.bars.length - 1]
        : null;

  return (
    <div className="space-y-2">
      {/* Controls & Live OHLCV Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
        <div className="flex items-center gap-1">
          {(['1m', '5m', '15m'] as Timeframe[]).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                timeframe === tf
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 font-semibold'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {tf}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void fetchCandles()}
            disabled={isLoading}
            title="Refresh OHLCV candles"
            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
        </div>

        {activeBar ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-slate-400">
            <span>
              O <strong className="text-slate-200">{formatPriceUsd(activeBar.candle.open)}</strong>
            </span>
            <span>
              H <strong className="text-emerald-300">{formatPriceUsd(activeBar.candle.high)}</strong>
            </span>
            <span>
              L <strong className="text-rose-300">{formatPriceUsd(activeBar.candle.low)}</strong>
            </span>
            <span>
              C{' '}
              <strong
                className={activeBar.isUp ? 'text-emerald-400' : 'text-rose-400'}
              >
                {formatPriceUsd(activeBar.candle.close)}
              </strong>
            </span>
            <span>
              V <strong className="text-slate-300">{formatUsdCompact(activeBar.candle.volumeUsd)}</strong>
            </span>
          </div>
        ) : (
          <span className="text-[10.5px] text-slate-500">GeckoTerminal OHLCV</span>
        )}
      </div>

      {/* Candlestick SVG Canvas */}
      <div className="bg-[#090E17] border border-slate-800 rounded-md p-2">
        {isLoading && candles.length === 0 ? (
          <div className="h-[158px] flex items-center justify-center text-xs font-mono text-slate-400 gap-2">
            <CandlestickChart className="w-4 h-4 text-emerald-400 animate-pulse" />
            <span>Loading {timeframe} candles for ${symbol}...</span>
          </div>
        ) : !chart ? (
          <div className="h-[158px] flex items-center justify-center text-xs text-slate-400 text-center px-4">
            No {timeframe} OHLCV pool candles returned yet (new pair or pre-DEX bonding curve). Switch to SSE Sparkline for 6s live ticks.
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${chart.width} ${chart.totalHeight}`}
              className="w-full h-[158px] overflow-visible select-none"
              onMouseLeave={() => setHoverIdx(null)}
              role="img"
              aria-label={`${symbol} ${timeframe} candlestick chart`}
            >
              {/* Subtle horizontal grid */}
              <line
                x1="0"
                y1={chart.priceHeight * 0.25}
                x2={chart.width}
                y2={chart.priceHeight * 0.25}
                stroke="#1e293b"
                strokeWidth="0.6"
                strokeDasharray="2 3"
              />
              <line
                x1="0"
                y1={chart.priceHeight * 0.65}
                x2={chart.width}
                y2={chart.priceHeight * 0.65}
                stroke="#1e293b"
                strokeWidth="0.6"
                strokeDasharray="2 3"
              />
              <line
                x1="0"
                y1={chart.priceHeight + 2}
                x2={chart.width}
                y2={chart.priceHeight + 2}
                stroke="#1e293b"
                strokeWidth="0.8"
              />

              {/* Paper-Trade Entry Horizontal Overlay */}
              {chart.entryY !== null && entryPrice !== null && (
                <g>
                  <line
                    x1="0"
                    y1={chart.entryY}
                    x2={chart.width}
                    y2={chart.entryY}
                    stroke="#38bdf8"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={chart.width - 4}
                    y={Math.max(10, chart.entryY - 3)}
                    textAnchor="end"
                    fill="#38bdf8"
                    fontSize="8.5"
                    fontFamily="monospace"
                  >
                    ENTRY {formatPriceUsd(entryPrice)}
                  </text>
                </g>
              )}

              {/* AI Thesis Invalidation Price Horizontal Overlay */}
              {chart.invalidationY !== null && invalidationPrice !== null && (
                <g>
                  <line
                    x1="0"
                    y1={chart.invalidationY}
                    x2={chart.width}
                    y2={chart.invalidationY}
                    stroke="#fb7185"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={4}
                    y={Math.min(chart.priceHeight - 3, chart.invalidationY - 3)}
                    textAnchor="start"
                    fill="#fda4af"
                    fontSize="8.5"
                    fontFamily="monospace"
                  >
                    INVALIDATE {formatPriceUsd(invalidationPrice)}
                  </text>
                </g>
              )}

              {/* Candles + Volume + Smart/KOL On-Chain Markers */}
              {chart.bars.map((bar) => {
                const color = bar.isUp ? '#34d399' : '#fb7185';
                const isHovered = hoverIdx === bar.idx;
                return (
                  <g
                    key={bar.candle.timestampMs}
                    onMouseEnter={() => setHoverIdx(bar.idx)}
                    className="cursor-crosshair"
                  >
                    {isHovered && (
                      <line
                        x1={bar.cx}
                        y1={0}
                        x2={bar.cx}
                        y2={chart.totalHeight}
                        stroke="#475569"
                        strokeWidth="0.8"
                        strokeDasharray="2 2"
                      />
                    )}
                    {/* Invisible hover hit column */}
                    <rect
                      x={bar.cx - Math.max(4, chart.bodyW)}
                      y={0}
                      width={Math.max(8, chart.bodyW * 2)}
                      height={chart.totalHeight}
                      fill="transparent"
                    />
                    {/* Wick */}
                    <line
                      x1={bar.cx}
                      y1={bar.yHigh}
                      x2={bar.cx}
                      y2={bar.yLow}
                      stroke={color}
                      strokeWidth="1.1"
                    />
                    {/* Body */}
                    <rect
                      x={bar.cx - chart.bodyW / 2}
                      y={bar.bodyTop}
                      width={chart.bodyW}
                      height={bar.bodyH}
                      rx="0.6"
                      fill={color}
                      fillOpacity={bar.isUp ? 0.92 : 0.88}
                    />
                    {/* Volume bar */}
                    <rect
                      x={bar.cx - chart.bodyW / 2}
                      y={bar.vTop}
                      width={chart.bodyW}
                      height={bar.vH}
                      fill={color}
                      fillOpacity="0.32"
                    />
                    {/* On-Chain Smart Wallet (S) & KOL (K) Overlay Markers */}
                    {bar.markers.map((m, mIdx) => {
                      const markerY =
                        m.side === 'buy'
                          ? Math.min(chart.priceHeight - 5, bar.yLow + 8 + mIdx * 9)
                          : Math.max(8, bar.yHigh - 7 - mIdx * 9);
                      const fill =
                        m.side === 'sell'
                          ? '#f43f5e'
                          : m.kind === 'smart'
                            ? '#10b981'
                            : '#f59e0b';
                      return (
                        <g key={`${bar.idx}-${mIdx}`}>
                          <circle cx={bar.cx} cy={markerY} r="4.8" fill={fill} />
                          <text
                            x={bar.cx}
                            y={markerY + 2.7}
                            textAnchor="middle"
                            fill="#090E17"
                            fontSize="7"
                            fontWeight="700"
                            fontFamily="monospace"
                          >
                            {m.kind === 'smart' ? 'S' : 'K'}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-500 mt-1">
              <div className="flex items-center gap-2.5">
                <span>Low {formatPriceUsd(chart.minP)}</span>
                <span>High {formatPriceUsd(chart.maxP)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Smart (S)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  KOL (K)
                </span>
                {entryPrice && (
                  <span className="text-sky-400">Entry Line</span>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
