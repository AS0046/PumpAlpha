import React, { useRef } from 'react';
import { Bell, Download, Radio, Settings, Upload } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export type SidebarTab = 'scanner' | 'history' | 'watchlist';
export type DrawerTab = 'wallets' | 'kols' | 'benchmarks';
export type MainView = 'terminal' | 'radar' | 'ledger';

interface TopBarProps {
  mainView: MainView;
  onSelectMainView: (view: MainView) => void;
  onOpenDrawer: (tab: DrawerTab) => void;
  onOpenAlerts: () => void;
  onOpenSettings: () => void;
  onExportJson: () => void;
  onImportJsonFile: (file: File) => void;
  smartWalletCount: number;
  kolCount: number;
  benchmarkCount: number;
  openPaperTradeCount: number;
  isAutoPaperEnabled: boolean;
  unreadAlertCount: number;
  activeDrawerTab: DrawerTab | null;
  isStreamLive: boolean;
  isStreamConnected: boolean;
  onToggleStream: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  mainView,
  onSelectMainView,
  onOpenDrawer,
  onOpenAlerts,
  onOpenSettings,
  onExportJson,
  onImportJsonFile,
  smartWalletCount,
  kolCount,
  benchmarkCount,
  openPaperTradeCount,
  isAutoPaperEnabled,
  unreadAlertCount,
  activeDrawerTab,
  isStreamLive,
  isStreamConnected,
  onToggleStream,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportJsonFile(file);
    }
    e.target.value = '';
  };

  return (
    <header className="shrink-0 border-b border-slate-800/90 bg-[#0B111E] max-w-full overflow-x-hidden">
      {/* Primary Top Row */}
      <div className="h-12 lg:h-14 px-3 sm:px-4 lg:px-5 flex items-center justify-between gap-2 lg:gap-4 min-w-0">
        {/* Zone 1: Brand wordmark + Real-Time SSE indicator */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => onSelectMainView('terminal')}
            className="flex items-center gap-2 text-slate-50 hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 rounded cursor-pointer"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-emerald-400 shrink-0"
            >
              <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
              <path
                d="M12 2.5V6.5M12 17.5V21.5M2.5 12H6.5M17.5 12H21.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="2.25" fill="currentColor" />
            </svg>
            <span className="font-display text-sm sm:text-base font-bold tracking-tight">
              AlphaScope
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleStream}
            title={
              isStreamLive
                ? 'Real-time SSE market stream active (click to pause)'
                : 'Real-time SSE stream paused (click to resume)'
            }
            className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded border text-[10px] font-mono transition-colors shrink-0 cursor-pointer ${
              isStreamLive && isStreamConnected
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                : isStreamLive
                  ? 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Radio
              className={`w-2.5 h-2.5 sm:w-3 sm:h-3 ${
                isStreamLive && isStreamConnected ? 'animate-pulse text-emerald-400' : ''
              }`}
            />
            <span>
              {isStreamLive ? (isStreamConnected ? 'LIVE' : 'SYNC') : 'OFF'}
            </span>
          </button>
        </div>

        {/* Zone 2 (Desktop lg+): Clean single-line navigation links */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-5 text-xs xl:text-sm font-medium min-w-0 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => onSelectMainView('terminal')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeDrawerTab === null && mainView === 'terminal'
                ? 'text-slate-100 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Terminal &amp; Pump.fun
          </button>
          <button
            type="button"
            onClick={() => onSelectMainView('radar')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeDrawerTab === null && mainView === 'radar'
                ? 'text-slate-100 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Radar & KOLs
          </button>
          <button
            type="button"
            onClick={() => onSelectMainView('ledger')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeDrawerTab === null && mainView === 'ledger'
                ? 'text-slate-100 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Paper &amp; Backtest{openPaperTradeCount > 0 ? ` (${openPaperTradeCount})` : ''}
            {isAutoPaperEnabled ? ' · AUTO' : ''}
          </button>
          <span className="h-4 w-px bg-slate-800 shrink-0" />
          <button
            type="button"
            onClick={() => onOpenDrawer('wallets')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeDrawerTab === 'wallets'
                ? 'text-slate-100 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Wallets ({smartWalletCount})
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('kols')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeDrawerTab === 'kols'
                ? 'text-slate-100 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            KOLs ({kolCount})
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('benchmarks')}
            className={`hidden xl:inline-block py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeDrawerTab === 'benchmarks'
                ? 'text-slate-100 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Benchmarks ({benchmarkCount})
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="py-1 text-slate-400 border-b-2 border-transparent hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Settings
          </button>
        </nav>

        {/* Zone 3: Install App + Alerts Inbox + Settings (Mobile/Fold) + JSON Export & Import */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onOpenAlerts}
            title="Custom Alert Rules & Signal Inbox"
            aria-label="Custom Alert Rules & Signal Inbox"
            className={`relative inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              unreadAlertCount > 0
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Alerts</span>
            {unreadAlertCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-emerald-400 text-slate-950 font-mono text-[10px] font-bold leading-tight">
                {unreadAlertCount > 99 ? '99+' : unreadAlertCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings & RPC Keys"
            aria-label="Settings & RPC Keys"
            className="lg:hidden inline-flex items-center justify-center p-1.5 text-slate-300 bg-slate-900 border border-slate-700/80 rounded-md hover:bg-slate-800 hover:text-slate-100 transition-colors shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
            aria-label="Import AlphaScope JSON backup"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import JSON Backup"
            aria-label="Import JSON Backup"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-700/80 rounded-md hover:bg-slate-800 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Import JSON</span>
          </button>
          <button
            type="button"
            onClick={onExportJson}
            title="Export JSON Backup"
            aria-label="Export JSON Backup"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Export JSON</span>
          </button>
        </div>
      </div>

      {/* Mobile / Fold 6 Full-Width Scrollable Navigation Strip (Zero Clipping) */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden border-t border-slate-800/70 bg-[#090E17]/80 px-3 flex items-center gap-4 text-xs font-medium overflow-x-auto no-scrollbar"
      >
        <button
          type="button"
          onClick={() => onSelectMainView('terminal')}
          className={`py-2 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
            activeDrawerTab === null && mainView === 'terminal'
              ? 'text-slate-100 border-emerald-400'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Terminal &amp; Pump.fun
        </button>
        <button
          type="button"
          onClick={() => onSelectMainView('radar')}
          className={`py-2 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
            activeDrawerTab === null && mainView === 'radar'
              ? 'text-slate-100 border-emerald-400'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Radar & KOLs
        </button>
        <button
          type="button"
          onClick={() => onSelectMainView('ledger')}
          className={`py-2 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
            activeDrawerTab === null && mainView === 'ledger'
              ? 'text-slate-100 border-emerald-400'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Paper &amp; Backtest{openPaperTradeCount > 0 ? ` (${openPaperTradeCount})` : ''}
          {isAutoPaperEnabled ? ' · AUTO' : ''}
        </button>
        <span className="h-3.5 w-px bg-slate-800 shrink-0" />
        <button
          type="button"
          onClick={() => onOpenDrawer('wallets')}
          className={`py-2 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
            activeDrawerTab === 'wallets'
              ? 'text-slate-100 border-emerald-400'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Wallets ({smartWalletCount})
        </button>
        <button
          type="button"
          onClick={() => onOpenDrawer('kols')}
          className={`py-2 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
            activeDrawerTab === 'kols'
              ? 'text-slate-100 border-emerald-400'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          KOLs ({kolCount})
        </button>
        <button
          type="button"
          onClick={() => onOpenDrawer('benchmarks')}
          className={`py-2 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
            activeDrawerTab === 'benchmarks'
              ? 'text-slate-100 border-emerald-400'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
        >
          Benchmarks ({benchmarkCount})
        </button>
      </nav>
    </header>
  );
};

