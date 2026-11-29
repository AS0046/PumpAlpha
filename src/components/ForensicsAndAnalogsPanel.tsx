import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  History,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  GeminiSignalReport,
  HistoricalAnalogMatch,
  KolMatch,
  OnChainForensics,
  SmartWalletMatch,
  SupportedChain,
} from '../types/alphascope.ts';
import { formatUsdCompact, truncateAddress } from '../lib/format.ts';
import { HolderClusterGraph } from './HolderClusterGraph.tsx';

interface ForensicsAndAnalogsPanelProps {
  tokenChain: SupportedChain;
  hasHeliusKey: boolean;
  isLookingUp: boolean;
  forensics?: OnChainForensics | null;
  smartWalletMatches: SmartWalletMatch[];
  kolMatches: KolMatch[];
  historicalAnalogs: HistoricalAnalogMatch[];
  signal: GeminiSignalReport | null;
  onOpenOnChainSettings: () => void;
  onRefetchWithRpc: () => void;
  onOpenBenchmarks: () => void;
  onInspectWallet: (address: string, chain: SupportedChain) => void;
  onAuditToken: (address: string, chain: SupportedChain) => void;
}

export const ForensicsAndAnalogsPanel: React.FC<ForensicsAndAnalogsPanelProps> = ({
  tokenChain,
  hasHeliusKey,
  isLookingUp,
  forensics,
  smartWalletMatches,
  kolMatches,
  historicalAnalogs,
  signal,
  onOpenOnChainSettings,
  onRefetchWithRpc,
  onOpenBenchmarks,
  onInspectWallet,
  onAuditToken,
}) => {
  const top10 = forensics?.top10NonLpPct;
  const top10Color =
    top10 === null || top10 === undefined
      ? 'text-slate-400'
      : top10 > 35
        ? 'text-rose-400'
        : top10 > 22
          ? 'text-amber-400'
          : 'text-emerald-400';

  const deployerDistributing =
    forensics?.deployerBehavior === 'Insider Distributing' ||
    forensics?.deployerBehavior === 'Creator Outflows Detected';

  const kolStatus = signal?.kolPreShill?.status;
  const isHeliusActive = forensics?.providerUsed === 'helius';
  const canUpgradeWithHelius =
    hasHeliusKey && tokenChain === 'solana' && !isHeliusActive;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
      {/* Left: Insider & Creator Forensics + KOL Pre-Shill */}
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-3">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-100">
                Insider, Creator & KOL Forensics
              </h3>
            </div>
            <button
              type="button"
              onClick={onOpenOnChainSettings}
              className={`inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                isHeliusActive
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/20'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-emerald-300 hover:border-slate-700'
              }`}
            >
              <Settings className="w-3 h-3" />
              <span>
                RPC: {forensics?.swapSource === 'helius-enhanced'
                  ? 'helius-enhanced'
                  : forensics?.providerUsed ?? 'none'}
              </span>
            </button>
          </div>

          {canUpgradeWithHelius && (
            <div className="px-3 py-2 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between gap-2">
              <span>Helius RPC key detected — upgrade this cached Solana scan.</span>
              <button
                type="button"
                disabled={isLookingUp}
                onClick={onRefetchWithRpc}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-400 text-slate-950 font-semibold text-[11px] hover:bg-emerald-300 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isLookingUp ? 'animate-spin' : ''}`} />
                <span>Fetch via Helius</span>
              </button>
            </div>
          )}

          {hasHeliusKey && tokenChain !== 'solana' && (
            <div className="px-2.5 py-1.5 rounded bg-slate-900/90 border border-slate-800 text-[11px] text-slate-400">
              Helius RPC is active for <span className="font-mono text-slate-200">SOL</span> tokens. Currently viewing{' '}
              <span className="font-mono text-slate-200">{tokenChain.toUpperCase()}</span> (add Moralis/Etherscan key for EVM holders).
            </div>
          )}

          {forensics?.rpcWarning && (
            <div className="px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{forensics.rpcWarning}</span>
            </div>
          )}

          {/* Core Forensics Metric Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="bg-[#090E17] border border-slate-800 rounded-md p-2.5">
              <div className="text-slate-400">Top-10 Non-LP Supply</div>
              <div className={`mt-1 font-mono tabular-nums text-sm font-semibold ${top10Color}`}>
                {top10 !== null && top10 !== undefined ? `${top10.toFixed(1)}%` : 'Unavailable'}
              </div>
            </div>

            <div className="bg-[#090E17] border border-slate-800 rounded-md p-2.5">
              <div className="text-slate-400">Smart Wallets / KOLs</div>
              <div className="mt-1 font-mono tabular-nums text-sm font-semibold flex items-center gap-2">
                <span className={smartWalletMatches.length > 0 ? 'text-emerald-400' : 'text-slate-300'}>
                  {smartWalletMatches.length} Smart
                </span>
                <span className="text-slate-600">·</span>
                <span className={kolMatches.length > 0 ? 'text-amber-400' : 'text-slate-400'}>
                  {kolMatches.length} KOL
                </span>
              </div>
            </div>
          </div>

          {/* Cluster & Deployer Behavior Badges */}
          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {forensics?.insiderClusterWarning ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 font-mono font-semibold text-[11px]">
                  <ShieldAlert className="w-3 h-3" />
                  INSIDER CLUSTER WARNING
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-mono text-[11px]">
                  <ShieldCheck className="w-3 h-3" />
                  No Funding / 3s Block Cluster
                </span>
              )}

              <span
                className={`inline-flex items-center px-2 py-0.5 rounded border font-mono text-[11px] ${
                  deployerDistributing
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 font-semibold'
                    : forensics?.deployerBehavior === 'Insider Holding / Clean'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300'
                }`}
              >
                {forensics?.deployerBehavior ?? 'Unverified (Add RPC Key)'}
              </span>
              {forensics?.blockZeroBundle && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded border font-mono text-[11px] ${
                    forensics.blockZeroBundle.bundleWarning
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 font-semibold'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {forensics.blockZeroBundle.bundleWarning
                    ? `BLOCK 0–2 BUNDLE (${forensics.blockZeroBundle.bundledBuyerCount} snipers${
                        forensics.blockZeroBundle.bundleSupplyPct !== null
                          ? ` · ${forensics.blockZeroBundle.bundleSupplyPct}%`
                          : ''
                      })`
                    : `Block 0–2 Snipers: ${forensics.blockZeroBundle.bundledBuyerCount}`}
                </span>
              )}
            </div>

            {forensics?.clusterDetails && forensics.clusterDetails.length > 0 && (
              <p className="text-rose-300 leading-relaxed">
                {forensics.clusterDetails.join(' ')}
              </p>
            )}

            <p className="text-slate-400 leading-relaxed">
              {forensics?.deployerDetail ??
                'Add an optional free Helius or Moralis API key in On-Chain Settings to unlock holder concentration, Block-0 bundle detection, and funding-source cluster tracing.'}
            </p>
          </div>

          {/* Serial-Rugger / Creator Launch History */}
          {forensics?.creatorReputation && (
            <div className="bg-[#090E17] border border-slate-800 rounded-md p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-200">
                    Dev / Creator Launch History
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onInspectWallet(forensics.creatorReputation!.creatorAddress, tokenChain)
                    }
                    className="font-mono text-[11px] text-emerald-400 hover:text-emerald-300 underline decoration-emerald-500/40 cursor-pointer"
                  >
                    {truncateAddress(forensics.creatorReputation.creatorAddress)} (X-Ray)
                  </button>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border font-mono text-[10.5px] font-semibold ${
                    forensics.creatorReputation.verdict === 'Serial Rugger'
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                      : forensics.creatorReputation.verdict === 'High Churn Dev'
                        ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                        : forensics.creatorReputation.verdict === 'Proven Builder'
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  {forensics.creatorReputation.verdict}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-400 leading-snug">
                {forensics.creatorReputation.summary}
              </p>
              {forensics.creatorReputation.recentLaunches.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {forensics.creatorReputation.recentLaunches.slice(0, 4).map((l) => (
                    <button
                      key={l.mint}
                      type="button"
                      onClick={() => onAuditToken(l.mint, 'solana')}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-[10.5px] font-mono text-slate-300 hover:text-emerald-300 cursor-pointer"
                    >
                      <span>
                        ${l.symbol} ({formatUsdCompact(l.athMarketCapUsd)} ATH)
                      </span>
                      <ArrowUpRight className="w-2.5 h-2.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {forensics && (
            <HolderClusterGraph
              chain={tokenChain}
              forensics={forensics}
              smartWalletMatches={smartWalletMatches}
              onInspectWallet={onInspectWallet}
            />
          )}
        </div>

        {/* KOL Attribution & Pre-Shill Timing Check */}
        <div className="pt-3 border-t border-slate-800/80 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-slate-200">
              KOL Attribution & Pre-Shill Detector
            </span>
            {kolStatus && (
              <span
                className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                  kolStatus === 'Organic Pre-KOL Discovery'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : kolStatus === 'Pre-Shill Trap Warning'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                      : 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                }`}
              >
                {kolStatus}
              </span>
            )}
          </div>

          {kolMatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-amber-300 font-mono text-[11px]">
              <span>Matched KOL Wallet:</span>
              {kolMatches.map((m) => (
                <button
                  key={`${m.kol.id}-${m.matchedWallet}`}
                  type="button"
                  onClick={() => onInspectWallet(m.matchedWallet, tokenChain)}
                  className="underline decoration-amber-500/50 hover:text-amber-200 cursor-pointer"
                >
                  {m.kol.name} ({m.kol.handle} · {m.kol.dumpRisk})
                </button>
              ))}
            </div>
          )}

          <p className="text-slate-400 leading-relaxed">
            {signal?.kolPreShill?.timingAnalysis ??
              'Run Gemini search-grounded audit to compare earliest X/Twitter & Telegram callouts against on-chain volume spikes.'}
          </p>
        </div>
      </section>

      {/* Right: Top 3 Historical Moonshot Analogs */}
      <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100">
              Top 3 Historical Analogs
            </h3>
          </div>
          <button
            type="button"
            onClick={onOpenBenchmarks}
            className="text-[11px] font-mono text-emerald-400/90 hover:text-emerald-300 transition-colors cursor-pointer"
          >
            Edit Benchmarks
          </button>
        </div>

        <div className="space-y-2.5 flex-1">
          {historicalAnalogs.length === 0 ? (
            <p className="text-xs text-slate-400">
              No historical benchmarks loaded. Open Benchmarks to add or reset default archetypes.
            </p>
          ) : (
            historicalAnalogs.map((analog) => {
              const isMoonshot = analog.benchmark.outcomeType === 'Multi-Week Moonshot';
              return (
                <div
                  key={analog.benchmark.id}
                  className="bg-[#090E17] border border-slate-800 rounded-md p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {analog.benchmark.coinName}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${
                          isMoonshot
                            ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                            : 'bg-rose-500/12 border-rose-500/35 text-rose-300'
                        }`}
                      >
                        {analog.benchmark.outcomeType}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-xs font-bold text-slate-100 shrink-0">
                      {analog.similarityPct}% match
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded bg-slate-900 overflow-hidden">
                    <div
                      className={`h-full ${isMoonshot ? 'bg-emerald-500/85' : 'bg-amber-500/85'}`}
                      style={{ width: `${analog.similarityPct}%` }}
                    />
                  </div>

                  <p className="text-[11.5px] text-slate-300 leading-snug">
                    {analog.benchmark.historicalOutcomeSummary}
                  </p>

                  {analog.matchingDrivers.length > 0 && (
                    <div className="text-[10.5px] font-mono text-slate-500">
                      Matched on: {analog.matchingDrivers.join(' · ')}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
