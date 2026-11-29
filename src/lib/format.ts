import type { AuditedTokenRecord, SupportedChain } from '../types/alphascope.ts';

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatPriceUsd(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.00';
  if (price >= 1000) return `$${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (price >= 1) return `$${price.toFixed(4)}`;
  if (price >= 0.01) return `$${price.toFixed(5)}`;
  if (price >= 0.0001) return `$${price.toFixed(6)}`;
  if (price >= 0.000001) return `$${price.toFixed(8)}`;
  return `$${price.toExponential(3)}`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0.0%';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

export function formatAge(pairCreatedAt: number | null): string {
  if (!pairCreatedAt || pairCreatedAt <= 0) return 'Unknown age';
  const diffMs = Math.max(0, Date.now() - pairCreatedAt);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export function truncateAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatChainShort(chain: SupportedChain): string {
  switch (chain) {
    case 'solana':
      return 'SOL';
    case 'base':
      return 'BASE';
    case 'ethereum':
      return 'ETH';
    case 'bsc':
      return 'BSC';
  }
}

export function detectAddressChainType(
  raw: string
): 'solana' | 'evm' | 'invalid' | 'empty' {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  if (/^0x[a-fA-F0-9]{40}$/.test(trimmed)) return 'evm';
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) return 'solana';
  return 'invalid';
}

export function isSafeHttpUrl(rawUrl: string | undefined | null): rawUrl is string {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildClipboardReport(record: AuditedTokenRecord): string {
  const {
    token,
    heuristics,
    signal,
    security,
    forensics,
    smartWalletMatches,
    kolMatches,
    historicalAnalogs,
  } = record;
  const mcap = token.marketCapUsd > 0 ? token.marketCapUsd : token.fdvUsd;
  const topAnalog = historicalAnalogs?.[0];

  const lines: string[] = [
    `# AlphaScope Signal Brief — $${token.symbol} (${token.name})`,
    ``,
    `- **Chain / DEX:** ${token.chain.toUpperCase()} (${token.dexId})${token.isPreDex ? ' · Pre-DEX Bonding Curve' : ''}`,
    `- **Contract Address:** \`${token.address}\``,
    `- **Price:** ${formatPriceUsd(token.priceUsd)} (5m: ${formatPercent(token.priceChange.m5)} | 1h: ${formatPercent(token.priceChange.h1)} | 24h: ${formatPercent(token.priceChange.h24)})`,
    `- **Market Cap / Liquidity:** ${formatUsdCompact(mcap)} MCap | ${formatUsdCompact(token.liquidityUsd)} Liq (${(heuristics.liquidityToMcapRatio * 100).toFixed(1)}% Liq/MCap)`,
    `- **Contract Security:** ${security ? `${security.status} (${security.provider.toUpperCase()})` : 'Not Checked'}`,
    `- **Verdict & Confidence:** ${signal ? `${signal.verdict} (${signal.confidenceScore}/100)` : `Pending Gemini Audit (Demand ${heuristics.genuineDemandScore}/100)`}`,
    `- **Classification & Lifecycle:** ${signal?.horizonClassification ?? heuristics.tradeHorizon} | ${heuristics.lifecycleStage}`,
    ``,
    `## On-Chain Forensics, Smart Wallets & KOL Status`,
    `- **Genuine Demand / Buy-Size Entropy:** ${heuristics.genuineDemandScore}/100 | Entropy ${heuristics.demandBreakdown.buySizeEntropyScore.toFixed(2)} (${forensics?.buySizeEntropy.classification ?? 'Estimated'})`,
    `- **Top-10 Non-LP Concentration:** ${forensics?.top10NonLpPct !== null && forensics?.top10NonLpPct !== undefined ? `${forensics.top10NonLpPct.toFixed(1)}%` : 'Unavailable'}`,
    `- **Insider / Creator Status:** ${forensics?.insiderClusterWarning ? 'INSIDER CLUSTER WARNING' : 'No Cluster Warning'} · ${forensics?.deployerBehavior ?? 'Unverified'}`,
    `- **Smart Wallets Recognized:** ${
      smartWalletMatches && smartWalletMatches.length > 0
        ? smartWalletMatches
            .map(
              (m) =>
                `${m.wallet.alias} (${m.wallet.winRatePct}% WR, ${m.wallet.holdStyle}; Past: ${m.wallet.winnersRecognized.slice(0, 2).join(', ')})`
            )
            .join(' | ')
        : 'None matched in current early-buyer/holder sample'
    }`,
    `- **KOL Attribution & Pre-Shill:** ${
      signal?.kolPreShill
        ? `${signal.kolPreShill.status} — ${signal.kolPreShill.timingAnalysis}`
        : kolMatches && kolMatches.length > 0
          ? `Matched KOL wallets: ${kolMatches.map((k) => `${k.kol.name} (${k.kol.handle}, ${k.kol.dumpRisk} dump risk)`).join(', ')}`
          : 'No verified KOL wallet matches'
    }`,
    `- **Top Historical Analog Match:** ${
      topAnalog
        ? `${topAnalog.similarityPct}% match to ${topAnalog.benchmark.coinName} (${topAnalog.benchmark.outcomeType}) — ${topAnalog.benchmark.historicalOutcomeSummary}`
        : 'N/A'
    }`,
  ];

  if (signal) {
    lines.push(
      ``,
      `## Hard Evidence`,
      ...signal.hardEvidence.map((item) => `- ${item}`),
      ``,
      `## Risks & Red Flags`,
      ...signal.risksAndRedFlags.map((item) => `- ${item}`),
      ``,
      `## Thesis Reasoning`,
      signal.reasoning,
      ``,
      `## Thesis Invalidation Trigger (Exit Immediately)`,
      `- **Rule:** ${signal.invalidationTrigger.summary}`,
      `- **Price Level:** ${signal.invalidationTrigger.priceLevel}`,
      `- **Liquidity Floor:** ${signal.invalidationTrigger.liquidityThreshold}`,
      `- **Order-Flow Condition:** ${signal.invalidationTrigger.flowCondition}`
    );

    if (signal.groundingSources.length > 0) {
      lines.push(
        ``,
        `## Search-Grounded Citations`,
        ...signal.groundingSources.map((s) => `- [${s.title}](${s.url})`)
      );
    }
  }

  return lines.join('\n');
}
