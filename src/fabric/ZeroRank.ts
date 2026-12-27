/**
 * ZERO-FABRIC ZeroRank
 * --------------------
 * 100% on-device recommendation engine. Every swipe re-ranks the local
 * IndexedDB signal store in < 5 ms using watch completion, re-watches,
 * quick-skips, likes, dislikes (-6.0 penalty), comments and shares, then
 * applies the 5-slot variable-ratio pacing pattern.
 */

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
    return raw ? (JSON.parse(raw) as Record<string, ReelSignal>) : {};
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

export function loadWeights(): AlgorithmWeights {
  try {
    const raw = localStorage.getItem('zero_rank_weights_v1');
    return raw ? { ...DEFAULT_WEIGHTS, ...(JSON.parse(raw) as Partial<AlgorithmWeights>) } : DEFAULT_WEIGHTS;
  } catch {
    return DEFAULT_WEIGHTS;
  }
}

export function saveWeights(weights: AlgorithmWeights): void {
  try {
    localStorage.setItem('zero_rank_weights_v1', JSON.stringify(weights));
  } catch {
    // ignore
  }
}

/** Raw affinity score for a reel given the local signal store. */
export function scoreReel(
  reel: ZeroReel,
  signals: Record<string, ReelSignal>,
  following: Set<string>,
  weights: AlgorithmWeights
): number {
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
  return score;
}

/**
 * Ranks reels by affinity. The 5-slot variable-ratio pacing pattern is then
 * applied on top of the ranked list:
 *   slot 1 → high-affinity hit
 *   slot 2 → high-affinity hit
 *   slot 3 → friend / following spike
 *   slot 4 → viral wildcard discovery
 *   slot 5 → high-completion short banger
 */
export function rankReels(
  reels: ZeroReel[],
  following: Set<string>,
  weights: AlgorithmWeights = DEFAULT_WEIGHTS
): ZeroReel[] {
  const signals = loadSignals();
  const scored = reels.map((reel) => ({ reel, score: scoreReel(reel, signals, following, weights) }));
  scored.sort((a, b) => b.score - a.score);
  const ranked = scored.map((s) => s.reel);
  return applyPacing(ranked, following, weights);
}

/** Applies the 5-slot variable-ratio pacing pattern over an affinity-ranked list. */
export function applyPacing(
  ranked: ZeroReel[],
  following: Set<string>,
  weights: AlgorithmWeights = DEFAULT_WEIGHTS
): ZeroReel[] {
  if (ranked.length <= 5) return ranked;
  const pool = [...ranked];
  const out: ZeroReel[] = [];
  const take = (predicate: (r: ZeroReel) => boolean): ZeroReel | undefined => {
    const idx = pool.findIndex(predicate);
    return idx >= 0 ? pool.splice(idx, 1)[0] : undefined;
  };
  while (pool.length > 0) {
    // slot 1-2: high-affinity hits
    out.push(take(() => true) ?? pool.shift()!);
    if (pool.length === 0) break;
    out.push(take(() => true) ?? pool.shift()!);
    if (pool.length === 0) break;
    // slot 3: following spike
    const friend = take((r) => following.has(r.author));
    if (friend) out.push(friend);
    else out.push(pool.shift()!);
    if (pool.length === 0) break;
    // slot 4: viral wildcard (highest raw view count not yet used)
    const wildcard = take((r) => r.views === Math.max(...pool.map((p) => p.views)));
    if (wildcard) out.push(wildcard);
    else out.push(pool.shift()!);
    if (pool.length === 0) break;
    // slot 5: high-completion short banger (shortest remaining)
    const banger = take((r) => r.durationSec === Math.min(...pool.map((p) => p.durationSec)));
    if (banger) out.push(banger);
    else out.push(pool.shift()!);
  }
  return out;
}

/** Re-ranks the For You feed after every swipe (< 5 ms target). */
export function rerankAfterSwipe(
  reels: ZeroReel[],
  reelId: string,
  signal: Partial<ReelSignal>,
  following: Set<string>,
  weights?: AlgorithmWeights
): ZeroReel[] {
  recordReelSignal({ reelId, ...signal });
  return rankReels(reels, following, weights ?? loadWeights());
}
