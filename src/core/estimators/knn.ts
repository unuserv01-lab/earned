// kNN estimator — blueprint §8.2. TF-IDF over summary + description +
// labels + components + issue type; k nearest neighbours by cosine
// similarity; prediction = median of their final values (snapped to
// scale); confidence = share of neighbours within ±tolerance of the
// prediction. History is captured at construction (the frozen Estimator
// interface takes only the snapshot per call), so one estimator instance
// is bound to one history set. The returned confidence is clamped to
// [0.01, 0.99] — the forecast contract (§3.2) rejects 0 and 1, so a
// unanimous neighbourhood reports 0.99, not 1.0. No stopword list: IDF
// already downweights frequent terms (documented choice, P1).
import type { Estimator } from './types';
import { idx, snapToScale } from '../domain/fibonacci';

export interface KnnHistoryItem {
  key: string;
  text: string;
  finalPoints: number;
}

export interface KnnOptions {
  k?: number;
  tolerance?: number;
  scale?: readonly number[];
}

const DEFAULT_SCALE = [1, 2, 3, 5, 8, 13, 21] as const;

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((t) => t.length >= 2) ?? [];
}

function termFreq(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  const total = tokens.length;
  for (const [k, v] of tf) tf.set(k, v / total);
  return tf;
}

function idf(docs: Array<Map<string, number>>): Map<string, number> {
  const n = docs.length;
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of doc.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  for (const [term, d] of df) out.set(term, Math.log((n + 1) / (d + 1)) + 1);
  return out;
}

function tfidfVector(tf: Map<string, number>, idfMap: Map<string, number>): Map<string, number> {
  const v = new Map<string, number>();
  for (const [term, f] of tf) {
    const w = idfMap.get(term);
    if (w !== undefined) v.set(term, f * w);
  }
  return v;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [term, va] of a) {
    na += va * va;
    const vb = b.get(term);
    if (vb !== undefined) dot += va * vb;
  }
  for (const vb of b.values()) nb += vb * vb;
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function extractText(snapshot: unknown): string {
  if (typeof snapshot === 'string') return snapshot;
  if (typeof snapshot === 'object' && snapshot !== null) {
    const s = snapshot as { fields?: Record<string, unknown> };
    const f = s.fields ?? (snapshot as Record<string, unknown>);
    const parts: string[] = [];
    const push = (v: unknown): void => {
      if (typeof v === 'string') parts.push(v);
      else if (Array.isArray(v)) v.forEach(push);
      else if (typeof v === 'object' && v !== null) {
        const o = v as Record<string, unknown>;
        if (typeof o.name === 'string') parts.push(o.name);
        if (typeof o.value === 'string') parts.push(o.value);
      }
    };
    push(f.summary);
    push(f.description);
    push(f.labels);
    push(f.components);
    push(f.issuetype);
    return parts.join(' ');
  }
  throw new Error('knn: snapshot must be a string or an object with fields');
}

export function createKnnEstimator(history: KnnHistoryItem[], opts: KnnOptions = {}): Estimator {
  if (history.length === 0) throw new Error('knn: empty history');
  const k = opts.k ?? 5;
  if (!Number.isInteger(k) || k < 1) throw new Error('knn: k must be a positive integer');
  const tolerance = opts.tolerance ?? 1;
  if (!Number.isInteger(tolerance) || tolerance < 0) {
    throw new Error('knn: tolerance must be a non-negative integer');
  }
  const scale = opts.scale ?? DEFAULT_SCALE;
  if (scale.length === 0) throw new Error('knn: scale must not be empty');
  for (const h of history) {
    if (typeof h.finalPoints !== 'number' || !Number.isFinite(h.finalPoints) || h.finalPoints <= 0) {
      throw new Error('knn: history finalPoints must be positive finite numbers');
    }
  }
  const docTfs = history.map((h) => termFreq(tokenize(h.text)));
  const idfMap = idf(docTfs);
  const docVectors = docTfs.map((tf) => tfidfVector(tf, idfMap));

  const estimator: Estimator = {
    id: 'knn',
    label: 'kNN (TF-IDF)',
    async estimate(snapshot: unknown): Promise<{ points: number; confidence: number }> {
      const text = extractText(snapshot);
      const queryTokens = tokenize(text);
      if (queryTokens.length === 0) throw new Error('knn: snapshot has no text');
      const queryVector = tfidfVector(termFreq(queryTokens), idfMap);
      const scored = history.map((h, i) => ({ item: h, sim: cosine(queryVector, docVectors[i]) }));
      // Highest similarity first; ties broken by key so results are deterministic.
      scored.sort((a, b) => b.sim - a.sim || (a.item.key < b.item.key ? -1 : a.item.key > b.item.key ? 1 : 0));
      // No shared terms with any history item: the "neighbours" would be
      // arbitrary (key order) and their confidence spurious. Fall back to
      // the global median of the whole history at floor confidence 0.01 —
      // an honest "uninformed" forecast (review finding).
      if (scored[0].sim === 0) {
        const allFinals = history.map((h) => h.finalPoints).sort((a, b) => a - b);
        const midAll = Math.floor(allFinals.length / 2);
        const medianAll =
          allFinals.length % 2 === 1 ? allFinals[midAll] : (allFinals[midAll - 1] + allFinals[midAll]) / 2;
        return { points: snapToScale(medianAll, scale), confidence: 0.01 };
      }
      const neighbours = scored.slice(0, Math.min(k, scored.length));
      const finals = neighbours.map((n) => n.item.finalPoints).sort((a, b) => a - b);
      const mid = Math.floor(finals.length / 2);
      const medianValue = finals.length % 2 === 1 ? finals[mid] : (finals[mid - 1] + finals[mid]) / 2;
      const points = snapToScale(medianValue, scale);
      const within = neighbours.filter(
        (n) => Math.abs(idx(n.item.finalPoints, scale) - idx(points, scale)) <= tolerance,
      ).length;
      const rawConfidence = within / neighbours.length;
      const confidence = Math.min(0.99, Math.max(0.01, rawConfidence));
      return { points, confidence };
    },
  };
  return estimator;
}
