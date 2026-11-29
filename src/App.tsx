import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  TopBar,
  type DrawerTab,
  type MainView,
  type SidebarTab,
} from './components/TopBar.tsx';
import { ActiveMonitorStrip } from './components/ActiveMonitorStrip.tsx';
import { LeftSidebar, type ScannedPairItem } from './components/LeftSidebar.tsx';
import { TokenIntelligencePane } from './components/TokenIntelligencePane.tsx';
import { CompareCoinsView } from './components/CompareCoinsView.tsx';
import { SmartMoneyRadarView } from './components/SmartMoneyRadarView.tsx';
import { KolFeedView } from './components/KolFeedView.tsx';
import { PumpFunCurveView } from './components/PumpFunCurveView.tsx';
import { WalletXRayDrawer } from './components/WalletXRayDrawer.tsx';
import { AlertRulesModal } from './components/AlertRulesModal.tsx';
import { PaperTradeLedgerView } from './components/PaperTradeLedgerView.tsx';
import { IntelligenceDrawer } from './components/IntelligenceDrawer.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import {
  computeHistoricalAnalogs,
  computeQuantitativeHeuristics,
  matchSmartWalletsAndKols,
} from './lib/heuristics.ts';
import { dispatchTerminalAlert } from './lib/alerts.ts';
import { DEFAULT_BENCHMARKS } from './lib/seeds.ts';
import {
  harvestEarlyBuyersIntoSmartWallets,
  loadPersistedState,
  parseHeliusKeyStatus,
  parseImportedState,
  savePersistedState,
} from './lib/storage.ts';
import {
  calcBlendedTradePnlPct,
  calcTradeFeeFrictionPct,
  collectWeightedTrainingData,
  computeAutoOutcome,
  DEFAULT_PROFILE_CONFIGS,
  evaluateOpenTradeExit,
  extractEntryFeaturesFromToken,
  runStrategySelfImprovement,
  STRATEGY_PROFILE_IDS,
  STRATEGY_PROFILE_META,
} from './lib/strategyEngine.ts';
import type {
  AlertInboxItem,
  AlertSettings,
  AuditedTokenRecord,
  AutoBotLogEntry,
  AutoPaperRiskControls,
  AutoPaperStrategyConfig,
  BacktestRunResult,
  BacktestTradeResult,
  ChainFilter,
  ConfluenceSignal,
  ContractSecurityReport,
  CustomAlertRule,
  EarlyBuyerRecord,
  GeminiSignalReport,
  HistoricalAnalogMatch,
  HistoricalBenchmark,
  KolEntry,
  KolMatch,
  LabeledTrainingExample,
  LifecycleStage,
  LiveTickPoint,
  OnChainForensics,
  OnChainSettings,
  PaperTradeEntry,
  PersistedState,
  PinnedMonitorItem,
  QuantitativeHeuristics,
  ScannerPresetId,
  SmartWalletEntry,
  SmartWalletMatch,
  StrategyImprovementRecord,
  StrategyProfileId,
  StrategyProfilesMap,
  SupportedChain,
  TokenMarketData,
  TradeOutcomeLabel,
  UserSettings,
} from './types/alphascope.ts';

interface ToastNotice {
  type: 'success' | 'error';
  message: string;
}

function shortStageLabel(stage: LifecycleStage): string {
  switch (stage) {
    case 'Stealth Accumulation':
      return 'Stealth';
    case 'Smart Money Discovery':
      return 'Discovery';
    case 'KOL / Momentum Ignition':
      return 'Ignition';
    case 'Late Distribution / Exit Risk':
      return 'Distribution';
  }
}

export default function App() {
  const [persisted, setPersisted] = useState<PersistedState>(() =>
    loadPersistedState()
  );
  const [mainView, setMainView] = useState<MainView>('terminal');
  const [activeTab, setActiveTab] = useState<SidebarTab>('scanner');
  const [drawerTab, setDrawerTab] = useState<DrawerTab | null>(null);
  const [chainFilter, setChainFilter] = useState<ChainFilter>(
    () => loadPersistedState().settings.defaultChain
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [expandOnChainInSettings, setExpandOnChainInSettings] = useState(false);

  const [scannedPairs, setScannedPairs] = useState<ScannedPairItem[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const [activeRecord, setActiveRecord] = useState<AuditedTokenRecord | null>(
    null
  );
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [isExplaining, setIsExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  // Real-time SSE stream, sparkline ticks, price flash, and trade tape state
  const [isStreamLive, setIsStreamLive] = useState(true);
  const [isStreamConnected, setIsStreamConnected] = useState(false);
  const [isPollingMonitor, setIsPollingMonitor] = useState(false);
  const [liveTicks, setLiveTicks] = useState<LiveTickPoint[]>([]);
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const [liveTrades, setLiveTrades] = useState<EarlyBuyerRecord[]>([]);
  const [tapeSource, setTapeSource] = useState<'helius-enhanced' | 'geckoterminal' | 'none'>('none');
  const [isRefreshingTape, setIsRefreshingTape] = useState(false);

  // Side-by-Side Compare state
  const [compareMode, setCompareMode] = useState(false);
  const [compareKeys, setCompareKeys] = useState<string[]>([]);

  // Radar sub-tab, Wallet X-Ray drawer, and Custom Alert Rules/Inbox drawer
  const [radarSubTab, setRadarSubTab] = useState<'confluence' | 'kols'>('confluence');
  const [xrayTarget, setXrayTarget] = useState<{
    address: string;
    chain: SupportedChain;
  } | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [mobileScannerExpanded, setMobileScannerExpanded] = useState<boolean>(false);

  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [serverDaemonStatus, setServerDaemonStatus] = useState<{
    backgroundRunning: boolean;
    lastScanAt: number | null;
    lastMonitorAt: number | null;
  }>({ backgroundRunning: false, lastScanAt: null, lastMonitorAt: null });
  const [isRunningAutoScan, setIsRunningAutoScan] = useState(false);
  const [isRefreshingAutoPaper, setIsRefreshingAutoPaper] = useState(false);

  const explainRequestIdRef = useRef(0);
  const onChainDirtyRef = useRef(false);
  const alertSettingsRef = useRef<AlertSettings>(persisted.alertSettings);
  const activeTokenKeyRef = useRef<string | null>(null);
  const firedAlertKeysRef = useRef<Set<string>>(new Set());
  const serverHydratedRef = useRef(false);

  useEffect(() => {
    alertSettingsRef.current = persisted.alertSettings;
  }, [persisted.alertSettings]);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  }, []);

  // Persist every state change to localStorage
  useEffect(() => {
    savePersistedState(persisted);
  }, [persisted]);

  const heliusKeyStatus = useMemo(
    () => parseHeliusKeyStatus(persisted.onChainSettings.heliusApiKey),
    [persisted.onChainSettings.heliusApiKey]
  );

  const buildRpcHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {};
    const heliusRaw = persisted.onChainSettings.heliusApiKey.trim();
    if (heliusRaw) {
      const parsed = parseHeliusKeyStatus(heliusRaw);
      headers['x-helius-api-key'] = parsed.extractedKey ?? heliusRaw;
    }
    if (persisted.onChainSettings.moralisApiKey.trim()) {
      headers['x-moralis-api-key'] = persisted.onChainSettings.moralisApiKey.trim();
    }
    if (persisted.onChainSettings.evmExplorerApiKey.trim()) {
      headers['x-evm-explorer-key'] = persisted.onChainSettings.evmExplorerApiKey.trim();
    }
    return headers;
  }, [persisted.onChainSettings]);

  const upsertHistoryRecord = useCallback((record: AuditedTokenRecord) => {
    setPersisted((prev) => {
      const key = `${record.token.chain}:${record.token.address.toLowerCase()}`;
      const filtered = prev.scanHistory.filter(
        (item) => `${item.token.chain}:${item.token.address.toLowerCase()}` !== key
      );
      const updatedWatchlist = prev.watchlist.map((w) =>
        `${w.chain}:${w.address.toLowerCase()}` === key
          ? {
              ...w,
              lastPriceUsd: record.token.priceUsd,
              lastMarketCapUsd: record.token.marketCapUsd || record.token.fdvUsd,
              lastDemandScore: record.heuristics.genuineDemandScore,
              isHighRisk: record.heuristics.isHighRisk,
            }
          : w
      );
      return {
        ...prev,
        watchlist: updatedWatchlist,
        scanHistory: [record, ...filtered].slice(0, 50),
      };
    });
  }, []);

  const performHarvest = useCallback(
    (record: AuditedTokenRecord, reasonLabel: string) => {
      setPersisted((prev) => {
        const { nextWallets, addedCount, updatedCount } =
          harvestEarlyBuyersIntoSmartWallets(prev.smartWallets, record);
        if (addedCount > 0 || updatedCount > 0) {
          showToast(
            'success',
            `${reasonLabel}: harvested ${addedCount} new wallet(s) & updated ${updatedCount} existing pedigree record(s).`
          );
          return { ...prev, smartWallets: nextWallets };
        }
        if (reasonLabel === 'Manual Harvest') {
          showToast(
            'error',
            'No new early buyer wallets available to harvest. Add a Helius key or refresh trade tape.'
          );
        }
        return prev;
      });
    },
    [showToast]
  );

  const runGeminiExplain = useCallback(
    async (
      token: TokenMarketData,
      heuristics: QuantitativeHeuristics,
      security: ContractSecurityReport | null,
      forensics: OnChainForensics | null,
      smartWalletMatches: SmartWalletMatch[],
      kolMatches: KolMatch[],
      historicalAnalogs: HistoricalAnalogMatch[]
    ) => {
      const reqId = ++explainRequestIdRef.current;
      setIsExplaining(true);
      setExplainError(null);

      try {
        const res = await fetch('/api/tokens/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token,
            security,
            forensics,
            smartWalletMatches,
            kolMatches,
            historicalAnalogs,
          }),
        });

        const data = (await res.json()) as {
          signal?: GeminiSignalReport;
          heuristics?: QuantitativeHeuristics;
          error?: string;
        };

        if (reqId !== explainRequestIdRef.current) return;

        if (!res.ok || !data.signal) {
          throw new Error(data.error || 'Explainability request failed.');
        }

        const completedRecord: AuditedTokenRecord = {
          token,
          heuristics: data.heuristics ?? heuristics,
          security,
          forensics,
          smartWalletMatches,
          kolMatches,
          historicalAnalogs,
          signal: data.signal,
          scannedAt: Date.now(),
        };

        setActiveRecord(completedRecord);
        upsertHistoryRecord(completedRecord);

        // Auto-harvest early buyers whenever Confidence Score > 75
        if (
          data.signal.confidenceScore > 75 &&
          (forensics?.earlyBuyers?.length ?? 0) > 0
        ) {
          performHarvest(
            completedRecord,
            `Auto-Harvest (${data.signal.confidenceScore} Confidence)`
          );
        }
      } catch (err) {
        if (reqId !== explainRequestIdRef.current) return;
        setExplainError(
          err instanceof Error ? err.message : 'Explainability audit failed.'
        );
      } finally {
        if (reqId === explainRequestIdRef.current) {
          setIsExplaining(false);
        }
      }
    },
    [performHarvest, upsertHistoryRecord]
  );

  const handleScanEmerging = useCallback(
    async (overrideChain?: ChainFilter) => {
      const targetChain = overrideChain ?? chainFilter;
      setIsScanning(true);
      setScanError(null);

      try {
        const params = new URLSearchParams({
          chain: targetChain,
          minLiq: String(persisted.settings.minLiquidityUsd),
          maxMcap: String(persisted.settings.maxMarketCapUsd),
        });
        const res = await fetch(`/api/scanner/emerging?${params.toString()}`);
        const data = (await res.json()) as {
          pairs?: ScannedPairItem[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'Failed to scan emerging pairs.');
        }

        setScannedPairs(Array.isArray(data.pairs) ? data.pairs : []);
      } catch (err) {
        setScanError(
          err instanceof Error ? err.message : 'Unable to reach DEX scanner API.'
        );
      } finally {
        setIsScanning(false);
      }
    },
    [chainFilter, persisted.settings.maxMarketCapUsd, persisted.settings.minLiquidityUsd]
  );

  useEffect(() => {
    void handleScanEmerging(persisted.settings.defaultChain);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAnalyzeAddress = useCallback(
    async (rawAddress: string, preferredChain?: string, autoExplain = true) => {
      const address = rawAddress.trim();
      if (!address) return;

      setMainView('terminal');
      setCompareMode(false);
      setMobileScannerExpanded(false);
      setIsLookingUp(true);
      setLookupError(null);
      setExplainError(null);

      try {
        const params = new URLSearchParams({ address });
        if (preferredChain) params.set('chain', preferredChain);

        const res = await fetch(`/api/tokens/lookup?${params.toString()}`, {
          headers: buildRpcHeaders(),
        });
        const data = (await res.json()) as {
          token?: TokenMarketData;
          security?: ContractSecurityReport;
          forensics?: OnChainForensics;
          heuristics?: QuantitativeHeuristics;
          error?: string;
        };

        if (!res.ok || !data.token || !data.heuristics) {
          throw new Error(data.error || 'Token lookup failed.');
        }

        const security = data.security ?? null;
        const forensics = data.forensics ?? null;
        const { smartWalletMatches, kolMatches } = matchSmartWalletsAndKols(
          forensics,
          persisted.smartWallets,
          persisted.kols
        );
        const historicalAnalogs = computeHistoricalAnalogs(
          data.token,
          data.heuristics,
          persisted.benchmarks,
          forensics,
          smartWalletMatches.length
        );

        const initialRecord: AuditedTokenRecord = {
          token: data.token,
          heuristics: data.heuristics,
          security,
          forensics,
          smartWalletMatches,
          kolMatches,
          historicalAnalogs,
          signal: null,
          scannedAt: Date.now(),
        };

        setActiveRecord(initialRecord);
        upsertHistoryRecord(initialRecord);

        if (autoExplain) {
          void runGeminiExplain(
            data.token,
            data.heuristics,
            security,
            forensics,
            smartWalletMatches,
            kolMatches,
            historicalAnalogs
          );
        } else {
          explainRequestIdRef.current += 1;
          setIsExplaining(false);
        }
      } catch (err) {
        setLookupError(
          err instanceof Error ? err.message : 'Could not fetch token data.'
        );
      } finally {
        setIsLookingUp(false);
      }
    },
    [
      buildRpcHeaders,
      persisted.benchmarks,
      persisted.kols,
      persisted.smartWallets,
      runGeminiExplain,
      upsertHistoryRecord,
    ]
  );

  const handleSelectScannedPair = useCallback(
    (item: ScannedPairItem) => {
      setMainView('terminal');
      setCompareMode(false);
      setMobileScannerExpanded(false);
      setLookupError(null);
      setExplainError(null);

      // Reuse cached complete record if fresh (< 10 min) AND already fetched with currently configured RPC keys
      const existing = persisted.scanHistory.find(
        (h) =>
          h.token.chain === item.token.chain &&
          h.token.address.toLowerCase() === item.token.address.toLowerCase()
      );
      const needsHeliusUpgrade =
        item.token.chain === 'solana' &&
        heliusKeyStatus.valid &&
        existing?.forensics?.providerUsed !== 'helius';
      const hasEvmKey = Boolean(
        persisted.onChainSettings.moralisApiKey.trim() ||
          persisted.onChainSettings.evmExplorerApiKey.trim()
      );
      const needsEvmUpgrade =
        item.token.chain !== 'solana' &&
        hasEvmKey &&
        (!existing?.forensics ||
          existing.forensics.providerUsed === 'none' ||
          existing.forensics.providerUsed === 'geckoterminal');

      const hasFreshFullAudit =
        existing?.signal &&
        existing.security &&
        !needsHeliusUpgrade &&
        !needsEvmUpgrade &&
        Date.now() - existing.signal.generatedAt < 10 * 60_000;

      if (hasFreshFullAudit) {
        explainRequestIdRef.current += 1;
        setIsExplaining(false);
        setActiveRecord(existing);
        return;
      }

      // Immediately show base metrics + analogs while fetching full RugCheck/GoPlus + Trade Tape + Forensics
      const previewAnalogs = computeHistoricalAnalogs(
        item.token,
        item.heuristics,
        persisted.benchmarks,
        null,
        0
      );
      setActiveRecord({
        token: item.token,
        heuristics: item.heuristics,
        security: null,
        forensics: null,
        smartWalletMatches: [],
        kolMatches: [],
        historicalAnalogs: previewAnalogs,
        signal: null,
        scannedAt: Date.now(),
      });

      void handleAnalyzeAddress(
        item.token.address,
        item.token.chain,
        persisted.settings.autoAnalyzeOnSelect
      );
    },
    [
      handleAnalyzeAddress,
      heliusKeyStatus.valid,
      persisted.benchmarks,
      persisted.onChainSettings.evmExplorerApiKey,
      persisted.onChainSettings.moralisApiKey,
      persisted.scanHistory,
      persisted.settings.autoAnalyzeOnSelect,
    ]
  );

  // Reset live tick sparkline & tape whenever user switches active token
  const activeTokenKey = activeRecord
    ? `${activeRecord.token.chain}:${activeRecord.token.address.toLowerCase()}`
    : null;

  useEffect(() => {
    activeTokenKeyRef.current = activeTokenKey;
    if (!activeRecord) {
      setLiveTicks([]);
      setLiveTrades([]);
      setTapeSource('none');
      return;
    }
    setLiveTicks(
      activeRecord.token.priceUsd > 0
        ? [
            {
              timestampMs: Date.now(),
              priceUsd: activeRecord.token.priceUsd,
              buys5m: activeRecord.token.txns.m5.buys,
              sells5m: activeRecord.token.txns.m5.sells,
            },
          ]
        : []
    );
    setLiveTrades(activeRecord.forensics?.earlyBuyers ?? []);
    setTapeSource(
      activeRecord.forensics?.swapSource === 'helius-enhanced'
        ? 'helius-enhanced'
        : activeRecord.forensics?.earlyBuyers?.length
          ? 'geckoterminal'
          : 'none'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTokenKey]);

  // Real-time SSE watch list string (active token + pinned monitor + open paper trades)
  const sseWatchParam = useMemo(() => {
    const keys = new Set<string>();
    if (activeRecord && !activeRecord.token.isPreDex) {
      keys.add(`${activeRecord.token.chain}:${activeRecord.token.address}`);
    }
    for (const p of persisted.pinnedMonitor) {
      keys.add(`${p.chain}:${p.address}`);
    }
    for (const t of persisted.paperTrades) {
      if (t.status === 'open') {
        keys.add(`${t.chain}:${t.address}`);
      }
    }
    return Array.from(keys).slice(0, 24).sort().join(',');
  }, [activeRecord, persisted.paperTrades, persisted.pinnedMonitor]);

  // Real-time SSE connection (/api/stream/live) for 6s price/monitor/PnL ticks + 20s emerging scanner updates
  useEffect(() => {
    if (!isStreamLive) {
      setIsStreamConnected(false);
      return;
    }

    const params = new URLSearchParams({
      watch: sseWatchParam,
      scannerChain: chainFilter,
      minLiq: String(persisted.settings.minLiquidityUsd),
      maxMcap: String(persisted.settings.maxMarketCapUsd),
    });

    const es = new EventSource(`/api/stream/live?${params.toString()}`);

    const handleConnected = () => {
      setIsStreamConnected(true);
    };

    const handleTick = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as {
          updates?: Array<{
            address: string;
            chain: string;
            priceUsd: number;
            liquidityUsd: number;
            marketCapUsd: number;
            fdvUsd: number;
            volume: TokenMarketData['volume'];
            priceChange: TokenMarketData['priceChange'];
            txns: TokenMarketData['txns'];
            lifecycleStage: LifecycleStage;
            genuineDemandScore: number;
            isHighRisk: boolean;
          }>;
          ts?: number;
        };
        const updates = data.updates ?? [];
        if (updates.length === 0) return;

        const byKey = new Map(
          updates.map((u) => [`${u.chain}:${u.address.toLowerCase()}`, u])
        );

        // 1. Update Active Token live metrics & sparkline
        const curKey = activeTokenKeyRef.current;
        if (curKey && byKey.has(curKey)) {
          const hit = byKey.get(curKey)!;
          setActiveRecord((prev) => {
            if (!prev) return prev;
            if (`${prev.token.chain}:${prev.token.address.toLowerCase()}` !== curKey) {
              return prev;
            }
            if (hit.priceUsd !== prev.token.priceUsd && prev.token.priceUsd > 0) {
              setPriceFlash(hit.priceUsd > prev.token.priceUsd ? 'up' : 'down');
              window.setTimeout(() => setPriceFlash(null), 850);
            }
            const nextToken: TokenMarketData = {
              ...prev.token,
              priceUsd: hit.priceUsd,
              liquidityUsd: hit.liquidityUsd,
              marketCapUsd: hit.marketCapUsd,
              fdvUsd: hit.fdvUsd,
              volume: hit.volume,
              priceChange: hit.priceChange,
              txns: hit.txns,
            };
            const nextHeuristics = computeQuantitativeHeuristics(
              nextToken,
              prev.security,
              prev.forensics
            );
            return {
              ...prev,
              token: nextToken,
              heuristics: nextHeuristics,
            };
          });

          if (hit.priceUsd > 0) {
            setLiveTicks((prev) => [
              ...prev.slice(-44),
              {
                timestampMs: data.ts ?? Date.now(),
                priceUsd: hit.priceUsd,
                buys5m: hit.txns.m5.buys,
                sells5m: hit.txns.m5.sells,
              },
            ]);
          }
        }

        // 2. Update Pinned Monitor (with Live Thesis Drift & Alert Dispatch) + Open Paper Trades (with Partial TP1, Moonbag Trail & Auto-Exit)
        const newlyInvalidated: Array<{ symbol: string; chain: string; reasons: string[] }> = [];
        const autoClosedNotices: Array<{ symbol: string; reason: string; pnlPct: number }> = [];
        const tp1Notices: Array<{ symbol: string; sellPct: number; pnlPct: number }> = [];

        setPersisted((prev) => {
          const nextPinned = prev.pinnedMonitor.map((item) => {
            const u = byKey.get(`${item.chain}:${item.address.toLowerCase()}`);
            if (!u) return item;

            const reasons: string[] = [];
            if (
              item.initialLiquidityUsd > 0 &&
              u.liquidityUsd < item.initialLiquidityUsd * 0.8
            ) {
              const dropPct = (
                ((item.initialLiquidityUsd - u.liquidityUsd) / item.initialLiquidityUsd) *
                100
              ).toFixed(1);
              reasons.push(`Liquidity dropped ${dropPct}% (>20% threshold)`);
            }
            const sellBuyRatio = u.txns.m5.sells / Math.max(1, u.txns.m5.buys);
            if (u.txns.m5.sells >= 5 && sellBuyRatio > 2.5) {
              reasons.push(`5m Sell/Buy spiked to ${sellBuyRatio.toFixed(1)}:1 (>2.5:1)`);
            }

            const triggered = reasons.length > 0;
            if (triggered && !item.invalidationTriggered) {
              newlyInvalidated.push({
                symbol: item.symbol,
                chain: item.chain.toUpperCase(),
                reasons,
              });
            }

            const initialStage = item.initialLifecycleStage ?? u.lifecycleStage;
            const driftLabel =
              initialStage !== u.lifecycleStage
                ? `${shortStageLabel(initialStage)} → ${shortStageLabel(u.lifecycleStage)}`
                : null;

            return {
              ...item,
              initialLifecycleStage: initialStage,
              liveLifecycleStage: u.lifecycleStage,
              thesisDrift: driftLabel,
              livePriceUsd: u.priceUsd,
              liveLiquidityUsd: u.liquidityUsd,
              liveMarketCapUsd: u.marketCapUsd,
              liveBuys5m: u.txns.m5.buys,
              liveSells5m: u.txns.m5.sells,
              lastUpdatedAt: Date.now(),
              invalidationTriggered: triggered,
              invalidationReasons: reasons,
            };
          });

          const nowTickMs = Date.now();

          const nextPaperTrades = prev.paperTrades.map((trade) => {
            if (trade.status !== 'open') return trade;
            const u = byKey.get(`${trade.chain}:${trade.address.toLowerCase()}`);
            if (!u || u.priceUsd <= 0) return trade;

            const pid: StrategyProfileId = trade.profileId ?? 'emerging';
            const profileCfg = prev.strategyProfiles[pid] ?? prev.autoPaperConfig;

            const exitEval = evaluateOpenTradeExit(
              trade,
              u.priceUsd,
              u.liquidityUsd,
              profileCfg,
              nowTickMs
            );

            if (exitEval.tp1Triggered) {
              tp1Notices.push({
                symbol: trade.symbol,
                sellPct: exitEval.nextTp1SellPct ?? profileCfg.partialTpSellPct,
                pnlPct: exitEval.pnlPct,
              });
            }

            if (exitEval.shouldClose && exitEval.exitReason) {
              autoClosedNotices.push({
                symbol: trade.symbol,
                reason: exitEval.exitReason,
                pnlPct: exitEval.blendedPnlPct,
              });
              const autoOutcome = computeAutoOutcome(
                exitEval.blendedPnlPct,
                exitEval.peakMult,
                profileCfg.winnerThresholdPct
              );
              return {
                ...trade,
                status:
                  exitEval.exitReason === 'Invalidation / Liq Drain'
                    ? ('invalidated' as const)
                    : ('closed' as const),
                closedAt: nowTickMs,
                livePriceUsd: u.priceUsd,
                liveMarketCapUsd: u.marketCapUsd,
                peakPriceUsd: exitEval.newPeakPriceUsd,
                exitPriceUsd: u.priceUsd,
                exitReason: exitEval.exitReason,
                tp1Hit: exitEval.nextTp1Hit,
                tp1HitAt: exitEval.tp1Triggered ? nowTickMs : trade.tp1HitAt,
                tp1PriceUsd: exitEval.nextTp1PriceUsd,
                tp1SellPct: exitEval.nextTp1SellPct,
                remainingPositionPct: 0,
                realizedPartialPnlUsd: exitEval.nextRealizedPartialPnlUsd,
                autoOutcome,
              };
            }

            const liveAutoOutcome =
              exitEval.blendedPnlPct >= profileCfg.winnerThresholdPct
                ? ('winner' as const)
                : trade.autoOutcome;

            return {
              ...trade,
              livePriceUsd: u.priceUsd,
              liveMarketCapUsd: u.marketCapUsd,
              peakPriceUsd: exitEval.newPeakPriceUsd,
              tp1Hit: exitEval.nextTp1Hit,
              tp1HitAt: exitEval.tp1Triggered ? nowTickMs : trade.tp1HitAt,
              tp1PriceUsd: exitEval.nextTp1PriceUsd,
              tp1SellPct: exitEval.nextTp1SellPct,
              remainingPositionPct: exitEval.nextRemainingPositionPct,
              realizedPartialPnlUsd: exitEval.nextRealizedPartialPnlUsd,
              autoOutcome: liveAutoOutcome,
            };
          });

          return {
            ...prev,
            pinnedMonitor: nextPinned,
            paperTrades: nextPaperTrades,
          };
        });

        if (tp1Notices.length > 0) {
          const first = tp1Notices[0];
          showToast(
            'success',
            `TP1 Hit on $${first.symbol} (+${first.pnlPct.toFixed(0)}%): scaled out ${first.sellPct}% — moonbag free-rolling.`
          );
        }
        if (autoClosedNotices.length > 0) {
          const first = autoClosedNotices[0];
          const sign = first.pnlPct >= 0 ? '+' : '';
          showToast(
            first.pnlPct >= 0 ? 'success' : 'error',
            `Auto-Closed $${first.symbol} (${first.reason}) at ${sign}${first.pnlPct.toFixed(1)}%.`
          );
        }

        if (
          newlyInvalidated.length > 0 &&
          alertSettingsRef.current.alertOnInvalidation
        ) {
          for (const inv of newlyInvalidated) {
            void dispatchTerminalAlert(alertSettingsRef.current, {
              title: `INVALIDATION WARNING: $${inv.symbol} (${inv.chain})`,
              message: inv.reasons.join(' | '),
              severity: 'critical',
            });
          }
        }
      } catch {
        // Ignore malformed SSE frame
      }
    };

    const handleScanner = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { pairs?: ScannedPairItem[] };
        if (Array.isArray(data.pairs) && data.pairs.length > 0) {
          setScannedPairs(data.pairs);
        }
      } catch {
        // Ignore malformed SSE scanner payload
      }
    };

    es.addEventListener('connected', handleConnected);
    es.addEventListener('tick', handleTick);
    es.addEventListener('scanner', handleScanner);
    es.onerror = () => {
      setIsStreamConnected(false);
    };

    return () => {
      es.close();
      setIsStreamConnected(false);
    };
  }, [
    chainFilter,
    isStreamLive,
    persisted.settings.maxMarketCapUsd,
    persisted.settings.minLiquidityUsd,
    sseWatchParam,
  ]);

  // Live Trade Tape refresh (POST /api/tokens/tape with header auth)
  const refreshActiveTradeTape = useCallback(async () => {
    if (!activeRecord || activeRecord.token.isPreDex) return;
    setIsRefreshingTape(true);
    try {
      const res = await fetch('/api/tokens/tape', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildRpcHeaders(),
        },
        body: JSON.stringify({
          address: activeRecord.token.address,
          pairAddress: activeRecord.token.pairAddress,
          chain: activeRecord.token.chain,
          priceUsd: activeRecord.token.priceUsd,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        trades?: EarlyBuyerRecord[];
        source?: 'helius-enhanced' | 'geckoterminal' | 'none';
      };
      if (Array.isArray(data.trades) && data.trades.length > 0) {
        setLiveTrades(data.trades);
        setTapeSource(data.source ?? 'geckoterminal');
      }
    } catch {
      // Fail silently on transient tape refresh error
    } finally {
      setIsRefreshingTape(false);
    }
  }, [activeRecord, buildRpcHeaders]);

  useEffect(() => {
    if (!isStreamLive || !activeRecord || activeRecord.token.isPreDex) return;
    const id = window.setInterval(() => {
      void refreshActiveTradeTape();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [activeRecord, isStreamLive, refreshActiveTradeTape]);

  // Manual Active Monitor Poll Button
  const pollActiveMonitor = useCallback(async () => {
    if (persisted.pinnedMonitor.length === 0) return;
    setIsPollingMonitor(true);
    try {
      const res = await fetch('/api/tokens/monitor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tokens: persisted.pinnedMonitor.map((p) => ({
            address: p.address,
            chain: p.chain,
          })),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        updates?: Array<{
          address: string;
          chain: string;
          priceUsd: number;
          liquidityUsd: number;
          marketCapUsd: number;
          buys5m: number;
          sells5m: number;
        }>;
      };
      const updates = data.updates ?? [];
      if (updates.length === 0) return;

      const byKey = new Map(
        updates.map((u) => [`${u.chain}:${u.address.toLowerCase()}`, u])
      );

      setPersisted((prev) => ({
        ...prev,
        pinnedMonitor: prev.pinnedMonitor.map((item) => {
          const u = byKey.get(`${item.chain}:${item.address.toLowerCase()}`);
          if (!u) return item;

          const reasons: string[] = [];
          if (
            item.initialLiquidityUsd > 0 &&
            u.liquidityUsd < item.initialLiquidityUsd * 0.8
          ) {
            const dropPct = (
              ((item.initialLiquidityUsd - u.liquidityUsd) / item.initialLiquidityUsd) *
              100
            ).toFixed(1);
            reasons.push(`Liquidity dropped ${dropPct}% (>20% threshold)`);
          }
          const sellBuyRatio = u.sells5m / Math.max(1, u.buys5m);
          if (u.sells5m >= 5 && sellBuyRatio > 2.5) {
            reasons.push(`5m Sell/Buy ratio spiked to ${sellBuyRatio.toFixed(1)}:1 (>2.5:1)`);
          }

          return {
            ...item,
            livePriceUsd: u.priceUsd,
            liveLiquidityUsd: u.liquidityUsd,
            liveMarketCapUsd: u.marketCapUsd,
            liveBuys5m: u.buys5m,
            liveSells5m: u.sells5m,
            lastUpdatedAt: Date.now(),
            invalidationTriggered: reasons.length > 0,
            invalidationReasons: reasons,
          };
        }),
      }));
    } catch {
      // Fail silently on transient poll error
    } finally {
      setIsPollingMonitor(false);
    }
  }, [persisted.pinnedMonitor]);

  const handleTogglePinMonitor = useCallback(
    (record: AuditedTokenRecord) => {
      const key = `${record.token.chain}:${record.token.address.toLowerCase()}`;
      setPersisted((prev) => {
        const exists = prev.pinnedMonitor.some(
          (p) => `${p.chain}:${p.address.toLowerCase()}` === key
        );
        if (exists) {
          showToast('success', `Unpinned $${record.token.symbol} from Active Monitor.`);
          return {
            ...prev,
            pinnedMonitor: prev.pinnedMonitor.filter(
              (p) => `${p.chain}:${p.address.toLowerCase()}` !== key
            ),
          };
        }
        const mcap =
          record.token.marketCapUsd > 0 ? record.token.marketCapUsd : record.token.fdvUsd;
        const newItem: PinnedMonitorItem = {
          address: record.token.address,
          chain: record.token.chain,
          symbol: record.token.symbol,
          name: record.token.name,
          pinnedAt: Date.now(),
          initialPriceUsd: record.token.priceUsd,
          initialLiquidityUsd: record.token.liquidityUsd,
          initialMarketCapUsd: mcap,
          initialLifecycleStage: record.heuristics.lifecycleStage,
          liveLifecycleStage: record.heuristics.lifecycleStage,
          thesisDrift: null,
          invalidationSummary:
            record.signal?.invalidationTrigger.summary ??
            'Exit on >20% liquidity drop or 5m sell/buy spike > 2.5:1.',
          livePriceUsd: record.token.priceUsd,
          liveLiquidityUsd: record.token.liquidityUsd,
          liveMarketCapUsd: mcap,
          liveBuys5m: record.token.txns.m5.buys,
          liveSells5m: record.token.txns.m5.sells,
          lastUpdatedAt: Date.now(),
          invalidationTriggered: false,
          invalidationReasons: [],
        };
        showToast('success', `Pinned $${record.token.symbol} to live SSE Active Monitor.`);
        return {
          ...prev,
          pinnedMonitor: [newItem, ...prev.pinnedMonitor].slice(0, 12),
        };
      });
    },
    [showToast]
  );

  // Server-Side Auto-Paper Daemon State Sync & Polling
  const applyServerSnapshot = useCallback(
    (snap: {
      profiles?: StrategyProfilesMap;
      riskControls?: AutoPaperRiskControls;
      paperTrades?: PaperTradeEntry[];
      strategyHistory?: StrategyImprovementRecord[];
      trainingExamples?: LabeledTrainingExample[];
      activityLog?: AutoBotLogEntry[];
      lastScanAt?: number | null;
      lastMonitorAt?: number | null;
      backgroundRunning?: boolean;
    }) => {
      setServerDaemonStatus({
        backgroundRunning: Boolean(snap.backgroundRunning),
        lastScanAt: snap.lastScanAt ?? null,
        lastMonitorAt: snap.lastMonitorAt ?? null,
      });

      setPersisted((prev) => {
        const nextProfiles = snap.profiles ?? prev.strategyProfiles;
        const nextRiskControls = snap.riskControls ?? prev.riskControls;
        const nextTrades = Array.isArray(snap.paperTrades)
          ? snap.paperTrades
          : prev.paperTrades;
        const nextLog = Array.isArray(snap.activityLog)
          ? snap.activityLog
          : prev.botActivityLog;
        const nextHistory =
          Array.isArray(snap.strategyHistory) && snap.strategyHistory.length >= prev.strategyHistory.length
            ? snap.strategyHistory
            : prev.strategyHistory;
        const nextExamples =
          Array.isArray(snap.trainingExamples) && snap.trainingExamples.length >= prev.trainingExamples.length
            ? snap.trainingExamples
            : prev.trainingExamples;

        return {
          ...prev,
          strategyProfiles: nextProfiles,
          riskControls: nextRiskControls,
          autoPaperConfig: nextProfiles.emerging,
          paperTrades: nextTrades,
          botActivityLog: nextLog,
          strategyHistory: nextHistory,
          trainingExamples: nextExamples,
        };
      });
    },
    []
  );

  const pushStateToServerDaemon = useCallback(
    async (overrides?: {
      profiles?: StrategyProfilesMap;
      forceProfileOverwrite?: boolean;
      riskControls?: AutoPaperRiskControls;
      paperTrades?: PaperTradeEntry[];
      deletedTradeIds?: string[];
      strategyHistory?: StrategyImprovementRecord[];
      trainingExamples?: LabeledTrainingExample[];
    }) => {
      try {
        const res = await fetch('/api/autopaper/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildRpcHeaders(),
          },
          body: JSON.stringify({
            profiles: overrides?.profiles ?? persisted.strategyProfiles,
            forceProfileOverwrite: overrides?.forceProfileOverwrite,
            riskControls: overrides?.riskControls ?? persisted.riskControls,
            paperTrades: overrides?.paperTrades ?? persisted.paperTrades,
            deletedTradeIds: overrides?.deletedTradeIds,
            strategyHistory: overrides?.strategyHistory ?? persisted.strategyHistory,
            trainingExamples: overrides?.trainingExamples ?? persisted.trainingExamples,
            smartWallets: persisted.smartWallets,
            kols: persisted.kols,
          }),
        });
        if (!res.ok) return;
        const snap = (await res.json()) as {
          profiles?: StrategyProfilesMap;
          riskControls?: AutoPaperRiskControls;
          paperTrades?: PaperTradeEntry[];
          strategyHistory?: StrategyImprovementRecord[];
          trainingExamples?: LabeledTrainingExample[];
          activityLog?: AutoBotLogEntry[];
          lastScanAt?: number | null;
          lastMonitorAt?: number | null;
          backgroundRunning?: boolean;
        };
        setServerDaemonStatus({
          backgroundRunning: Boolean(snap.backgroundRunning),
          lastScanAt: snap.lastScanAt ?? null,
          lastMonitorAt: snap.lastMonitorAt ?? null,
        });
        if (Array.isArray(snap.activityLog) || snap.riskControls) {
          setPersisted((prev) => ({
            ...prev,
            riskControls: snap.riskControls ?? prev.riskControls,
            botActivityLog: Array.isArray(snap.activityLog)
              ? snap.activityLog
              : prev.botActivityLog,
          }));
        }
      } catch {
        // Ignore transient sync error
      }
    },
    [
      buildRpcHeaders,
      persisted.kols,
      persisted.paperTrades,
      persisted.riskControls,
      persisted.smartWallets,
      persisted.strategyHistory,
      persisted.strategyProfiles,
      persisted.trainingExamples,
    ]
  );

  // Initial hydration + periodic background sync with server Auto-Paper Daemon
  useEffect(() => {
    let active = true;
    const syncOnce = async () => {
      try {
        const res = await fetch('/api/autopaper/state');
        if (!res.ok || !active) return;
        const snap = (await res.json()) as {
          profiles?: StrategyProfilesMap;
          paperTrades?: PaperTradeEntry[];
          strategyHistory?: StrategyImprovementRecord[];
          trainingExamples?: LabeledTrainingExample[];
          activityLog?: AutoBotLogEntry[];
          lastScanAt?: number | null;
          lastMonitorAt?: number | null;
          backgroundRunning?: boolean;
        };

        if (!serverHydratedRef.current) {
          serverHydratedRef.current = true;
          const serverHasData =
            (snap.paperTrades?.length ?? 0) > 0 ||
            (snap.activityLog?.length ?? 0) > 0 ||
            Boolean(snap.lastScanAt);
          if (serverHasData) {
            applyServerSnapshot(snap);
          } else {
            // Seed server daemon with local persisted profiles, trades, smart wallets, and KOLs
            void pushStateToServerDaemon();
          }
          setServerDaemonStatus({
            backgroundRunning: Boolean(snap.backgroundRunning),
            lastScanAt: snap.lastScanAt ?? null,
            lastMonitorAt: snap.lastMonitorAt ?? null,
          });
        } else {
          applyServerSnapshot(snap);
        }
      } catch {
        // Ignore transient poll failure
      }
    };

    void syncOnce();
    const id = window.setInterval(() => {
      void syncOnce();
    }, 12_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Paper-Trade Performance Ledger, Auto-Execution & Self-Improvement Handlers
  const handleTrackPaperTrade = useCallback(
    (record: AuditedTokenRecord) => {
      if (record.token.priceUsd <= 0) {
        showToast('error', 'Cannot log paper trade without a live USD price.');
        return;
      }
      const mcap =
        record.token.marketCapUsd > 0 ? record.token.marketCapUsd : record.token.fdvUsd;
      const features = extractEntryFeaturesFromToken(record.token, record.heuristics);
      const profileId: StrategyProfileId =
        mcap >= 120_000 && record.heuristics.tradeHorizon.includes('Moonshot')
          ? 'runners'
          : 'emerging';
      const cfg = persisted.strategyProfiles[profileId] ?? persisted.autoPaperConfig;
      const posSizeUsd = Number(
        Math.max(1, cfg.bankrollUsd * (cfg.positionSizePct / 100)).toFixed(2)
      );
      const feeFrictionPct = calcTradeFeeFrictionPct(posSizeUsd, persisted.riskControls);
      const estimatedFeeUsd = Number(((posSizeUsd * feeFrictionPct) / 100).toFixed(3));
      const entry: PaperTradeEntry = {
        id: `pt-${Date.now()}-${record.token.symbol.slice(0, 6)}`,
        address: record.token.address,
        pairAddress: record.token.pairAddress,
        chain: record.token.chain,
        symbol: record.token.symbol,
        name: record.token.name,
        openedAt: Date.now(),
        status: 'open',
        executionMode: 'manual',
        profileId,
        feedSource: 'terminal',
        positionSizeUsd: posSizeUsd,
        feeFrictionPct,
        estimatedFeeUsd,
        remainingPositionPct: 100,
        tp1Hit: false,
        entryPriceUsd: record.token.priceUsd,
        entryMarketCapUsd: mcap,
        entryLiquidityUsd: record.token.liquidityUsd,
        livePriceUsd: record.token.priceUsd,
        liveMarketCapUsd: mcap,
        peakPriceUsd: record.token.priceUsd,
        partialTpEnabled: cfg.partialTpEnabled,
        partialTpTriggerPct: cfg.partialTpTriggerPct,
        partialTpSellPct: cfg.partialTpSellPct,
        moonbagTrailDropPct: cfg.moonbagTrailDropPct,
        moveSlToBreakevenAfterTp1: cfg.moveSlToBreakevenAfterTp1,
        strategyVersion: cfg.version,
        entryFeatures: features,
        verdict: record.signal?.verdict ?? 'QUANT ONLY',
        confidenceScore: record.signal?.confidenceScore ?? null,
        lifecycleStage: record.heuristics.lifecycleStage,
        tradeHorizon: record.heuristics.tradeHorizon,
        invalidationSummary:
          record.signal?.invalidationTrigger.summary ??
          'Exit on >20% liquidity drop or 5m sell/buy spike > 2.5:1.',
      };
      const nextTrades = [entry, ...persisted.paperTrades].slice(0, 120);
      setPersisted((prev) => ({
        ...prev,
        paperTrades: nextTrades,
      }));
      void pushStateToServerDaemon({ paperTrades: nextTrades });
      showToast('success', `Logged paper entry for $${record.token.symbol} ($${posSizeUsd}).`);
    },
    [
      persisted.autoPaperConfig,
      persisted.paperTrades,
      persisted.strategyProfiles,
      pushStateToServerDaemon,
      showToast,
    ]
  );

  const handleClosePaperTrade = useCallback(
    (id: string) => {
      const nextTrades = persisted.paperTrades.map((t) => {
        if (t.id !== id) return t;
        const pid: StrategyProfileId = t.profileId ?? 'emerging';
        const cfg = persisted.strategyProfiles[pid] ?? persisted.autoPaperConfig;
        const closed: PaperTradeEntry = {
          ...t,
          status: 'closed',
          closedAt: Date.now(),
          exitPriceUsd: t.livePriceUsd,
          exitReason: 'Manual Close',
          remainingPositionPct: 0,
        };
        const pnlPct = calcBlendedTradePnlPct(closed);
        const peakMult = t.entryPriceUsd > 0 ? Math.max(1, t.peakPriceUsd / t.entryPriceUsd) : 1;
        closed.autoOutcome = computeAutoOutcome(pnlPct, peakMult, cfg.winnerThresholdPct);
        return closed;
      });
      setPersisted((prev) => ({
        ...prev,
        paperTrades: nextTrades,
      }));
      void fetch('/api/autopaper/trade-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'close', id }),
      }).catch(() => {});
      showToast('success', 'Closed paper trade — post-exit monitor will track price for 12h.');
    },
    [persisted.autoPaperConfig, persisted.paperTrades, persisted.strategyProfiles, showToast]
  );

  const handleDeletePaperTrade = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      paperTrades: prev.paperTrades.filter((t) => t.id !== id),
    }));
    void fetch('/api/autopaper/trade-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id }),
    }).catch(() => {});
  }, []);

  const handleMarkPaperTradeOutcome = useCallback(
    (id: string, outcome: TradeOutcomeLabel) => {
      const targetTrade = persisted.paperTrades.find((t) => t.id === id);
      const pid: StrategyProfileId = targetTrade?.profileId ?? 'emerging';
      const nextTrades = persisted.paperTrades.map((t) =>
        t.id === id ? { ...t, userOutcome: outcome } : t
      );

      let nextProfiles = persisted.strategyProfiles;
      let nextHistory = persisted.strategyHistory;
      let autoImprovedMsg: string | null = null;

      const profileCfg = persisted.strategyProfiles[pid];
      if (outcome !== 'unmarked' && profileCfg.autoImproveEnabled) {
        const userMarkedTotal =
          nextTrades.filter(
            (t) =>
              (t.profileId ?? 'emerging') === pid &&
              (t.userOutcome === 'winner' || t.userOutcome === 'loser')
          ).length +
          persisted.trainingExamples.filter(
            (e) =>
              (!e.profileId || e.profileId === pid) &&
              (e.source === 'user-terminal' || e.source === 'user-backtest')
          ).length;
        const interval = Math.max(2, profileCfg.autoImproveEveryNTrades);
        if (userMarkedTotal >= 3 && userMarkedTotal % interval === 0) {
          const samples = collectWeightedTrainingData(
            nextTrades,
            persisted.trainingExamples,
            persisted.scanHistory,
            pid
          );
          const imp = runStrategySelfImprovement(profileCfg, samples, 'auto-improve');
          if (imp.improved && imp.record) {
            nextProfiles = { ...nextProfiles, [pid]: imp.nextConfig };
            nextHistory = [imp.record, ...nextHistory].slice(0, 40);
            autoImprovedMsg = `Auto-Improved ${STRATEGY_PROFILE_META[pid].shortLabel} to v${imp.nextConfig.version} from your marked trades.`;
          }
        }
      }

      setPersisted((prev) => ({
        ...prev,
        paperTrades: nextTrades,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
        strategyHistory: nextHistory,
      }));
      void pushStateToServerDaemon({
        profiles: nextProfiles,
        paperTrades: nextTrades,
        strategyHistory: nextHistory,
      });

      if (autoImprovedMsg) {
        showToast('success', autoImprovedMsg);
      } else if (outcome !== 'unmarked') {
        showToast(
          'success',
          `Marked trade as ${outcome === 'winner' ? 'Winner' : 'Loser'} (added to ${STRATEGY_PROFILE_META[pid].shortLabel} Training Pool).`
        );
      }
    },
    [
      persisted.paperTrades,
      persisted.scanHistory,
      persisted.strategyHistory,
      persisted.strategyProfiles,
      persisted.trainingExamples,
      pushStateToServerDaemon,
      showToast,
    ]
  );

  const handleRunAutoScanNow = useCallback(
    async (target: StrategyProfileId | 'all') => {
      setIsRunningAutoScan(true);
      try {
        await pushStateToServerDaemon();
        const res = await fetch('/api/autopaper/scan-now', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildRpcHeaders(),
          },
          body: JSON.stringify({ profileId: target }),
        });
        const data = (await res.json()) as {
          opened?: PaperTradeEntry[];
          blocked?: Array<{ profileId: StrategyProfileId; symbol: string; reason: string }>;
          profilesScanned?: StrategyProfileId[];
          state?: {
            profiles?: StrategyProfilesMap;
            paperTrades?: PaperTradeEntry[];
            strategyHistory?: StrategyImprovementRecord[];
            trainingExamples?: LabeledTrainingExample[];
            activityLog?: AutoBotLogEntry[];
            lastScanAt?: number | null;
            lastMonitorAt?: number | null;
            backgroundRunning?: boolean;
          };
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Auto-Paper multi-feed scan failed.');
        }
        if (data.state) {
          applyServerSnapshot(data.state);
        }

        const opened = data.opened ?? [];
        const blocked = data.blocked ?? [];
        if (opened.length > 0) {
          const syms = opened.map((t) => `$${t.symbol}`).join(', ');
          const blockedNote =
            blocked.length > 0 ? ` · Blocked ${blocked.length} rug/trap candidate(s)` : '';
          showToast(
            'success',
            `Opened ${opened.length} verified paper trade(s): ${syms}${blockedNote}`
          );
        } else if (blocked.length > 0) {
          showToast(
            'error',
            `Safety gate blocked ${blocked.length} risky candidate(s) (e.g. $${blocked[0].symbol}: ${blocked[0].reason}).`
          );
        } else {
          showToast(
            'error',
            `Scanned ${
              target === 'all' ? 'active feeds' : STRATEGY_PROFILE_META[target].shortLabel
            }: no new tokens passed all entry + safety rules right now.`
          );
        }
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Auto-Paper multi-feed scan failed.'
        );
      } finally {
        setIsRunningAutoScan(false);
      }
    },
    [applyServerSnapshot, buildRpcHeaders, pushStateToServerDaemon, showToast]
  );

  const handleRefreshAutoPaper = useCallback(async () => {
    setIsRefreshingAutoPaper(true);
    try {
      const res = await fetch('/api/autopaper/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildRpcHeaders(),
        },
      });
      if (!res.ok) {
        throw new Error('Failed to refresh live Auto-Paper prices.');
      }
      const snap = await res.json();
      applyServerSnapshot(snap);
      showToast('success', 'Auto-Paper Desk refreshed — live prices & PnL synced.');
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to refresh Auto-Paper Desk.'
      );
    } finally {
      setIsRefreshingAutoPaper(false);
    }
  }, [applyServerSnapshot, buildRpcHeaders, showToast]);

  const handleUpdateProfileConfig = useCallback(
    (profileId: StrategyProfileId, next: AutoPaperStrategyConfig) => {
      const nextProfiles: StrategyProfilesMap = {
        ...persisted.strategyProfiles,
        [profileId]: {
          ...next,
          profileId,
          label: STRATEGY_PROFILE_META[profileId].label,
        },
      };
      setPersisted((prev) => ({
        ...prev,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
      }));
      void pushStateToServerDaemon({ profiles: nextProfiles });
    },
    [persisted.strategyProfiles, pushStateToServerDaemon]
  );

  const handleUpdateRiskControls = useCallback(
    (next: AutoPaperRiskControls) => {
      setPersisted((prev) => ({
        ...prev,
        riskControls: next,
      }));
      void pushStateToServerDaemon({ riskControls: next });
    },
    [pushStateToServerDaemon]
  );

  const handleResetCircuitBreaker = useCallback(async () => {
    try {
      const res = await fetch('/api/autopaper/reset-breaker', { method: 'POST' });
      if (res.ok) {
        const snap = await res.json();
        applyServerSnapshot(snap);
        showToast('success', 'Daily Drawdown Circuit Breaker reset — auto-entries resumed.');
      }
    } catch {
      showToast('error', 'Failed to reset circuit breaker.');
    }
  }, [applyServerSnapshot, showToast]);

  const handleSaveBacktestResult = useCallback(
    (result: BacktestRunResult) => {
      if (result.poolsTested === 0 || result.summary.totalTrades === 0) {
        setPersisted((prev) => ({
          ...prev,
          lastBacktest: result,
        }));
        return;
      }

      const pid: StrategyProfileId = result.profileId ?? 'emerging';
      const wf = result.optimization?.walkForward;
      const oosPf = wf ? wf.oosAfterProfitFactor : result.summary.profitFactor;
      const passedWf = wf ? wf.passedWalkForward : result.summary.profitFactor >= 1.25;

      const updatedProfile: AutoPaperStrategyConfig = {
        ...persisted.strategyProfiles[pid],
        lastOosProfitFactor: Number(oosPf.toFixed(2)),
        lastPassedWalkForward: passedWf,
      };
      const nextProfiles: StrategyProfilesMap = {
        ...persisted.strategyProfiles,
        [pid]: updatedProfile,
      };
      setPersisted((prev) => ({
        ...prev,
        lastBacktest: result,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
      }));
      void pushStateToServerDaemon({ profiles: nextProfiles });
    },
    [persisted.strategyProfiles, pushStateToServerDaemon]
  );

  const handleMarkBacktestTrade = useCallback(
    (bt: BacktestTradeResult, outcome: 'winner' | 'loser') => {
      const filtered = persisted.trainingExamples.filter((e) => e.id !== bt.id);
      const example: LabeledTrainingExample = {
        id: bt.id,
        profileId: bt.profileId,
        address: bt.address,
        chain: bt.chain,
        symbol: bt.symbol,
        outcome,
        source: 'user-backtest',
        pnlPct: bt.pnlPct,
        peakMult: bt.peakMult,
        markedAt: Date.now(),
        features: bt.entryFeatures,
      };
      const nextExamples = [example, ...filtered].slice(0, 180);
      setPersisted((prev) => ({
        ...prev,
        trainingExamples: nextExamples,
      }));
      void pushStateToServerDaemon({ trainingExamples: nextExamples });
      showToast(
        'success',
        `Labeled backtest trade $${bt.symbol} as ${outcome === 'winner' ? 'Winner' : 'Loser'} for learning.`
      );
    },
    [persisted.trainingExamples, pushStateToServerDaemon, showToast]
  );

  const handleIngestBacktestOutcomes = useCallback(
    (result: BacktestRunResult) => {
      if (result.trades.length === 0) {
        showToast('error', 'No backtest trades to ingest.');
        return;
      }
      const existingMap = new Map(persisted.trainingExamples.map((e) => [e.id, e]));
      for (const bt of result.trades.slice(0, 40)) {
        if (existingMap.get(bt.id)?.source === 'user-backtest') continue;
        existingMap.set(bt.id, {
          id: bt.id,
          profileId: bt.profileId ?? result.profileId,
          address: bt.address,
          chain: bt.chain,
          symbol: bt.symbol,
          outcome: bt.autoOutcome,
          source: 'auto-backtest',
          pnlPct: bt.pnlPct,
          peakMult: bt.peakMult,
          markedAt: Date.now(),
          features: bt.entryFeatures,
        });
      }
      const nextExamples = Array.from(existingMap.values()).slice(0, 180);
      setPersisted((prev) => ({
        ...prev,
        trainingExamples: nextExamples,
      }));
      void pushStateToServerDaemon({ trainingExamples: nextExamples });
      showToast(
        'success',
        `Fed ${Math.min(40, result.trades.length)} backtest outcomes into the Strategy Learning Pool.`
      );
    },
    [persisted.trainingExamples, pushStateToServerDaemon, showToast]
  );

  const handleApplyBacktestOptimization = useCallback(
    (result: BacktestRunResult, profileId: StrategyProfileId) => {
      const opt = result.optimization;
      if (!opt || !opt.improved) return;

      const targetCfg = persisted.strategyProfiles[profileId];
      const nextVersion = targetCfg.version + 1;
      const nextConfig: AutoPaperStrategyConfig = {
        ...targetCfg,
        version: nextVersion,
        takeProfitPct: opt.suggestedParams.takeProfitPct,
        stopLossPct: opt.suggestedParams.stopLossPct,
        trailingActivationPct: opt.suggestedParams.trailingActivationPct,
        trailingDropPct: opt.suggestedParams.trailingDropPct,
        partialTpTriggerPct: opt.suggestedParams.partialTpTriggerPct ?? targetCfg.partialTpTriggerPct,
        moonbagTrailDropPct: opt.suggestedParams.moonbagTrailDropPct ?? targetCfg.moonbagTrailDropPct,
        minVolumeSurge: opt.suggestedParams.minVolumeSurge,
      };
      const wfNote = opt.walkForward
        ? ` Walk-Forward OOS (30% unseen): ${opt.walkForward.overfitRisk} (${opt.walkForward.oosBeforeReturnPct.toFixed(1)}% → ${opt.walkForward.oosAfterReturnPct.toFixed(1)}%).`
        : '';
      const record: StrategyImprovementRecord = {
        id: `imp-bt-${Date.now()}-${profileId}-v${nextVersion}`,
        profileId,
        fromVersion: targetCfg.version,
        toVersion: nextVersion,
        timestamp: Date.now(),
        source: 'backtest-optimize',
        sampleWinners: result.summary.winners,
        sampleUserWinners: 0,
        sampleLosers: result.summary.losers,
        changes: opt.paramDiffs,
        insights: [
          `Real-candle optimizer (${opt.testedVariants} runs on ${result.poolsTested} pools) boosted return ${opt.beforeReturnPct.toFixed(1)}% → ${opt.afterReturnPct.toFixed(1)}% and Profit Factor ${opt.beforeProfitFactor.toFixed(2)} → ${opt.afterProfitFactor.toFixed(2)}.${wfNote}`,
        ],
        snapshotConfig: { ...nextConfig, weights: { ...nextConfig.weights } },
      };

      const nextProfiles: StrategyProfilesMap = {
        ...persisted.strategyProfiles,
        [profileId]: nextConfig,
      };
      const nextHistory = [record, ...persisted.strategyHistory].slice(0, 40);

      setPersisted((prev) => ({
        ...prev,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
        strategyHistory: nextHistory,
      }));
      void pushStateToServerDaemon({ profiles: nextProfiles, strategyHistory: nextHistory });
      showToast(
        'success',
        `Applied optimized backtest rules to ${STRATEGY_PROFILE_META[profileId].shortLabel} (v${nextVersion}).`
      );
    },
    [
      persisted.strategyHistory,
      persisted.strategyProfiles,
      pushStateToServerDaemon,
      showToast,
    ]
  );

  const handleRunSelfImprove = useCallback(
    (profileId: StrategyProfileId) => {
      const targetCfg = persisted.strategyProfiles[profileId];
      const samples = collectWeightedTrainingData(
        persisted.paperTrades,
        persisted.trainingExamples,
        persisted.scanHistory,
        profileId
      );
      const res = runStrategySelfImprovement(targetCfg, samples, 'manual-improve');
      if (!res.improved || !res.record) {
        showToast(
          'error',
          res.reason ||
            'Strategy already calibrated to current data. Mark more winners/losers or run a backtest.'
        );
        return;
      }
      const nextRecord = res.record;
      const nextProfiles: StrategyProfilesMap = {
        ...persisted.strategyProfiles,
        [profileId]: res.nextConfig,
      };
      const nextHistory = [nextRecord, ...persisted.strategyHistory].slice(0, 40);

      setPersisted((prev) => ({
        ...prev,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
        strategyHistory: nextHistory,
      }));
      void pushStateToServerDaemon({ profiles: nextProfiles, strategyHistory: nextHistory });
      showToast(
        'success',
        `Upgraded ${STRATEGY_PROFILE_META[profileId].shortLabel} to v${res.nextConfig.version} (${nextRecord.changes.length} improvements applied).`
      );
    },
    [
      persisted.paperTrades,
      persisted.scanHistory,
      persisted.strategyHistory,
      persisted.strategyProfiles,
      persisted.trainingExamples,
      pushStateToServerDaemon,
      showToast,
    ]
  );

  const handleRevertStrategyVersion = useCallback(
    (record: StrategyImprovementRecord) => {
      const pid: StrategyProfileId = record.profileId ?? 'emerging';
      const restored: AutoPaperStrategyConfig = {
        ...record.snapshotConfig,
        profileId: pid,
        label: STRATEGY_PROFILE_META[pid].label,
        enabled: persisted.strategyProfiles[pid].enabled,
        weights: { ...record.snapshotConfig.weights },
      };
      const nextProfiles: StrategyProfilesMap = {
        ...persisted.strategyProfiles,
        [pid]: restored,
      };
      setPersisted((prev) => ({
        ...prev,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
      }));
      void pushStateToServerDaemon({ profiles: nextProfiles, forceProfileOverwrite: true });
      showToast(
        'success',
        `Restored ${STRATEGY_PROFILE_META[pid].shortLabel} Strategy v${record.toVersion}.`
      );
    },
    [persisted.strategyProfiles, pushStateToServerDaemon, showToast]
  );

  const handleResetStrategyBaseline = useCallback(
    (profileId: StrategyProfileId) => {
      const def = DEFAULT_PROFILE_CONFIGS[profileId];
      const resetCfg: AutoPaperStrategyConfig = {
        ...def,
        enabled: persisted.strategyProfiles[profileId].enabled,
        bankrollUsd: persisted.strategyProfiles[profileId].bankrollUsd,
        weights: { ...def.weights },
      };
      const nextProfiles: StrategyProfilesMap = {
        ...persisted.strategyProfiles,
        [profileId]: resetCfg,
      };
      setPersisted((prev) => ({
        ...prev,
        strategyProfiles: nextProfiles,
        autoPaperConfig: nextProfiles.emerging,
      }));
      void pushStateToServerDaemon({ profiles: nextProfiles, forceProfileOverwrite: true });
      showToast(
        'success',
        `Reset ${STRATEGY_PROFILE_META[profileId].shortLabel} strategy to v1 baseline.`
      );
    },
    [persisted.strategyProfiles, pushStateToServerDaemon, showToast]
  );

  const handleRemoveTrainingExample = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      trainingExamples: prev.trainingExamples.filter((e) => e.id !== id),
    }));
  }, []);

  const handleConfluenceHit = useCallback((sig: ConfluenceSignal) => {
    if (!alertSettingsRef.current.alertOnSmartConfluence) return;
    void dispatchTerminalAlert(alertSettingsRef.current, {
      title: `SMART-MONEY CONFLUENCE: $${sig.symbol} (${sig.wallets.length} Wallets Aped)`,
      message: `${sig.wallets.map((w) => w.alias).join(', ')} bought $${sig.symbol} (SOL). MCap $${Math.round(sig.marketCapUsd).toLocaleString()} | Liq $${Math.round(sig.liquidityUsd).toLocaleString()}.`,
      severity: 'info',
    });
  }, []);

  const handleUnpinMonitor = useCallback((address: string, chain: string) => {
    setPersisted((prev) => ({
      ...prev,
      pinnedMonitor: prev.pinnedMonitor.filter(
        (p) =>
          !(
            p.chain === chain && p.address.toLowerCase() === address.toLowerCase()
          )
      ),
    }));
  }, []);

  const handleMarkWinner = useCallback(
    (record: AuditedTokenRecord) => {
      const nextMarked = !record.markedWinner;
      const updated: AuditedTokenRecord = { ...record, markedWinner: nextMarked };
      setActiveRecord(updated);
      upsertHistoryRecord(updated);

      const exId = `term-${record.token.chain}-${record.token.address.toLowerCase()}`;
      setPersisted((prev) => {
        const filtered = prev.trainingExamples.filter((e) => e.id !== exId);
        if (!nextMarked) {
          return { ...prev, trainingExamples: filtered };
        }
        const newEx: LabeledTrainingExample = {
          id: exId,
          address: record.token.address,
          chain: record.token.chain,
          symbol: record.token.symbol,
          outcome: 'winner',
          source: 'user-terminal',
          markedAt: Date.now(),
          features: extractEntryFeaturesFromToken(record.token, record.heuristics),
        };
        return {
          ...prev,
          trainingExamples: [newEx, ...filtered].slice(0, 160),
        };
      });

      if (nextMarked) {
        performHarvest(updated, 'Winner Harvest');
        showToast(
          'success',
          `Marked $${record.token.symbol} as Winner — added to Strategy Self-Improvement Pool.`
        );
      }
    },
    [performHarvest, showToast, upsertHistoryRecord]
  );

  const handleCloseActiveToken = useCallback(() => {
    explainRequestIdRef.current += 1;
    setIsExplaining(false);
    setIsLookingUp(false);
    setLookupError(null);
    setExplainError(null);
    setCompareMode(false);
    setActiveRecord(null);
  }, []);

  const handleSelectHistoryItem = useCallback((record: AuditedTokenRecord) => {
    explainRequestIdRef.current += 1;
    setIsExplaining(false);
    setLookupError(null);
    setExplainError(null);
    setCompareMode(false);
    setMainView('terminal');
    setMobileScannerExpanded(false);
    setActiveRecord(record);
  }, []);

  const handleDeleteHistoryItem = useCallback((address: string, chain: string) => {
    const targetKey = `${chain}:${address.toLowerCase()}`;
    setCompareKeys((prev) => prev.filter((k) => k !== targetKey));
    setPersisted((prev) => ({
      ...prev,
      scanHistory: prev.scanHistory.filter(
        (item) =>
          `${item.token.chain}:${item.token.address.toLowerCase()}` !== targetKey
      ),
    }));
  }, []);

  const handleToggleCompareMode = useCallback(() => {
    setCompareMode((prev) => {
      if (prev) {
        setCompareKeys([]);
        return false;
      }
      // Pre-select the 2 most recent scanned coins automatically for 1-click comparison
      const initialTwo = persisted.scanHistory
        .slice(0, 2)
        .map((h) => `${h.token.chain}:${h.token.address.toLowerCase()}`);
      setCompareKeys(initialTwo);
      return true;
    });
  }, [persisted.scanHistory]);

  const handleToggleCompareKey = useCallback((key: string) => {
    setCompareKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 2) return [prev[1], key];
      return [...prev, key];
    });
  }, []);

  const comparePair = useMemo<[AuditedTokenRecord, AuditedTokenRecord] | null>(() => {
    if (!compareMode || compareKeys.length !== 2) return null;
    const found = compareKeys
      .map((k) =>
        persisted.scanHistory.find(
          (h) => `${h.token.chain}:${h.token.address.toLowerCase()}` === k
        )
      )
      .filter((x): x is AuditedTokenRecord => Boolean(x));
    return found.length === 2 ? [found[0], found[1]] : null;
  }, [compareKeys, compareMode, persisted.scanHistory]);

  const handleToggleWatchlist = useCallback(
    (token: TokenMarketData, heuristics?: QuantitativeHeuristics) => {
      setPersisted((prev) => {
        const key = `${token.chain}:${token.address.toLowerCase()}`;
        const exists = prev.watchlist.some(
          (w) => `${w.chain}:${w.address.toLowerCase()}` === key
        );
        if (exists) {
          return {
            ...prev,
            watchlist: prev.watchlist.filter(
              (w) => `${w.chain}:${w.address.toLowerCase()}` !== key
            ),
          };
        }
        return {
          ...prev,
          watchlist: [
            {
              address: token.address,
              chain: token.chain,
              symbol: token.symbol,
              name: token.name,
              addedAt: Date.now(),
              lastPriceUsd: token.priceUsd,
              lastMarketCapUsd: token.marketCapUsd || token.fdvUsd,
              lastDemandScore: heuristics?.genuineDemandScore,
              isHighRisk: heuristics?.isHighRisk,
            },
            ...prev.watchlist,
          ].slice(0, 100),
        };
      });
    },
    []
  );

  const handleRemoveWatchlist = useCallback((address: string, chain: string) => {
    setPersisted((prev) => ({
      ...prev,
      watchlist: prev.watchlist.filter(
        (w) =>
          !(
            w.chain === chain && w.address.toLowerCase() === address.toLowerCase()
          )
      ),
    }));
  }, []);

  const handleExportJson = useCallback(() => {
    const payload: PersistedState = {
      ...persisted,
      exportedAt: Date.now(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `alphascope-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('success', 'Exported settings, wallets, KOLs, benchmarks, and history to JSON.');
  }, [persisted, showToast]);

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const imported = parseImportedState(text);
        setPersisted(imported);
        setChainFilter(imported.settings.defaultChain);
        showToast(
          'success',
          `Imported ${imported.smartWallets.length} smart wallets, ${imported.benchmarks.length} benchmarks, and ${imported.scanHistory.length} audits.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Failed to import JSON backup.'
        );
      }
    },
    [showToast]
  );

  const handleUpdateSettings = useCallback((next: UserSettings) => {
    setPersisted((prev) => ({ ...prev, settings: next }));
    setChainFilter(next.defaultChain);
  }, []);

  const handleUpdateOnChainSettings = useCallback((next: OnChainSettings) => {
    onChainDirtyRef.current = true;
    setPersisted((prev) => ({ ...prev, onChainSettings: next }));
  }, []);

  const handleUpdateAlertSettings = useCallback((next: AlertSettings) => {
    setPersisted((prev) => ({ ...prev, alertSettings: next }));
  }, []);

  const handleChangeScannerPreset = useCallback((preset: ScannerPresetId) => {
    setPersisted((prev) => ({
      ...prev,
      settings: { ...prev.settings, scannerPreset: preset },
    }));
  }, []);

  const handleChangeMinBuys5mFilter = useCallback((val: number) => {
    setPersisted((prev) => ({
      ...prev,
      settings: { ...prev.settings, minBuys5mFilter: val },
    }));
  }, []);

  const handleChangeMaxPairAgeHoursFilter = useCallback((val: number) => {
    setPersisted((prev) => ({
      ...prev,
      settings: { ...prev.settings, maxPairAgeHoursFilter: val },
    }));
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    if (onChainDirtyRef.current && activeRecord) {
      onChainDirtyRef.current = false;
      const shouldRefreshSol =
        activeRecord.token.chain === 'solana' && heliusKeyStatus.valid;
      const shouldRefreshEvm =
        activeRecord.token.chain !== 'solana' &&
        Boolean(
          persisted.onChainSettings.moralisApiKey.trim() ||
            persisted.onChainSettings.evmExplorerApiKey.trim()
        );
      if (shouldRefreshSol || shouldRefreshEvm) {
        void handleAnalyzeAddress(
          activeRecord.token.address,
          activeRecord.token.chain,
          false
        );
      }
    } else {
      onChainDirtyRef.current = false;
    }
  }, [
    activeRecord,
    handleAnalyzeAddress,
    heliusKeyStatus.valid,
    persisted.onChainSettings.evmExplorerApiKey,
    persisted.onChainSettings.moralisApiKey,
  ]);

  const handleApplyAndRefreshFromSettings = useCallback(() => {
    onChainDirtyRef.current = false;
    setSettingsOpen(false);
    if (activeRecord) {
      void handleAnalyzeAddress(
        activeRecord.token.address,
        activeRecord.token.chain,
        false
      );
    }
  }, [activeRecord, handleAnalyzeAddress]);

  const handleSaveSmartWallets = useCallback((next: SmartWalletEntry[]) => {
    setPersisted((prev) => ({ ...prev, smartWallets: next }));
  }, []);

  const handleSaveKols = useCallback((next: KolEntry[]) => {
    setPersisted((prev) => ({ ...prev, kols: next }));
  }, []);

  const handleSaveBenchmarks = useCallback((next: HistoricalBenchmark[]) => {
    setPersisted((prev) => ({ ...prev, benchmarks: next }));
  }, []);

  const handleResetBenchmarks = useCallback(() => {
    const defaults = DEFAULT_BENCHMARKS.map((b) => ({ ...b }));
    setPersisted((prev) => ({ ...prev, benchmarks: defaults }));
    showToast('success', 'Restored default historical moonshot archetypes.');
  }, [showToast]);

  const handleClearHistory = useCallback(() => {
    setPersisted((prev) => ({ ...prev, scanHistory: [] }));
    setCompareMode(false);
    setCompareKeys([]);
    showToast('success', 'Scan history cleared.');
  }, [showToast]);

  const handleUpdateRiskSizing = useCallback((accountUsd: number, riskPct: number) => {
    setPersisted((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        riskAccountUsd: accountUsd,
        riskPctPerTrade: riskPct,
      },
    }));
  }, []);

  const handleInspectWallet = useCallback(
    (address: string, chain: SupportedChain) => {
      if (!address.trim()) return;
      setXrayTarget({ address: address.trim(), chain });
    },
    []
  );

  const handleQuickAddSmartWallet = useCallback(
    (address: string, chain: SupportedChain, alias?: string) => {
      const lower = address.toLowerCase();
      setPersisted((prev) => {
        if (prev.smartWallets.some((w) => w.address.toLowerCase() === lower)) {
          return prev;
        }
        const entry: SmartWalletEntry = {
          id: `sw-xray-${Date.now()}`,
          address,
          alias: alias || `Tracked ${address.slice(0, 6)}`,
          chain,
          winRatePct: 70,
          winnersRecognized: ['Added via Wallet X-Ray'],
          winnersCount: 1,
          holdStyle: 'Multi-Week Moonshot Holder',
          discoveredAt: Date.now(),
        };
        return {
          ...prev,
          smartWallets: [entry, ...prev.smartWallets].slice(0, 120),
        };
      });
      showToast('success', `Added ${address.slice(0, 6)}... to Smart Wallets & Pedigree.`);
    },
    [showToast]
  );

  const handleQuickTagKol = useCallback(
    (address: string, name?: string) => {
      const lower = address.toLowerCase();
      setPersisted((prev) => {
        if (
          prev.kols.some((k) =>
            k.wallets.some((w) => w.toLowerCase() === lower)
          )
        ) {
          return prev;
        }
        const entry: KolEntry = {
          id: `kol-xray-${Date.now()}`,
          name: name || `Tagged Caller ${address.slice(0, 5)}`,
          handle: '@tracked',
          wallets: [address],
          dumpRisk: 'Medium',
          notes: 'Tagged via Wallet X-Ray',
        };
        return {
          ...prev,
          kols: [entry, ...prev.kols].slice(0, 80),
        };
      });
      showToast('success', `Tagged ${address.slice(0, 6)}... in Known KOLs & Callers.`);
    },
    [showToast]
  );

  const handleSaveAlertRules = useCallback((nextRules: CustomAlertRule[]) => {
    setPersisted((prev) => ({ ...prev, alertRules: nextRules }));
  }, []);

  const handleMarkAllAlertsRead = useCallback(() => {
    setPersisted((prev) => ({
      ...prev,
      alertInbox: prev.alertInbox.map((i) => ({ ...i, read: true })),
    }));
  }, []);

  const handleClearAlertInbox = useCallback(() => {
    setPersisted((prev) => ({ ...prev, alertInbox: [] }));
  }, []);

  // Automatically evaluate enabled Custom Alert Rules against live Emerging Scanner batches
  useEffect(() => {
    if (scannedPairs.length === 0) return;
    const enabledRules = persisted.alertRules.filter((r) => r.enabled);
    if (enabledRules.length === 0) return;

    const newHits: AlertInboxItem[] = [];
    for (const pair of scannedPairs) {
      const mcap =
        pair.token.marketCapUsd > 0 ? pair.token.marketCapUsd : pair.token.fdvUsd;
      const entropy = pair.heuristics.demandBreakdown.buySizeEntropyScore;
      const demand = pair.heuristics.genuineDemandScore;
      const buys5m = pair.token.txns.m5.buys;

      for (const rule of enabledRules) {
        if (rule.chain !== 'all' && rule.chain !== pair.token.chain) continue;
        if (mcap <= 0 || mcap > rule.maxMarketCapUsd) continue;
        if (pair.token.liquidityUsd < rule.minLiquidityUsd) continue;
        if (demand < rule.minDemandScore) continue;
        if (entropy < rule.minEntropy) continue;
        if (buys5m < rule.minBuys5m) continue;
        if (rule.requireSafetyPass && pair.heuristics.isHighRisk) continue;

        const dedupKey = `${rule.id}:${pair.token.chain}:${pair.token.address.toLowerCase()}`;
        if (firedAlertKeysRef.current.has(dedupKey)) continue;
        firedAlertKeysRef.current.add(dedupKey);

        newHits.push({
          id: `inbox-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ruleId: rule.id,
          ruleName: rule.name,
          tokenAddress: pair.token.address,
          chain: pair.token.chain,
          symbol: pair.token.symbol,
          name: pair.token.name,
          marketCapUsd: mcap,
          liquidityUsd: pair.token.liquidityUsd,
          demandScore: demand,
          entropy,
          reason: `Matched ${rule.name}: ${buys5m} 5m buys, ${pair.heuristics.lifecycleStage}`,
          triggeredAt: Date.now(),
          read: false,
        });
        if (newHits.length >= 4) break;
      }
      if (newHits.length >= 4) break;
    }

    if (newHits.length > 0) {
      setPersisted((prev) => ({
        ...prev,
        alertInbox: [...newHits, ...prev.alertInbox].slice(0, 80),
      }));
      const first = newHits[0];
      void dispatchTerminalAlert(alertSettingsRef.current, {
        title: `RULE TRIGGERED: $${first.symbol} (${first.chain.toUpperCase()})`,
        message: `${first.reason} — MCap $${Math.round(first.marketCapUsd).toLocaleString()} | Liq $${Math.round(first.liquidityUsd).toLocaleString()}`,
        severity: 'info',
      });
    }
  }, [persisted.alertRules, scannedPairs]);

  const unreadAlertCount = useMemo(
    () => persisted.alertInbox.filter((i) => !i.read).length,
    [persisted.alertInbox]
  );

  const isActiveWatchlisted = useMemo(() => {
    if (!activeRecord) return false;
    return persisted.watchlist.some(
      (w) =>
        w.chain === activeRecord.token.chain &&
        w.address.toLowerCase() === activeRecord.token.address.toLowerCase()
    );
  }, [activeRecord, persisted.watchlist]);

  const isActivePinned = useMemo(() => {
    if (!activeRecord) return false;
    return persisted.pinnedMonitor.some(
      (p) =>
        p.chain === activeRecord.token.chain &&
        p.address.toLowerCase() === activeRecord.token.address.toLowerCase()
    );
  }, [activeRecord, persisted.pinnedMonitor]);

  const activePaperTrade = useMemo(() => {
    if (!activeRecord) return null;
    return (
      persisted.paperTrades.find(
        (t) =>
          t.status === 'open' &&
          t.chain === activeRecord.token.chain &&
          t.address.toLowerCase() === activeRecord.token.address.toLowerCase()
      ) ?? null
    );
  }, [activeRecord, persisted.paperTrades]);

  const openPaperTradeCount = useMemo(
    () => persisted.paperTrades.filter((t) => t.status === 'open').length,
    [persisted.paperTrades]
  );

  // Re-compute live matches & analogs whenever user edits wallets, KOLs, or benchmarks
  const enrichedActiveRecord = useMemo<AuditedTokenRecord | null>(() => {
    if (!activeRecord) return null;
    const { smartWalletMatches, kolMatches } = matchSmartWalletsAndKols(
      activeRecord.forensics,
      persisted.smartWallets,
      persisted.kols
    );
    const historicalAnalogs = computeHistoricalAnalogs(
      activeRecord.token,
      activeRecord.heuristics,
      persisted.benchmarks,
      activeRecord.forensics,
      smartWalletMatches.length
    );
    return {
      ...activeRecord,
      smartWalletMatches,
      kolMatches,
      historicalAnalogs,
    };
  }, [
    activeRecord,
    persisted.benchmarks,
    persisted.kols,
    persisted.smartWallets,
  ]);

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#090E17] text-slate-100 overflow-x-hidden max-w-full lg:overflow-hidden">
      <TopBar
        mainView={mainView}
        onSelectMainView={(view) => {
          setDrawerTab(null);
          setCompareMode(false);
          setMainView(view);
          if (view === 'terminal') {
            handleCloseActiveToken();
          }
          setMobileScannerExpanded(false);
        }}
        onOpenDrawer={(tab) => setDrawerTab(tab)}
        onOpenAlerts={() => setAlertsOpen(true)}
        onOpenSettings={() => {
          setExpandOnChainInSettings(false);
          setSettingsOpen(true);
        }}
        onExportJson={handleExportJson}
        onImportJsonFile={handleImportJsonFile}
        smartWalletCount={persisted.smartWallets.length}
        kolCount={persisted.kols.length}
        benchmarkCount={persisted.benchmarks.length}
        openPaperTradeCount={openPaperTradeCount}
        isAutoPaperEnabled={STRATEGY_PROFILE_IDS.some((id) => persisted.strategyProfiles[id]?.enabled)}
        unreadAlertCount={unreadAlertCount}
        activeDrawerTab={drawerTab}
        isStreamLive={isStreamLive}
        isStreamConnected={isStreamConnected}
        onToggleStream={() => setIsStreamLive((v) => !v)}
      />

      <ActiveMonitorStrip
        items={persisted.pinnedMonitor}
        isPaused={!isStreamLive}
        isPolling={isPollingMonitor}
        onTogglePause={() => setIsStreamLive((v) => !v)}
        onManualRefresh={() => void pollActiveMonitor()}
        onUnpin={handleUnpinMonitor}
        onSelectPinned={(item) =>
          void handleAnalyzeAddress(item.address, item.chain, false)
        }
      />

      <div className="flex-1 flex flex-col lg:flex-row min-h-0 min-w-0">
        <LeftSidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          chainFilter={chainFilter}
          onChangeChainFilter={setChainFilter}
          scannedPairs={scannedPairs}
          isScanning={isScanning}
          scanError={scanError}
          onScanEmerging={handleScanEmerging}
          onAnalyzeAddress={(addr, chain) => void handleAnalyzeAddress(addr, chain)}
          isLookingUpAddress={isLookingUp}
          lookupError={lookupError}
          selectedAddress={activeRecord?.token.address ?? null}
          onSelectScannedPair={handleSelectScannedPair}
          scanHistory={persisted.scanHistory}
          onSelectHistoryItem={handleSelectHistoryItem}
          onDeleteHistoryItem={handleDeleteHistoryItem}
          watchlist={persisted.watchlist}
          onToggleWatchlist={handleToggleWatchlist}
          onRemoveWatchlist={handleRemoveWatchlist}
          minLiquidityUsd={persisted.settings.minLiquidityUsd}
          maxMarketCapUsd={persisted.settings.maxMarketCapUsd}
          compareMode={compareMode}
          compareKeys={compareKeys}
          onToggleCompareMode={handleToggleCompareMode}
          onToggleCompareKey={handleToggleCompareKey}
          onOpenDrawer={(tab) => setDrawerTab(tab)}
          scannerPreset={persisted.settings.scannerPreset ?? 'all'}
          onChangeScannerPreset={handleChangeScannerPreset}
          minBuys5mFilter={persisted.settings.minBuys5mFilter ?? 0}
          onChangeMinBuys5mFilter={handleChangeMinBuys5mFilter}
          maxPairAgeHoursFilter={persisted.settings.maxPairAgeHoursFilter ?? 0}
          onChangeMaxPairAgeHoursFilter={handleChangeMaxPairAgeHoursFilter}
          mobileExpanded={mobileScannerExpanded}
          onToggleMobileExpanded={() => setMobileScannerExpanded((v) => !v)}
        />

        {mainView === 'radar' ? (
          <main className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden bg-[#090E17] p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-wrap sm:inline-flex w-full sm:w-auto rounded-lg bg-[#0F172A] border border-slate-800 p-1 gap-1">
              <button
                type="button"
                onClick={() => setRadarSubTab('confluence')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  radarSubTab === 'confluence'
                    ? 'bg-emerald-400 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                Smart-Money Confluence
              </button>
              <button
                type="button"
                onClick={() => setRadarSubTab('kols')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  radarSubTab === 'kols'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                Live KOL Feed (Holding vs. Dumping)
              </button>
            </div>

            {radarSubTab === 'confluence' ? (
              <SmartMoneyRadarView
                embedded
                smartWallets={persisted.smartWallets}
                hasHeliusKey={heliusKeyStatus.valid}
                buildRpcHeaders={buildRpcHeaders}
                onAuditToken={(addr, chain) =>
                  void handleAnalyzeAddress(addr, chain, true)
                }
                onInspectWallet={handleInspectWallet}
                onOpenOnChainSettings={() => {
                  setExpandOnChainInSettings(true);
                  setSettingsOpen(true);
                }}
                onOpenWalletsDrawer={() => setDrawerTab('wallets')}
                onMultiWalletHit={handleConfluenceHit}
              />
            ) : (
              <KolFeedView
                kols={persisted.kols}
                hasHeliusKey={heliusKeyStatus.valid}
                buildRpcHeaders={buildRpcHeaders}
                onAuditToken={(addr, chain) =>
                  void handleAnalyzeAddress(addr, chain, true)
                }
                onInspectWallet={handleInspectWallet}
                onOpenOnChainSettings={() => {
                  setExpandOnChainInSettings(true);
                  setSettingsOpen(true);
                }}
                onOpenKolsDrawer={() => setDrawerTab('kols')}
              />
            )}
          </main>
        ) : mainView === 'ledger' ? (
          <PaperTradeLedgerView
            trades={persisted.paperTrades}
            isStreamConnected={isStreamConnected}
            strategyProfiles={persisted.strategyProfiles}
            riskControls={persisted.riskControls}
            botActivityLog={persisted.botActivityLog}
            serverDaemonStatus={serverDaemonStatus}
            isRunningAutoScan={isRunningAutoScan}
            isRefreshingAutoPaper={isRefreshingAutoPaper}
            strategyHistory={persisted.strategyHistory}
            trainingExamples={persisted.trainingExamples}
            lastBacktest={persisted.lastBacktest}
            scannedPairs={scannedPairs}
            scanHistory={persisted.scanHistory}
            watchlist={persisted.watchlist}
            onCloseTrade={handleClosePaperTrade}
            onDeleteTrade={handleDeletePaperTrade}
            onMarkTradeOutcome={handleMarkPaperTradeOutcome}
            onAuditToken={(addr, chain) => void handleAnalyzeAddress(addr, chain, false)}
            onUpdateProfileConfig={handleUpdateProfileConfig}
            onUpdateRiskControls={handleUpdateRiskControls}
            onResetCircuitBreaker={() => void handleResetCircuitBreaker()}
            onRunAutoScanNow={(target) => void handleRunAutoScanNow(target)}
            onRefreshDesk={() => void handleRefreshAutoPaper()}
            onSaveBacktestResult={handleSaveBacktestResult}
            onMarkBacktestTrade={handleMarkBacktestTrade}
            onIngestBacktestOutcomes={handleIngestBacktestOutcomes}
            onApplyBacktestOptimization={handleApplyBacktestOptimization}
            onRunSelfImprove={handleRunSelfImprove}
            onRevertStrategyVersion={handleRevertStrategyVersion}
            onResetStrategyBaseline={handleResetStrategyBaseline}
            onRemoveTrainingExample={handleRemoveTrainingExample}
            onNotify={showToast}
          />
        ) : comparePair ? (
          <CompareCoinsView
            records={comparePair}
            onCloseCompare={() => {
              setCompareMode(false);
              setCompareKeys([]);
            }}
            onSelectSingle={handleSelectHistoryItem}
          />
        ) : !activeRecord && !isLookingUp ? (
          <PumpFunCurveView
            scannedPairs={scannedPairs}
            smartWallets={persisted.smartWallets}
            kols={persisted.kols}
            hasHeliusKey={heliusKeyStatus.valid}
            buildRpcHeaders={buildRpcHeaders}
            onAuditToken={(addr, chain) => void handleAnalyzeAddress(addr, chain, true)}
            onInspectWallet={handleInspectWallet}
            onOpenOnChainSettings={() => {
              setExpandOnChainInSettings(true);
              setSettingsOpen(true);
            }}
          />
        ) : (
          <TokenIntelligencePane
            activeRecord={enrichedActiveRecord}
            isLookingUp={isLookingUp}
            isExplaining={isExplaining}
            explainError={explainError}
            isWatchlisted={isActiveWatchlisted}
            isPinnedMonitor={isActivePinned}
            activePaperTrade={activePaperTrade}
            hasHeliusKey={heliusKeyStatus.valid}
            isStreamConnected={isStreamConnected}
            priceFlash={priceFlash}
            liveTicks={liveTicks}
            liveTrades={liveTrades}
            tapeSource={tapeSource}
            isRefreshingTape={isRefreshingTape}
            smartWallets={persisted.smartWallets}
            kols={persisted.kols}
            riskAccountUsd={persisted.settings.riskAccountUsd ?? 100}
            riskPctPerTrade={persisted.settings.riskPctPerTrade ?? 5}
            onUpdateRiskSizing={handleUpdateRiskSizing}
            onInspectWallet={handleInspectWallet}
            onAuditToken={(addr, chain) =>
              void handleAnalyzeAddress(addr, chain, true)
            }
            onRefreshTape={() => void refreshActiveTradeTape()}
            onTrackPaperTrade={handleTrackPaperTrade}
            onOpenLedger={() => setMainView('ledger')}
            onToggleWatchlist={handleToggleWatchlist}
            onTogglePinMonitor={handleTogglePinMonitor}
            onHarvestEarlyBuyers={(rec) => performHarvest(rec, 'Manual Harvest')}
            onMarkWinner={handleMarkWinner}
            onRefreshToken={() => {
              if (activeRecord) {
                void handleAnalyzeAddress(
                  activeRecord.token.address,
                  activeRecord.token.chain,
                  true
                );
              }
            }}
            onRefetchWithRpc={() => {
              if (activeRecord) {
                void handleAnalyzeAddress(
                  activeRecord.token.address,
                  activeRecord.token.chain,
                  false
                );
              }
            }}
            onRunExplainability={() => {
              if (enrichedActiveRecord) {
                void runGeminiExplain(
                  enrichedActiveRecord.token,
                  enrichedActiveRecord.heuristics,
                  enrichedActiveRecord.security ?? null,
                  enrichedActiveRecord.forensics ?? null,
                  enrichedActiveRecord.smartWalletMatches ?? [],
                  enrichedActiveRecord.kolMatches ?? [],
                  enrichedActiveRecord.historicalAnalogs ?? []
                );
              }
            }}
            onQuickScan={() => {
              setActiveTab('scanner');
              void handleScanEmerging(chainFilter);
            }}
            onOpenOnChainSettings={() => {
              setExpandOnChainInSettings(true);
              setSettingsOpen(true);
            }}
            onOpenBenchmarks={() => setDrawerTab('benchmarks')}
            onCloseToken={handleCloseActiveToken}
          />
        )}
      </div>

      <WalletXRayDrawer
        target={xrayTarget}
        onClose={() => setXrayTarget(null)}
        buildRpcHeaders={buildRpcHeaders}
        smartWallets={persisted.smartWallets}
        kols={persisted.kols}
        onAddSmartWallet={handleQuickAddSmartWallet}
        onTagAsKol={handleQuickTagKol}
        onAuditToken={(addr, chain) =>
          void handleAnalyzeAddress(addr, chain, true)
        }
        onInspectWallet={handleInspectWallet}
        onOpenOnChainSettings={() => {
          setXrayTarget(null);
          setExpandOnChainInSettings(true);
          setSettingsOpen(true);
        }}
      />

      <AlertRulesModal
        isOpen={alertsOpen}
        onClose={() => setAlertsOpen(false)}
        rules={persisted.alertRules}
        inbox={persisted.alertInbox}
        onSaveRules={handleSaveAlertRules}
        onMarkAllRead={handleMarkAllAlertsRead}
        onClearInbox={handleClearAlertInbox}
        onAuditToken={(addr, chain) =>
          void handleAnalyzeAddress(addr, chain, true)
        }
      />

      <IntelligenceDrawer
        activeTab={drawerTab}
        onChangeTab={(tab) => setDrawerTab(tab)}
        onClose={() => setDrawerTab(null)}
        smartWallets={persisted.smartWallets}
        onSaveSmartWallets={handleSaveSmartWallets}
        kols={persisted.kols}
        onSaveKols={handleSaveKols}
        benchmarks={persisted.benchmarks}
        onSaveBenchmarks={handleSaveBenchmarks}
        onResetBenchmarks={handleResetBenchmarks}
        onNotify={showToast}
      />

      <SettingsModal
        isOpen={settingsOpen}
        initialExpandOnChain={expandOnChainInSettings}
        settings={persisted.settings}
        onChainSettings={persisted.onChainSettings}
        alertSettings={persisted.alertSettings}
        onClose={handleCloseSettings}
        onUpdateSettings={handleUpdateSettings}
        onUpdateOnChainSettings={handleUpdateOnChainSettings}
        onUpdateAlertSettings={handleUpdateAlertSettings}
        onApplyAndRefresh={handleApplyAndRefreshFromSettings}
        activeTokenSymbol={activeRecord?.token.symbol}
        activeTokenChain={activeRecord?.token.chain}
        onClearHistory={handleClearHistory}
        historyCount={persisted.scanHistory.length}
      />

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 left-4 right-4 sm:left-auto z-50 px-4 py-2.5 rounded-md border text-xs font-medium shadow-lg sm:max-w-md ${
            toast.type === 'success'
              ? 'bg-[#0F172A] border-emerald-500/50 text-emerald-300'
              : 'bg-[#0F172A] border-rose-500/50 text-rose-300'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
