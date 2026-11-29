import React from 'react';
import type {
  OnChainForensics,
  QuantitativeHeuristics,
  TokenMarketData,
} from '../types/alphascope.ts';
import { formatPercent, formatUsdCompact } from '../lib/format.ts';

interface OrderFlowBarsProps {
  token: TokenMarketData;
  heuristics: QuantitativeHeuristics;
  forensics?: OnChainForensics | null;
}

interface RowSpec {
  label: string;
  buys: number;
  sells: number;
  volume: number;
  priceChange: number;
}

export const OrderFlowBars: React.FC<OrderFlowBarsProps> = ({
  token,
  heuristics,
  forensics,
}) => {
  const rows: RowSpec[] = [
    {
      label: '5m',
      buys: token.txns.m5.buys,
      sells: token.txns.m5.sells,
      volume: token.volume.m5,
      priceChange: token.priceChange.m5,
    },
    {
      label: '1h',
      buys: token.txns.h1.buys,
      sells: token.txns.h1.sells,
      volume: token.volume.h1,
      priceChange: token.priceChange.h1,
    },
    {
      label: '24h',
      buys: token.txns.h24.buys,
      sells: token.txns.h24.sells,
      volume: token.volume.h24,
      priceChange: token.priceChange.h24,
    },
  ];

  const { demandBreakdown } = heuristics;
  const entropy = forensics?.buySizeEntropy;
  const entropyScore = demandBreakdown.buySizeEntropyScore;
  const organicScore = demandBreakdown.organicVsBotScore;

  const entropyColor =
    entropyScore >= 0.65
      ? 'text-emerald-400'
      : entropyScore >= 0.4
        ? 'text-amber-400'
        : 'text-rose-400';

  const meterFill =
    organicScore >= 65
      ? 'bg-emerald-500'
      : organicScore >= 42
        ? 'bg-amber-500'
        : 'bg-rose-500';

  return (
    <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-3.5">
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Order Flow — Buy vs. Sell Pressure
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            Buy/Sell Vol {demandBreakdown.buySellVolumeRatio.toFixed(2)}x
          </span>
        </div>

        <div className="space-y-2.5">
          {rows.map((row) => {
            const total = row.buys + row.sells;
            const buyPct = total > 0 ? (row.buys / total) * 100 : 50;
            const sellPct = 100 - buyPct;
            const deltaColor =
              row.priceChange > 0
                ? 'text-emerald-400'
                : row.priceChange < 0
                  ? 'text-rose-400'
                  : 'text-slate-400';

            return (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="w-7 font-semibold text-slate-200">{row.label}</span>
                    <span className="text-emerald-400">{row.buys.toLocaleString()}B</span>
                    <span className="text-slate-600">/</span>
                    <span className="text-rose-400">{row.sells.toLocaleString()}S</span>
                    <span className="text-slate-500">({buyPct.toFixed(0)}%)</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-slate-300">{formatUsdCompact(row.volume)}</span>
                    <span className={`w-14 text-right font-medium ${deltaColor}`}>
                      {formatPercent(row.priceChange)}
                    </span>
                  </div>
                </div>

                <div
                  className="h-2 w-full rounded bg-slate-900 overflow-hidden flex gap-0.5"
                  role="img"
                  aria-label={`${row.label} buy share ${buyPct.toFixed(0)} percent`}
                >
                  <div
                    className="h-full bg-emerald-500/90 transition-all duration-200"
                    style={{ width: `${buyPct}%` }}
                  />
                  <div
                    className="h-full bg-rose-500/85 transition-all duration-200"
                    style={{ width: `${sellPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Organic Demand vs. Bot Wash Score Meter (Buy-Size Entropy) */}
      <div className="pt-3 border-t border-slate-800/80 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-200">
            Organic Demand vs. Bot Wash Score
          </span>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className={`font-semibold ${entropyColor}`}>
              Entropy {entropyScore.toFixed(2)}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-200 font-semibold">{organicScore}/100</span>
          </div>
        </div>

        <div className="h-2 w-full rounded bg-slate-900 overflow-hidden">
          <div
            className={`h-full transition-all duration-200 ${meterFill}`}
            style={{ width: `${organicScore}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
          <span>
            {entropy?.classification ?? 'Estimated'} · Avg $
            {demandBreakdown.avgTradeSizeUsd.toLocaleString('en-US', {
              maximumFractionDigits: 0,
            })}
          </span>
          <span>
            {entropy && entropy.sampleCount > 0
              ? `Tape: ${entropy.sampleCount} buys (${entropy.uniqueBuyersSampled} wallets, ${Math.round(entropy.repetitionRatio * 100)}% repeat)`
              : token.txns.h24.buyers !== undefined
                ? `24h Wallets: ${token.txns.h24.buyers}B / ${token.txns.h24.sellers ?? 0}S`
                : `Bot Risk: ${demandBreakdown.botSpamRisk}`}
          </span>
        </div>
      </div>
    </div>
  );
};
