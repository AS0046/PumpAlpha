import React from 'react';
import type {
  OnChainForensics,
  SmartWalletMatch,
  SupportedChain,
} from '../types/alphascope.ts';
import { truncateAddress } from '../lib/format.ts';

interface HolderClusterGraphProps {
  chain: SupportedChain;
  forensics: OnChainForensics;
  smartWalletMatches: SmartWalletMatch[];
  onInspectWallet: (address: string, chain: SupportedChain) => void;
}

export const HolderClusterGraph: React.FC<HolderClusterGraphProps> = ({
  chain,
  forensics,
  smartWalletMatches,
  onInspectWallet,
}) => {
  const topHolders = forensics.topHolders.slice(0, 10);
  const clusters = forensics.sharedFundingParents.slice(0, 3);

  if (topHolders.length === 0 && clusters.length === 0) {
    return null;
  }

  const smartSet = new Set(
    smartWalletMatches.map((m) => m.wallet.address.toLowerCase())
  );
  const clusteredWallets = new Set<string>();
  for (const c of clusters) {
    for (const w of c.wallets) {
      clusteredWallets.add(w.toLowerCase());
    }
  }

  const maxPct = Math.max(5, ...topHolders.map((h) => h.pct));

  return (
    <div className="pt-3 border-t border-slate-800/80 space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-200">
          Holder Concentration & Funding Cluster Map
        </span>
        <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-sm bg-emerald-400" />
            Smart
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-sm bg-rose-400" />
            Cluster/Heavy
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-sm bg-slate-500" />
            LP
          </span>
        </div>
      </div>

      {/* Top Holders Horizontal Bar Map */}
      {topHolders.length > 0 && (
        <div className="bg-[#090E17] border border-slate-800 rounded-md p-2.5 space-y-1.5">
          {topHolders.slice(0, 8).map((holder, idx) => {
            const lower = holder.wallet.toLowerCase();
            const isSmart = smartSet.has(lower);
            const isCluster = clusteredWallets.has(lower);
            const isHeavy = !holder.isLp && holder.pct >= 5;
            const barWidth = Math.max(4, Math.min(100, (holder.pct / maxPct) * 100));

            const barColor = holder.isLp
              ? 'bg-slate-600'
              : isSmart
                ? 'bg-emerald-400'
                : isCluster || isHeavy
                  ? 'bg-rose-400'
                  : 'bg-sky-400/80';

            return (
              <div
                key={`${holder.wallet}-${idx}`}
                className="flex items-center gap-2 text-[10.5px] font-mono tabular-nums"
              >
                <button
                  type="button"
                  onClick={() => onInspectWallet(holder.wallet, chain)}
                  title="Open Wallet X-Ray"
                  className="w-28 text-left text-slate-300 hover:text-emerald-300 underline decoration-slate-700 hover:decoration-emerald-400 truncate shrink-0 cursor-pointer"
                >
                  {truncateAddress(holder.wallet)}
                  {holder.isLp ? ' (LP)' : ''}
                </button>
                <div className="flex-1 h-2 bg-slate-900 rounded overflow-hidden">
                  <div
                    className={`h-full rounded ${barColor}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
                <span
                  className={`w-12 text-right shrink-0 ${
                    holder.isLp
                      ? 'text-slate-500'
                      : isCluster || isHeavy
                        ? 'text-rose-300 font-semibold'
                        : 'text-slate-300'
                  }`}
                >
                  {holder.pct.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Shared Funding Parent SVG Hub-and-Spoke Graph */}
      {clusters.length > 0 && (
        <div className="bg-rose-950/20 border border-rose-500/35 rounded-md p-2.5">
          <div className="text-[10.5px] font-mono text-rose-300 mb-1.5">
            Shared Funding Parent Topology ({clusters.length} cluster
            {clusters.length > 1 ? 's' : ''})
          </div>
          <svg
            viewBox={`0 0 360 ${clusters.length * 64 + 12}`}
            className="w-full h-auto"
            role="img"
            aria-label="Shared funding wallet cluster graph"
          >
            {clusters.map((cluster, cIdx) => {
              const baseY = cIdx * 64 + 34;
              const childCount = Math.min(4, cluster.wallets.length);
              return (
                <g key={cluster.parent}>
                  {/* Parent Funding Hub */}
                  <g
                    onClick={() => onInspectWallet(cluster.parent, chain)}
                    className="cursor-pointer"
                  >
                    <rect
                      x="6"
                      y={baseY - 12}
                      width="112"
                      height="24"
                      rx="4"
                      fill="#1e1b2e"
                      stroke="#f43f5e"
                      strokeWidth="1.2"
                    />
                    <text
                      x="62"
                      y={baseY + 4}
                      textAnchor="middle"
                      fill="#fda4af"
                      fontSize="9.5"
                      fontFamily="monospace"
                    >
                      {truncateAddress(cluster.parent)}
                    </text>
                  </g>

                  {/* Spoke edges + Funded Buyer Nodes */}
                  {cluster.wallets.slice(0, childCount).map((w, wIdx) => {
                    const spread = childCount === 1 ? 0 : (wIdx - (childCount - 1) / 2) * 16;
                    const childY = baseY + spread;
                    return (
                      <g
                        key={w}
                        onClick={() => onInspectWallet(w, chain)}
                        className="cursor-pointer"
                      >
                        <line
                          x1="118"
                          y1={baseY}
                          x2="218"
                          y2={childY}
                          stroke="#fb7185"
                          strokeOpacity="0.6"
                          strokeWidth="1.2"
                          strokeDasharray="3 2"
                        />
                        <circle cx="222" cy={childY} r="3.5" fill="#fb7185" />
                        <text
                          x="232"
                          y={childY + 3.5}
                          fill="#e2e8f0"
                          fontSize="9.5"
                          fontFamily="monospace"
                        >
                          {truncateAddress(w)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
