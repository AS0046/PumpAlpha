import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Radar,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react';
import type {
  ConfluenceSignal,
  SmartWalletEntry,
  SupportedChain,
} from '../types/alphascope.ts';
import {
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
  truncateAddress,
} from '../lib/format.ts';

interface SmartMoneyRadarViewProps {
  smartWallets: SmartWalletEntry[];
  hasHeliusKey: boolean;
  buildRpcHeaders: () => Record<string, string>;
  onAuditToken: (address: string, chain: SupportedChain) => void;
  onInspectWallet?: (address: string, chain: SupportedChain) => void;
  onOpenOnChainSettings: () => void;
  onOpenWalletsDrawer: () => void;
  onMultiWalletHit?: (signal: ConfluenceSignal) => void;
  embedded?: boolean;
}

export const SmartMoneyRadarView: React.FC<SmartMoneyRadarViewProps> = ({
  smartWallets,
  hasHeliusKey,
  buildRpcHeaders,
  onAuditToken,
  onInspectWallet,
  onOpenOnChainSettings,
  onOpenWalletsDrawer,
  onMultiWalletHit,
  embedded = false,
}) => {
  const [signals, setSignals] = useState<ConfluenceSignal[]>([]);
  const [walletsScanned, setWalletsScanned] = useState(0);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [onlyMultiWallet, setOnlyMultiWallet] = useState(false);

  const alertedTokensRef = React.useRef<Set<string>>(new Set());

  const runScan = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setWarning(null);
    try {
      const res = await fetch('/api/radar/confluence', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildRpcHeaders(),
        },
        body: JSON.stringify({ wallets: smartWallets }),
      });
      const data = (await res.json()) as {
        signals?: ConfluenceSignal[];
        walletsScanned?: number;
        warning?: string;
        error?: string;
        fetchedAt?: number;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Confluence scan failed.');
      }
      const nextSignals = Array.isArray(data.signals) ? data.signals : [];
      setSignals(nextSignals);
      setWalletsScanned(data.walletsScanned ?? 0);
      setWarning(data.warning ?? null);
      setLastFetchedAt(data.fetchedAt ?? Date.now());

      if (onMultiWalletHit) {
        for (const sig of nextSignals) {
          if (sig.isMultiWallet && !alertedTokensRef.current.has(sig.tokenAddress)) {
            alertedTokensRef.current.add(sig.tokenAddress);
            onMultiWalletHit(sig);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan Smart Wallet confluence.');
    } finally {
      setIsLoading(false);
    }
  }, [buildRpcHeaders, onMultiWalletHit, smartWallets]);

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

  const visibleSignals = onlyMultiWallet
    ? signals.filter((s) => s.isMultiWallet)
    : signals;
  const multiCount = signals.filter((s) => s.isMultiWallet).length;
  const solWalletCount = smartWallets.filter((w) => w.chain === 'solana').length;

  const Wrapper = embedded ? 'div' : 'main';
  return (
    <Wrapper
      className={
        embedded ? 'space-y-4' : 'flex-1 overflow-y-auto bg-[#090E17] p-5 space-y-4'
      }
    >
      {/* Header */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Radar className="w-4 h-4 text-emerald-400" />
            <h1 className="text-base font-bold text-slate-100">
              Smart-Money Confluence Radar
            </h1>
            {multiCount > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                {multiCount} Multi-Wallet Hit{multiCount > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Wallet-first live feed scanning recent swaps across your tracked Solana Smart Wallets via Helius Enhanced Transactions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMultiWallet}
              onChange={(e) => setOnlyMultiWallet(e.target.checked)}
              className="accent-emerald-400 cursor-pointer"
            />
            <span>2+ Wallets Only</span>
          </label>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              disabled={!hasHeliusKey}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-emerald-400 cursor-pointer"
            />
            <span>Auto-Scan (45s)</span>
          </label>

          <button
            type="button"
            onClick={onOpenWalletsDrawer}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-700 hover:text-slate-100 rounded-md cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Tracked Wallets ({solWalletCount} SOL)</span>
          </button>

          <button
            type="button"
            onClick={() => void runScan()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isLoading ? 'Scanning Wallets...' : 'Scan Swaps Now'}</span>
          </button>
        </div>
      </div>

      {/* Helius Prompt or Warning */}
      {!hasHeliusKey && (
        <div className="bg-[#0F172A] border border-amber-500/40 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="text-sm font-semibold text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Free Helius API Key Required for Live Solana Wallet Confluence</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Smart-Money Confluence Radar queries live decoded swaps across your tracked Solana wallets using Helius Enhanced Transactions and enriches every discovered token via DexScreener. Add your free Helius key in On-Chain Settings to activate.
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

      {/* Status Bar */}
      {hasHeliusKey && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-400 px-1">
          <span>
            Wallets Scanned: <strong className="text-slate-200">{walletsScanned}</strong> · Discovered Tokens:{' '}
            <strong className="text-slate-200">{signals.length}</strong> · 2+ Wallet Confluence:{' '}
            <strong className="text-emerald-400">{multiCount}</strong>
          </span>
          {lastFetchedAt && (
            <span>
              Last updated {new Date(lastFetchedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {/* Results Grid */}
      {isLoading && signals.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 bg-[#0F172A] border border-slate-800 rounded-lg" />
          ))}
        </div>
      ) : visibleSignals.length === 0 && hasHeliusKey ? (
        <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-8 text-center text-xs text-slate-400">
          {onlyMultiWallet
            ? 'No tokens were bought by 2+ tracked wallets in the recent swap window. Uncheck "2+ Wallets Only" to view single-wallet smart entries.'
            : 'No recent non-stablecoin Solana swaps found for your tracked wallets yet. Add active Solana smart wallet addresses in the Wallets drawer.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {visibleSignals.map((sig) => (
            <article
              key={sig.tokenAddress}
              className={`bg-[#0F172A] border rounded-lg p-4 flex flex-col justify-between gap-3 ${
                sig.isMultiWallet
                  ? 'border-emerald-500/50 bg-emerald-950/10'
                  : 'border-slate-800/90'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-100">
                        {sig.symbol}
                      </span>
                      <span className="text-xs text-slate-400 truncate max-w-[180px]">
                        {sig.name}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${
                          sig.isMultiWallet
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        {sig.wallets.length} WALLET{sig.wallets.length > 1 ? 'S' : ''} APED
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      SOL · {truncateAddress(sig.tokenAddress)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onAuditToken(sig.tokenAddress, sig.chain)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors shrink-0 cursor-pointer"
                  >
                    <span>Audit Token</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Live DEX Metrics Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#090E17] border border-slate-800 rounded-md p-2 text-[11px] font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500">Price</div>
                    <div className="text-slate-100">{formatPriceUsd(sig.priceUsd)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">MCap</div>
                    <div className="text-slate-100">{formatUsdCompact(sig.marketCapUsd)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Liquidity</div>
                    <div className="text-slate-100">{formatUsdCompact(sig.liquidityUsd)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">1h / 5m B:S</div>
                    <div
                      className={
                        sig.priceChangeH1 >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {formatPercent(sig.priceChangeH1)} · {sig.buys5m}/{sig.sells5m}
                    </div>
                  </div>
                </div>

                {/* Matched Smart Wallets */}
                <div className="space-y-1.5">
                  {sig.wallets.map((w) => (
                    <div
                      key={`${sig.tokenAddress}-${w.address}`}
                      className="flex items-center justify-between gap-2 text-xs bg-[#090E17] border border-slate-800/80 rounded px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        {onInspectWallet ? (
                          <button
                            type="button"
                            onClick={() => onInspectWallet(w.address, sig.chain)}
                            className="font-semibold text-emerald-300 hover:text-emerald-200 underline decoration-emerald-500/40 cursor-pointer"
                          >
                            {w.alias}
                          </button>
                        ) : (
                          <span className="font-semibold text-emerald-300">
                            {w.alias}
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-slate-400 ml-2">
                          {w.winRatePct}% WR · {w.holdStyle}
                        </span>
                      </div>
                      <div className="text-right font-mono text-[11px] text-slate-300 shrink-0 tabular-nums">
                        {w.amountUsd > 0 ? formatUsdCompact(w.amountUsd) : 'Swap'} ·{' '}
                        {new Date(w.timestampMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </Wrapper>
  );
};
