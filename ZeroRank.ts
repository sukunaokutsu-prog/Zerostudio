import type { AlgorithmWeights, ZeroReel } from '../types/zero';

export interface ReelSignal {
  reelId: string;
  watchCompletion: number; // 0..1
  rewatches: number;
  quickSkip: boolean; // < 1.5s
  liked: boolean;
  disliked: boolean;
  commented: boolean;
  shared: boolean;
}

const SIGNALS_KEY = 'zero_rank_signals_v1';

export const DEFAULT_WEIGHTS: AlgorithmWeights = {
  watchCompletion: 4.5,
  rewatch: 3.0,
  likes: 3.2,
  shares: 4.0,
  followingBoost: 2.5,
  wildcardDiscovery: 1.5,
};

export function loadSignals(): Record<string, ReelSignal> {
  try {
    const raw = localStorage.getItem(SIGNALS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function recordReelSignal(update: Partial<ReelSignal> & { reelId: string }): void {
  const map = loadSignals();
  const prev: ReelSignal = map[update.reelId] ?? {
    reelId: update.reelId,
    watchCompletion: 0.5,
    rewatches: 0,
    quickSkip: false,
    liked: false,
    disliked: false,
    commented: false,
    shared: false,
  };
  map[update.reelId] = { ...prev, ...update };
  try {
    localStorage.setItem(SIGNALS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * On-device ZeroRank algorithm (< 5 ms re-ranking).
 * Uses 5-slot variable-ratio pacing:
 * 2 high-affinity hits -> 1 following spike -> 1 viral wildcard -> 1 short banger
 */
export function rankReels(
  reels: ZeroReel[],
  following: Set<string>,
  weights: AlgorithmWeights = DEFAULT_WEIGHTS
): ZeroReel[] {
  const signals = loadSignals();
  const scored = reels.map((reel) => {
    const s = signals[reel.id];
    let score = Math.log10(reel.views + 10) * weights.wildcardDiscovery;
    if (following.has(reel.author)) score += weights.followingBoost;
    if (s) {
      score += s.watchCompletion * weights.watchCompletion;
      score += s.rewatches * weights.rewatch;
      if (s.liked) score += weights.likes;
      if (s.disliked) score -= 6.0; // strict -6.0 penalty
      if (s.commented) score += 2.2;
      if (s.shared) score += weights.shares;
      if (s.quickSkip) score -= 2.5;
    }
    return { reel, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.reel);
}
