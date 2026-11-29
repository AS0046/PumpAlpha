import React from 'react';
import { ArrowLeft, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuditedTokenRecord } from '../types/alphascope.ts';
import {
  formatChainShort,
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
} from '../lib/format.ts';

interface CompareCoinsViewProps {
  records: [AuditedTokenRecord, AuditedTokenRecord];
  onCloseCompare: () => void;
  onSelectSingle: (record: AuditedTokenRecord) => void;
}

export const CompareCoinsView: React.FC<CompareCoinsViewProps> = ({
  records,
  onCloseCompare,
  onSelectSingle,
}) => {
  const [left, right] = records;

  return (
    <main className="flex-1 overflow-y-auto bg-[#090E17] p-4 sm:p-5 space-y-4">
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-4 py-3 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-100">
            Side-by-Side Signal Comparison
          </h1>
          <p className="text-xs text-slate-400">
            Comparing smart-wallet backing, contract security, entropy, and invalidation structure between two scanned coins.
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseCompare}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-md hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Exit Compare</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {[left, right].map((rec) => {
          const {
            token,
            heuristics,
            signal,
            security,
            forensics,
            smartWalletMatches = [],
            historicalAnalogs = [],
          } = rec;
          const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
          const topAnalog = historicalAnalogs[0];

          return (
            <section
              key={`${token.chain}:${token.address}`}
              className="bg-[#0F172A] border border-slate-800/90 rounded-lg overflow-hidden flex flex-col"
            >
              <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-50 truncate">
                      {token.symbol}
                    </h2>
                    <span className="text-xs font-mono text-slate-400">
                      {formatChainShort(token.chain)}
                    </span>
                    {heuristics.isHighRisk ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-semibold">
                        HIGH RISK
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-semibold">
                        PASS
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 truncate">{token.name}</div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-[11px] text-slate-400">Confidence</div>
                    <div className="text-lg font-bold text-emerald-400 leading-none">
                      {signal ? `${signal.confidenceScore}/100` : 'N/A'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSingle(rec)}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded hover:border-emerald-500/50 cursor-pointer"
                  >
                    Open Full
                  </button>
                </div>
              </div>

              {/* Metrics Comparison Grid */}
              <div className="p-4 border-b border-slate-800/80 grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
                <div className="bg-[#090E17] border border-slate-800 rounded p-2">
                  <div className="text-[10px] text-slate-500">Price / 24h</div>
                  <div className="text-slate-100 mt-0.5">{formatPriceUsd(token.priceUsd)}</div>
                  <div className={token.priceChange.h24 >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {formatPercent(token.priceChange.h24)}
                  </div>
                </div>
                <div className="bg-[#090E17] border border-slate-800 rounded p-2">
                  <div className="text-[10px] text-slate-500">MCap / Liq</div>
                  <div className="text-slate-100 mt-0.5">{formatUsdCompact(mcap)}</div>
                  <div className="text-slate-400">{formatUsdCompact(token.liquidityUsd)}</div>
                </div>
                <div className="bg-[#090E17] border border-slate-800 rounded p-2">
                  <div className="text-[10px] text-slate-500">Demand / Entropy</div>
                  <div className="text-emerald-400 mt-0.5">{heuristics.genuineDemandScore}/100</div>
                  <div className="text-slate-300">
                    Ent {heuristics.demandBreakdown.buySizeEntropyScore.toFixed(2)}
                  </div>
                </div>
                <div className="bg-[#090E17] border border-slate-800 rounded p-2">
                  <div className="text-[10px] text-slate-500">Contract Sec</div>
                  <div className="mt-0.5 flex items-center gap-1">
                    {security?.status === 'Clean' ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="w-3 h-3 text-amber-400" />
                    )}
                    <span className="text-slate-200 truncate">
                      {security?.status ?? 'Unchecked'}
                    </span>
                  </div>
                </div>
                <div className="bg-[#090E17] border border-slate-800 rounded p-2">
                  <div className="text-[10px] text-slate-500">Top-10 / Cluster</div>
                  <div className="text-slate-100 mt-0.5">
                    {forensics?.top10NonLpPct !== null && forensics?.top10NonLpPct !== undefined
                      ? `${forensics.top10NonLpPct.toFixed(1)}%`
                      : 'N/A'}
                  </div>
                  <div className={forensics?.insiderClusterWarning ? 'text-rose-400' : 'text-emerald-400'}>
                    {forensics?.insiderClusterWarning ? 'Cluster Flag' : 'No Cluster'}
                  </div>
                </div>
                <div className="bg-[#090E17] border border-slate-800 rounded p-2">
                  <div className="text-[10px] text-slate-500">Smart Wallets</div>
                  <div className="text-emerald-300 mt-0.5 font-semibold">
                    {smartWalletMatches.length} Matched
                  </div>
                  <div className="text-slate-400 truncate">
                    {signal?.kolPreShill?.status ?? 'No KOL data'}
                  </div>
                </div>
              </div>

              {/* Classification & Analog */}
              <div className="p-4 border-b border-slate-800/80 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-mono">
                    {signal?.verdict ?? 'Pending Audit'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                    {signal?.horizonClassification ?? heuristics.tradeHorizon}
                  </span>
                </div>
                {topAnalog && (
                  <p className="text-slate-300">
                    <span className="font-mono text-emerald-400 font-semibold">
                      {topAnalog.similarityPct}% Analog:
                    </span>{' '}
                    {topAnalog.benchmark.coinName} ({topAnalog.benchmark.outcomeType})
                  </p>
                )}
              </div>

              {/* Evidence, Risks & Invalidation */}
              <div className="p-4 space-y-3 text-xs flex-1">
                <div>
                  <div className="font-semibold text-emerald-300 mb-1">Hard Evidence</div>
                  <ul className="space-y-1 text-slate-300">
                    {(signal?.hardEvidence ?? ['Run Gemini audit to populate evidence.'])
                      .slice(0, 3)
                      .map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))}
                  </ul>
                </div>

                <div>
                  <div className="font-semibold text-rose-300 mb-1">Risks & Red Flags</div>
                  <ul className="space-y-1 text-slate-300">
                    {(signal?.risksAndRedFlags ?? ['No Gemini risk report yet.'])
                      .slice(0, 3)
                      .map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))}
                  </ul>
                </div>

                {signal && (
                  <div className="bg-rose-950/20 border border-rose-500/30 rounded p-2.5">
                    <div className="font-semibold text-rose-300 mb-0.5">
                      Invalidation Trigger
                    </div>
                    <p className="text-slate-200">{signal.invalidationTrigger.summary}</p>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
};
