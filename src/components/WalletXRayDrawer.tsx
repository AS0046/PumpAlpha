import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type {
  KolEntry,
  SmartWalletEntry,
  SupportedChain,
  WalletXRayReport,
} from '../types/alphascope.ts';
import {
  formatUsdCompact,
  isSafeHttpUrl,
  truncateAddress,
} from '../lib/format.ts';
import { ExternalAppLink } from './ExternalAppLink.tsx';

interface WalletXRayDrawerProps {
  target: { address: string; chain: SupportedChain } | null;
  onClose: () => void;
  buildRpcHeaders: () => Record<string, string>;
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  onAddSmartWallet: (address: string, chain: SupportedChain, alias?: string) => void;
  onTagAsKol: (address: string, name?: string) => void;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onInspectWallet: (address: string, chain: SupportedChain) => void;
  onOpenOnChainSettings: () => void;
}

function getExplorerWalletUrl(address: string, chain: SupportedChain): string {
  const enc = encodeURIComponent(address);
  switch (chain) {
    case 'solana':
      return `https://solscan.io/account/${enc}`;
    case 'base':
      return `https://basescan.org/address/${enc}`;
    case 'ethereum':
      return `https://etherscan.io/address/${enc}`;
    case 'bsc':
      return `https://bscscan.com/address/${enc}`;
  }
}

export const WalletXRayDrawer: React.FC<WalletXRayDrawerProps> = ({
  target,
  onClose,
  buildRpcHeaders,
  smartWallets,
  kols,
  onAddSmartWallet,
  onTagAsKol,
  onAuditToken,
  onInspectWallet,
  onOpenOnChainSettings,
}) => {
  const [report, setReport] = useState<WalletXRayReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadXRay = useCallback(async () => {
    if (!target) return;
    setIsLoading(true);
    setError(null);
    setReport(null);
    try {
      const res = await fetch('/api/wallet/xray', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildRpcHeaders(),
        },
        body: JSON.stringify({
          address: target.address,
          chain: target.chain,
        }),
      });
      const data = (await res.json()) as WalletXRayReport & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Wallet X-Ray lookup failed.');
      }
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to profile wallet.');
    } finally {
      setIsLoading(false);
    }
  }, [buildRpcHeaders, target]);

  useEffect(() => {
    if (target) {
      void loadXRay();
    }
  }, [loadXRay, target]);

  if (!target) return null;

  const lower = target.address.toLowerCase();
  const matchedSmart = smartWallets.find((w) => w.address.toLowerCase() === lower);
  const matchedKol = kols.find((k) =>
    k.wallets.some((w) => w.toLowerCase() === lower)
  );
  const explorerUrl = getExplorerWalletUrl(target.address, target.chain);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(target.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const creatorRep = report?.creatorReputation;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65">
      <div
        className="w-full max-w-xl bg-[#0B111E] border-l border-slate-800 h-full flex flex-col shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Wallet X-Ray Profiler"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-100">
                Wallet X-Ray Profiler
              </h2>
              <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-slate-300 uppercase">
                {target.chain}
              </span>
              {matchedSmart && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-semibold">
                  SMART: {matchedSmart.alias}
                </span>
              )}
              {matchedKol && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-semibold">
                  KOL: {matchedKol.name}
                </span>
              )}
            </div>

            <div className="mt-1.5 flex items-center gap-2 text-xs font-mono text-slate-400">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-slate-200 hover:text-emerald-300 transition-colors cursor-pointer"
              >
                <span>{truncateAddress(target.address)}</span>
                {copied ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
              {isSafeHttpUrl(explorerUrl) && (
                <ExternalAppLink
                  url={explorerUrl}
                  className="inline-flex items-center gap-1 text-emerald-400/90 hover:text-emerald-300"
                >
                  <span>Explorer</span>
                  <ExternalLink className="w-3 h-3" />
                </ExternalAppLink>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadXRay()}
              disabled={isLoading}
              className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-slate-100 disabled:opacity-50 cursor-pointer"
              title="Refresh wallet X-Ray"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-emerald-400' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-100 cursor-pointer"
              aria-label="Close Wallet X-Ray"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 1-Click Classification Actions */}
        <div className="px-5 py-2.5 border-b border-slate-800/80 bg-[#090E17] flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={Boolean(matchedSmart)}
            onClick={() => onAddSmartWallet(target.address, target.chain)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors ${
              matchedSmart
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 cursor-default'
                : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 cursor-pointer'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>
              {matchedSmart ? 'In Smart Wallets' : 'Add to Smart Wallets'}
            </span>
          </button>

          <button
            type="button"
            disabled={Boolean(matchedKol)}
            onClick={() => onTagAsKol(target.address)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors ${
              matchedKol
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 cursor-default'
                : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-amber-500/50 hover:text-amber-300 cursor-pointer'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>{matchedKol ? 'Tagged as KOL' : 'Tag as KOL'}</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading && !report && (
            <div className="space-y-3 animate-pulse">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="h-16 rounded-lg bg-[#0F172A] border border-slate-800" />
                <div className="h-16 rounded-lg bg-[#0F172A] border border-slate-800" />
                <div className="h-16 rounded-lg bg-[#0F172A] border border-slate-800" />
              </div>
              <div className="h-32 rounded-lg bg-[#0F172A] border border-slate-800" />
              <div className="h-44 rounded-lg bg-[#0F172A] border border-slate-800" />
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/40 text-xs text-rose-300">
              {error}
            </div>
          )}

          {report?.warning && (
            <div className="px-3.5 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300 flex items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{report.warning}</span>
              </div>
              <button
                type="button"
                onClick={onOpenOnChainSettings}
                className="px-2 py-1 rounded bg-amber-400/20 border border-amber-400/40 text-amber-200 font-semibold text-[11px] hover:bg-amber-400/30 shrink-0 cursor-pointer"
              >
                Add Key
              </button>
            </div>
          )}

          {report && (
            <>
              {/* Telemetry Grid */}
              <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums">
                <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-3">
                  <div className="text-[10.5px] text-slate-400">SOL Balance</div>
                  <div className="text-sm font-bold text-slate-100 mt-1">
                    {report.solBalance !== null ? `${report.solBalance} SOL` : '—'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {report.solUsdValue !== null
                      ? `~${formatUsdCompact(report.solUsdValue)}`
                      : report.source}
                  </div>
                </div>

                <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-3">
                  <div className="text-[10.5px] text-slate-400">Recent Swaps</div>
                  <div className="text-sm font-bold text-slate-100 mt-1">
                    {report.recentSwapsCount}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {report.uniqueTokensTraded} unique tokens
                  </div>
                </div>

                <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-3">
                  <div className="text-[10.5px] text-slate-400">Net SOL Flow</div>
                  <div
                    className={`text-sm font-bold mt-1 ${
                      report.netSolFlow > 0
                        ? 'text-emerald-400'
                        : report.netSolFlow < 0
                          ? 'text-rose-400'
                          : 'text-slate-300'
                    }`}
                  >
                    {report.netSolFlow > 0 ? '+' : ''}
                    {report.netSolFlow} SOL
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {report.netSolFlow >= 0 ? 'Net seller / taking profit' : 'Net buyer / deploying'}
                  </div>
                </div>
              </div>

              {/* Funding Parent */}
              {report.fundingParent && (
                <div className="bg-[#0F172A] border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">Funding Parent Wallet</span>
                  <button
                    type="button"
                    onClick={() => onInspectWallet(report.fundingParent!, target.chain)}
                    className="font-mono text-emerald-400 hover:text-emerald-300 underline decoration-emerald-500/40 cursor-pointer"
                  >
                    {truncateAddress(report.fundingParent)} (X-Ray)
                  </button>
                </div>
              )}

              {/* Pump.fun Creator / Serial-Rugger History */}
              {creatorRep && creatorRep.totalLaunches > 0 && (
                <section className="bg-[#0F172A] border border-slate-800 rounded-lg p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-semibold text-slate-100">
                      Pump.fun Creator / Dev Launch History
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-mono font-semibold ${
                        creatorRep.verdict === 'Serial Rugger'
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                          : creatorRep.verdict === 'High Churn Dev'
                            ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                            : creatorRep.verdict === 'Proven Builder'
                              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                              : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {creatorRep.verdict === 'Serial Rugger' ? (
                        <ShieldAlert className="w-3 h-3" />
                      ) : (
                        <ShieldCheck className="w-3 h-3" />
                      )}
                      <span>{creatorRep.verdict}</span>
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    {creatorRep.summary}
                  </p>

                  <div className="grid grid-cols-4 gap-2 bg-[#090E17] border border-slate-800 rounded p-2 text-[11px] font-mono tabular-nums">
                    <div>
                      <div className="text-slate-500">Launches</div>
                      <div className="text-slate-100 font-semibold">{creatorRep.totalLaunches}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Graduated</div>
                      <div className="text-emerald-400 font-semibold">{creatorRep.graduatedCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Dead &lt;$30K</div>
                      <div className="text-rose-400 font-semibold">{creatorRep.deadUnder30kCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Best ATH</div>
                      <div className="text-slate-100 font-semibold">
                        {formatUsdCompact(creatorRep.maxAthUsd)}
                      </div>
                    </div>
                  </div>

                  {creatorRep.recentLaunches.length > 0 && (
                    <div className="space-y-1">
                      {creatorRep.recentLaunches.slice(0, 5).map((launch) => (
                        <div
                          key={launch.mint}
                          className="flex items-center justify-between gap-2 text-[11px] font-mono bg-[#090E17] border border-slate-800/80 rounded px-2.5 py-1.5"
                        >
                          <div className="min-w-0 truncate">
                            <span className="text-slate-100 font-semibold">
                              ${launch.symbol}
                            </span>
                            <span className="text-slate-500 ml-2">
                              MC {formatUsdCompact(launch.marketCapUsd)} · ATH{' '}
                              {formatUsdCompact(launch.athMarketCapUsd)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onAuditToken(launch.mint, 'solana');
                              onClose();
                            }}
                            className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300 shrink-0 cursor-pointer"
                          >
                            <span>Audit</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Current SPL Holdings */}
              <section className="bg-[#0F172A] border border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-100">
                  Current Token Holdings ({report.currentHoldings.length})
                </div>
                {report.currentHoldings.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No active SPL holdings loaded for this wallet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {report.currentHoldings.map((h) => (
                      <div
                        key={h.mint}
                        className="flex items-center justify-between gap-2 text-xs bg-[#090E17] border border-slate-800/80 rounded px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-100">
                            ${h.symbol}
                          </span>
                          <span className="text-slate-400 text-[11px] ml-2 truncate">
                            {h.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px] tabular-nums">
                          <span className="text-slate-200">
                            {h.usdValue !== null
                              ? formatUsdCompact(h.usdValue)
                              : h.uiAmount.toLocaleString('en-US', {
                                  maximumFractionDigits: 1,
                                })}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onAuditToken(h.mint, target.chain);
                              onClose();
                            }}
                            className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                          >
                            <span>Audit</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Recent Swaps */}
              <section className="bg-[#0F172A] border border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-100">
                  Recent Swaps ({report.recentSwaps.length})
                </div>
                {report.recentSwaps.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No recent decoded swaps returned.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {report.recentSwaps.map((s, idx) => (
                      <div
                        key={`${s.txHash ?? s.mint}-${idx}`}
                        className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums bg-[#090E17] border border-slate-800/80 rounded px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`font-semibold ${
                              s.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {s.side === 'buy' ? 'BUY' : 'SELL'}
                          </span>
                          <span className="text-slate-100 font-semibold truncate">
                            ${s.symbol}
                          </span>
                          <span className="text-slate-500">
                            {new Date(s.timestampMs).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-slate-200">
                            {s.amountSol > 0 ? `${s.amountSol} SOL` : 'Swap'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onAuditToken(s.mint, target.chain);
                              onClose();
                            }}
                            className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                          >
                            <span>Audit</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
