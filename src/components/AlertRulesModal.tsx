import React, { useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  CheckCheck,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AlertInboxItem,
  ChainFilter,
  CustomAlertRule,
  SupportedChain,
} from '../types/alphascope.ts';
import { formatUsdCompact } from '../lib/format.ts';

interface AlertRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: CustomAlertRule[];
  inbox: AlertInboxItem[];
  onSaveRules: (next: CustomAlertRule[]) => void;
  onMarkAllRead: () => void;
  onClearInbox: () => void;
  onAuditToken: (address: string, chain: SupportedChain) => void;
}

export const AlertRulesModal: React.FC<AlertRulesModalProps> = ({
  isOpen,
  onClose,
  rules,
  inbox,
  onSaveRules,
  onMarkAllRead,
  onClearInbox,
  onAuditToken,
}) => {
  const [tab, setTab] = useState<'inbox' | 'rules'>('inbox');
  const [name, setName] = useState('');
  const [chain, setChain] = useState<ChainFilter>('all');
  const [maxMarketCapUsd, setMaxMarketCapUsd] = useState(400_000);
  const [minLiquidityUsd, setMinLiquidityUsd] = useState(20_000);
  const [minDemandScore, setMinDemandScore] = useState(65);
  const [minEntropy, setMinEntropy] = useState(0.55);
  const [minBuys5m, setMinBuys5m] = useState(12);
  const [requireSafetyPass, setRequireSafetyPass] = useState(true);

  if (!isOpen) return null;

  const unreadCount = inbox.filter((i) => !i.read).length;

  const handleToggleRule = (id: string) => {
    onSaveRules(
      rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleDeleteRule = (id: string) => {
    onSaveRules(rules.filter((r) => r.id !== id));
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim() || `Custom Rule (${chain.toUpperCase()} <${formatUsdCompact(maxMarketCapUsd)})`;
    const newRule: CustomAlertRule = {
      id: `rule-${Date.now()}`,
      name: cleanName.slice(0, 64),
      enabled: true,
      chain,
      maxMarketCapUsd: Math.max(10_000, Math.min(5_000_000, maxMarketCapUsd)),
      minLiquidityUsd: Math.max(1_000, Math.min(1_000_000, minLiquidityUsd)),
      minEntropy: Math.max(0, Math.min(1, minEntropy)),
      minDemandScore: Math.max(0, Math.min(100, minDemandScore)),
      requireSafetyPass,
      minBuys5m: Math.max(0, Math.min(500, minBuys5m)),
      createdAt: Date.now(),
    };
    onSaveRules([newRule, ...rules].slice(0, 20));
    setName('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65">
      <div
        className="w-full max-w-xl bg-[#0B111E] border-l border-slate-800 h-full flex flex-col shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Custom Alert Rules & Inbox"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-slate-100">
              Custom Alert Rules & Signal Inbox
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-100 cursor-pointer"
            aria-label="Close Alerts Drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="px-5 py-2.5 border-b border-slate-800 bg-[#090E17] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('inbox')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'inbox'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-slate-100'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Alert Inbox ({unreadCount} unread)</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('rules')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'rules'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Trigger Rules ({rules.length})</span>
            </button>
          </div>

          {tab === 'inbox' && inbox.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-emerald-300 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded cursor-pointer"
              >
                <CheckCheck className="w-3 h-3" />
                <span>Read All</span>
              </button>
              <button
                type="button"
                onClick={onClearInbox}
                className="px-2 py-1 text-[11px] font-mono text-rose-300 bg-slate-900 border border-slate-800 hover:border-rose-500/40 rounded cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'inbox' ? (
            inbox.length === 0 ? (
              <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-8 text-center text-xs text-slate-400 space-y-2">
                <p>No custom rule alerts triggered yet.</p>
                <p className="text-slate-500">
                  Your enabled Trigger Rules automatically evaluate every live Emerging Low-Cap Scanner update (every 20s over SSE) and dispatch sound / desktop / Discord / Telegram notifications on match.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {inbox.map((item) => (
                  <div
                    key={item.id}
                    className={`bg-[#0F172A] border rounded-lg p-3.5 space-y-2 ${
                      item.read ? 'border-slate-800/80' : 'border-emerald-500/45'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {!item.read && (
                            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          )}
                          <span className="text-sm font-bold text-slate-100">
                            ${item.symbol}
                          </span>
                          <span className="text-[10.5px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                            {item.chain}
                          </span>
                          <span className="text-[11px] font-mono text-emerald-300">
                            {item.ruleName}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-1 tabular-nums">
                          MC {formatUsdCompact(item.marketCapUsd)} · Liq{' '}
                          {formatUsdCompact(item.liquidityUsd)} · Demand{' '}
                          {item.demandScore} · Entropy {item.entropy.toFixed(2)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onAuditToken(item.tokenAddress, item.chain);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md shrink-0 cursor-pointer"
                      >
                        <span>Audit</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{item.reason}</span>
                      <span className="font-mono text-slate-500 shrink-0 ml-2">
                        {new Date(item.triggeredAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <>
              {/* Create Rule Form */}
              <form
                onSubmit={handleAddRule}
                className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-100">
                  Create Composite Scanner Alert Rule
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="col-span-2 sm:col-span-1 space-y-1">
                    <span className="text-slate-400 text-[11px]">Rule Name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Stealth SOL <$250K"
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
                    />
                  </label>
                  <label className="col-span-2 sm:col-span-1 space-y-1">
                    <span className="text-slate-400 text-[11px]">Chain</span>
                    <select
                      value={chain}
                      onChange={(e) => setChain(e.target.value as ChainFilter)}
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
                    >
                      <option value="all">All Chains</option>
                      <option value="solana">Solana</option>
                      <option value="base">Base</option>
                      <option value="ethereum">Ethereum</option>
                      <option value="bsc">BSC</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-slate-400 text-[11px]">Max Market Cap ($)</span>
                    <input
                      type="number"
                      min={10000}
                      max={5000000}
                      step={10000}
                      value={maxMarketCapUsd}
                      onChange={(e) => setMaxMarketCapUsd(Number(e.target.value) || 400000)}
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 text-[11px]">Min Liquidity ($)</span>
                    <input
                      type="number"
                      min={1000}
                      max={1000000}
                      step={5000}
                      value={minLiquidityUsd}
                      onChange={(e) => setMinLiquidityUsd(Number(e.target.value) || 20000)}
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-slate-400 text-[11px]">Min Demand Score (0-100)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={minDemandScore}
                      onChange={(e) => setMinDemandScore(Number(e.target.value) || 0)}
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 text-[11px]">Min Buy Entropy (0.0-1.0)</span>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={minEntropy}
                      onChange={(e) => setMinEntropy(Number(e.target.value) || 0)}
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-slate-400 text-[11px]">Min 5m Buys</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={minBuys5m}
                      onChange={(e) => setMinBuys5m(Number(e.target.value) || 0)}
                      className="w-full bg-[#090E17] border border-slate-700/80 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums"
                    />
                  </label>

                  <label className="flex items-center gap-2 pt-5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireSafetyPass}
                      onChange={(e) => setRequireSafetyPass(e.target.checked)}
                      className="accent-emerald-400 cursor-pointer"
                    />
                    <span>Require Safety Pass</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Trigger Rule</span>
                </button>
              </form>

              {/* Existing Rules */}
              <div className="space-y-2.5">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className={`bg-[#0F172A] border rounded-lg p-3.5 flex items-start justify-between gap-3 ${
                      rule.enabled ? 'border-slate-700/90' : 'border-slate-800/70 opacity-65'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => handleToggleRule(rule.id)}
                          className="accent-emerald-400 cursor-pointer"
                          aria-label={`Enable ${rule.name}`}
                        />
                        <span className="text-xs font-semibold text-slate-100">
                          {rule.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono uppercase text-slate-300">
                          {rule.chain}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        MC ≤ {formatUsdCompact(rule.maxMarketCapUsd)} · Liq ≥{' '}
                        {formatUsdCompact(rule.minLiquidityUsd)} · Demand ≥{' '}
                        {rule.minDemandScore} · Entropy ≥ {rule.minEntropy.toFixed(2)} · 5m Buys ≥{' '}
                        {rule.minBuys5m}
                        {rule.requireSafetyPass ? ' · Safety Pass' : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 shrink-0 cursor-pointer"
                      aria-label={`Delete ${rule.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
