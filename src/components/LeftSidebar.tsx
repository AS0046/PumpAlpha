import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  Radar,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  AuditedTokenRecord,
  ChainFilter,
  QuantitativeHeuristics,
  ScannerPresetId,
  TokenMarketData,
  WatchlistItem,
} from '../types/alphascope.ts';
import type { DrawerTab, SidebarTab } from './TopBar.tsx';
import {
  detectAddressChainType,
  formatAge,
  formatChainShort,
  formatPercent,
  formatPriceUsd,
  formatUsdCompact,
  truncateAddress,
} from '../lib/format.ts';

export interface ScannedPairItem {
  token: TokenMarketData;
  heuristics: QuantitativeHeuristics;
}

type SortKey = 'demand' | 'liquidity' | 'mcap' | 'newest';

interface LeftSidebarProps {
  activeTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
  chainFilter: ChainFilter;
  onChangeChainFilter: (chain: ChainFilter) => void;
  scannedPairs: ScannedPairItem[];
  isScanning: boolean;
  scanError: string | null;
  onScanEmerging: (chain?: ChainFilter) => void;
  onAnalyzeAddress: (address: string, preferredChain?: string) => void;
  isLookingUpAddress: boolean;
  lookupError: string | null;
  selectedAddress: string | null;
  onSelectScannedPair: (item: ScannedPairItem) => void;
  scanHistory: AuditedTokenRecord[];
  onSelectHistoryItem: (record: AuditedTokenRecord) => void;
  onDeleteHistoryItem: (address: string, chain: string) => void;
  watchlist: WatchlistItem[];
  onToggleWatchlist: (token: TokenMarketData, heuristics?: QuantitativeHeuristics) => void;
  onRemoveWatchlist: (address: string, chain: string) => void;
  minLiquidityUsd: number;
  maxMarketCapUsd: number;
  compareMode: boolean;
  compareKeys: string[];
  onToggleCompareMode: () => void;
  onToggleCompareKey: (key: string) => void;
  onOpenDrawer: (tab: DrawerTab) => void;
  scannerPreset: ScannerPresetId;
  onChangeScannerPreset: (preset: ScannerPresetId) => void;
  minBuys5mFilter: number;
  onChangeMinBuys5mFilter: (val: number) => void;
  maxPairAgeHoursFilter: number;
  onChangeMaxPairAgeHoursFilter: (val: number) => void;
  mobileExpanded?: boolean;
  onToggleMobileExpanded?: () => void;
}

const CHAIN_FILTERS: Array<{ value: ChainFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'solana', label: 'SOL' },
  { value: 'base', label: 'BASE' },
  { value: 'ethereum', label: 'ETH' },
  { value: 'bsc', label: 'BSC' },
];

const SCANNER_PRESETS: Array<{ id: ScannerPresetId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'stealth', label: 'Stealth <$250K' },
  { id: 'high-entropy', label: 'High Entropy' },
  { id: 'safety-pass', label: 'Safety Pass' },
];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  activeTab,
  onSelectTab,
  chainFilter,
  onChangeChainFilter,
  scannedPairs,
  isScanning,
  scanError,
  onScanEmerging,
  onAnalyzeAddress,
  isLookingUpAddress,
  lookupError,
  selectedAddress,
  onSelectScannedPair,
  scanHistory,
  onSelectHistoryItem,
  onDeleteHistoryItem,
  watchlist,
  onToggleWatchlist,
  onRemoveWatchlist,
  minLiquidityUsd,
  maxMarketCapUsd,
  compareMode,
  compareKeys,
  onToggleCompareMode,
  onToggleCompareKey,
  onOpenDrawer,
  scannerPreset,
  onChangeScannerPreset,
  minBuys5mFilter,
  onChangeMinBuys5mFilter,
  maxPairAgeHoursFilter,
  onChangeMaxPairAgeHoursFilter,
  mobileExpanded = true,
  onToggleMobileExpanded,
}) => {
  const [addressInput, setAddressInput] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('demand');

  const detectedFormat = useMemo(
    () => detectAddressChainType(addressInput),
    [addressInput]
  );

  const watchlistKeySet = useMemo(
    () => new Set(watchlist.map((w) => `${w.chain}:${w.address.toLowerCase()}`)),
    [watchlist]
  );

  const sortedPairs = useMemo(() => {
    const now = Date.now();
    const list = scannedPairs.filter(({ token, heuristics }) => {
      const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
      if (minBuys5mFilter > 0 && token.txns.m5.buys < minBuys5mFilter) {
        return false;
      }
      if (maxPairAgeHoursFilter > 0 && token.pairCreatedAt) {
        const ageHrs = (now - token.pairCreatedAt) / 3_600_000;
        if (ageHrs > maxPairAgeHoursFilter) return false;
      }
      switch (scannerPreset) {
        case 'stealth':
          return (
            mcap <= 250_000 &&
            (heuristics.lifecycleStage === 'Stealth Accumulation' ||
              heuristics.lifecycleStage === 'Smart Money Discovery')
          );
        case 'high-entropy':
          return (
            heuristics.demandBreakdown.buySizeEntropyScore >= 0.6 &&
            heuristics.genuineDemandScore >= 55
          );
        case 'safety-pass':
          return !heuristics.isHighRisk;
        case 'dex-paid':
          return Boolean(token.dexOrders?.dexPaid);
        case 'all':
        default:
          return true;
      }
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'liquidity':
          return b.token.liquidityUsd - a.token.liquidityUsd;
        case 'mcap': {
          const mA = a.token.marketCapUsd || a.token.fdvUsd;
          const mB = b.token.marketCapUsd || b.token.fdvUsd;
          return mA - mB;
        }
        case 'newest':
          return (b.token.pairCreatedAt ?? 0) - (a.token.pairCreatedAt ?? 0);
        case 'demand':
        default:
          return (
            b.heuristics.genuineDemandScore - a.heuristics.genuineDemandScore ||
            b.token.liquidityUsd - a.token.liquidityUsd
          );
      }
    });
    return list;
  }, [
    maxPairAgeHoursFilter,
    minBuys5mFilter,
    scannedPairs,
    scannerPreset,
    sortBy,
  ]);

  const handleAuditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = addressInput.trim();
    if (!cleaned) return;
    onAnalyzeAddress(cleaned);
  };

  return (
    <aside className="w-full lg:w-[400px] xl:w-[420px] shrink-0 min-w-0 max-w-full overflow-x-hidden border-b lg:border-b-0 lg:border-r border-slate-800/90 bg-[#0B111E] flex flex-col lg:h-full lg:overflow-hidden">
      {/* Workflow 1: Single Token Audit with Chain Auto-Detect */}
      <div className="p-3.5 sm:p-4 border-b border-slate-800/80 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h2 className="text-xs font-semibold text-slate-200 tracking-wide">
            Single Token Audit
          </h2>
          <span
            className={`text-[11px] font-mono ${
              detectedFormat === 'solana'
                ? 'text-emerald-400'
                : detectedFormat === 'evm'
                  ? 'text-emerald-400'
                  : detectedFormat === 'invalid'
                    ? 'text-rose-400'
                    : 'text-slate-500'
            }`}
          >
            {detectedFormat === 'solana'
              ? 'Detected: Solana Base58'
              : detectedFormat === 'evm'
                ? 'Detected: EVM (Base/ETH/BSC)'
                : detectedFormat === 'invalid'
                  ? 'Invalid CA Format'
                  : 'SOL · BASE · ETH · BSC'}
          </span>
        </div>

        <form onSubmit={handleAuditSubmit} className="flex items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Paste Solana or 0x... CA"
              spellCheck={false}
              autoComplete="off"
              className="w-full pl-8 pr-2.5 py-2 text-xs font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/80 transition-colors"
            />
          </div>
          <button
            type="submit"
            disabled={isLookingUpAddress || !addressInput.trim()}
            className="px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isLookingUpAddress ? 'Auditing...' : 'Analyze'}
          </button>
        </form>

        {lookupError && (
          <p className="text-xs text-rose-400 leading-snug">{lookupError}</p>
        )}
      </div>

      {/* Mobile / Fold 6 Collapsible Scanner Toggle Bar */}
      {onToggleMobileExpanded && (
        <div className="lg:hidden px-3.5 py-2 border-b border-slate-800/80 bg-[#0D1424] flex items-center justify-between gap-2">
          <div className="text-[11px] font-mono text-slate-300 truncate">
            Scanner ({sortedPairs.length}) · History ({scanHistory.length}) · Watch ({watchlist.length})
          </div>
          <button
            type="button"
            onClick={onToggleMobileExpanded}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/35 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{mobileExpanded ? 'Hide Feed' : 'Show Feed'}</span>
            {mobileExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      )}

      {/* Collapsible Scanner + Feed Wrapper (always visible on desktop lg+) */}
      <div
        className={`${
          mobileExpanded ? 'flex' : 'hidden lg:flex'
        } flex-col flex-1 min-h-0 min-w-0`}
      >
      {/* Workflow 2: Early Low-Cap Scanner Controls */}
      <div className="p-3.5 sm:p-4 border-b border-slate-800/80 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-200 tracking-wide">
              Early Low-Cap Scanner
            </h2>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
              MCap &lt; {formatUsdCompact(maxMarketCapUsd)} · Liq &gt;= {formatUsdCompact(minLiquidityUsd)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectTab('scanner');
              onScanEmerging(chainFilter);
            }}
            disabled={isScanning}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isScanning ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            <span>{isScanning ? 'Scanning...' : 'Scan Emerging Pairs'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-[#090E17] border border-slate-800 rounded-md overflow-x-auto no-scrollbar max-w-full">
            {CHAIN_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChangeChainFilter(opt.value);
                  onSelectTab('scanner');
                  onScanEmerging(opt.value);
                }}
                className={`px-2 py-1 text-[11px] font-mono font-medium rounded transition-colors shrink-0 cursor-pointer ${
                  chainFilter === opt.value
                    ? 'bg-slate-800 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Sort emerging pairs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="px-2 py-1 text-[11px] font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-300 focus:outline-none focus:border-emerald-500/70"
          >
            <option value="demand">Sort: Demand</option>
            <option value="liquidity">Sort: Liquidity</option>
            <option value="mcap">Sort: Lowest MCap</option>
            <option value="newest">Sort: Newest</option>
          </select>
        </div>

        {/* 1-Click Custom Scanner Presets & Quick Filters */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {SCANNER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChangeScannerPreset(preset.id)}
                className={`px-2 py-0.5 text-[10.5px] font-mono rounded border transition-colors cursor-pointer ${
                  scannerPreset === preset.id
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                    : 'bg-[#090E17] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono">
            <select
              aria-label="Minimum 5m buys filter"
              value={minBuys5mFilter}
              onChange={(e) => onChangeMinBuys5mFilter(Number(e.target.value))}
              className="px-2 py-1 bg-[#090E17] border border-slate-800 rounded text-slate-300 focus:outline-none focus:border-emerald-500/70"
            >
              <option value={0}>5m Buys: Any</option>
              <option value={3}>5m Buys &gt;= 3</option>
              <option value={10}>5m Buys &gt;= 10</option>
              <option value={25}>5m Buys &gt;= 25</option>
            </select>

            <select
              aria-label="Maximum pair age filter"
              value={maxPairAgeHoursFilter}
              onChange={(e) => onChangeMaxPairAgeHoursFilter(Number(e.target.value))}
              className="px-2 py-1 bg-[#090E17] border border-slate-800 rounded text-slate-300 focus:outline-none focus:border-emerald-500/70"
            >
              <option value={0}>Pair Age: Any</option>
              <option value={6}>Age &lt;= 6h</option>
              <option value={24}>Age &lt;= 24h</option>
              <option value={72}>Age &lt;= 72h</option>
            </select>
          </div>
        </div>
      </div>

      {/* Sidebar Feed Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800/80 bg-[#090E17] text-xs font-medium">
        <button
          type="button"
          onClick={() => onSelectTab('scanner')}
          className={`py-2.5 text-center border-b-2 transition-colors cursor-pointer ${
            activeTab === 'scanner'
              ? 'text-slate-100 border-emerald-400 bg-[#0F172A]/60'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Emerging ({sortedPairs.length})
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('history')}
          className={`py-2.5 text-center border-b-2 transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'text-slate-100 border-emerald-400 bg-[#0F172A]/60'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          History ({scanHistory.length})
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('watchlist')}
          className={`py-2.5 text-center border-b-2 transition-colors cursor-pointer ${
            activeTab === 'watchlist'
              ? 'text-slate-100 border-emerald-400 bg-[#0F172A]/60'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Watchlist ({watchlist.length})
        </button>
      </div>

      {/* History Compare Bar */}
      {activeTab === 'history' && scanHistory.length >= 2 && (
        <div className="px-4 py-2 border-b border-slate-800/80 bg-[#0D1424] flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            {compareMode
              ? `Select 2 coins (${compareKeys.length}/2 selected)`
              : 'Compare two audited tokens side-by-side'}
          </span>
          <button
            type="button"
            onClick={onToggleCompareMode}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
              compareMode
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-slate-100'
            }`}
          >
            <Columns2 className="w-3 h-3" />
            <span>{compareMode ? 'Cancel Compare' : 'Compare 2 Coins'}</span>
          </button>
        </div>
      )}

      {/* Watchlist Quick Link to KOLs / Smart Wallets Drawer */}
      {activeTab === 'watchlist' && (
        <div className="px-4 py-2 border-b border-slate-800/80 bg-[#0D1424] flex items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={() => onOpenDrawer('kols')}
            className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
          >
            Known KOLs & Callers →
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('wallets')}
            className="text-slate-300 hover:text-emerald-300 font-medium cursor-pointer"
          >
            Smart Wallets →
          </button>
        </div>
      )}

      {/* Scrollable Feed Area */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60 max-h-[420px] lg:max-h-none">
        {activeTab === 'scanner' && (
          <>
            {scanError && (
              <div className="p-4 text-xs text-rose-400 bg-rose-950/20">{scanError}</div>
            )}

            {isScanning && sortedPairs.length === 0 && (
              <div className="p-3 space-y-2.5 animate-pulse">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div key={i} className="h-16 bg-slate-900/90 rounded-md" />
                ))}
              </div>
            )}

            {!isScanning && sortedPairs.length === 0 && !scanError && (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-slate-400 leading-relaxed">
                  No pairs matched the current network and liquidity filters yet. Run a live scan across DexScreener and GeckoTerminal.
                </p>
                <button
                  type="button"
                  onClick={() => onScanEmerging(chainFilter)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer"
                >
                  Scan Emerging Pairs
                </button>
              </div>
            )}

            {sortedPairs.map((item) => {
              const { token, heuristics } = item;
              const key = `${token.chain}:${token.address.toLowerCase()}`;
              const isSelected =
                selectedAddress?.toLowerCase() === token.address.toLowerCase();
              const isStarred = watchlistKeySet.has(key);
              const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
              const delta24h = token.priceChange.h24;

              return (
                <div
                  key={key}
                  onClick={() => onSelectScannedPair(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectScannedPair(item);
                    }
                  }}
                  className={`px-4 py-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-slate-800/80' : 'hover:bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100 truncate">
                          {token.symbol}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {formatChainShort(token.chain)} · {formatAge(token.pairCreatedAt)}
                        </span>
                        {heuristics.isHighRisk && (
                          <span className="text-[10px] font-mono font-semibold text-rose-400 shrink-0">
                            HIGH RISK
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        {token.name}
                      </div>
                    </div>

                    <div className="flex items-start gap-2 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs text-slate-100 font-medium">
                          {formatPriceUsd(token.priceUsd)}
                        </div>
                        <div
                          className={`text-[11px] ${
                            delta24h > 0
                              ? 'text-emerald-400'
                              : delta24h < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {formatPercent(delta24h)}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={isStarred ? 'Remove from watchlist' : 'Add to watchlist'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWatchlist(token, heuristics);
                        }}
                        className="p-1 text-slate-500 hover:text-amber-400 transition-colors cursor-pointer"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            isStarred ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                    <div className="flex items-center gap-2">
                      <span>MCap {formatUsdCompact(mcap)}</span>
                      <span className="text-slate-600">·</span>
                      <span>Liq {formatUsdCompact(token.liquidityUsd)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500">Demand</span>
                      <span
                        className={
                          heuristics.genuineDemandScore >= 65
                            ? 'text-emerald-400 font-semibold'
                            : heuristics.genuineDemandScore >= 45
                              ? 'text-amber-400 font-semibold'
                              : 'text-rose-400 font-semibold'
                        }
                      >
                        {heuristics.genuineDemandScore}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}

        {activeTab === 'history' && (
          <>
            {scanHistory.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 leading-relaxed">
                Audited tokens and generated Gemini signal reports are automatically saved here in local browser storage.
              </div>
            ) : (
              scanHistory.map((record) => {
                const { token, heuristics, signal } = record;
                const key = `${token.chain}:${token.address.toLowerCase()}`;
                const isSelected =
                  selectedAddress?.toLowerCase() === token.address.toLowerCase();
                const isCheckedForCompare = compareKeys.includes(key);

                return (
                  <div
                    key={key}
                    onClick={() => {
                      if (compareMode) {
                        onToggleCompareKey(key);
                      } else {
                        onSelectHistoryItem(record);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (compareMode) {
                          onToggleCompareKey(key);
                        } else {
                          onSelectHistoryItem(record);
                        }
                      }
                    }}
                    className={`px-4 py-3 transition-colors cursor-pointer ${
                      compareMode && isCheckedForCompare
                        ? 'bg-emerald-950/35'
                        : isSelected
                          ? 'bg-slate-800/80'
                          : 'hover:bg-slate-900/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {compareMode && (
                          <input
                            type="checkbox"
                            checked={isCheckedForCompare}
                            onChange={() => onToggleCompareKey(key)}
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1 h-3.5 w-3.5 accent-emerald-400 cursor-pointer"
                            aria-label={`Select ${token.symbol} for comparison`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-100 truncate">
                              {token.symbol}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400">
                              {formatChainShort(token.chain)}
                            </span>
                            {record.markedWinner && (
                              <span className="text-[10px] font-mono font-semibold text-emerald-400">
                                WINNER
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {truncateAddress(token.address)} ·{' '}
                            {new Date(record.scannedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right font-mono tabular-nums">
                          {signal ? (
                            <div
                              className={`text-[11px] font-semibold ${
                                signal.verdict === 'STRONG BUY SETUP'
                                  ? 'text-emerald-400'
                                  : signal.verdict === 'AVOID / HIGH RISK'
                                    ? 'text-rose-400'
                                    : 'text-amber-400'
                              }`}
                            >
                              {signal.confidenceScore}/100
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400">
                              Demand {heuristics.genuineDemandScore}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {formatUsdCompact(token.marketCapUsd || token.fdvUsd)}
                          </div>
                        </div>

                        {!compareMode && (
                          <button
                            type="button"
                            aria-label={`Remove ${token.symbol} from history`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteHistoryItem(token.address, token.chain);
                            }}
                            className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {signal && (
                      <div className="mt-1.5 text-[11px] text-slate-300 truncate">
                        {signal.verdict} · {heuristics.lifecycleStage}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </>
        )}

        {activeTab === 'watchlist' && (
          <>
            {watchlist.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 leading-relaxed">
                Star any token from the scanner or intelligence terminal to track it in your local watchlist.
              </div>
            ) : (
              watchlist.map((item) => {
                const key = `${item.chain}:${item.address.toLowerCase()}`;
                const isSelected =
                  selectedAddress?.toLowerCase() === item.address.toLowerCase();

                return (
                  <div
                    key={key}
                    onClick={() => onAnalyzeAddress(item.address, item.chain)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onAnalyzeAddress(item.address, item.chain);
                      }
                    }}
                    className={`px-4 py-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-slate-800/80' : 'hover:bg-slate-900/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100 truncate">
                            {item.symbol}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {formatChainShort(item.chain)}
                          </span>
                          {item.isHighRisk && (
                            <span className="text-[10px] font-mono font-semibold text-rose-400">
                              HIGH RISK
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {item.name} · {truncateAddress(item.address)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {item.lastDemandScore !== undefined && (
                          <span className="text-xs font-mono tabular-nums text-slate-300">
                            {item.lastDemandScore}/100
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`Remove ${item.symbol} from watchlist`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveWatchlist(item.address, item.chain);
                          }}
                          className="p-1 text-amber-400 hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5 fill-current" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>
      </div>
    </aside>
  );
};
