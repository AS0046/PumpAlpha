import React from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import type {
  ContractSecurityReport,
  GeminiSignalReport,
  SignalVerdict,
  SmartWalletMatch,
} from '../types/alphascope.ts';
import { formatUsdCompact, isSafeHttpUrl } from '../lib/format.ts';
import { ExternalAppLink } from './ExternalAppLink.tsx';

interface ExplainableSignalCardProps {
  signal: GeminiSignalReport | null;
  security?: ContractSecurityReport | null;
  smartWalletMatches: SmartWalletMatch[];
  isLoading: boolean;
  error: string | null;
  onRunAudit: () => void;
}

function getVerdictStyle(verdict: SignalVerdict): string {
  switch (verdict) {
    case 'STRONG BUY SETUP':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
    case 'SPECULATIVE WATCH':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    case 'MOMENTUM SCALP ONLY':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    case 'AVOID / HIGH RISK':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  }
}

function getConfidenceColor(score: number): string {
  if (score >= 70) return 'text-emerald-400';
  if (score >= 45) return 'text-amber-400';
  return 'text-rose-400';
}

function renderSecurityBadge(security?: ContractSecurityReport | null) {
  if (!security || security.status === 'Unavailable') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-400 text-[11px] font-mono">
        Contract: Unchecked
      </span>
    );
  }
  if (security.status === 'Clean') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 text-emerald-300 text-[11px] font-mono font-semibold">
        <ShieldCheck className="w-3.5 h-3.5" />
        Contract: Clean ({security.provider.toUpperCase()})
      </span>
    );
  }
  if (security.status === 'Warning') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/40 bg-amber-500/15 text-amber-300 text-[11px] font-mono font-semibold">
        <AlertTriangle className="w-3.5 h-3.5" />
        Contract: Warning ({security.flags.length})
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500/50 bg-rose-500/15 text-rose-300 text-[11px] font-mono font-semibold">
      <ShieldAlert className="w-3.5 h-3.5" />
      Contract: Critical Trap
    </span>
  );
}

export const ExplainableSignalCard: React.FC<ExplainableSignalCardProps> = ({
  signal,
  security,
  smartWalletMatches,
  isLoading,
  error,
  onRunAudit,
}) => {
  if (isLoading) {
    return (
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin" />
            <h3 className="text-sm font-semibold text-slate-100">
              Running Search-Grounded Explainability Audit
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {renderSecurityBadge(security)}
            <span className="text-xs font-mono text-slate-400">
              gemini-4-hydrogen · Google Search
            </span>
          </div>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Synthesizing contract security, smart-wallet pedigree, buy-size entropy, historical analogs, and earliest X/Twitter & Telegram callout timing.
        </p>
        <div className="space-y-3 animate-pulse">
          <div className="h-10 bg-slate-800/80 rounded-md w-full" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="h-28 bg-slate-800/60 rounded-md" />
            <div className="h-28 bg-slate-800/60 rounded-md" />
          </div>
          <div className="h-20 bg-slate-800/60 rounded-md" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="bg-[#0F172A] border border-rose-500/40 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <h3 className="text-sm font-semibold">
              Explainability Engine Unavailable
            </h3>
          </div>
          {renderSecurityBadge(security)}
        </div>
        <div className="flex items-start justify-between gap-4">
          <p className="text-sm text-slate-300 leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={onRunAudit}
            className="px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry Audit
          </button>
        </div>
      </section>
    );
  }

  if (!signal) {
    return (
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-semibold text-slate-100">
              Explainable Signal Card
            </h3>
            {renderSecurityBadge(security)}
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Run Gemini 4 Flash with Google Search grounding to verify X/Twitter narrative timing, cross-reference historical analogs, and generate an exit invalidation trigger.
          </p>
        </div>
        <button
          type="button"
          onClick={onRunAudit}
          className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Generate Signal
        </button>
      </section>
    );
  }

  const isMoonshot = signal.horizonClassification.includes('Moonshot');

  return (
    <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg overflow-hidden">
      {/* Section 1: Verdict, Contract Security Badge & Confidence Score + Horizon Badge */}
      <div className="p-4 sm:p-5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-mono font-semibold tracking-tight ${getVerdictStyle(signal.verdict)}`}
            >
              {signal.verdict}
            </span>
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-medium ${
                isMoonshot
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              {signal.horizonClassification}
            </span>
            {renderSecurityBadge(security)}
          </div>

          <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
            {signal.narrativeSummary}
          </p>

          {signal.confidencePenaltyReason && (
            <p className="text-[11px] font-mono text-amber-300/90">
              Confidence Adjusted: {signal.confidencePenaltyReason}
            </p>
          )}
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <div className="text-xs text-slate-400">Confidence</div>
            <div className="font-mono tabular-nums text-2xl font-bold leading-none mt-0.5">
              <span className={getConfidenceColor(signal.confidenceScore)}>
                {signal.confidenceScore}
              </span>
              <span className="text-xs text-slate-500 font-normal">/100</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onRunAudit}
            title="Re-run Gemini search-grounded audit"
            className="p-2 text-slate-400 hover:text-slate-100 bg-slate-900 border border-slate-800 rounded-md hover:border-slate-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sections 2 & 3: Hard Evidence vs Risks & Red Flags */}
      <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-800/80 border-b border-slate-800/80">
        {/* Section 2: Hard Evidence (including highlighted Smart Wallet Pedigree matches) */}
        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <h4 className="text-xs font-semibold text-slate-200 tracking-wide">
              Hard Evidence
            </h4>
          </div>

          {smartWalletMatches.length > 0 && (
            <div className="bg-emerald-950/25 border border-emerald-500/35 rounded-md p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Award className="w-3.5 h-3.5 shrink-0" />
                <span>Tracked Smart-Wallet Pedigree Detected ({smartWalletMatches.length})</span>
              </div>
              <div className="space-y-1.5">
                {smartWalletMatches.map((m) => (
                  <div key={m.wallet.id} className="text-xs text-slate-200 leading-snug">
                    <span className="font-semibold text-emerald-300">{m.wallet.alias}</span>{' '}
                    <span className="font-mono text-[11px] text-slate-400">
                      ({m.role} · {m.wallet.winRatePct}% WR · {m.wallet.holdStyle}
                      {m.entryAmountUsd ? ` · ${formatUsdCompact(m.entryAmountUsd)}` : ''})
                    </span>
                    {m.wallet.winnersRecognized.length > 0 && (
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        Past winners: {m.wallet.winnersRecognized.slice(0, 3).join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <ul className="space-y-2 text-[13px] text-slate-300 leading-relaxed">
            {signal.hardEvidence.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono text-[11px] text-emerald-400/90 mt-0.5 shrink-0">
                  0{idx + 1}.
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Section 3: Risks & Red Flags (including on-chain Contract Security flags) */}
        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <h4 className="text-xs font-semibold text-slate-200 tracking-wide">
              Risks & Red Flags
            </h4>
          </div>

          {security && security.flags.length > 0 && (
            <div className="bg-rose-950/20 border border-rose-500/35 rounded-md p-3 space-y-1.5">
              <div className="text-[11px] font-mono font-semibold text-rose-300">
                On-Chain Contract Flags ({security.provider.toUpperCase()})
              </div>
              <div className="space-y-1">
                {security.flags.slice(0, 4).map((f) => (
                  <div key={f.code} className="text-xs text-slate-300 leading-snug">
                    <span
                      className={`font-mono text-[11px] font-semibold mr-1.5 ${
                        f.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'
                      }`}
                    >
                      [{f.label}]
                    </span>
                    <span>{f.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <ul className="space-y-2 text-[13px] text-slate-300 leading-relaxed">
            {signal.risksAndRedFlags.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono text-[11px] text-rose-400/90 mt-0.5 shrink-0">
                  0{idx + 1}.
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Section 4: Reasoning */}
      <div className="p-4 sm:p-5 border-b border-slate-800/80">
        <h4 className="text-xs font-semibold text-slate-200 mb-1.5">
          Thesis Reasoning
        </h4>
        <p className="text-[13.5px] text-slate-300 leading-relaxed">
          {signal.reasoning}
        </p>
      </div>

      {/* Section 5: Thesis Invalidation Trigger */}
      <div className="p-4 sm:p-5 bg-rose-950/15">
        <div className="flex items-center gap-2 mb-2">
          <Target className="w-4 h-4 text-rose-400 shrink-0" />
          <h4 className="text-xs font-semibold text-rose-300">
            Thesis Invalidation Trigger — Immediate Exit Conditions
          </h4>
        </div>
        <p className="text-[13px] text-slate-200 font-medium mb-3">
          {signal.invalidationTrigger.summary}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#0B111E] border border-rose-500/25 rounded-md p-2.5">
            <div className="text-slate-400 mb-0.5">Price Invalidation</div>
            <div className="font-mono text-slate-100 leading-snug">
              {signal.invalidationTrigger.priceLevel}
            </div>
          </div>
          <div className="bg-[#0B111E] border border-rose-500/25 rounded-md p-2.5">
            <div className="text-slate-400 mb-0.5">Liquidity Floor</div>
            <div className="font-mono text-slate-100 leading-snug">
              {signal.invalidationTrigger.liquidityThreshold}
            </div>
          </div>
          <div className="bg-[#0B111E] border border-rose-500/25 rounded-md p-2.5">
            <div className="text-slate-400 mb-0.5">Order-Flow Trigger</div>
            <div className="font-mono text-slate-100 leading-snug">
              {signal.invalidationTrigger.flowCondition}
            </div>
          </div>
        </div>

        {/* Verified Google Search Grounding Sources */}
        {signal.groundingSources.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span className="text-slate-400 shrink-0">Search Sources:</span>
            {signal.groundingSources.map((src, idx) =>
              isSafeHttpUrl(src.url) ? (
                <ExternalAppLink
                  key={idx}
                  url={src.url}
                  className="inline-flex items-center gap-1 text-emerald-400/90 hover:text-emerald-300 underline-offset-2 hover:underline max-w-[240px] truncate"
                >
                  <span className="truncate">{src.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </ExternalAppLink>
              ) : null
            )}
          </div>
        )}
      </div>
    </section>
  );
};
