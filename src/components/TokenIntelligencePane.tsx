import React, { useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  Award,
  BadgeCheck,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Pin,
  Radar,
  RefreshCw,
  ShieldCheck,
  Star,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { ExternalAppLink } from './ExternalAppLink.tsx';
import type {
  AuditedTokenRecord,
  EarlyBuyerRecord,
  KolEntry,
  LifecycleStage,
  LiveTickPoint,
  PaperTradeEntry,
  QuantitativeHeuristics,
  SmartWalletEntry,
  SupportedChain,
  TokenMarketData,
} from '../types/alphascope.ts';
import {
  buildClipboardReport,
  formatAge,
  formatChainShort,
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
  isSafeHttpUrl,
  truncateAddress,
} from '../lib/format.ts';
import { OrderFlowBars } from './OrderFlowBars.tsx';
import { LiveTapeAndSparkline } from './LiveTapeAndSparkline.tsx';
import { ForensicsAndAnalogsPanel } from './ForensicsAndAnalogsPanel.tsx';
import { ExplainableSignalCard } from './ExplainableSignalCard.tsx';
import { PositionPlanBar } from './PositionPlanBar.tsx';

interface TokenIntelligencePaneProps {
  activeRecord: AuditedTokenRecord | null;
  isLookingUp: boolean;
  isExplaining: boolean;
  explainError: string | null;
  isWatchlisted: boolean;
  isPinnedMonitor: boolean;
  activePaperTrade?: PaperTradeEntry | null;
  hasHeliusKey: boolean;
  isStreamConnected: boolean;
  priceFlash: 'up' | 'down' | null;
  liveTicks: LiveTickPoint[];
  liveTrades: EarlyBuyerRecord[];
  tapeSource: 'helius-enhanced' | 'geckoterminal' | 'none';
  isRefreshingTape: boolean;
  smartWallets: SmartWalletEntry[];
  kols: KolEntry[];
  riskAccountUsd: number;
  riskPctPerTrade: number;
  onUpdateRiskSizing: (accountUsd: number, riskPct: number) => void;
  onInspectWallet: (address: string, chain: SupportedChain) => void;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onRefreshTape: () => void;
  onTrackPaperTrade: (record: AuditedTokenRecord) => void;
  onOpenLedger: () => void;
  onToggleWatchlist: (token: TokenMarketData, heuristics?: QuantitativeHeuristics) => void;
  onTogglePinMonitor: (record: AuditedTokenRecord) => void;
  onHarvestEarlyBuyers: (record: AuditedTokenRecord) => void;
  onMarkWinner: (record: AuditedTokenRecord) => void;
  onRefreshToken: () => void;
  onRefetchWithRpc: () => void;
  onRunExplainability: () => void;
  onQuickScan: () => void;
  onOpenOnChainSettings: () => void;
  onOpenBenchmarks: () => void;
  onCloseToken?: () => void;
}

function getLifecycleStyle(stage: LifecycleStage): string {
  switch (stage) {
    case 'Stealth Accumulation':
      return 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35';
    case 'Smart Money Discovery':
      return 'bg-emerald-500/15 text-emerald-200 border-emerald-400/45';
    case 'KOL / Momentum Ignition':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    case 'Late Distribution / Exit Risk':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  }
}

export const TokenIntelligencePane: React.FC<TokenIntelligencePaneProps> = ({
  activeRecord,
  isLookingUp,
  isExplaining,
  explainError,
  isWatchlisted,
  isPinnedMonitor,
  activePaperTrade,
  hasHeliusKey,
  isStreamConnected,
  priceFlash,
  liveTicks,
  liveTrades,
  tapeSource,
  isRefreshingTape,
  smartWallets,
  kols,
  riskAccountUsd,
  riskPctPerTrade,
  onUpdateRiskSizing,
  onInspectWallet,
  onAuditToken,
  onRefreshTape,
  onTrackPaperTrade,
  onOpenLedger,
  onToggleWatchlist,
  onTogglePinMonitor,
  onHarvestEarlyBuyers,
  onMarkWinner,
  onRefreshToken,
  onRefetchWithRpc,
  onRunExplainability,
  onQuickScan,
  onOpenOnChainSettings,
  onOpenBenchmarks,
  onCloseToken,
}) => {
  const [copiedReport, setCopiedReport] = useState(false);
  const [copiedCa, setCopiedCa] = useState(false);

  if (isLookingUp && !activeRecord) {
    return (
      <main className="flex-1 overflow-y-auto bg-[#090E17] p-5 space-y-4">
        <div className="h-16 bg-[#0F172A] border border-slate-800/90 rounded-lg animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-20 bg-[#0F172A] border border-slate-800/90 rounded-lg animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="h-44 bg-[#0F172A] border border-slate-800/90 rounded-lg animate-pulse" />
          <div className="h-44 bg-[#0F172A] border border-slate-800/90 rounded-lg animate-pulse" />
        </div>
        <div className="h-64 bg-[#0F172A] border border-slate-800/90 rounded-lg animate-pulse" />
      </main>
    );
  }

  if (!activeRecord) {
    return (
      <main className="flex-1 overflow-y-auto bg-[#090E17] p-6 lg:p-10 flex items-center justify-center">
        <div className="max-w-2xl w-full space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              Early-Stage Small-Cap Intelligence Terminal
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Paste any Solana, Base, Ethereum, or BSC contract address in the left console or select a live pair from the Emerging Low-Cap Scanner to run contract security verification, smart-wallet pedigree matching, buy-size entropy analysis, historical benchmark comparison, and search-grounded Gemini explainability.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
              <div className="font-semibold text-rose-300">Zero-Key Contract Gate</div>
              <p className="text-slate-400 leading-relaxed">
                Checks RugCheck (Solana) and GoPlus (EVM) for mint/freeze authority, honeypots, taxes, and LP locks before scoring.
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
              <div className="font-semibold text-emerald-300">Pedigree & Entropy</div>
              <p className="text-slate-400 leading-relaxed">
                Matches early buyers against your Smart Wallets & KOLs while filtering repetitive wash-trading bots via Buy-Size Entropy.
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
              <div className="font-semibold text-amber-300">Historical Analogs & Monitor</div>
              <p className="text-slate-400 leading-relaxed">
                Computes structural similarity against historical moonshot archetypes and monitors pinned signals live every 30 seconds.
              </p>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={onQuickScan}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer"
            >
              <Radar className="w-4 h-4" />
              <span>Scan Emerging Low-Cap Pairs</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const {
    token,
    heuristics,
    signal,
    security,
    forensics,
    smartWalletMatches = [],
    kolMatches = [],
    historicalAnalogs = [],
  } = activeRecord;
  const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
  const liqMcapPct = heuristics.liquidityToMcapRatio * 100;
  const volLiqMult = heuristics.volume24hToLiquidityRatio;
  const isMoonshot = heuristics.tradeHorizon.includes('Moonshot');
  const earlyBuyerCount = (forensics?.earlyBuyers ?? []).filter((b) => b.side === 'buy').length;

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(buildClipboardReport(activeRecord));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleCopyCa = async () => {
    try {
      await navigator.clipboard.writeText(token.address);
      setCopiedCa(true);
      window.setTimeout(() => setCopiedCa(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <main className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden bg-[#090E17] p-3 sm:p-5 space-y-4">
      {onCloseToken && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCloseToken}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-emerald-300 bg-[#0F172A] border border-slate-800 hover:border-emerald-500/40 rounded-md transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Pump.fun &amp; Radar</span>
          </button>
          <button
            type="button"
            onClick={onCloseToken}
            title="Close token audit"
            aria-label="Close token audit"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-slate-400 hover:text-slate-100 bg-[#0F172A] border border-slate-800 hover:border-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Close Coin</span>
          </button>
        </div>
      )}

      {/* Header Bar */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-3 sm:px-4 py-3 sm:py-3.5 flex flex-wrap items-center justify-between gap-3 max-w-full">
        <div className="flex items-center gap-3 min-w-0">
          {isSafeHttpUrl(token.imageUrl) ? (
            <img
              src={token.imageUrl}
              alt={`${token.symbol} icon`}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-md object-cover bg-slate-900 border border-slate-800 shrink-0"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="w-9 h-9 rounded-md bg-slate-900 border border-slate-800 flex items-center justify-center font-mono text-xs font-bold text-emerald-400 shrink-0">
              {token.symbol.slice(0, 3).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-bold text-slate-50 leading-tight truncate">
                {token.symbol}
              </h1>
              <span className="text-sm text-slate-400 truncate max-w-[200px]">
                {token.name}
              </span>
              {token.isPreDex && (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-semibold">
                  PRE-DEX BONDING
                </span>
              )}
              {heuristics.isHighRisk ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[11px] font-mono font-semibold">
                  <AlertOctagon className="w-3 h-3" />
                  HIGH RISK
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 text-[11px] font-mono font-semibold">
                  <ShieldCheck className="w-3 h-3" />
                  SAFETY PASS
                </span>
              )}
              {token.dexOrders?.dexPaid && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[11px] font-mono font-semibold">
                  <BadgeCheck className="w-3 h-3" />
                  DEX PAID
                </span>
              )}
              {token.dexOrders?.hasBoosts && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/12 border border-amber-500/35 text-amber-300 text-[11px] font-mono font-semibold">
                  <Zap className="w-3 h-3" />
                  BOOSTED
                </span>
              )}
            </div>

            <div className="mt-0.5 flex items-center gap-2 text-xs font-mono text-slate-400 flex-wrap">
              <span>{formatChainShort(token.chain)}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{token.dexId}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Age {formatAge(token.pairCreatedAt)}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <button
                type="button"
                onClick={handleCopyCa}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-emerald-300 transition-colors cursor-pointer"
                title="Copy Contract Address"
              >
                <span>{truncateAddress(token.address)}</span>
                {copiedCa ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
              {isSafeHttpUrl(token.url) && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <ExternalAppLink
                    url={token.url}
                    className="inline-flex items-center gap-1 text-emerald-400/90 hover:text-emerald-300"
                  >
                    <span>DEX Chart</span>
                    <ExternalLink className="w-3 h-3" />
                  </ExternalAppLink>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Action Strip (wraps cleanly inside card on Fold 6 cover & unfolded screens) */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full xl:w-auto min-w-0">
          {activePaperTrade ? (
            <button
              type="button"
              onClick={onOpenLedger}
              title="View open paper trade in Performance Ledger"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-mono font-semibold rounded-md border bg-sky-500/15 border-sky-500/45 text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>
                Tracked{' '}
                {activePaperTrade.entryPriceUsd > 0
                  ? formatPercent(
                      ((activePaperTrade.livePriceUsd - activePaperTrade.entryPriceUsd) /
                        activePaperTrade.entryPriceUsd) *
                        100
                    )
                  : ''}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onTrackPaperTrade(activeRecord)}
              title="Log paper-trade entry at current live price to track PnL & hit rate"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md border bg-slate-900 border-slate-800 text-slate-300 hover:text-sky-300 hover:border-sky-500/45 transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Track Entry</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onTogglePinMonitor(activeRecord)}
            className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              isPinnedMonitor
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-slate-100 hover:border-slate-700'
            }`}
          >
            <Pin className="w-3.5 h-3.5 shrink-0" />
            <span>{isPinnedMonitor ? 'Pinned' : 'Pin'}</span>
          </button>

          <button
            type="button"
            onClick={() => onHarvestEarlyBuyers(activeRecord)}
            title={
              earlyBuyerCount > 0
                ? `Harvest ${earlyBuyerCount} early buyer wallets into Smart Wallets & Pedigree`
                : 'Inspect and harvest available early buyers'
            }
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md border bg-slate-900 border-slate-800 text-slate-300 hover:text-emerald-300 hover:border-emerald-500/40 transition-colors whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Harvest{earlyBuyerCount > 0 ? ` (${earlyBuyerCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => onMarkWinner(activeRecord)}
            title="Mark as historical winner and auto-harvest early buyers"
            className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              activeRecord.markedWinner
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-amber-300 hover:border-amber-500/40'
            }`}
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            <span>{activeRecord.markedWinner ? 'Winner' : 'Mark Winner'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleWatchlist(token, heuristics)}
            aria-label={isWatchlisted ? 'Remove from watchlist' : 'Add to watchlist'}
            className={`p-1.5 sm:p-2 rounded-md border transition-colors cursor-pointer ${
              isWatchlisted
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-slate-100 hover:border-slate-700'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isWatchlisted ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onRefreshToken}
            disabled={isLookingUp}
            title="Refresh live DEX metrics & forensics"
            className="p-1.5 sm:p-2 text-slate-300 bg-slate-900 border border-slate-800 rounded-md hover:border-slate-700 hover:text-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLookingUp ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedReport ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Copy Report</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Hard-Kill Safety Flags Banner */}
      {heuristics.hardKillFlags.length > 0 && (
        <div className="bg-rose-950/25 border border-rose-500/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
            <AlertOctagon className="w-4 h-4 shrink-0" />
            <span>Hard-Kill Safety Flags:</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-rose-200">
            {heuristics.hardKillFlags.map((flag) => (
              <span key={flag.code}>
                {flag.label} ({flag.value})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 5-Column Quantitative Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div
          className={`border rounded-lg p-3.5 transition-colors duration-300 ${
            priceFlash === 'up'
              ? 'bg-emerald-950/35 border-emerald-500/50'
              : priceFlash === 'down'
                ? 'bg-rose-950/35 border-rose-500/50'
                : 'bg-[#0F172A] border-slate-800/90'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Price USD</span>
            {isStreamConnected && (
              <span className="text-[10px] font-mono text-emerald-400">LIVE</span>
            )}
          </div>
          <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-50">
            {formatPriceUsd(token.priceUsd)}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] font-mono tabular-nums">
            <span
              className={
                token.priceChange.h1 >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              1h {formatPercent(token.priceChange.h1)}
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                token.priceChange.h24 >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              24h {formatPercent(token.priceChange.h24)}
            </span>
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
          <div className="text-xs text-slate-400">Market Cap / FDV</div>
          <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-50">
            {formatUsdCompact(mcap)}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
            FDV {formatUsdCompact(token.fdvUsd)}
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
          <div className="text-xs text-slate-400">Pool Liquidity</div>
          <div
            className={`mt-1 font-mono tabular-nums text-base font-semibold ${
              token.liquidityUsd < 10_000 ? 'text-rose-400' : 'text-slate-50'
            }`}
          >
            {formatUsdCompact(token.liquidityUsd)}
          </div>
          <div
            className={`mt-1 text-[11px] font-mono tabular-nums ${
              liqMcapPct < 5 ? 'text-rose-400 font-medium' : 'text-slate-400'
            }`}
          >
            Liq/MCap {liqMcapPct.toFixed(1)}%
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5">
          <div className="text-xs text-slate-400">24h Volume</div>
          <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-50">
            {formatUsdCompact(token.volume.h24)}
          </div>
          <div
            className={`mt-1 text-[11px] font-mono tabular-nums ${
              volLiqMult > 40 ? 'text-rose-400 font-medium' : 'text-slate-400'
            }`}
          >
            Vol/Liq {volLiqMult.toFixed(1)}x
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-400">Genuine Demand Score</div>
          <div className="mt-1 font-mono tabular-nums text-base font-bold flex items-baseline gap-1">
            <span
              className={
                heuristics.genuineDemandScore >= 65
                  ? 'text-emerald-400'
                  : heuristics.genuineDemandScore >= 45
                    ? 'text-amber-400'
                    : 'text-rose-400'
              }
            >
              {heuristics.genuineDemandScore}
            </span>
            <span className="text-xs font-normal text-slate-500">/100</span>
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
            Entropy {heuristics.demandBreakdown.buySizeEntropyScore.toFixed(2)} · Size{' '}
            {heuristics.demandBreakdown.organicSizeScore}/25
          </div>
        </div>
      </div>

      {/* Position Sizing Calculator & 1-Click Execution Deep-Links */}
      <PositionPlanBar
        token={token}
        signal={signal}
        accountUsd={riskAccountUsd}
        riskPct={riskPctPerTrade}
        onUpdateRiskSizing={onUpdateRiskSizing}
      />

      {/* Row 2: Quantitative Stage & Horizon + Order Flow & Entropy Meter */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Quantitative Stage & Horizon
              </h3>
              <span className="text-xs font-mono text-slate-400">
                Source: {token.source}
              </span>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="text-[11px] text-slate-400 mb-1">Lifecycle Stage</div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-medium ${getLifecycleStyle(heuristics.lifecycleStage)}`}
                >
                  {heuristics.lifecycleStage}
                </span>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  {heuristics.lifecycleRationale}
                </p>
              </div>

              <div className="pt-2.5 border-t border-slate-800/80">
                <div className="text-[11px] text-slate-400 mb-1">
                  Trade Horizon Classification
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-medium ${
                    isMoonshot
                      ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                      : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                  }`}
                >
                  {heuristics.tradeHorizon}
                </span>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  {heuristics.tradeHorizonRationale}
                </p>
              </div>
            </div>
          </div>
        </div>

        <OrderFlowBars token={token} heuristics={heuristics} forensics={forensics} />
      </div>

      {/* Row 2.5: Multi-Timeframe OHLCV Candles / SSE Sparkline + Real-Time Trade Tape */}
      <LiveTapeAndSparkline
        chain={token.chain}
        pairAddress={token.pairAddress}
        symbol={token.symbol}
        currentPriceUsd={token.priceUsd}
        isPreDex={token.isPreDex}
        liveTicks={liveTicks}
        trades={liveTrades.length > 0 ? liveTrades : forensics?.earlyBuyers ?? []}
        tapeSource={
          liveTrades.length > 0
            ? tapeSource
            : forensics?.swapSource === 'helius-enhanced'
              ? 'helius-enhanced'
              : forensics?.earlyBuyers?.length
                ? 'geckoterminal'
                : 'none'
        }
        isRefreshingTape={isRefreshingTape}
        isStreamConnected={isStreamConnected}
        smartWallets={smartWallets}
        kols={kols}
        activePaperTrade={activePaperTrade}
        invalidationPriceLevel={signal?.invalidationTrigger?.priceLevel ?? null}
        onRefreshTape={onRefreshTape}
        onInspectWallet={onInspectWallet}
      />

      {/* Row 3: Insider/Creator/KOL Forensics + Top 3 Historical Analogs */}
      <ForensicsAndAnalogsPanel
        tokenChain={token.chain}
        hasHeliusKey={hasHeliusKey}
        isLookingUp={isLookingUp}
        forensics={forensics}
        smartWalletMatches={smartWalletMatches}
        kolMatches={kolMatches}
        historicalAnalogs={historicalAnalogs}
        signal={signal}
        onOpenOnChainSettings={onOpenOnChainSettings}
        onRefetchWithRpc={onRefetchWithRpc}
        onOpenBenchmarks={onOpenBenchmarks}
        onInspectWallet={onInspectWallet}
        onAuditToken={onAuditToken}
      />

      {/* Row 4: Full 5-Section Gemini 2.5 Flash Explainable Signal Card */}
      <ExplainableSignalCard
        signal={signal}
        security={security}
        smartWalletMatches={smartWalletMatches}
        isLoading={isExplaining}
        error={explainError}
        onRunAudit={onRunExplainability}
      />
    </main>
  );
};
