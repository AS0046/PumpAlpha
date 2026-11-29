import type {
  BuySizeEntropyMetrics,
  ContractSecurityReport,
  DemandBreakdown,
  EarlyBuyerRecord,
  HardKillFlag,
  HistoricalAnalogMatch,
  HistoricalBenchmark,
  KolEntry,
  KolMatch,
  LifecycleStage,
  OnChainForensics,
  QuantitativeHeuristics,
  SmartWalletEntry,
  SmartWalletMatch,
  TokenMarketData,
  TradeHorizon,
} from '../types/alphascope.ts';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function safeBuyShare(buys: number, sells: number): number {
  const total = buys + sells;
  if (total <= 0) return 0.5;
  return buys / total;
}

function scoreBuyShare(share: number): number {
  if (share >= 0.54 && share <= 0.76) return 1.0;
  if (share > 0.76 && share <= 0.88) return 0.82;
  if (share > 0.88 && share <= 0.95) return 0.45;
  if (share > 0.95) return 0.2;
  if (share >= 0.48 && share < 0.54) return 0.72;
  if (share >= 0.4 && share < 0.48) return 0.42;
  return 0.15;
}

export function computeBuySizeEntropy(
  trades: EarlyBuyerRecord[],
  token: TokenMarketData,
  source: 'trade-tape' | 'helius' | 'statistical-fallback' = 'trade-tape'
): BuySizeEntropyMetrics {
  const buys = trades.filter((t) => t.side === 'buy' && t.amountUsd > 0);

  if (buys.length >= 6) {
    // Round to 2 significant buckets (e.g. $5 granularity or 0.05 native granularity)
    const buckets = new Map<string, number>();
    const uniqueWallets = new Set<string>();

    for (const b of buys) {
      if (b.wallet) uniqueWallets.add(b.wallet.toLowerCase());
      const key =
        b.amountNative && b.amountNative > 0
          ? `n:${(Math.round(b.amountNative * 20) / 20).toFixed(2)}`
          : `u:${Math.round(b.amountUsd / 5) * 5}`;
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }

    const total = buys.length;
    let shannon = 0;
    let repeatedCount = 0;
    for (const count of buckets.values()) {
      const p = count / total;
      shannon -= p * Math.log2(p);
      if (count >= 2) repeatedCount += count;
    }

    const maxEntropy = Math.log2(total);
    const normalizedEntropy = maxEntropy > 0 ? shannon / maxEntropy : 0.5;
    const repetitionRatio = repeatedCount / total;

    // Penalize if very few unique wallets execute most trades
    const uniqueWalletRatio = uniqueWallets.size > 0 ? uniqueWallets.size / total : 0.5;
    const walletDiversityPenalty = uniqueWalletRatio < 0.3 ? 0.72 : 1.0;

    const finalScore = Number(
      clamp(normalizedEntropy * (1 - repetitionRatio * 0.35) * walletDiversityPenalty, 0.04, 0.99).toFixed(2)
    );

    const classification =
      finalScore >= 0.65
        ? 'Organic Human Flow'
        : finalScore >= 0.4
          ? 'Mixed Retail / Bot'
          : 'Wash-Bot Pattern';

    return {
      score: finalScore,
      sampleCount: total,
      repetitionRatio: Number(repetitionRatio.toFixed(2)),
      uniqueBuyersSampled: uniqueWallets.size,
      classification,
      dataSource: source,
    };
  }

  // Statistical fallback when individual trade tape is unavailable
  const totalTx24h = token.txns.h24.buys + token.txns.h24.sells;
  const avgTrade = totalTx24h > 0 ? token.volume.h24 / totalTx24h : 0;
  const volToLiq = token.liquidityUsd > 0 ? token.volume.h24 / token.liquidityUsd : 0;

  let est = 0.64;
  if (avgTrade < 10 && totalTx24h > 250) est -= 0.24;
  else if (avgTrade < 35 && totalTx24h > 100) est -= 0.1;
  else if (avgTrade >= 110 && avgTrade <= 2500) est += 0.14;

  if (volToLiq > 40) est -= 0.28;
  else if (volToLiq > 22) est -= 0.1;

  const uniqueBuyers = token.txns.h24.buyers ?? 0;
  if (uniqueBuyers > 0 && token.txns.h24.buys > 15) {
    const ratio = uniqueBuyers / token.txns.h24.buys;
    if (ratio < 0.22) est -= 0.2;
    else if (ratio > 0.55) est += 0.12;
  }

  const score = Number(clamp(est, 0.12, 0.95).toFixed(2));
  return {
    score,
    sampleCount: buys.length,
    repetitionRatio: Number(clamp(1 - score, 0.05, 0.88).toFixed(2)),
    uniqueBuyersSampled: uniqueBuyers,
    classification:
      score >= 0.65
        ? 'Organic Human Flow'
        : score >= 0.4
          ? 'Mixed Retail / Bot'
          : 'Wash-Bot Pattern',
    dataSource: 'statistical-fallback',
  };
}

export function computeQuantitativeHeuristics(
  token: TokenMarketData,
  security?: ContractSecurityReport | null,
  forensics?: OnChainForensics | null
): QuantitativeHeuristics {
  const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
  const liq = Math.max(0, token.liquidityUsd);
  const vol24h = Math.max(0, token.volume.h24);
  const vol1h = Math.max(0, token.volume.h1);
  const vol5m = Math.max(0, token.volume.m5);

  const liquidityToMcapRatio = mcap > 0 ? liq / mcap : 0;
  const volume24hToLiquidityRatio = liq > 0 ? vol24h / liq : vol24h > 0 ? 999 : 0;

  const entropyMetrics =
    forensics?.buySizeEntropy ?? computeBuySizeEntropy([], token, 'statistical-fallback');

  // 1. Hard-Kill Safety Flags
  const hardKillFlags: HardKillFlag[] = [];

  if (liq < 10_000) {
    hardKillFlags.push({
      code: 'LOW_LIQUIDITY',
      label: token.isPreDex ? 'Pre-DEX / Liquidity Under $10K' : 'Liquidity Below $10K',
      detail: 'Pool depth is too shallow for safe entry or exit without severe slippage.',
      value: `$${Math.round(liq).toLocaleString('en-US')}`,
      threshold: '>= $10,000',
    });
  }

  if (mcap > 0 && liquidityToMcapRatio < 0.05) {
    hardKillFlags.push({
      code: 'THIN_LIQUIDITY_RATIO',
      label: 'Liq / MCap Under 5%',
      detail: 'Valuation is disproportionately inflated relative to backed pool liquidity.',
      value: `${(liquidityToMcapRatio * 100).toFixed(2)}%`,
      threshold: '>= 5.0%',
    });
  }

  if (volume24hToLiquidityRatio > 40) {
    hardKillFlags.push({
      code: 'WASH_TRADING_WARNING',
      label: '24h Vol / Liq Over 40x',
      detail: 'Extreme turnover relative to pool depth indicates potential wash-trading or bot churn.',
      value: `${volume24hToLiquidityRatio.toFixed(1)}x`,
      threshold: '<= 40.0x',
    });
  }

  if (security?.status === 'Critical Trap') {
    const criticalLabels = security.flags
      .filter((f) => f.severity === 'critical')
      .map((f) => f.label)
      .slice(0, 2)
      .join(', ');
    hardKillFlags.push({
      code: 'CONTRACT_SECURITY_CRITICAL',
      label: 'Contract Security Trap',
      detail: criticalLabels || 'Critical on-chain contract vulnerability detected.',
      value: criticalLabels || 'Critical',
      threshold: 'Clean / Verified',
    });
  }

  if (entropyMetrics.score < 0.35 && entropyMetrics.sampleCount >= 6) {
    hardKillFlags.push({
      code: 'LOW_BUY_SIZE_ENTROPY',
      label: 'Bot Wash-Trading Entropy',
      detail: 'Repetitive identical buy amounts indicate automated wash-trading bots.',
      value: `${entropyMetrics.score.toFixed(2)} entropy`,
      threshold: '>= 0.35',
    });
  }

  const isHighRisk = hardKillFlags.length > 0;

  // 2. Genuine Demand Score (0–100)
  const totalTx5m = token.txns.m5.buys + token.txns.m5.sells;
  const totalTx1h = token.txns.h1.buys + token.txns.h1.sells;
  const totalTx24h = token.txns.h24.buys + token.txns.h24.sells;

  const buyShare5m = safeBuyShare(token.txns.m5.buys, token.txns.m5.sells);
  const buyShare1h = safeBuyShare(token.txns.h1.buys, token.txns.h1.sells);
  const buyShare24h = safeBuyShare(token.txns.h24.buys, token.txns.h24.sells);

  const weightedTxQuality =
    scoreBuyShare(buyShare24h) * 0.45 +
    scoreBuyShare(buyShare1h) * 0.35 +
    scoreBuyShare(buyShare5m) * 0.2;

  const activityDepthFactor = clamp(Math.log10(Math.max(1, totalTx24h)) / 2.6, 0.25, 1.0);
  const txFlowScore = Math.round(weightedTxQuality * activityDepthFactor * 35);

  const estBuyVol =
    vol5m * buyShare5m * 0.2 +
    vol1h * buyShare1h * 0.35 +
    vol24h * buyShare24h * 0.45;
  const estSellVol =
    vol5m * (1 - buyShare5m) * 0.2 +
    vol1h * (1 - buyShare1h) * 0.35 +
    vol24h * (1 - buyShare24h) * 0.45;

  const rawVolRatio = estSellVol > 0 ? estBuyVol / estSellVol : estBuyVol > 0 ? 3.0 : 1.0;
  const priceConfirmBoost =
    token.priceChange.h1 > 0 && buyShare1h >= 0.52
      ? 1.06
      : token.priceChange.h1 < -15 && buyShare1h < 0.48
        ? 0.85
        : 1.0;
  const buySellVolumeRatio = Number(clamp(rawVolRatio * priceConfirmBoost, 0.1, 9.9).toFixed(2));

  let volBalanceFactor = 0.4;
  if (buySellVolumeRatio >= 1.15 && buySellVolumeRatio <= 2.6) {
    volBalanceFactor = 0.95;
  } else if (buySellVolumeRatio > 2.6 && buySellVolumeRatio <= 4.5) {
    volBalanceFactor = 0.78;
  } else if (buySellVolumeRatio > 4.5) {
    volBalanceFactor = 0.5;
  } else if (buySellVolumeRatio >= 0.95) {
    volBalanceFactor = 0.68;
  } else if (buySellVolumeRatio >= 0.75) {
    volBalanceFactor = 0.42;
  } else {
    volBalanceFactor = 0.18;
  }
  const volumeBalanceScore = Math.round(volBalanceFactor * 25);

  const avgTradeSize24h = totalTx24h > 0 ? vol24h / totalTx24h : 0;
  const avgTradeSize1h = totalTx1h > 0 ? vol1h / totalTx1h : avgTradeSize24h;
  const avgTradeSizeUsd =
    totalTx1h >= 10 ? avgTradeSize24h * 0.65 + avgTradeSize1h * 0.35 : avgTradeSize24h;

  let sizeFactor = 0.2;
  let botSpamRisk: 'Low' | 'Moderate' | 'Elevated' = 'Moderate';

  if (avgTradeSizeUsd < 15 && totalTx24h > 100) {
    sizeFactor = 0.12;
    botSpamRisk = 'Elevated';
  } else if (avgTradeSizeUsd < 40) {
    sizeFactor = 0.42;
    botSpamRisk = totalTx24h > 300 ? 'Elevated' : 'Moderate';
  } else if (avgTradeSizeUsd >= 40 && avgTradeSizeUsd < 110) {
    sizeFactor = 0.72;
    botSpamRisk = 'Moderate';
  } else if (avgTradeSizeUsd >= 110 && avgTradeSizeUsd <= 2_500) {
    sizeFactor = 1.0;
    botSpamRisk = 'Low';
  } else if (avgTradeSizeUsd > 2_500 && avgTradeSizeUsd <= 10_000) {
    sizeFactor = 0.84;
    botSpamRisk = 'Low';
  } else {
    sizeFactor = 0.62;
    botSpamRisk = 'Moderate';
  }

  // Blend Buy-Size Entropy into organic size factor
  if (entropyMetrics.score < 0.38) {
    sizeFactor *= 0.5;
    botSpamRisk = 'Elevated';
  } else if (entropyMetrics.score >= 0.72) {
    sizeFactor = clamp(sizeFactor * 1.08, 0, 1);
  }

  const uniqueWallets24h =
    (token.txns.h24.buyers ?? 0) + (token.txns.h24.sellers ?? 0);
  if (uniqueWallets24h > 0 && totalTx24h > 20) {
    const walletToTxRatio = uniqueWallets24h / totalTx24h;
    if (walletToTxRatio < 0.18) {
      sizeFactor *= 0.65;
      botSpamRisk = 'Elevated';
    } else if (walletToTxRatio >= 0.45) {
      sizeFactor = clamp(sizeFactor * 1.1, 0, 1);
    }
  }

  const organicSizeScore = Math.round(sizeFactor * 25);

  let liqHealth = 0.3;
  if (liq >= 50_000 && liquidityToMcapRatio >= 0.12) liqHealth = 1.0;
  else if (liq >= 20_000 && liquidityToMcapRatio >= 0.08) liqHealth = 0.85;
  else if (liq >= 10_000 && liquidityToMcapRatio >= 0.05) liqHealth = 0.62;
  else liqHealth = 0.15;

  let velocityHealth = 0.5;
  if (volume24hToLiquidityRatio >= 1.0 && volume24hToLiquidityRatio <= 14.0) {
    velocityHealth = 1.0;
  } else if (volume24hToLiquidityRatio > 14.0 && volume24hToLiquidityRatio <= 28.0) {
    velocityHealth = 0.72;
  } else if (volume24hToLiquidityRatio > 40.0) {
    velocityHealth = 0.1;
  } else if (volume24hToLiquidityRatio < 0.25) {
    velocityHealth = 0.3;
  }

  const marketHealthScore = Math.round((liqHealth * 0.55 + velocityHealth * 0.45) * 15);

  let genuineDemandScore =
    txFlowScore + volumeBalanceScore + organicSizeScore + marketHealthScore;
  if (volume24hToLiquidityRatio > 40) {
    genuineDemandScore = Math.min(genuineDemandScore, 42);
  }
  if (liq < 10_000) {
    genuineDemandScore = Math.min(genuineDemandScore, 48);
  }
  if (entropyMetrics.score < 0.35 && entropyMetrics.sampleCount >= 6) {
    genuineDemandScore = Math.min(genuineDemandScore, 38);
  }
  genuineDemandScore = clamp(Math.round(genuineDemandScore), 0, 100);

  const organicVsBotScore = clamp(
    Math.round(entropyMetrics.score * 65 + (organicSizeScore / 25) * 35),
    0,
    100
  );

  const demandBreakdown: DemandBreakdown = {
    txFlowScore,
    volumeBalanceScore,
    organicSizeScore,
    marketHealthScore,
    avgTradeSizeUsd: Number(avgTradeSizeUsd.toFixed(2)),
    buyShare5m: Number((buyShare5m * 100).toFixed(1)),
    buyShare1h: Number((buyShare1h * 100).toFixed(1)),
    buyShare24h: Number((buyShare24h * 100).toFixed(1)),
    buySellVolumeRatio,
    botSpamRisk,
    buySizeEntropyScore: entropyMetrics.score,
    organicVsBotScore,
  };

  // 3. Lifecycle Stage Badge
  const h1VolShareOf24h = vol24h > 0 ? vol1h / vol24h : 0;
  const ageHours =
    token.pairCreatedAt && token.pairCreatedAt > 0
      ? Math.max(0, (Date.now() - token.pairCreatedAt) / 3_600_000)
      : null;

  let lifecycleStage: LifecycleStage;
  let lifecycleRationale: string;

  const isDistributing =
    (buyShare1h < 0.45 && token.priceChange.h1 < -8) ||
    token.priceChange.h1 < -25 ||
    token.priceChange.h24 < -42 ||
    (buyShare5m < 0.4 && buyShare1h < 0.47 && totalTx1h > 25) ||
    (volume24hToLiquidityRatio > 40 && buyShare1h < 0.5) ||
    forensics?.deployerBehavior === 'Insider Distributing';

  const isIgnition =
    token.priceChange.h1 > 28 ||
    token.priceChange.h24 > 160 ||
    (h1VolShareOf24h > 0.32 && totalTx1h >= 80 && buyShare1h >= 0.54) ||
    (totalTx5m >= 35 && token.priceChange.m5 > 8);

  const isSmartMoney =
    genuineDemandScore >= 58 &&
    avgTradeSizeUsd >= 100 &&
    buyShare1h >= 0.52 &&
    volume24hToLiquidityRatio >= 1.2 &&
    volume24hToLiquidityRatio <= 24 &&
    !isHighRisk;

  if (isDistributing) {
    lifecycleStage = 'Late Distribution / Exit Risk';
    lifecycleRationale =
      forensics?.deployerBehavior === 'Insider Distributing'
        ? 'Deployer or linked side-wallets distributing into strength signals active exit risk.'
        : 'Sustained sell-side pressure or sharp post-spike drawdown signals active distribution.';
  } else if (isIgnition) {
    lifecycleStage = 'KOL / Momentum Ignition';
    lifecycleRationale =
      'Rapid 5m/1h order-flow acceleration and price expansion indicate high-velocity momentum ignition.';
  } else if (isSmartMoney) {
    lifecycleStage = 'Smart Money Discovery';
    lifecycleRationale =
      'Above-average organic ticket size with balanced liquidity depth and net positive accumulation.';
  } else {
    lifecycleStage = 'Stealth Accumulation';
    lifecycleRationale =
      ageHours !== null && ageHours < 12
        ? 'Early-stage pair with contained velocity and steady baseline liquidity prior to broader discovery.'
        : 'Muted headline volatility with quiet order flow and low promotional turnover.';
  }

  // 4. Trade Horizon Classification
  let tradeHorizon: TradeHorizon;
  let tradeHorizonRationale: string;

  const qualifiesMoonshot =
    !isHighRisk &&
    liq >= 25_000 &&
    liquidityToMcapRatio >= 0.1 &&
    genuineDemandScore >= 62 &&
    entropyMetrics.score >= 0.55 &&
    (lifecycleStage === 'Stealth Accumulation' ||
      lifecycleStage === 'Smart Money Discovery') &&
    botSpamRisk !== 'Elevated' &&
    !forensics?.insiderClusterWarning;

  if (qualifiesMoonshot) {
    tradeHorizon = 'Asymmetric Moonshot Candidate (Multi-Day)';
    tradeHorizonRationale =
      'Healthy liquidity backing (>=10% MCap), organic buy-size entropy, and pre-ignition positioning support a multi-day hold thesis.';
  } else {
    tradeHorizon = 'Short-Term Momentum Trade (1h–24h)';
    tradeHorizonRationale = isHighRisk
      ? 'Triggered safety flags or contract/wash risks limit this setup strictly to tactical monitoring or avoidance.'
      : 'Elevated short-term velocity, clustering, or thinner structural depth favors tactical 1h–24h execution over multi-day holding.';
  }

  return {
    isHighRisk,
    hardKillFlags,
    liquidityToMcapRatio,
    volume24hToLiquidityRatio,
    genuineDemandScore,
    demandBreakdown,
    lifecycleStage,
    lifecycleRationale,
    tradeHorizon,
    tradeHorizonRationale,
  };
}

export function matchSmartWalletsAndKols(
  forensics: OnChainForensics | null | undefined,
  smartWallets: SmartWalletEntry[],
  kols: KolEntry[]
): { smartWalletMatches: SmartWalletMatch[]; kolMatches: KolMatch[] } {
  if (!forensics) return { smartWalletMatches: [], kolMatches: [] };

  const earlyBuyerMap = new Map<string, EarlyBuyerRecord>();
  for (const b of forensics.earlyBuyers) {
    if (!b.wallet) continue;
    const key = b.wallet.toLowerCase();
    if (!earlyBuyerMap.has(key)) earlyBuyerMap.set(key, b);
  }

  const topHolderSet = new Set<string>(
    forensics.topHolders
      .filter((h) => !h.isLp && h.wallet)
      .map((h) => h.wallet.toLowerCase())
  );

  const smartWalletMatches: SmartWalletMatch[] = [];
  for (const sw of smartWallets) {
    const key = sw.address.toLowerCase();
    const early = earlyBuyerMap.get(key);
    const isTop = topHolderSet.has(key);
    if (early || isTop) {
      smartWalletMatches.push({
        wallet: sw,
        role:
          early && isTop
            ? 'Early Buyer & Top Holder'
            : early
              ? 'Early Buyer'
              : 'Top Holder',
        entryAmountUsd: early?.amountUsd,
      });
    }
  }

  const kolMatches: KolMatch[] = [];
  for (const kol of kols) {
    for (const w of kol.wallets) {
      const key = w.toLowerCase();
      if (earlyBuyerMap.has(key)) {
        kolMatches.push({ kol, matchedWallet: w, role: 'Early Buyer' });
        break;
      }
      if (topHolderSet.has(key)) {
        kolMatches.push({ kol, matchedWallet: w, role: 'Top Holder' });
        break;
      }
    }
  }

  return { smartWalletMatches, kolMatches };
}

export function computeHistoricalAnalogs(
  token: TokenMarketData,
  heuristics: QuantitativeHeuristics,
  benchmarks: HistoricalBenchmark[],
  forensics?: OnChainForensics | null,
  smartWalletCount = 0
): HistoricalAnalogMatch[] {
  if (benchmarks.length === 0) return [];

  const liveMcap = Math.max(10_000, token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd);
  const liveLiqRatioPct = heuristics.liquidityToMcapRatio * 100;
  const liveBuySell1h =
    token.txns.h1.sells > 0
      ? token.txns.h1.buys / token.txns.h1.sells
      : token.txns.h1.buys > 0
        ? 3.0
        : 1.0;
  const liveTop10 = forensics?.top10NonLpPct ?? (heuristics.isHighRisk ? 38 : 24);
  const liveEntropy = heuristics.demandBreakdown.buySizeEntropyScore;

  const scored: HistoricalAnalogMatch[] = benchmarks.map((bench) => {
    // 1. Log-scale Market Cap similarity (weight 0.18)
    const mcapLogDiff = Math.abs(
      Math.log10(liveMcap) - Math.log10(Math.max(10_000, bench.snapshotMarketCap))
    );
    const mcapSim = clamp(1 - mcapLogDiff / 1.5, 0, 1);

    // 2. Liquidity-to-MCap Ratio similarity (weight 0.22)
    const liqSim = clamp(1 - Math.abs(liveLiqRatioPct - bench.liquidityRatioPct) / 25, 0, 1);

    // 3. 1h Buy/Sell Ratio similarity (weight 0.18)
    const bsSim = clamp(1 - Math.abs(liveBuySell1h - bench.buySellRatio1h) / 2.2, 0, 1);

    // 4. Top-10 Holder Concentration similarity (weight 0.20)
    const top10Sim = clamp(1 - Math.abs(liveTop10 - bench.top10HolderPct) / 35, 0, 1);

    // 5. Organic Buy-Size Entropy & Demand alignment (weight 0.22)
    const entropySim = clamp(1 - Math.abs(liveEntropy - bench.buySizeEntropy) / 0.7, 0, 1);

    // Small bonus if smart-wallet presence aligns
    const swDiff = Math.abs(smartWalletCount - bench.smartWalletsPresent);
    const swBonus = swDiff <= 1 ? 0.03 : 0;

    const weighted =
      mcapSim * 0.18 +
      liqSim * 0.22 +
      bsSim * 0.18 +
      top10Sim * 0.2 +
      entropySim * 0.22 +
      swBonus;

    const similarityPct = Math.round(clamp(weighted * 100, 12, 98));

    const drivers: string[] = [];
    if (entropySim >= 0.78) drivers.push(`Buy-size entropy (${liveEntropy.toFixed(2)})`);
    if (liqSim >= 0.75) drivers.push(`Liq/MCap (${liveLiqRatioPct.toFixed(1)}%)`);
    if (top10Sim >= 0.75) drivers.push(`Top-10 conc. (${liveTop10.toFixed(0)}%)`);
    if (bsSim >= 0.75) drivers.push(`1h Buy/Sell (${liveBuySell1h.toFixed(2)}x)`);
    if (mcapSim >= 0.78) drivers.push('Early MCap bracket');

    return {
      benchmark: bench,
      similarityPct,
      matchingDrivers: drivers.slice(0, 3),
    };
  });

  scored.sort((a, b) => b.similarityPct - a.similarityPct);
  return scored.slice(0, 3);
}
