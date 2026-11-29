import React, { useState } from 'react';
import {
  Edit2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BenchmarkOutcomeType,
  DumpRiskRating,
  HistoricalBenchmark,
  HoldStyle,
  KolEntry,
  SmartWalletEntry,
  SupportedChain,
} from '../types/alphascope.ts';
import type { DrawerTab } from './TopBar.tsx';
import { formatChainShort, formatUsdCompact, truncateAddress } from '../lib/format.ts';
import { isValidWalletAddr, parseSmartWalletsBulkImport } from '../lib/storage.ts';

interface IntelligenceDrawerProps {
  activeTab: DrawerTab | null;
  onChangeTab: (tab: DrawerTab) => void;
  onClose: () => void;
  smartWallets: SmartWalletEntry[];
  onSaveSmartWallets: (next: SmartWalletEntry[]) => void;
  kols: KolEntry[];
  onSaveKols: (next: KolEntry[]) => void;
  benchmarks: HistoricalBenchmark[];
  onSaveBenchmarks: (next: HistoricalBenchmark[]) => void;
  onResetBenchmarks: () => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const IntelligenceDrawer: React.FC<IntelligenceDrawerProps> = ({
  activeTab,
  onChangeTab,
  onClose,
  smartWallets,
  onSaveSmartWallets,
  kols,
  onSaveKols,
  benchmarks,
  onSaveBenchmarks,
  onResetBenchmarks,
  onNotify,
}) => {
  // Smart Wallet form state
  const [editingWalletId, setEditingWalletId] = useState<string | null>(null);
  const [swAddress, setSwAddress] = useState('');
  const [swAlias, setSwAlias] = useState('');
  const [swChain, setSwChain] = useState<SupportedChain>('solana');
  const [swWinRate, setSwWinRate] = useState('72');
  const [swHoldStyle, setSwHoldStyle] = useState<HoldStyle>('Multi-Week Moonshot Holder');
  const [swWinnersText, setSwWinnersText] = useState('');
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // KOL form state
  const [editingKolId, setEditingKolId] = useState<string | null>(null);
  const [kolName, setKolName] = useState('');
  const [kolHandle, setKolHandle] = useState('');
  const [kolWalletsText, setKolWalletsText] = useState('');
  const [kolDumpRisk, setKolDumpRisk] = useState<DumpRiskRating>('Medium');
  const [kolNotes, setKolNotes] = useState('');

  // Live Pump.fun / Kolscan Leaderboard Sync state
  const [leaderboardTf, setLeaderboardTf] = useState<1 | 7 | 30>(30);
  const [isSyncingLeaderboard, setIsSyncingLeaderboard] = useState(false);

  // Benchmark form state
  const [editingBenchId, setEditingBenchId] = useState<string | null>(null);
  const [bName, setBName] = useState('');
  const [bOutcome, setBOutcome] = useState<BenchmarkOutcomeType>('Multi-Week Moonshot');
  const [bMcap, setBMcap] = useState('220000');
  const [bLiqRatio, setBLiqRatio] = useState('18');
  const [bBuySell, setBBuySell] = useState('1.75');
  const [bTop10, setBTop10] = useState('19');
  const [bSmartWallets, setBSmartWallets] = useState('3');
  const [bEntropy, setBEntropy] = useState('0.84');
  const [bSummary, setBSummary] = useState('');
  const [bCatalyst, setBCatalyst] = useState('');

  if (!activeTab) return null;

  // --- Smart Wallet Handlers ---
  const resetWalletForm = () => {
    setEditingWalletId(null);
    setSwAddress('');
    setSwAlias('');
    setSwChain('solana');
    setSwWinRate('72');
    setSwHoldStyle('Multi-Week Moonshot Holder');
    setSwWinnersText('');
  };

  const handleWalletSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = swAddress.trim();
    if (!isValidWalletAddr(addr)) {
      onNotify('error', 'Enter a valid Solana (Base58) or EVM (0x...) wallet address.');
      return;
    }
    const winners = swWinnersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const inferredChain: SupportedChain = addr.startsWith('0x')
      ? swChain === 'solana'
        ? 'base'
        : swChain
      : 'solana';

    const entry: SmartWalletEntry = {
      id: editingWalletId ?? `sw-${Date.now()}`,
      address: addr,
      alias: swAlias.trim() || `Smart Wallet ${addr.slice(0, 6)}`,
      chain: inferredChain,
      winRatePct: Math.max(0, Math.min(100, Number(swWinRate) || 65)),
      winnersRecognized: winners,
      winnersCount: Math.max(1, winners.length),
      holdStyle: swHoldStyle,
    };

    if (editingWalletId) {
      onSaveSmartWallets(
        smartWallets.map((w) => (w.id === editingWalletId ? entry : w))
      );
      onNotify('success', `Updated smart wallet "${entry.alias}".`);
    } else {
      const exists = smartWallets.some(
        (w) => w.address.toLowerCase() === addr.toLowerCase()
      );
      if (exists) {
        onNotify('error', 'This wallet address is already tracked in Smart Wallets.');
        return;
      }
      onSaveSmartWallets([entry, ...smartWallets]);
      onNotify('success', `Added "${entry.alias}" to Smart Wallets & Pedigree.`);
    }
    resetWalletForm();
  };

  const handleBulkImportSubmit = () => {
    try {
      const parsed = parseSmartWalletsBulkImport(bulkText);
      const existingByAddr = new Set(smartWallets.map((w) => w.address.toLowerCase()));
      const fresh = parsed.filter((w) => !existingByAddr.has(w.address.toLowerCase()));
      onSaveSmartWallets([...fresh, ...smartWallets]);
      onNotify(
        'success',
        `Imported ${fresh.length} new smart wallet(s) (${parsed.length - fresh.length} duplicates skipped).`
      );
      setBulkText('');
      setShowBulkImport(false);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Bulk import failed.');
    }
  };

  interface LiveLeaderboardRow {
    rank: number;
    name: string;
    walletAddress: string;
    handle: string;
    profitSol: number;
    wins: number;
    losses: number;
    winRatePct: number;
    timeframeDays: 1 | 7 | 30;
    dumpRisk: DumpRiskRating;
    holdStyle: HoldStyle;
    notes: string;
  }

  const handleSyncPumpFunLeaderboard = async (target: 'kols' | 'wallets') => {
    setIsSyncingLeaderboard(true);
    try {
      const limit = target === 'kols' ? 30 : 15;
      const res = await fetch(
        `/api/leaderboard/kols?timeframe=${leaderboardTf}&limit=${limit}`
      );
      const data = (await res.json()) as {
        entries?: LiveLeaderboardRow[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.entries)) {
        throw new Error(data.error || 'Failed to sync Pump.fun leaderboard.');
      }

      if (target === 'kols') {
        const byWallet = new Map<string, KolEntry>();
        const nextKols = kols.map((k) => {
          const clone: KolEntry = { ...k, wallets: [...k.wallets] };
          for (const w of clone.wallets) byWallet.set(w.toLowerCase(), clone);
          return clone;
        });

        let added = 0;
        let updated = 0;

        for (const row of data.entries) {
          const key = row.walletAddress.toLowerCase();
          const existing = byWallet.get(key);
          if (existing) {
            existing.notes = row.notes;
            if (!existing.handle || existing.handle.startsWith('@pumpfun')) {
              existing.handle = row.handle;
            }
            updated += 1;
          } else {
            const fresh: KolEntry = {
              id: `kol-pf-${row.walletAddress.slice(0, 8)}`,
              name: row.name,
              handle: row.handle,
              wallets: [row.walletAddress],
              dumpRisk: row.dumpRisk,
              notes: row.notes,
            };
            nextKols.unshift(fresh);
            byWallet.set(key, fresh);
            added += 1;
          }
        }

        onSaveKols(nextKols.slice(0, 100));
        onNotify(
          'success',
          `Synced Pump.fun/Kolscan ${leaderboardTf}D leaderboard: ${added} added, ${updated} updated.`
        );
      } else {
        const byAddr = new Map<string, SmartWalletEntry>();
        const nextWallets = smartWallets.map((w) => {
          const clone: SmartWalletEntry = {
            ...w,
            winnersRecognized: [...w.winnersRecognized],
          };
          byAddr.set(w.address.toLowerCase(), clone);
          return clone;
        });

        let added = 0;
        let updated = 0;

        for (const row of data.entries) {
          const key = row.walletAddress.toLowerCase();
          const badge = `Pump.fun/Kolscan #${row.rank} ${leaderboardTf}D (+${row.profitSol} SOL)`;
          const existing = byAddr.get(key);
          if (existing) {
            existing.winRatePct = row.winRatePct;
            existing.holdStyle = row.holdStyle;
            if (!existing.winnersRecognized.some((x) => x.includes(`+${row.profitSol} SOL`))) {
              existing.winnersRecognized = [
                badge,
                ...existing.winnersRecognized.filter(
                  (x) => !x.startsWith(`Pump.fun/Kolscan #`)
                ),
              ].slice(0, 10);
            }
            updated += 1;
          } else {
            const fresh: SmartWalletEntry = {
              id: `sw-pf-${row.walletAddress.slice(0, 8)}`,
              address: row.walletAddress,
              alias: `${row.name} (Pump.fun #${row.rank} ${leaderboardTf}D)`,
              chain: 'solana',
              winRatePct: row.winRatePct,
              winnersRecognized: [
                badge,
                row.wins + row.losses > 0
                  ? `${row.wins}W / ${row.losses}L (${row.winRatePct}% WR)`
                  : `Verified ${row.handle}`,
              ],
              winnersCount: Math.max(1, row.wins),
              holdStyle: row.holdStyle,
              discoveredAt: Date.now(),
            };
            nextWallets.unshift(fresh);
            byAddr.set(key, fresh);
            added += 1;
          }
        }

        onSaveSmartWallets(nextWallets.slice(0, 250));
        onNotify(
          'success',
          `Synced top ${data.entries.length} Pump.fun ${leaderboardTf}D traders: ${added} added, ${updated} updated.`
        );
      }
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Unable to sync Pump.fun leaderboard.'
      );
    } finally {
      setIsSyncingLeaderboard(false);
    }
  };

  // --- KOL Handlers ---
  const resetKolForm = () => {
    setEditingKolId(null);
    setKolName('');
    setKolHandle('');
    setKolWalletsText('');
    setKolDumpRisk('Medium');
    setKolNotes('');
  };

  const handleKolSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kolName.trim() || !kolHandle.trim()) {
      onNotify('error', 'Provide both KOL Name and X/Telegram Handle.');
      return;
    }
    const wallets = kolWalletsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((w) => isValidWalletAddr(w));

    const entry: KolEntry = {
      id: editingKolId ?? `kol-${Date.now()}`,
      name: kolName.trim().slice(0, 64),
      handle: kolHandle.trim().slice(0, 64),
      wallets,
      dumpRisk: kolDumpRisk,
      notes: kolNotes.trim().slice(0, 220) || undefined,
    };

    if (editingKolId) {
      onSaveKols(kols.map((k) => (k.id === editingKolId ? entry : k)));
      onNotify('success', `Updated KOL "${entry.name}".`);
    } else {
      onSaveKols([entry, ...kols]);
      onNotify('success', `Added KOL "${entry.name}" to watchlist.`);
    }
    resetKolForm();
  };

  // --- Benchmark Handlers ---
  const resetBenchmarkForm = () => {
    setEditingBenchId(null);
    setBName('');
    setBOutcome('Multi-Week Moonshot');
    setBMcap('220000');
    setBLiqRatio('18');
    setBBuySell('1.75');
    setBTop10('19');
    setBSmartWallets('3');
    setBEntropy('0.84');
    setBSummary('');
    setBCatalyst('');
  };

  const handleBenchmarkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bName.trim()) {
      onNotify('error', 'Provide a Coin or Archetype Name.');
      return;
    }
    const entry: HistoricalBenchmark = {
      id: editingBenchId ?? `bench-${Date.now()}`,
      coinName: bName.trim().slice(0, 64),
      outcomeType: bOutcome,
      snapshotMarketCap: Math.max(10_000, Number(bMcap) || 250_000),
      liquidityRatioPct: Math.max(1, Number(bLiqRatio) || 15),
      buySellRatio1h: Math.max(0.1, Number(bBuySell) || 1.5),
      top10HolderPct: Math.max(1, Math.min(100, Number(bTop10) || 20)),
      smartWalletsPresent: Math.max(0, Math.round(Number(bSmartWallets) || 2)),
      buySizeEntropy: Math.max(0.05, Math.min(0.99, Number(bEntropy) || 0.78)),
      historicalOutcomeSummary:
        bSummary.trim().slice(0, 260) ||
        'Custom historical benchmark added by user.',
      keyCatalystNotes: bCatalyst.trim().slice(0, 260),
    };

    if (editingBenchId) {
      onSaveBenchmarks(
        benchmarks.map((b) => (b.id === editingBenchId ? entry : b))
      );
      onNotify('success', `Updated benchmark "${entry.coinName}".`);
    } else {
      onSaveBenchmarks([entry, ...benchmarks]);
      onNotify('success', `Added benchmark "${entry.coinName}".`);
    }
    resetBenchmarkForm();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="AlphaScope Intelligence Databases"
    >
      <div className="w-full max-w-2xl bg-[#0B111E] border-l border-slate-800 h-full flex flex-col">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#090E17] border border-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => onChangeTab('wallets')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'wallets'
                  ? 'bg-slate-800 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Smart Wallets ({smartWallets.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('kols')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'kols'
                  ? 'bg-slate-800 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Known KOLs ({kols.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('benchmarks')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'benchmarks'
                  ? 'bg-slate-800 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Moonshot Benchmarks ({benchmarks.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close intelligence drawer"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* TAB 1: SMART WALLETS & PEDIGREE */}
          {activeTab === 'wallets' && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Smart Wallets & Past Winner Pedigree
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Tracked wallets cross-match early buyers, top holders, and Smart-Money Confluence Radar.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    aria-label="Pump.fun leaderboard timeframe"
                    value={leaderboardTf}
                    onChange={(e) => setLeaderboardTf(Number(e.target.value) as 1 | 7 | 30)}
                    className="px-2 py-1.5 text-[11px] font-mono bg-[#090E17] border border-slate-700 rounded-md text-slate-200"
                  >
                    <option value={30}>30D</option>
                    <option value={7}>7D</option>
                    <option value={1}>1D</option>
                  </select>
                  <button
                    type="button"
                    disabled={isSyncingLeaderboard}
                    onClick={() => void handleSyncPumpFunLeaderboard('wallets')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-cyan-300 bg-cyan-500/10 border border-cyan-500/35 rounded-md hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncingLeaderboard ? 'animate-spin' : ''}`}
                    />
                    <span>Sync Pump.fun</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBulkImport((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/35 rounded-md hover:bg-emerald-500/20 whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import</span>
                  </button>
                </div>
              </div>

              {showBulkImport && (
                <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 space-y-2.5">
                  <div className="text-xs font-medium text-slate-200">
                    Paste CSV rows (address,alias,chain,winRatePct,holdStyle,winners|separated) or JSON array
                  </div>
                  <textarea
                    rows={4}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder="8zFZHu...,Sol Sniper,solana,78,Multi-Week Moonshot Holder,Bought $POPCAT at $180K MC|Bought $WIF at $140K MC"
                    className="w-full p-2.5 text-xs font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBulkImport(false)}
                      className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkImportSubmit}
                      className="px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md cursor-pointer"
                    >
                      Import Wallets
                    </button>
                  </div>
                </div>
              )}

              {/* Add / Edit Smart Wallet Form */}
              <form
                onSubmit={handleWalletSubmit}
                className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 space-y-3 text-xs"
              >
                <div className="font-semibold text-slate-200">
                  {editingWalletId ? 'Edit Smart Wallet' : 'Add Tracked Smart Wallet'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={swAddress}
                    onChange={(e) => setSwAddress(e.target.value)}
                    placeholder="Wallet Address (Solana or 0x...)"
                    className="px-3 py-2 font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={swAlias}
                    onChange={(e) => setSwAlias(e.target.value)}
                    placeholder="Alias / Tag (e.g. Base Conviction Desk)"
                    className="px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <select
                    value={swChain}
                    onChange={(e) => setSwChain(e.target.value as SupportedChain)}
                    className="px-3 py-2 font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                  >
                    <option value="solana">Solana</option>
                    <option value="base">Base</option>
                    <option value="ethereum">Ethereum</option>
                    <option value="bsc">BSC</option>
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={swWinRate}
                      onChange={(e) => setSwWinRate(e.target.value)}
                      placeholder="Win Rate %"
                      className="px-3 py-2 font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                    />
                    <select
                      value={swHoldStyle}
                      onChange={(e) => setSwHoldStyle(e.target.value as HoldStyle)}
                      className="px-2 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                    >
                      <option value="Multi-Week Moonshot Holder">Moonshot Holder</option>
                      <option value="Fast Flipper">Fast Flipper</option>
                    </select>
                  </div>
                </div>
                <input
                  type="text"
                  value={swWinnersText}
                  onChange={(e) => setSwWinnersText(e.target.value)}
                  placeholder="Major Winners (comma-separated, e.g. Bought $POPCAT at $180K MC, Bought $WIF at $140K MC)"
                  className="w-full px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <div className="flex justify-end gap-2">
                  {editingWalletId && (
                    <button
                      type="button"
                      onClick={resetWalletForm}
                      className="px-3 py-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingWalletId ? 'Save Changes' : 'Add Wallet'}</span>
                  </button>
                </div>
              </form>

              {/* Smart Wallet List */}
              <div className="space-y-2.5">
                {smartWallets.map((w) => (
                  <div
                    key={w.id}
                    className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-100">{w.alias}</span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatChainShort(w.chain)} · {truncateAddress(w.address)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 font-mono text-[10px]">
                            {w.winRatePct}% WR · {w.winnersCount} Wins
                          </span>
                          <span className="text-[11px] text-slate-400">{w.holdStyle}</span>
                        </div>
                        {w.winnersRecognized.length > 0 && (
                          <div className="mt-1.5 text-slate-300 leading-relaxed">
                            {w.winnersRecognized.join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${w.alias}`}
                          onClick={() => {
                            setEditingWalletId(w.id);
                            setSwAddress(w.address);
                            setSwAlias(w.alias);
                            setSwChain(w.chain);
                            setSwWinRate(String(w.winRatePct));
                            setSwHoldStyle(w.holdStyle);
                            setSwWinnersText(w.winnersRecognized.join(', '));
                          }}
                          className="p-1.5 text-slate-400 hover:text-emerald-300 rounded cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${w.alias}`}
                          onClick={() =>
                            onSaveSmartWallets(smartWallets.filter((x) => x.id !== w.id))
                          }
                          className="p-1.5 text-slate-400 hover:text-rose-400 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* TAB 2: KNOWN KOLS & CALLERS */}
          {activeTab === 'kols' && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Known KOLs & Callers Database
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Live Pump.fun / Kolscan leaderboard influencers & callers cross-matched against early buyers and live trade tape.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    aria-label="Pump.fun KOL leaderboard timeframe"
                    value={leaderboardTf}
                    onChange={(e) => setLeaderboardTf(Number(e.target.value) as 1 | 7 | 30)}
                    className="px-2 py-1.5 text-[11px] font-mono bg-[#090E17] border border-slate-700 rounded-md text-slate-200"
                  >
                    <option value={30}>30D</option>
                    <option value={7}>7D</option>
                    <option value={1}>1D</option>
                  </select>
                  <button
                    type="button"
                    disabled={isSyncingLeaderboard}
                    onClick={() => void handleSyncPumpFunLeaderboard('kols')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/35 rounded-md hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncingLeaderboard ? 'animate-spin' : ''}`}
                    />
                    <span>Sync Pump.fun Leaderboard</span>
                  </button>
                </div>
              </div>

              <form
                onSubmit={handleKolSubmit}
                className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 space-y-3 text-xs"
              >
                <div className="font-semibold text-slate-200">
                  {editingKolId ? 'Edit KOL Entry' : 'Add Known KOL / Caller'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={kolName}
                    onChange={(e) => setKolName(e.target.value)}
                    placeholder="KOL Name"
                    className="px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={kolHandle}
                    onChange={(e) => setKolHandle(e.target.value)}
                    placeholder="X / TG Handle (@handle)"
                    className="px-3 py-2 font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <select
                    value={kolDumpRisk}
                    onChange={(e) => setKolDumpRisk(e.target.value as DumpRiskRating)}
                    className="px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                  >
                    <option value="Low">Dump Risk: Low</option>
                    <option value="Medium">Dump Risk: Medium</option>
                    <option value="High">Dump Risk: High</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={kolWalletsText}
                  onChange={(e) => setKolWalletsText(e.target.value)}
                  placeholder="Known Public / Side Wallets (comma-separated Solana or EVM addresses)"
                  className="w-full px-3 py-2 font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <input
                  type="text"
                  value={kolNotes}
                  onChange={(e) => setKolNotes(e.target.value)}
                  placeholder="Behavioral notes (e.g. trims 40% within 30m of post)"
                  className="w-full px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <div className="flex justify-end gap-2">
                  {editingKolId && (
                    <button
                      type="button"
                      onClick={resetKolForm}
                      className="px-3 py-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingKolId ? 'Save KOL' : 'Add KOL'}</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2.5">
                {kols.map((k) => (
                  <div
                    key={k.id}
                    className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-100">{k.name}</span>
                          <span className="font-mono text-slate-400">{k.handle}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                              k.dumpRisk === 'High'
                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                : k.dumpRisk === 'Medium'
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                  : 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                            }`}
                          >
                            {k.dumpRisk} Dump Risk
                          </span>
                        </div>
                        {k.wallets.length > 0 && (
                          <div className="mt-1 font-mono text-[11px] text-slate-400">
                            Wallets: {k.wallets.map(truncateAddress).join(', ')}
                          </div>
                        )}
                        {k.notes && <p className="mt-1 text-slate-300">{k.notes}</p>}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${k.name}`}
                          onClick={() => {
                            setEditingKolId(k.id);
                            setKolName(k.name);
                            setKolHandle(k.handle);
                            setKolWalletsText(k.wallets.join(', '));
                            setKolDumpRisk(k.dumpRisk);
                            setKolNotes(k.notes ?? '');
                          }}
                          className="p-1.5 text-slate-400 hover:text-emerald-300 rounded cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${k.name}`}
                          onClick={() => onSaveKols(kols.filter((x) => x.id !== k.id))}
                          className="p-1.5 text-slate-400 hover:text-rose-400 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* TAB 3: HISTORICAL MOONSHOT BENCHMARKS */}
          {activeTab === 'benchmarks' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Historical Moonshot Benchmarks
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Every scanned token is quantitatively matched (0–100% similarity) against these early-stage archetypes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onResetBenchmarks}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-md hover:border-emerald-500/40 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Default Benchmarks</span>
                </button>
              </div>

              <form
                onSubmit={handleBenchmarkSubmit}
                className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 space-y-3 text-xs"
              >
                <div className="font-semibold text-slate-200">
                  {editingBenchId ? 'Edit Historical Benchmark' : 'Add Historical Winner / Archetype'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={bName}
                    onChange={(e) => setBName(e.target.value)}
                    placeholder="Coin or Archetype Name (e.g. $WIF 45m Snapshot)"
                    className="px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                  />
                  <select
                    value={bOutcome}
                    onChange={(e) => setBOutcome(e.target.value as BenchmarkOutcomeType)}
                    className="px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                  >
                    <option value="Multi-Week Moonshot">Multi-Week Moonshot</option>
                    <option value="Short-Term Pump">Short-Term Pump</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 font-mono">
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">MCap ($)</span>
                    <input
                      type="number"
                      value={bMcap}
                      onChange={(e) => setBMcap(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#090E17] border border-slate-800 rounded text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">Liq %</span>
                    <input
                      type="number"
                      value={bLiqRatio}
                      onChange={(e) => setBLiqRatio(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#090E17] border border-slate-800 rounded text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">1h B/S</span>
                    <input
                      type="number"
                      step="0.05"
                      value={bBuySell}
                      onChange={(e) => setBBuySell(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#090E17] border border-slate-800 rounded text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">Top10 %</span>
                    <input
                      type="number"
                      value={bTop10}
                      onChange={(e) => setBTop10(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#090E17] border border-slate-800 rounded text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">Smart W</span>
                    <input
                      type="number"
                      value={bSmartWallets}
                      onChange={(e) => setBSmartWallets(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#090E17] border border-slate-800 rounded text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-400">Entropy</span>
                    <input
                      type="number"
                      step="0.02"
                      min="0"
                      max="1"
                      value={bEntropy}
                      onChange={(e) => setBEntropy(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#090E17] border border-slate-800 rounded text-slate-100"
                    />
                  </label>
                </div>

                <input
                  type="text"
                  value={bSummary}
                  onChange={(e) => setBSummary(e.target.value)}
                  placeholder="Historical Outcome (e.g. Historically reached 15x–40x over 10 days)"
                  className="w-full px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                />
                <input
                  type="text"
                  value={bCatalyst}
                  onChange={(e) => setBCatalyst(e.target.value)}
                  placeholder="Key Catalyst Notes"
                  className="w-full px-3 py-2 bg-[#090E17] border border-slate-800 rounded-md text-slate-100"
                />

                <div className="flex justify-end gap-2">
                  {editingBenchId && (
                    <button
                      type="button"
                      onClick={resetBenchmarkForm}
                      className="px-3 py-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingBenchId ? 'Save Benchmark' : 'Add Benchmark'}</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2.5">
                {benchmarks.map((b) => (
                  <div
                    key={b.id}
                    className="bg-[#0F172A] border border-slate-800/90 rounded-lg p-3.5 space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-100">{b.coinName}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                              b.outcomeType === 'Multi-Week Moonshot'
                                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                                : 'bg-rose-500/12 border-rose-500/35 text-rose-300'
                            }`}
                          >
                            {b.outcomeType}
                          </span>
                        </div>
                        <div className="mt-1 font-mono tabular-nums text-[11px] text-slate-400">
                          MCap {formatUsdCompact(b.snapshotMarketCap)} · Liq {b.liquidityRatioPct}% · 1h B/S {b.buySellRatio1h}x · Top10 {b.top10HolderPct}% · Smart {b.smartWalletsPresent} · Ent {b.buySizeEntropy}
                        </div>
                        <p className="mt-1 text-slate-200">{b.historicalOutcomeSummary}</p>
                        {b.keyCatalystNotes && (
                          <p className="text-slate-400 mt-0.5">{b.keyCatalystNotes}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${b.coinName}`}
                          onClick={() => {
                            setEditingBenchId(b.id);
                            setBName(b.coinName);
                            setBOutcome(b.outcomeType);
                            setBMcap(String(b.snapshotMarketCap));
                            setBLiqRatio(String(b.liquidityRatioPct));
                            setBBuySell(String(b.buySellRatio1h));
                            setBTop10(String(b.top10HolderPct));
                            setBSmartWallets(String(b.smartWalletsPresent));
                            setBEntropy(String(b.buySizeEntropy));
                            setBSummary(b.historicalOutcomeSummary);
                            setBCatalyst(b.keyCatalystNotes);
                          }}
                          className="p-1.5 text-slate-400 hover:text-emerald-300 rounded cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${b.coinName}`}
                          onClick={() =>
                            onSaveBenchmarks(benchmarks.filter((x) => x.id !== b.id))
                          }
                          className="p-1.5 text-slate-400 hover:text-rose-400 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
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
