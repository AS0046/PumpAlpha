import React, { useMemo, useState } from 'react';
import { Calculator, ExternalLink, Smartphone } from 'lucide-react';
import type {
  GeminiSignalReport,
  SupportedChain,
  TokenMarketData,
} from '../types/alphascope.ts';
import {
  formatPriceUsd,
  formatUsdCompact,
  isSafeHttpUrl,
} from '../lib/format.ts';
import { resolveExternalLink } from '../lib/deepLinks.ts';

interface PositionPlanBarProps {
  token: TokenMarketData;
  signal: GeminiSignalReport | null;
  accountUsd: number;
  riskPct: number;
  onUpdateRiskSizing: (accountUsd: number, riskPct: number) => void;
}

const CHAIN_NATIVE_META: Record<
  SupportedChain,
  { symbol: string; approxUsd: number; swapLabel: string }
> = {
  solana: { symbol: 'SOL', approxUsd: 180, swapLabel: 'Jupiter Swap' },
  base: { symbol: 'ETH', approxUsd: 3000, swapLabel: 'Uniswap (Base)' },
  ethereum: { symbol: 'ETH', approxUsd: 3000, swapLabel: 'Uniswap (ETH)' },
  bsc: { symbol: 'BNB', approxUsd: 600, swapLabel: 'PancakeSwap' },
};

function buildExternalLinks(token: TokenMarketData): Array<{ label: string; url: string }> {
  const addr = encodeURIComponent(token.address);
  const links: Array<{ label: string; url: string }> = [];

  if (token.chain === 'solana') {
    links.push(
      { label: 'Jupiter', url: `https://jup.ag/swap/SOL-${addr}` },
      { label: 'GMGN', url: `https://gmgn.ai/sol/token/${addr}` },
      { label: 'Pump.fun', url: `https://pump.fun/coin/${addr}` },
      { label: 'Birdeye', url: `https://birdeye.so/token/${addr}?chain=solana` },
      { label: 'Solscan', url: `https://solscan.io/token/${addr}` },
      { label: 'Bubblemaps', url: `https://app.bubblemaps.io/sol/token/${addr}` }
    );
  } else if (token.chain === 'base') {
    links.push(
      {
        label: 'Uniswap',
        url: `https://app.uniswap.org/swap?chain=base&outputCurrency=${addr}`,
      },
      { label: 'GMGN', url: `https://gmgn.ai/base/token/${addr}` },
      { label: 'Birdeye', url: `https://birdeye.so/token/${addr}?chain=base` },
      { label: 'BaseScan', url: `https://basescan.org/token/${addr}` },
      { label: 'Bubblemaps', url: `https://app.bubblemaps.io/base/token/${addr}` }
    );
  } else if (token.chain === 'ethereum') {
    links.push(
      {
        label: 'Uniswap',
        url: `https://app.uniswap.org/swap?chain=mainnet&outputCurrency=${addr}`,
      },
      { label: 'GMGN', url: `https://gmgn.ai/eth/token/${addr}` },
      { label: 'Birdeye', url: `https://birdeye.so/token/${addr}?chain=ethereum` },
      { label: 'Etherscan', url: `https://etherscan.io/token/${addr}` },
      { label: 'Bubblemaps', url: `https://app.bubblemaps.io/eth/token/${addr}` }
    );
  } else {
    links.push(
      {
        label: 'PancakeSwap',
        url: `https://pancakeswap.finance/swap?outputCurrency=${addr}`,
      },
      { label: 'GMGN', url: `https://gmgn.ai/bsc/token/${addr}` },
      { label: 'Birdeye', url: `https://birdeye.so/token/${addr}?chain=bsc` },
      { label: 'BscScan', url: `https://bscscan.com/token/${addr}` },
      { label: 'Bubblemaps', url: `https://app.bubblemaps.io/bsc/token/${addr}` }
    );
  }

  if (isSafeHttpUrl(token.url)) {
    links.push({ label: 'DexScreener', url: token.url });
  }

  return links.filter((l) => isSafeHttpUrl(l.url));
}

function inferStopPctFromSignal(
  signal: GeminiSignalReport | null,
  currentPrice: number
): number {
  const raw = signal?.invalidationTrigger?.priceLevel;
  if (!raw || currentPrice <= 0) return 22;

  const pctMatch = raw.match(/-\s*([0-9]+(?:\.[0-9]+)?)\s*%/);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct) && pct >= 5 && pct <= 75) return Math.round(pct);
  }

  const priceMatch = raw.match(/\$\s*([0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?)/i);
  if (priceMatch) {
    const stopPrice = Number(priceMatch[1]);
    if (
      Number.isFinite(stopPrice) &&
      stopPrice > 0 &&
      stopPrice < currentPrice &&
      stopPrice >= currentPrice * 0.2
    ) {
      const computed = ((currentPrice - stopPrice) / currentPrice) * 100;
      if (computed >= 5 && computed <= 75) return Math.round(computed);
    }
  }
  return 22;
}

export const PositionPlanBar: React.FC<PositionPlanBarProps> = ({
  token,
  signal,
  accountUsd,
  riskPct,
  onUpdateRiskSizing,
}) => {
  const inferredStop = useMemo(
    () => inferStopPctFromSignal(signal, token.priceUsd),
    [signal, token.priceUsd]
  );
  const [customStopPct, setCustomStopPct] = useState<number | null>(null);
  const stopPct = customStopPct ?? inferredStop;

  const nativeMeta = CHAIN_NATIVE_META[token.chain];
  const links = useMemo(() => buildExternalLinks(token), [token]);

  const safeAccount = Math.max(10, Math.min(10_000_000, accountUsd || 100));
  const safeSizePct = Math.max(0.25, Math.min(100, riskPct || 5));
  const safeStopPct = Math.max(5, Math.min(80, stopPct || 22));

  const positionUsd = Math.min(safeAccount, (safeAccount * safeSizePct) / 100);
  const maxStopLossUsd = positionUsd * (safeStopPct / 100);
  const nativeEst = positionUsd / nativeMeta.approxUsd;
  const stopPrice = token.priceUsd > 0 ? token.priceUsd * (1 - safeStopPct / 100) : 0;
  const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
  const formattedPositionUsd =
    positionUsd < 1000
      ? `$${positionUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : formatUsdCompact(positionUsd);

  const rungs = [
    { label: '2x Initial Out', mult: 2, action: 'Sell 50%' },
    { label: '5x Core Trim', mult: 5, action: 'Sell 30%' },
    { label: '10x Moonbag', mult: 10, action: 'Ride 20%' },
  ];

  return (
    <section className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 space-y-3">
      {/* Top Row: Position Sizing Controls + Computed Size */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-emerald-400 shrink-0" />
          <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
            Position Plan & Execution Desk
          </h3>
        </div>

        {/* 1-Click Safe External Deep-Links */}
        <div className="flex flex-wrap items-center gap-1.5">
          {links.map((link, idx) => {
            const resolved = resolveExternalLink(link.url);
            return (
              <a
                key={link.label}
                href={resolved.href}
                target={resolved.isNativeIntent ? undefined : '_blank'}
                rel={resolved.isNativeIntent ? undefined : 'noopener noreferrer'}
                title={
                  resolved.isNativeIntent
                    ? `Open in ${link.label} app`
                    : `Open on ${link.label}`
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono transition-colors ${
                  idx === 0
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/25 font-semibold'
                    : resolved.isNativeIntent
                      ? 'bg-sky-500/10 border-sky-500/35 text-sky-200 hover:bg-sky-500/20 hover:border-sky-400/60'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-slate-100 hover:border-slate-700'
                }`}
              >
                <span>{link.label}</span>
                {resolved.isNativeIntent ? (
                  <Smartphone className="w-2.5 h-2.5 text-sky-400" />
                ) : (
                  <ExternalLink className="w-2.5 h-2.5" />
                )}
              </a>
            );
          })}
        </div>
      </div>

      {/* Sizing Inputs + Output Strip + TP Rungs */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-stretch">
        {/* Inputs */}
        <div className="xl:col-span-4 grid grid-cols-3 gap-2 bg-[#090E17] border border-slate-800 rounded-md p-2.5 text-[11px] min-w-0">
          <label className="space-y-1 min-w-0">
            <span className="text-slate-400 block truncate">Bankroll ($)</span>
            <input
              type="number"
              min={10}
              max={10000000}
              step={10}
              value={safeAccount}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 10) {
                  onUpdateRiskSizing(v, safeSizePct);
                }
              }}
              className="w-full min-w-0 bg-slate-900 border border-slate-700/80 rounded px-2 py-1 font-mono text-xs text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 min-w-0">
            <span className="text-slate-400 block truncate">Size (%)</span>
            <input
              type="number"
              min={1}
              max={100}
              step={1}
              value={safeSizePct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onUpdateRiskSizing(safeAccount, v);
                }
              }}
              className="w-full min-w-0 bg-slate-900 border border-slate-700/80 rounded px-2 py-1 font-mono text-xs text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 min-w-0">
            <span className="text-slate-400 block truncate">Stop (%)</span>
            <input
              type="number"
              min={5}
              max={80}
              step={1}
              value={safeStopPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 5) {
                  setCustomStopPct(v);
                }
              }}
              className="w-full min-w-0 bg-slate-900 border border-slate-700/80 rounded px-2 py-1 font-mono text-xs text-rose-300 tabular-nums focus:outline-none focus:border-rose-500/60"
            />
          </label>
        </div>

        {/* Computed Entry Size & Hard Stop */}
        <div className="xl:col-span-3 bg-[#090E17] border border-slate-800 rounded-md p-2.5 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums min-w-0">
          <div className="min-w-0">
            <div className="text-[10.5px] text-slate-400">Trade Size</div>
            <div className="text-sm font-bold text-emerald-400">
              {formattedPositionUsd}
            </div>
            <div className="text-[10px] text-slate-500">
              ~{nativeEst < 0.1 ? nativeEst.toFixed(3) : nativeEst.toFixed(2)} {nativeMeta.symbol} · SL -${maxStopLossUsd.toFixed(2)}
            </div>
          </div>
          <div className="text-right min-w-0">
            <div className="text-[10.5px] text-slate-400">Hard Stop (-{safeStopPct}%)</div>
            <div className="text-xs font-semibold text-rose-300">
              {stopPrice > 0 ? formatPriceUsd(stopPrice) : '—'}
            </div>
            <div className="text-[10px] text-slate-500">
              {mcap > 0 ? `${formatUsdCompact(mcap * (1 - safeStopPct / 100))} MC` : ''}
            </div>
          </div>
        </div>

        {/* Staggered Take-Profit Rungs */}
        <div className="xl:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
          {rungs.map((r) => (
            <div
              key={r.label}
              className="bg-[#090E17] border border-slate-800 rounded-md px-2.5 py-2 font-mono tabular-nums min-w-0 flex sm:block items-center justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-1 text-[10px] shrink-0">
                <span className="text-emerald-300 font-semibold">{r.label}</span>
              </div>
              <div className="text-xs font-semibold text-slate-100 sm:mt-0.5 truncate">
                {token.priceUsd > 0 ? formatPriceUsd(token.priceUsd * r.mult) : '—'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                {mcap > 0 ? `${formatUsdCompact(mcap * r.mult)} MC · ` : ''}
                {r.action}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
