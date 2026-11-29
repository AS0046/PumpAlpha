import React, { useState } from 'react';
import { Check, Copy, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isSamsungBrowser,
    isInIframe,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Automatically suppress when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const handleCopyAppUrl = () => {
    const url = window.location.origin;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(url).then(() => {
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 2000);
      });
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install AlphaScope as an App"
        aria-label="Install AlphaScope App"
        className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/40 hover:bg-emerald-500/20 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install AlphaScope App"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-[#0F172A] border border-slate-700/90 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-100">
                    Install AlphaScope App
                  </h3>
                  <p className="text-[11px] font-mono text-slate-400">
                    Standalone fullscreen · Samsung Fold 6, Android, iOS & Desktop
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2 text-xs text-slate-300 leading-relaxed bg-[#090E17] border border-slate-800 rounded-lg p-3.5">
                <div className="font-semibold text-emerald-300">
                  Install on iPhone / iPad (Safari):
                </div>
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Tap the <strong className="text-slate-100">Share</strong> button in Safari&apos;s toolbar.
                  </li>
                  <li>
                    Scroll down and tap{' '}
                    <strong className="text-slate-100">Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-slate-100">Add</strong> to launch AlphaScope fullscreen like a native app.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed bg-[#090E17] border border-slate-800 rounded-lg p-3.5">
                <div className="font-semibold text-emerald-300">
                  {isSamsungBrowser
                    ? 'Install on Samsung Galaxy Z Fold 6 (Samsung Internet):'
                    : 'Install on Android / Samsung Fold 6 / Desktop:'}
                </div>
                {isInIframe && (
                  <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2.5 py-2">
                    You are currently viewing inside an embedded preview frame. Open the standalone app URL directly in Samsung Internet or Chrome to trigger the one-tap native install prompt.
                  </p>
                )}
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Open this app URL directly in{' '}
                    <strong className="text-slate-100">Samsung Internet</strong> or{' '}
                    <strong className="text-slate-100">Google Chrome</strong>.
                  </li>
                  <li>
                    Tap the <strong className="text-slate-100">Install App</strong> button here, or tap the browser&apos;s{' '}
                    <strong className="text-slate-100">↓ Install</strong> icon /{' '}
                    <strong className="text-slate-100">Menu → Add page to → Home screen</strong>.
                  </li>
                  <li>
                    AlphaScope installs onto your app drawer and launches fullscreen on both the Fold 6 cover and inner displays.
                  </li>
                </ol>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyAppUrl}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Copied App URL</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy App URL</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
