import type {
  AutoPaperRiskControls,
  AutoPaperStrategyConfig,
  BacktestOptimizationSummary,
  BacktestRunResult,
  BacktestTradeResult,
  EntryFeatureSnapshot,
  OhlcvCandle,
  PaperTradeExitReason,
  StrategyParamDiff,
  StrategyProfileId,
  SupportedChain,
  WalkForwardValidation,
} from '../src/types/alphascope.ts';
import { DEFAULT_RISK_CONTROLS } from '../src/lib/strategyEngine.ts';
import { fetchOhlcvCandles } from './advanced.ts';

const GECKO_BASE = 'https://api.geckoterminal.com/api/v2';
const DEXSCREENER_BASE = 'https://api.dexscreener.com';

export interface BacktestPoolInput {
  address: string;
  pairAddress: string;
  chain: SupportedChain;
  symbol: string;
  name: string;
  marketCapUsd: number;
  liquidityUsd: number;
  demandScore: number;
  entropy: number;
  buyShare1h: number;
  buys5m: number;
  pairAgeHours: number;
}

interface PoolCandleBundle {
  pool: BacktestPoolInput;
  candles: OhlcvCandle[];
}

const backtestCandleCache = new Map<string, { ts: number; candles: OhlcvCandle[] }>();
const CANDLE_TTL_MS = 120_000;

async function fetchDeepOhlcvCandles(
  chain: SupportedChain,
  pairAddress: string,
  timeframe: '5m' | '15m' | '1h'
): Promise<OhlcvCandle[]> {
  const key = `bt:${chain}:${pairAddress.toLowerCase()}:${timeframe}`;
  const cached = backtestCandleCache.get(key);
  if (cached && Date.now() - cached.ts < CANDLE_TTL_MS) {
    return cached.candles;
  }

  const network = chain === 'ethereum' ? 'eth' : chain;
  const tfPath = timeframe === '1h' ? 'hour' : 'minute';
  const aggregate = timeframe === '5m' ? 5 : timeframe === '15m' ? 15 : 1;

  try {
    const url = `${GECKO_BASE}/networks/${network}/pools/${encodeURIComponent(
      pairAddress
    )}/ohlcv/${tfPath}?aggregate=${aggregate}&limit=160&currency=usd`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlphaScope-Terminal/1.0',
      },
      signal: AbortSignal.timeout(9_000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        data?: { attributes?: { ohlcv_list?: number[][] } };
      };
      const raw = data?.data?.attributes?.ohlcv_list;
      if (Array.isArray(raw) && raw.length > 0) {
        const candles: OhlcvCandle[] = raw
          .map((row) => ({
            timestampMs: Number(row[0]) * 1000,
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volumeUsd: Number(row[5]),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.timestampMs) &&
              c.open > 0 &&
              c.high > 0 &&
              c.low > 0 &&
              c.close > 0
          )
          .sort((a, b) => a.timestampMs - b.timestampMs);

        const minRequired = timeframe === '1h' ? 12 : 16;
        if (candles.length >= minRequired) {
          backtestCandleCache.set(key, { ts: Date.now(), candles });
          return candles;
        }
      }
    }
  } catch {
    // Fallback below
  }

  const fallbackTf: '5m' | '15m' = timeframe === '5m' ? '5m' : '15m';
  const fallback = await fetchOhlcvCandles(chain, pairAddress, fallbackTf);
  if (fallback.candles.length >= 12) {
    backtestCandleCache.set(key, { ts: Date.now(), candles: fallback.candles });
    return fallback.candles;
  }
  return [];
}

async function discoverFallbackPools(allowedChain: string): Promise<BacktestPoolInput[]> {
  const networks: Array<{ gecko: string; chain: SupportedChain }> =
    allowedChain === 'solana'
      ? [{ gecko: 'solana', chain: 'solana' }]
      : allowedChain === 'base'
        ? [{ gecko: 'base', chain: 'base' }]
        : allowedChain === 'ethereum'
          ? [{ gecko: 'eth', chain: 'ethereum' }]
          : allowedChain === 'bsc'
            ? [{ gecko: 'bsc', chain: 'bsc' }]
            : [
                { gecko: 'solana', chain: 'solana' },
                { gecko: 'base', chain: 'base' },
              ];

  const results: BacktestPoolInput[] = [];
  const seen = new Set<string>();

  for (const net of networks) {
    const geckoUrls = [
      `${GECKO_BASE}/networks/${net.gecko}/trending_pools?page=1`,
      `${GECKO_BASE}/networks/${net.gecko}/pools?sort=h24_volume_usd_desc&page=1`,
    ];
    for (const gUrl of geckoUrls) {
      if (results.length >= 12) break;
      try {
        const res = await fetch(gUrl, {
          headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: Array<{
          attributes?: {
            address?: string;
            name?: string;
            fdv_usd?: string;
            market_cap_usd?: string;
            reserve_in_usd?: string;
            pool_created_at?: string;
            transactions?: {
              m5?: { buys?: number; sells?: number };
              h1?: { buys?: number; sells?: number };
            };
          };
          relationships?: {
            base_token?: { data?: { id?: string } };
          };
        }>;
      };
      for (const p of Array.isArray(json.data) ? json.data : []) {
        const pairAddress = p.attributes?.address?.trim();
        const baseId = p.relationships?.base_token?.data?.id ?? '';
        const tokenAddress = baseId.includes('_') ? baseId.split('_')[1] : pairAddress;
        if (!pairAddress || !tokenAddress) continue;
        const k = `${net.chain}:${pairAddress.toLowerCase()}`;
        if (seen.has(k)) continue;

        const liq = Number(p.attributes?.reserve_in_usd ?? 0);
        const mc = Number(p.attributes?.market_cap_usd ?? p.attributes?.fdv_usd ?? 0);
        if (liq < 10_000 || mc <= 0) continue;

        seen.add(k);
        const rawName = p.attributes?.name ?? 'TOKEN / SOL';
        const symbol = rawName.split('/')[0]?.trim().slice(0, 18) || 'TOKEN';
        const h1Buys = Number(p.attributes?.transactions?.h1?.buys ?? 10);
        const h1Sells = Number(p.attributes?.transactions?.h1?.sells ?? 8);
        const buyShare1h = Math.round((h1Buys / Math.max(1, h1Buys + h1Sells)) * 100);
        const createdMs = p.attributes?.pool_created_at
          ? Date.parse(p.attributes.pool_created_at)
          : Date.now() - 8 * 3_600_000;
        const ageHours = Math.max(0.5, (Date.now() - createdMs) / 3_600_000);

        results.push({
          address: tokenAddress,
          pairAddress,
          chain: net.chain,
          symbol,
          name: symbol,
          marketCapUsd: Math.round(mc),
          liquidityUsd: Math.round(liq),
          demandScore: Math.min(88, Math.max(54, Math.round(50 + buyShare1h * 0.45))),
          entropy: 0.66,
          buyShare1h,
          buys5m: Number(p.attributes?.transactions?.m5?.buys ?? 5),
          pairAgeHours: Number(ageHours.toFixed(1)),
        });
        if (results.length >= 12) break;
      }
      } catch {
        // Ignore single endpoint failure
      }
    }
  }

  if (results.length < 4) {
    try {
      const res = await fetch(`${DEXSCREENER_BASE}/latest/dex/search?q=pump`, {
        headers: { Accept: 'application/json', 'User-Agent': 'AlphaScope-Terminal/1.0' },
        signal: AbortSignal.timeout(7_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          pairs?: Array<{
            chainId?: string;
            pairAddress?: string;
            baseToken?: { address?: string; symbol?: string; name?: string };
            liquidity?: { usd?: number };
            marketCap?: number;
            fdv?: number;
            pairCreatedAt?: number;
            txns?: {
              m5?: { buys?: number };
              h1?: { buys?: number; sells?: number };
            };
          }>;
        };
        for (const p of json.pairs ?? []) {
          if (p.chainId !== 'solana' || !p.pairAddress || !p.baseToken?.address) continue;
          const liq = Number(p.liquidity?.usd ?? 0);
          const mc = Number(p.marketCap ?? p.fdv ?? 0);
          if (liq < 12_000 || mc < 20_000) continue;
          const k = `solana:${p.pairAddress.toLowerCase()}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const h1B = Number(p.txns?.h1?.buys ?? 12);
          const h1S = Number(p.txns?.h1?.sells ?? 10);
          results.push({
            address: p.baseToken.address,
            pairAddress: p.pairAddress,
            chain: 'solana',
            symbol: (p.baseToken.symbol ?? 'TOKEN').slice(0, 18),
            name: (p.baseToken.name ?? 'Token').slice(0, 48),
            marketCapUsd: Math.round(mc),
            liquidityUsd: Math.round(liq),
            demandScore: 68,
            entropy: 0.65,
            buyShare1h: Math.round((h1B / Math.max(1, h1B + h1S)) * 100),
            buys5m: Number(p.txns?.m5?.buys ?? 6),
            pairAgeHours: p.pairCreatedAt
              ? Math.max(0.5, Number(((Date.now() - p.pairCreatedAt) / 3_600_000).toFixed(1)))
              : 12,
          });
          if (results.length >= 10) break;
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return results;
}

interface SimParams {
  profileId?: StrategyProfileId;
  takeProfitPct: number;
  stopLossPct: number;
  trailingActivationPct: number;
  trailingDropPct: number;
  partialTpEnabled: boolean;
  partialTpTriggerPct: number;
  partialTpSellPct: number;
  moonbagTrailDropPct: number;
  moveSlToBreakevenAfterTp1: boolean;
  minVolumeSurge: number;
  maxHoldCandles: number;
  positionSizePct: number;
  bankrollUsd: number;
  winnerThresholdPct: number;
  feeRealismEnabled: boolean;
  roundTripSlippagePct: number;
  priorityTipUsd: number;
}

function simulateStrategyOnBundles(
  bundles: PoolCandleBundle[],
  params: SimParams
): {
  trades: BacktestTradeResult[];
  equityCurve: Array<{ timestampMs: number; equityUsd: number; tradeSymbol?: string }>;
  summary: BacktestRunResult['summary'];
} {
  const trades: BacktestTradeResult[] = [];
  const cooldownCandles = 4;

  for (const { pool, candles } of bundles) {
    if (candles.length < 14) continue;

    let ema8 = candles[0].close;
    const alpha = 2 / (8 + 1);
    const emaSeries: number[] = [];
    for (let i = 0; i < candles.length; i++) {
      ema8 = i === 0 ? candles[i].close : candles[i].close * alpha + ema8 * (1 - alpha);
      emaSeries.push(ema8);
    }

    let nextAllowedIdx = 8;

    for (let i = 8; i < candles.length - 3; i++) {
      if (i < nextAllowedIdx) continue;

      const c = candles[i];
      const prev = candles[i - 1];
      let avgVol = 0;
      for (let k = i - 8; k < i; k++) avgVol += candles[k].volumeUsd;
      avgVol = avgVol / 8;

      const volSurge = avgVol > 0 ? c.volumeUsd / avgVol : 1;
      const bodyGainPct = c.open > 0 ? ((c.close - c.open) / c.open) * 100 : 0;
      const prevDipPct = prev.open > 0 ? ((prev.close - prev.open) / prev.open) * 100 : 0;

      const isBreakout =
        volSurge >= params.minVolumeSurge &&
        bodyGainPct >= 1.8 &&
        bodyGainPct <= 42 &&
        c.close >= emaSeries[i];

      const isDipReclaim =
        prevDipPct <= -3.0 &&
        bodyGainPct >= 2.2 &&
        volSurge >= Math.max(1.2, params.minVolumeSurge * 0.85);

      if (!isBreakout && !isDipReclaim) continue;

      const entryPrice = c.close;
      if (entryPrice <= 0) continue;

      let peakPrice = entryPrice;
      let exitPrice = candles[Math.min(candles.length - 1, i + params.maxHoldCandles)].close;
      let exitIdx = Math.min(candles.length - 1, i + params.maxHoldCandles);
      let exitReason: PaperTradeExitReason = 'Time Stop';

      const tp2Price = entryPrice * (1 + params.takeProfitPct / 100);
      const slPrice = entryPrice * (1 - params.stopLossPct / 100);
      const trailActPrice = entryPrice * (1 + params.trailingActivationPct / 100);
      const tp1Price = entryPrice * (1 + params.partialTpTriggerPct / 100);
      const canPartial =
        params.partialTpEnabled && params.partialTpTriggerPct < params.takeProfitPct;

      let tp1Hit = false;

      for (let j = i + 1; j <= Math.min(candles.length - 1, i + params.maxHoldCandles); j++) {
        const bar = candles[j];

        // Conservative stop check before peak update
        if (!tp1Hit && bar.low <= slPrice) {
          exitPrice = slPrice;
          exitIdx = j;
          exitReason = 'Stop Loss';
          break;
        }

        if (bar.high > peakPrice) {
          peakPrice = bar.high;
        }

        // Partial TP1 Scale-Out (Free-Roll)
        if (canPartial && !tp1Hit && bar.high >= tp1Price) {
          tp1Hit = true;
        }

        // Full Take-Profit (TP2)
        if (bar.high >= tp2Price) {
          exitPrice = tp2Price;
          exitIdx = j;
          exitReason = 'Take Profit';
          break;
        }

        // Post-TP1 Moonbag Management
        if (tp1Hit) {
          const moonStop = peakPrice * (1 - params.moonbagTrailDropPct / 100);
          if (bar.low <= moonStop) {
            exitPrice = params.moveSlToBreakevenAfterTp1
              ? Math.max(entryPrice, moonStop)
              : Math.max(slPrice, moonStop);
            exitIdx = j;
            exitReason =
              params.moveSlToBreakevenAfterTp1 && exitPrice <= entryPrice * 1.005
                ? 'Partial TP + Breakeven'
                : 'Partial TP + Moonbag Trail';
            break;
          }
          if (params.moveSlToBreakevenAfterTp1 && bar.low <= entryPrice) {
            exitPrice = entryPrice;
            exitIdx = j;
            exitReason = 'Partial TP + Breakeven';
            break;
          }
        } else if (peakPrice >= trailActPrice) {
          const trailStopPrice = peakPrice * (1 - params.trailingDropPct / 100);
          if (bar.low <= trailStopPrice) {
            exitPrice = Math.max(slPrice, trailStopPrice);
            exitIdx = j;
            exitReason = 'Trailing Stop';
            break;
          }
        }
      }

      // Compute blended return accounting for Partial TP1 + Remaining Moonbag
      const finalLegReturn = (exitPrice - entryPrice) / entryPrice;
      let blendedGrossReturn = finalLegReturn;
      if (tp1Hit) {
        const soldFrac = Math.max(0.15, Math.min(0.85, params.partialTpSellPct / 100));
        const tp1LegReturn = (tp1Price - entryPrice) / entryPrice;
        blendedGrossReturn = soldFrac * tp1LegReturn + (1 - soldFrac) * finalLegReturn;
      }

      const estPosSize = Math.max(1, params.bankrollUsd * (params.positionSizePct / 100));
      const feeFrictionFraction = params.feeRealismEnabled
        ? Math.max(0, params.roundTripSlippagePct) / 100 +
          Math.max(0, params.priorityTipUsd) / estPosSize
        : 0;

      const netReturn = blendedGrossReturn - feeFrictionFraction;
      const pnlPct = Number((netReturn * 100).toFixed(2));
      const peakMult = Number(Math.max(1, peakPrice / entryPrice).toFixed(2));

      const lookbackStart = Math.max(0, i - 6);
      const priceChangeLocal =
        candles[lookbackStart].close > 0
          ? ((c.close - candles[lookbackStart].close) / candles[lookbackStart].close) * 100
          : bodyGainPct;

      const entryFeatures: EntryFeatureSnapshot = {
        demandScore: Math.round(
          Math.min(95, Math.max(38, pool.demandScore + (volSurge > 2 ? 6 : 0) + (bodyGainPct > 4 ? 4 : -2)))
        ),
        entropy: Number(Math.min(0.95, Math.max(0.35, pool.entropy)).toFixed(2)),
        buyShare5m: Number(Math.min(92, Math.max(35, 52 + bodyGainPct * 1.4)).toFixed(1)),
        buyShare1h: Number(Math.min(90, Math.max(35, pool.buyShare1h)).toFixed(1)),
        liqToMcPct: Number(
          Math.min(90, pool.marketCapUsd > 0 ? (pool.liquidityUsd / pool.marketCapUsd) * 100 : 12).toFixed(1)
        ),
        volToLiq: Number(
          (pool.liquidityUsd > 0 ? (c.volumeUsd * 12) / pool.liquidityUsd : 1.5).toFixed(2)
        ),
        buys5m: Math.max(2, Math.round(pool.buys5m * Math.min(3, volSurge))),
        marketCapUsd: pool.marketCapUsd,
        liquidityUsd: pool.liquidityUsd,
        pairAgeHours: pool.pairAgeHours,
        priceChange5m: Number(bodyGainPct.toFixed(1)),
        priceChange1h: Number(priceChangeLocal.toFixed(1)),
        volumeSurgeRatio: Number(volSurge.toFixed(2)),
      };

      const autoOutcome: 'winner' | 'loser' =
        pnlPct >= params.winnerThresholdPct || pnlPct > 0 ? 'winner' : 'loser';

      trades.push({
        id: `bt-${pool.symbol.slice(0, 6)}-${c.timestampMs}`,
        profileId: params.profileId,
        address: pool.address,
        pairAddress: pool.pairAddress,
        chain: pool.chain,
        symbol: pool.symbol,
        name: pool.name,
        entryTimestampMs: c.timestampMs,
        exitTimestampMs: candles[exitIdx].timestampMs,
        entryPriceUsd: entryPrice,
        exitPriceUsd: exitPrice,
        peakPriceUsd: peakPrice,
        tp1Hit,
        pnlPct,
        pnlUsd: 0,
        peakMult,
        holdCandles: Math.max(1, exitIdx - i),
        exitReason,
        autoOutcome,
        entryFeatures,
      });

      nextAllowedIdx = exitIdx + cooldownCandles;
    }
  }

  trades.sort((a, b) => a.exitTimestampMs - b.exitTimestampMs);

  let equity = params.bankrollUsd;
  let peakEquity = equity;
  let maxDrawdownPct = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let totalFeesUsd = 0;

  const equityCurve: Array<{ timestampMs: number; equityUsd: number; tradeSymbol?: string }> = [];
  if (trades.length > 0) {
    equityCurve.push({
      timestampMs: trades[0].entryTimestampMs,
      equityUsd: Number(equity.toFixed(2)),
    });
  }

  for (const t of trades) {
    const posSize = Math.max(1, equity * (params.positionSizePct / 100));
    const tradeFeeUsd = params.feeRealismEnabled
      ? posSize * (Math.max(0, params.roundTripSlippagePct) / 100) +
        Math.max(0, params.priorityTipUsd)
      : 0;
    totalFeesUsd += tradeFeeUsd;
    t.feeUsd = Number(tradeFeeUsd.toFixed(3));
    const pnlUsd = posSize * (t.pnlPct / 100);
    t.pnlUsd = Number(pnlUsd.toFixed(2));
    equity = Math.max(0, equity + pnlUsd);

    if (pnlUsd >= 0) grossProfit += pnlUsd;
    else grossLoss += Math.abs(pnlUsd);

    if (equity > peakEquity) peakEquity = equity;
    const dd = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;

    equityCurve.push({
      timestampMs: t.exitTimestampMs,
      equityUsd: Number(equity.toFixed(2)),
      tradeSymbol: t.symbol,
    });
  }

  const winners = trades.filter((t) => t.pnlPct > 0).length;
  const losers = trades.length - winners;
  const tp1HitCount = trades.filter((t) => t.tp1Hit).length;
  const winRatePct = trades.length > 0 ? Math.round((winners / trades.length) * 100) : 0;
  const avgReturnPct =
    trades.length > 0
      ? Number((trades.reduce((acc, t) => acc + t.pnlPct, 0) / trades.length).toFixed(2))
      : 0;
  const avgPeakMult =
    trades.length > 0
      ? Number((trades.reduce((acc, t) => acc + t.peakMult, 0) / trades.length).toFixed(2))
      : 1;
  const totalReturnPct = Number(
    (((equity - params.bankrollUsd) / Math.max(1, params.bankrollUsd)) * 100).toFixed(2)
  );
  const profitFactor =
    grossLoss > 0
      ? Number((grossProfit / grossLoss).toFixed(2))
      : grossProfit > 0
        ? 9.99
        : 0;

  const avgWin =
    winners > 0
      ? trades.filter((t) => t.pnlPct > 0).reduce((s, t) => s + t.pnlPct, 0) / winners
      : 0;
  const avgLoss =
    losers > 0
      ? Math.abs(trades.filter((t) => t.pnlPct <= 0).reduce((s, t) => s + t.pnlPct, 0) / losers)
      : 0;
  const wrFrac = trades.length > 0 ? winners / trades.length : 0;
  const expectancyPct = Number((wrFrac * avgWin - (1 - wrFrac) * avgLoss).toFixed(2));

  const estBaseSize = Math.max(1, params.bankrollUsd * (params.positionSizePct / 100));
  const feeFrictionPct = params.feeRealismEnabled
    ? Number(
        (
          Math.max(0, params.roundTripSlippagePct) +
          (Math.max(0, params.priorityTipUsd) / estBaseSize) * 100
        ).toFixed(2)
      )
    : 0;

  return {
    trades,
    equityCurve,
    summary: {
      totalTrades: trades.length,
      winners,
      losers,
      winRatePct,
      totalReturnPct,
      startingEquityUsd: params.bankrollUsd,
      endingEquityUsd: Number(equity.toFixed(2)),
      profitFactor,
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      avgReturnPct,
      avgPeakMult,
      expectancyPct,
      tp1HitCount,
      totalFeesUsd: Number(totalFeesUsd.toFixed(2)),
      feeFrictionPct,
    },
  };
}

export async function runHistoricalBacktest(options: {
  pools: BacktestPoolInput[];
  timeframe: '5m' | '15m' | '1h';
  config: AutoPaperStrategyConfig;
  riskControls?: Partial<AutoPaperRiskControls>;
  optimize: boolean;
  universeLabel?: string;
}): Promise<BacktestRunResult> {
  const { timeframe, config, optimize } = options;

  const poolMap = new Map<string, BacktestPoolInput>();
  for (const p of options.pools) {
    if (!p.pairAddress || !p.address) continue;
    const key = `${p.chain}:${p.pairAddress.toLowerCase()}`;
    if (!poolMap.has(key)) poolMap.set(key, p);
    if (poolMap.size >= 12) break;
  }

  let label = options.universeLabel || 'Scanned Pairs';
  if (poolMap.size < 4) {
    const discovered = await discoverFallbackPools(config.allowedChain);
    for (const p of discovered) {
      const key = `${p.chain}:${p.pairAddress.toLowerCase()}`;
      if (!poolMap.has(key)) poolMap.set(key, p);
      if (poolMap.size >= 10) break;
    }
    if (options.pools.length === 0) {
      label = 'Live Trending Pools';
    }
  }

  const targetPools = Array.from(poolMap.values()).slice(0, 10);
  const minCandlesPerPool = timeframe === '1h' ? 14 : 20;

  const fetchBundlesForPools = async (poolsToFetch: BacktestPoolInput[]): Promise<PoolCandleBundle[]> => {
    const fetched: PoolCandleBundle[] = [];
    for (let i = 0; i < poolsToFetch.length; i += 3) {
      const slice = poolsToFetch.slice(i, i + 3);
      const settled = await Promise.all(
        slice.map(async (pool) => {
          const candles = await fetchDeepOhlcvCandles(pool.chain, pool.pairAddress, timeframe);
          return { pool, candles };
        })
      );
      for (const item of settled) {
        if (item.candles.length >= minCandlesPerPool) {
          fetched.push(item);
        }
      }
      if (i + 3 < poolsToFetch.length) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
    return fetched;
  };

  let bundles = await fetchBundlesForPools(targetPools);

  // If young scanner pools lacked enough history (common on 1h timeframe), auto-augment with established liquid pools
  if (bundles.length < 3) {
    const fallbackPools = await discoverFallbackPools(config.allowedChain);
    const extraPools = fallbackPools.filter(
      (fp) => !poolMap.has(`${fp.chain}:${fp.pairAddress.toLowerCase()}`)
    );
    if (extraPools.length > 0) {
      const extraBundles = await fetchBundlesForPools(extraPools.slice(0, 8));
      bundles = [...bundles, ...extraBundles].slice(0, 10);
      if (extraBundles.length > 0 && bundles.length === extraBundles.length) {
        label = `${label} (+ Liquid Fallback)`;
      }
    }
  }

  const candlesAnalyzed = bundles.reduce((sum, b) => sum + b.candles.length, 0);
  const candleMinutes = timeframe === '5m' ? 5 : timeframe === '15m' ? 15 : 60;
  const maxHoldCandles = Math.max(
    6,
    Math.min(72, Math.round((config.maxHoldHours * 60) / candleMinutes))
  );

  const rc = {
    ...DEFAULT_RISK_CONTROLS,
    ...(options.riskControls ?? {}),
  };

  const baseParams: SimParams = {
    profileId: config.profileId,
    takeProfitPct: config.takeProfitPct,
    stopLossPct: config.stopLossPct,
    trailingActivationPct: config.trailingActivationPct,
    trailingDropPct: config.trailingDropPct,
    partialTpEnabled: config.partialTpEnabled ?? true,
    partialTpTriggerPct: config.partialTpTriggerPct ?? 65,
    partialTpSellPct: config.partialTpSellPct ?? 50,
    moonbagTrailDropPct: config.moonbagTrailDropPct ?? 20,
    moveSlToBreakevenAfterTp1: config.moveSlToBreakevenAfterTp1 ?? true,
    minVolumeSurge: config.minVolumeSurge || 1.6,
    maxHoldCandles,
    positionSizePct: config.positionSizePct,
    bankrollUsd: config.bankrollUsd,
    winnerThresholdPct: config.winnerThresholdPct,
    feeRealismEnabled: Boolean(rc.feeRealismEnabled),
    roundTripSlippagePct: Number(rc.roundTripSlippagePct) || 1.2,
    priorityTipUsd: Number(rc.priorityTipUsd) || 0.04,
  };

  const baseRun = simulateStrategyOnBundles(bundles, baseParams);

  // Out-of-Sample Walk-Forward Optimization (Train on first 70%, validate unseen on final 30%)
  let optimization: BacktestOptimizationSummary | null = null;
  if (optimize && bundles.length > 0) {
    const trainBundles: PoolCandleBundle[] = [];
    const testBundles: PoolCandleBundle[] = [];

    for (const b of bundles) {
      const splitIdx = Math.floor(b.candles.length * 0.7);
      if (splitIdx >= 15 && b.candles.length - splitIdx >= 14) {
        trainBundles.push({ pool: b.pool, candles: b.candles.slice(0, splitIdx) });
        testBundles.push({ pool: b.pool, candles: b.candles.slice(splitIdx - 8) }); // 8-bar EMA warmup prefix
      } else {
        trainBundles.push(b);
      }
    }

    const optTargetBundles = trainBundles.length > 0 ? trainBundles : bundles;
    const baseTrain = simulateStrategyOnBundles(optTargetBundles, baseParams);

    const tpGrid = [70, 120, 200];
    const tp1Grid = [35, 65, 100];
    const slGrid = [15, 22, 30];
    const moonTrailGrid = [14, 22];
    const volSurgeGrid = [1.3, 1.7];

    const scoreSummary = (s: BacktestRunResult['summary']): number => {
      if (s.totalTrades < 2) return -999;
      return (
        s.totalReturnPct * 1.4 +
        Math.min(4, s.profitFactor) * 14 +
        s.expectancyPct * 0.9 -
        s.maxDrawdownPct * 0.65
      );
    };

    const baseTrainScore = scoreSummary(baseTrain.summary);
    let bestTrainScore = baseTrainScore;
    let bestParams = baseParams;
    let bestTrainSummary = baseTrain.summary;
    let testedVariants = 0;

    for (const tp of tpGrid) {
      for (const tp1 of tp1Grid) {
        if (tp1 >= tp) continue;
        for (const sl of slGrid) {
          for (const moonTrail of moonTrailGrid) {
            for (const volSurge of volSurgeGrid) {
              testedVariants += 1;
              const trailAct = Math.max(12, Math.round(tp1 * 0.55));
              const trailDrop = Math.max(8, Math.round(moonTrail * 0.65));
              const candidate: SimParams = {
                ...baseParams,
                takeProfitPct: tp,
                partialTpTriggerPct: tp1,
                stopLossPct: sl,
                trailingActivationPct: trailAct,
                trailingDropPct: trailDrop,
                moonbagTrailDropPct: moonTrail,
                minVolumeSurge: volSurge,
              };
              const sim = simulateStrategyOnBundles(optTargetBundles, candidate);
              const sc = scoreSummary(sim.summary);
              if (sc > bestTrainScore) {
                bestTrainScore = sc;
                bestParams = candidate;
                bestTrainSummary = sim.summary;
              }
            }
          }
        }
      }
    }

    // Evaluate best train parameters on full set AND strictly on unseen 30% Out-of-Sample set
    const fullAfter = simulateStrategyOnBundles(bundles, bestParams);
    let walkForward: WalkForwardValidation | undefined;

    if (testBundles.length > 0) {
      const oosBefore = simulateStrategyOnBundles(testBundles, baseParams);
      const oosAfter = simulateStrategyOnBundles(testBundles, bestParams);

      const oosReturnDelta = oosAfter.summary.totalReturnPct - oosBefore.summary.totalReturnPct;
      const oosPfDelta = oosAfter.summary.profitFactor - oosBefore.summary.profitFactor;
      const passedWalkForward =
        oosAfter.summary.totalTrades >= 1 &&
        (oosReturnDelta >= -0.25 && oosPfDelta >= -0.1) &&
        oosAfter.summary.totalReturnPct >= 0;

      const overfitRisk: WalkForwardValidation['overfitRisk'] =
        passedWalkForward && oosReturnDelta >= 0
          ? 'Low (Verified OOS)'
          : oosReturnDelta >= -1.5
            ? 'Moderate'
            : 'High (Overfit Warning)';

      walkForward = {
        trainCandleRatioPct: 70,
        testCandleRatioPct: 30,
        oosTradesCount: oosAfter.summary.totalTrades,
        trainBeforeReturnPct: baseTrain.summary.totalReturnPct,
        trainAfterReturnPct: bestTrainSummary.totalReturnPct,
        oosBeforeWinRatePct: oosBefore.summary.winRatePct,
        oosAfterWinRatePct: oosAfter.summary.winRatePct,
        oosBeforeReturnPct: oosBefore.summary.totalReturnPct,
        oosAfterReturnPct: oosAfter.summary.totalReturnPct,
        oosBeforeProfitFactor: oosBefore.summary.profitFactor,
        oosAfterProfitFactor: oosAfter.summary.profitFactor,
        passedWalkForward,
        overfitRisk,
      };
    }

    const diffs: StrategyParamDiff[] = [];
    if (bestParams.partialTpTriggerPct !== baseParams.partialTpTriggerPct) {
      diffs.push({
        param: 'Partial TP1',
        before: `+${baseParams.partialTpTriggerPct}%`,
        after: `+${bestParams.partialTpTriggerPct}%`,
      });
    }
    if (bestParams.takeProfitPct !== baseParams.takeProfitPct) {
      diffs.push({
        param: 'Final TP2',
        before: `+${baseParams.takeProfitPct}%`,
        after: `+${bestParams.takeProfitPct}%`,
      });
    }
    if (bestParams.stopLossPct !== baseParams.stopLossPct) {
      diffs.push({
        param: 'Stop Loss',
        before: `-${baseParams.stopLossPct}%`,
        after: `-${bestParams.stopLossPct}%`,
      });
    }
    if (bestParams.moonbagTrailDropPct !== baseParams.moonbagTrailDropPct) {
      diffs.push({
        param: 'Moonbag Trail',
        before: `-${baseParams.moonbagTrailDropPct}%`,
        after: `-${bestParams.moonbagTrailDropPct}%`,
      });
    }
    if (bestParams.minVolumeSurge !== baseParams.minVolumeSurge) {
      diffs.push({
        param: 'Min Vol Surge',
        before: `${baseParams.minVolumeSurge.toFixed(1)}x`,
        after: `${bestParams.minVolumeSurge.toFixed(1)}x`,
      });
    }

    optimization = {
      improved: bestTrainScore > baseTrainScore + 1 && diffs.length > 0,
      testedVariants,
      beforeWinRatePct: baseRun.summary.winRatePct,
      afterWinRatePct: fullAfter.summary.winRatePct,
      beforeReturnPct: baseRun.summary.totalReturnPct,
      afterReturnPct: fullAfter.summary.totalReturnPct,
      beforeProfitFactor: baseRun.summary.profitFactor,
      afterProfitFactor: fullAfter.summary.profitFactor,
      suggestedParams: {
        takeProfitPct: bestParams.takeProfitPct,
        stopLossPct: bestParams.stopLossPct,
        trailingActivationPct: bestParams.trailingActivationPct,
        trailingDropPct: bestParams.trailingDropPct,
        partialTpTriggerPct: bestParams.partialTpTriggerPct,
        moonbagTrailDropPct: bestParams.moonbagTrailDropPct,
        minVolumeSurge: bestParams.minVolumeSurge,
      },
      paramDiffs: diffs,
      walkForward,
    };
  }

  return {
    runAt: Date.now(),
    profileId: config.profileId,
    timeframe,
    poolsTested: bundles.length,
    candlesAnalyzed,
    universeLabel: label,
    summary: baseRun.summary,
    equityCurve: baseRun.equityCurve,
    trades: baseRun.trades.slice(-60).reverse(),
    optimization,
  };
}
