import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AlertSettings,
  ChainFilter,
  OnChainSettings,
  SupportedChain,
  UserSettings,
} from '../types/alphascope.ts';
import { parseHeliusKeyStatus } from '../lib/storage.ts';
import {
  dispatchTerminalAlert,
  requestBrowserNotificationPermission,
} from '../lib/alerts.ts';

interface SettingsModalProps {
  isOpen: boolean;
  initialExpandOnChain?: boolean;
  settings: UserSettings;
  onChainSettings: OnChainSettings;
  alertSettings: AlertSettings;
  onClose: () => void;
  onUpdateSettings: (next: UserSettings) => void;
  onUpdateOnChainSettings: (next: OnChainSettings) => void;
  onUpdateAlertSettings: (next: AlertSettings) => void;
  onApplyAndRefresh?: () => void;
  activeTokenSymbol?: string;
  activeTokenChain?: SupportedChain;
  onClearHistory: () => void;
  historyCount: number;
}

const CHAIN_OPTIONS: Array<{ value: ChainFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'solana', label: 'SOL' },
  { value: 'base', label: 'BASE' },
  { value: 'ethereum', label: 'ETH' },
  { value: 'bsc', label: 'BSC' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialExpandOnChain = false,
  settings,
  onChainSettings,
  alertSettings,
  onClose,
  onUpdateSettings,
  onUpdateOnChainSettings,
  onUpdateAlertSettings,
  onApplyAndRefresh,
  activeTokenSymbol,
  activeTokenChain,
  onClearHistory,
  historyCount,
}) => {
  const [onChainExpanded, setOnChainExpanded] = useState(initialExpandOnChain);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [showHeliusValue, setShowHeliusValue] = useState(false);
  const [isTestingHelius, setIsTestingHelius] = useState(false);
  const [heliusTestResult, setHeliusTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [isTestingAlert, setIsTestingAlert] = useState(false);
  const [alertTestResult, setAlertTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const heliusStatus = useMemo(
    () => parseHeliusKeyStatus(onChainSettings.heliusApiKey),
    [onChainSettings.heliusApiKey]
  );

  React.useEffect(() => {
    if (isOpen && initialExpandOnChain) {
      setOnChainExpanded(true);
    }
  }, [isOpen, initialExpandOnChain]);

  React.useEffect(() => {
    setHeliusTestResult(null);
  }, [onChainSettings.heliusApiKey]);

  if (!isOpen) return null;

  const handleTestHelius = async () => {
    const raw = onChainSettings.heliusApiKey.trim();
    if (!raw) return;
    setIsTestingHelius(true);
    setHeliusTestResult(null);
    try {
      const res = await fetch('/api/rpc/test', {
        method: 'POST',
        headers: {
          'x-helius-api-key': heliusStatus.extractedKey ?? raw,
        },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        slot?: number;
        error?: string;
      };
      if (res.ok && data.ok) {
        setHeliusTestResult({
          ok: true,
          message: `Connected to Helius Mainnet RPC (Slot #${data.slot?.toLocaleString() ?? 'live'})`,
        });
      } else {
        setHeliusTestResult({
          ok: false,
          message: data.error || 'Helius RPC connection failed.',
        });
      }
    } catch {
      setHeliusTestResult({
        ok: false,
        message: 'Network error while testing Helius RPC.',
      });
    } finally {
      setIsTestingHelius(false);
    }
  };

  const handleToggleBrowserNotifications = async (checked: boolean) => {
    if (!checked) {
      onUpdateAlertSettings({ ...alertSettings, browserNotificationsEnabled: false });
      return;
    }
    const perm = await requestBrowserNotificationPermission();
    if (perm === 'granted') {
      onUpdateAlertSettings({ ...alertSettings, browserNotificationsEnabled: true });
      setAlertTestResult({ ok: true, message: 'Browser desktop notifications enabled.' });
    } else {
      onUpdateAlertSettings({ ...alertSettings, browserNotificationsEnabled: false });
      setAlertTestResult({
        ok: false,
        message:
          perm === 'unsupported'
            ? 'Browser notifications are not supported in this context.'
            : 'Browser notification permission was denied.',
      });
    }
  };

  const handleSendTestAlert = async () => {
    setIsTestingAlert(true);
    setAlertTestResult(null);
    try {
      const res = await dispatchTerminalAlert(alertSettings, {
        title: 'AlphaScope Test Alert',
        message: 'Real-time invalidation & smart-wallet confluence notifications are operational.',
        severity: 'info',
      });
      if (res.webhookError) {
        setAlertTestResult({ ok: false, message: res.webhookError });
      } else if (res.webhookSent) {
        setAlertTestResult({
          ok: true,
          message: 'Test alert chime & webhook delivered successfully.',
        });
      } else {
        setAlertTestResult({
          ok: true,
          message: 'Local test alert triggered (add Discord/Telegram below for push webhooks).',
        });
      }
    } finally {
      setIsTestingAlert(false);
    }
  };

  const hasAnyRpcKey = Boolean(
    heliusStatus.valid ||
      onChainSettings.moralisApiKey.trim() ||
      onChainSettings.evmExplorerApiKey.trim()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-lg bg-[#0F172A] border border-slate-800 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <h2 id="settings-modal-title" className="text-base font-semibold text-slate-100">
            Terminal & On-Chain Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm overflow-y-auto">
          {/* Scanner Settings */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Default Scanner Network
            </label>
            <div className="grid grid-cols-5 gap-1 p-1 bg-[#090E17] border border-slate-800 rounded-md">
              {CHAIN_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ ...settings, defaultChain: opt.value })
                  }
                  className={`py-1.5 text-xs font-mono font-medium rounded transition-colors cursor-pointer ${
                    settings.defaultChain === opt.value
                      ? 'bg-slate-800 text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="min-liq-select"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Min Liquidity Floor
              </label>
              <select
                id="min-liq-select"
                value={settings.minLiquidityUsd}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    minLiquidityUsd: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-xs font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
              >
                <option value={10000}>$10,000 (Default)</option>
                <option value={25000}>$25,000</option>
                <option value={50000}>$50,000</option>
                <option value={100000}>$100,000</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="max-mcap-select"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Max Market Cap Ceiling
              </label>
              <select
                id="max-mcap-select"
                value={settings.maxMarketCapUsd}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    maxMarketCapUsd: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-xs font-mono bg-[#090E17] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
              >
                <option value={250000}>$250,000</option>
                <option value={500000}>$500,000</option>
                <option value={1000000}>$1,000,000 (Default)</option>
              </select>
            </div>
          </div>

          <label className="flex items-start justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-xs font-medium text-slate-200">
                Auto-run Explainability on Selection
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                Automatically run Gemini 4 Flash + Google Search when clicking a scanned pair.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoAnalyzeOnSelect}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  autoAnalyzeOnSelect: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded accent-emerald-400 cursor-pointer"
            />
          </label>

          {/* Collapsible Optional On-Chain Settings (Helius + EVM RPC/Explorer) */}
          <div className="border border-slate-800 rounded-lg bg-[#090E17] overflow-hidden">
            <button
              type="button"
              onClick={() => setOnChainExpanded((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-900/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                    <span>On-Chain Settings (Optional Free RPC Keys)</span>
                    {heliusStatus.valid && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                        Helius Ready
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Optional Helius (Solana) & Moralis/Etherscan (EVM) keys stored in browser localStorage
                  </div>
                </div>
              </div>
              {onChainExpanded ? (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {onChainExpanded && (
              <div className="px-4 pb-4 pt-2 border-t border-slate-800/80 space-y-3.5 text-xs">
                <p className="text-[11.5px] text-slate-400 leading-relaxed">
                  Leave blank to use free DexScreener, GeckoTerminal, RugCheck, and GoPlus endpoints seamlessly. Adding a free Helius key or RPC URL unlocks Solana Top-20 holder concentration, funding-source clustering, and deployer outflow forensics.
                </p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="helius-key-input"
                      className="block font-medium text-slate-300"
                    >
                      Helius API Key or Mainnet RPC URL (Solana)
                    </label>
                    <button
                      type="button"
                      disabled={!onChainSettings.heliusApiKey.trim() || isTestingHelius}
                      onClick={() => void handleTestHelius()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-medium rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      {isTestingHelius ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wifi className="w-3 h-3" />
                      )}
                      <span>Test Helius RPC</span>
                    </button>
                  </div>

                  <div className="relative">
                    <input
                      id="helius-key-input"
                      type={showHeliusValue ? 'text' : 'password'}
                      autoComplete="off"
                      value={onChainSettings.heliusApiKey}
                      onChange={(e) =>
                        onUpdateOnChainSettings({
                          ...onChainSettings,
                          heliusApiKey: e.target.value,
                        })
                      }
                      placeholder="Paste Helius API key or https://mainnet.helius-rpc.com/?api-key=..."
                      className="w-full pl-3 pr-9 py-2 font-mono text-xs bg-[#0F172A] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowHeliusValue((v) => !v)}
                      aria-label={showHeliusValue ? 'Hide Helius key' : 'Show Helius key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
                    >
                      {showHeliusValue ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {heliusStatus.mode === 'url' && (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Detected Helius RPC URL — API key extracted automatically.</span>
                    </div>
                  )}
                  {heliusStatus.mode === 'key' && (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Valid Helius API key format detected.</span>
                    </div>
                  )}
                  {heliusStatus.mode === 'invalid' && (
                    <div className="flex items-start gap-1.5 text-[11px] text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Unrecognized format — paste your Helius API key or full{' '}
                        <span className="font-mono">https://mainnet.helius-rpc.com/?api-key=...</span> URL.
                      </span>
                    </div>
                  )}

                  {heliusTestResult && (
                    <div
                      className={`px-2.5 py-1.5 rounded border text-[11px] font-mono flex items-start gap-1.5 ${
                        heliusTestResult.ok
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/35 text-rose-300'
                      }`}
                    >
                      {heliusTestResult.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>{heliusTestResult.message}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="moralis-key-input"
                    className="block font-medium text-slate-300 mb-1"
                  >
                    Moralis API Key (EVM Top-Holder Concentration — Optional)
                  </label>
                  <input
                    id="moralis-key-input"
                    type="password"
                    autoComplete="off"
                    value={onChainSettings.moralisApiKey}
                    onChange={(e) =>
                      onUpdateOnChainSettings({
                        ...onChainSettings,
                        moralisApiKey: e.target.value,
                      })
                    }
                    placeholder="Paste free Moralis API key..."
                    className="w-full px-3 py-2 font-mono text-xs bg-[#0F172A] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="explorer-key-input"
                    className="block font-medium text-slate-300 mb-1"
                  >
                    Etherscan / BaseScan / BscScan API Key (Contract Verification — Optional)
                  </label>
                  <input
                    id="explorer-key-input"
                    type="password"
                    autoComplete="off"
                    value={onChainSettings.evmExplorerApiKey}
                    onChange={(e) =>
                      onUpdateOnChainSettings({
                        ...onChainSettings,
                        evmExplorerApiKey: e.target.value,
                      })
                    }
                    placeholder="Paste free Etherscan v2 API key..."
                    className="w-full px-3 py-2 font-mono text-xs bg-[#0F172A] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {onApplyAndRefresh && activeTokenSymbol && hasAnyRpcKey && (
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      Active token:{' '}
                      <span className="font-mono text-slate-200">
                        ${activeTokenSymbol} ({activeTokenChain?.toUpperCase()})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={onApplyAndRefresh}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Apply & Re-fetch Forensics</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Real-Time Alerts & Discord/Telegram Webhooks */}
          <div className="border border-slate-800 rounded-lg bg-[#090E17] overflow-hidden">
            <button
              type="button"
              onClick={() => setAlertsExpanded((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-900/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-100">
                    Real-Time Alerts & Webhooks (Discord / Telegram)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Instant audio chime, browser notifications & outbound webhook pushes
                  </div>
                </div>
              </div>
              {alertsExpanded ? (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {alertsExpanded && (
              <div className="px-4 pb-4 pt-2 border-t border-slate-800/80 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                    <input
                      type="checkbox"
                      checked={alertSettings.soundEnabled}
                      onChange={(e) =>
                        onUpdateAlertSettings({
                          ...alertSettings,
                          soundEnabled: e.target.checked,
                        })
                      }
                      className="accent-emerald-400 cursor-pointer"
                    />
                    <span>Audio Chime</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                    <input
                      type="checkbox"
                      checked={alertSettings.browserNotificationsEnabled}
                      onChange={(e) =>
                        void handleToggleBrowserNotifications(e.target.checked)
                      }
                      className="accent-emerald-400 cursor-pointer"
                    />
                    <span>Desktop Popups</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={alertSettings.alertOnInvalidation}
                      onChange={(e) =>
                        onUpdateAlertSettings({
                          ...alertSettings,
                          alertOnInvalidation: e.target.checked,
                        })
                      }
                      className="accent-emerald-400 cursor-pointer"
                    />
                    <span>Invalidation Triggers</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={alertSettings.alertOnSmartConfluence}
                      onChange={(e) =>
                        onUpdateAlertSettings({
                          ...alertSettings,
                          alertOnSmartConfluence: e.target.checked,
                        })
                      }
                      className="accent-emerald-400 cursor-pointer"
                    />
                    <span>2+ Wallet Confluence</span>
                  </label>
                </div>

                <div>
                  <label
                    htmlFor="discord-webhook-input"
                    className="block font-medium text-slate-300 mb-1"
                  >
                    Discord Webhook URL (Optional)
                  </label>
                  <input
                    id="discord-webhook-input"
                    type="password"
                    autoComplete="off"
                    value={alertSettings.discordWebhookUrl}
                    onChange={(e) =>
                      onUpdateAlertSettings({
                        ...alertSettings,
                        discordWebhookUrl: e.target.value,
                      })
                    }
                    placeholder="https://discord.com/api/webhooks/..."
                    className="w-full px-3 py-2 font-mono text-xs bg-[#0F172A] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="tg-token-input"
                      className="block font-medium text-slate-300 mb-1"
                    >
                      Telegram Bot Token (Optional)
                    </label>
                    <input
                      id="tg-token-input"
                      type="password"
                      autoComplete="off"
                      value={alertSettings.telegramBotToken}
                      onChange={(e) =>
                        onUpdateAlertSettings({
                          ...alertSettings,
                          telegramBotToken: e.target.value,
                        })
                      }
                      placeholder="123456789:AAH..."
                      className="w-full px-3 py-2 font-mono text-xs bg-[#0F172A] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tg-chat-input"
                      className="block font-medium text-slate-300 mb-1"
                    >
                      Telegram Chat ID
                    </label>
                    <input
                      id="tg-chat-input"
                      type="text"
                      autoComplete="off"
                      value={alertSettings.telegramChatId}
                      onChange={(e) =>
                        onUpdateAlertSettings({
                          ...alertSettings,
                          telegramChatId: e.target.value,
                        })
                      }
                      placeholder="-1001234567890"
                      className="w-full px-3 py-2 font-mono text-xs bg-[#0F172A] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    Webhooks are sent via server allowlist (Discord & Telegram only).
                  </span>
                  <button
                    type="button"
                    disabled={isTestingAlert}
                    onClick={() => void handleSendTestAlert()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 rounded-md disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {isTestingAlert ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Send className="w-3 h-3" />
                    )}
                    <span>Test Alert</span>
                  </button>
                </div>

                {alertTestResult && (
                  <div
                    className={`px-2.5 py-1.5 rounded border text-[11px] font-mono ${
                      alertTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/35 text-rose-300'
                    }`}
                  >
                    {alertTestResult.message}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={historyCount === 0}
              onClick={onClearHistory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md hover:bg-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear History</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
