import type {
  NarrativeCluster,
  QuantitativeHeuristics,
  TokenMarketData,
} from '../types/alphascope.ts';

interface NarrativeDef {
  id: string;
  label: string;
  regex: RegExp;
}

const NARRATIVE_THEMES: NarrativeDef[] = [
  {
    id: 'ai-agents',
    label: 'AI & Autonomous Agents',
    regex:
      /\b(ai|agent|gpt|llm|bot|neural|claw|claude|grok|openai|deep|agi|compute|auto|autonome|synth|mind|brain|matrix|oracle|cyber)\b/i,
  },
  {
    id: 'animal-memes',
    label: 'Animal & Mascot Memes',
    regex:
      /\b(dog|doge|cat|kitty|meow|pepe|frog|wif|hat|shib|bonk|bear|bull|ape|monkey|chimp|duck|penguin|pengu|goat|whale|shark|wolf|fox|panda|hamster|moo|hippo|pnut|squirrel|bird|fish|crab|lobster|rat|mouse|pig|cow|duck)\b/i,
  },
  {
    id: 'political-news',
    label: 'Politics, Macro & News',
    regex:
      /\b(trump|maga|elon|musk|doge|usa|america|fed|powell|sec|gov|tariff|election|president|senate|dollar|gold|oil|war|peace|tax|freedom|patriot|vance|biden)\b/i,
  },
  {
    id: 'defi-infra',
    label: 'DeFi, Yield & Infra',
    regex:
      /\b(swap|dex|fi|defi|yield|stake|vault|bridge|chain|layer|zk|sol|eth|btc|base|protocol|finance|pay|cash|usd|usdc|perp|trade|liq|pool|node|rpc|dao)\b/i,
  },
  {
    id: 'culture-gaming',
    label: 'Gaming, Anime & Culture',
    regex:
      /\b(game|play|pixel|quest|anime|waifu|chan|kun|goku|poke|mario|rpg|wizard|mage|knight|dragon|demon|ninja|samurai|arcade|casino|dice|bet|poker|king|queen|meme|wojak|chad|giga|sigma|based)\b/i,
  },
];

export function computeNarrativeClusters(
  pairs: Array<{ token: TokenMarketData; heuristics: QuantitativeHeuristics }>
): NarrativeCluster[] {
  if (pairs.length === 0) return [];

  const buckets = new Map<
    string,
    {
      def: NarrativeDef;
      items: Array<{ token: TokenMarketData; heuristics: QuantitativeHeuristics }>;
    }
  >();

  for (const item of pairs) {
    const haystack = `${item.token.symbol} ${item.token.name}`;
    let matchedDef: NarrativeDef | null = null;
    for (const def of NARRATIVE_THEMES) {
      if (def.regex.test(haystack)) {
        matchedDef = def;
        break;
      }
    }
    const targetDef: NarrativeDef = matchedDef ?? {
      id: 'emerging-meta',
      label: 'General Community / Viral',
      regex: /.*/,
    };
    const bucket = buckets.get(targetDef.id) ?? { def: targetDef, items: [] };
    bucket.items.push(item);
    buckets.set(targetDef.id, bucket);
  }

  const clusters: NarrativeCluster[] = [];
  for (const { def, items } of buckets.values()) {
    if (items.length === 0) continue;

    // Sort items by liquidity + demand to pick the Leader vs lagging Beta plays
    const sorted = [...items].sort((a, b) => {
      const scoreA =
        a.heuristics.genuineDemandScore * 1.5 +
        Math.log10(Math.max(10, a.token.liquidityUsd)) * 10;
      const scoreB =
        b.heuristics.genuineDemandScore * 1.5 +
        Math.log10(Math.max(10, b.token.liquidityUsd)) * 10;
      return scoreB - scoreA;
    });

    const leader = sorted[0];
    const avgDemandScore = Math.round(
      items.reduce((acc, i) => acc + i.heuristics.genuineDemandScore, 0) / items.length
    );
    const avgChange1h = Number(
      (
        items.reduce((acc, i) => acc + i.token.priceChange.h1, 0) / items.length
      ).toFixed(1)
    );
    const avgBuyShare1h = Math.round(
      (items.reduce((acc, i) => acc + i.heuristics.demandBreakdown.buyShare1h, 0) /
        items.length) *
        100
    );
    const totalLiquidityUsd = items.reduce(
      (acc, i) => acc + i.token.liquidityUsd,
      0
    );

    const betaPlays = sorted.slice(1, 4).map((b) => ({
      symbol: b.token.symbol,
      address: b.token.address,
      chain: b.token.chain,
      marketCapUsd: b.token.marketCapUsd > 0 ? b.token.marketCapUsd : b.token.fdvUsd,
      change1h: b.token.priceChange.h1,
    }));

    clusters.push({
      id: def.id,
      label: def.label,
      tokenCount: items.length,
      avgDemandScore,
      avgChange1h,
      avgBuyShare1h,
      totalLiquidityUsd,
      leaderSymbol: leader.token.symbol,
      leaderAddress: leader.token.address,
      leaderChain: leader.token.chain,
      betaPlays,
    });
  }

  return clusters
    .sort((a, b) => {
      // Rank by composite momentum + buy pressure + breadth
      const heatA =
        a.avgDemandScore + a.avgBuyShare1h * 0.6 + Math.min(40, Math.max(-20, a.avgChange1h)) + a.tokenCount * 3;
      const heatB =
        b.avgDemandScore + b.avgBuyShare1h * 0.6 + Math.min(40, Math.max(-20, b.avgChange1h)) + b.tokenCount * 3;
      return heatB - heatA;
    })
    .slice(0, 6);
}
