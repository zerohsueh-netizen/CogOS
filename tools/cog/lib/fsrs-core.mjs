// Pure FSRS-5 (Free Spaced Repetition Scheduler) DSR engine with domain-interleaved scheduling.
export const FSRS5_DEFAULT_WEIGHTS = [
  0.40255, 1.18385, 3.173, 15.69105,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925, 1.9395,
  0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621
];

export const DECAY = -0.5;
export const FACTOR = 19 / 81;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function retrievability(elapsedDays, stability) {
  if (elapsedDays <= 0) return 1;
  if (stability <= 0) return 0;
  return Math.pow(1 + FACTOR * (elapsedDays / stability), DECAY);
}

export function nextInterval(stability, desiredRetention = 0.9, maxInterval = 365) {
  if (stability <= 0) return 1;
  const raw = (stability / FACTOR) * (Math.pow(desiredRetention, 1 / DECAY) - 1);
  return clamp(Math.round(raw), 1, maxInterval);
}

export function initStability(grade, w = FSRS5_DEFAULT_WEIGHTS) {
  return Math.max(0.1, w[grade - 1]);
}

export function initDifficulty(grade, w = FSRS5_DEFAULT_WEIGHTS) {
  return clamp(w[4] - Math.exp(w[5] * (grade - 1)) + 1, 1, 10);
}

export function nextDifficulty(d, grade, w = FSRS5_DEFAULT_WEIGHTS) {
  const delta = -w[6] * (grade - 3);
  const dLinear = d + delta * ((10 - d) / 9);
  const d0Easy = initDifficulty(4, w);
  return clamp(w[7] * d0Easy + (1 - w[7]) * dLinear, 1, 10);
}

export function shortTermStability(s, grade, w = FSRS5_DEFAULT_WEIGHTS) {
  return Math.max(0.1, s * Math.exp(w[17] * (grade - 3 + w[18])));
}

export function nextRecallStability(d, s, r, grade, w = FSRS5_DEFAULT_WEIGHTS) {
  const hard = grade === 2 ? w[15] : 1;
  const easy = grade === 4 ? w[16] : 1;
  const factor = Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hard * easy;
  return Math.max(0.1, s * (1 + factor));
}

export function nextForgetStability(d, s, r, w = FSRS5_DEFAULT_WEIGHTS) {
  const f = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
  return Math.max(0.1, Math.min(f, s));
}

const MS_PER_DAY = 86_400_000;

function sameUtcDay(isoA, isoB) {
  return String(isoA).slice(0, 10) === String(isoB).slice(0, 10);
}

/**
 * Applies a single review event (grade 1=Again, 2=Hard, 3=Good, 4=Easy) to a card.
 * Returns a new card state object without mutating the input.
 */
export function reviewCard(card, grade, nowIso = new Date().toISOString(), fsrsCfg = {}) {
  if (![1, 2, 3, 4].includes(grade)) {
    throw new Error(`Invalid FSRS grade ${grade}; expected integer 1..4`);
  }
  const w = Array.isArray(fsrsCfg.weights) && fsrsCfg.weights.length >= 19 ? fsrsCfg.weights : FSRS5_DEFAULT_WEIGHTS;
  const desiredRetention = fsrsCfg.desiredRetention ?? 0.9;
  const maxInterval = fsrsCfg.maxIntervalDays ?? 365;
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(nowMs)) throw new Error(`Invalid ISO timestamp: ${nowIso}`);

  const isNew = !card.reps || card.reps === 0 || !card.last_review;
  let stability;
  let difficulty;
  let lapses = card.lapses ?? 0;
  let state;

  if (isNew) {
    stability = initStability(grade, w);
    difficulty = initDifficulty(grade, w);
    if (grade === 1) {
      lapses += 1;
      state = 'relearning';
    } else {
      state = 'review';
    }
  } else {
    const elapsedDays = Math.max(0, (nowMs - Date.parse(card.last_review)) / MS_PER_DAY);
    const prevS = Math.max(0.1, card.stability ?? 0.1);
    const prevD = clamp(card.difficulty ?? 5, 1, 10);
    difficulty = nextDifficulty(prevD, grade, w);

    if (sameUtcDay(card.last_review, nowIso)) {
      stability = shortTermStability(prevS, grade, w);
      if (grade === 1) {
        lapses += 1;
        state = 'relearning';
      } else {
        state = 'review';
      }
    } else {
      const r = retrievability(elapsedDays, prevS);
      if (grade === 1) {
        stability = nextForgetStability(prevD, prevS, r, w);
        lapses += 1;
        state = 'relearning';
      } else {
        stability = nextRecallStability(prevD, prevS, r, grade, w);
        state = 'review';
      }
    }
  }

  const intervalDays = grade === 1 ? 1 : nextInterval(stability, desiredRetention, maxInterval);
  const dueIso = new Date(nowMs + intervalDays * MS_PER_DAY).toISOString();

  return {
    ...card,
    stability: Number(stability.toFixed(4)),
    difficulty: Number(difficulty.toFixed(4)),
    reps: (card.reps ?? 0) + 1,
    lapses,
    interval_days: intervalDays,
    last_review: new Date(nowMs).toISOString(),
    due: dueIso,
    state
  };
}

/**
 * Selects due cards interleaved round-robin across domains (Bjork's Interleaving),
 * prioritizing lowest retrievability within each domain bucket.
 */
export function pickDueCards(cards, nowIso = new Date().toISOString(), { dailyCap = 5, domainByConcept = {} } = {}) {
  const nowMs = Date.parse(nowIso);
  const dueCards = cards
    .filter((c) => !c.due || Date.parse(c.due) <= nowMs)
    .map((c) => {
      const elapsedDays = c.last_review ? Math.max(0, (nowMs - Date.parse(c.last_review)) / MS_PER_DAY) : 0;
      const r = !c.reps || c.reps === 0 ? 0 : retrievability(elapsedDays, c.stability ?? 0.1);
      const primaryDomain = (c.domains && c.domains[0]) || domainByConcept[c.concept_id] || 'general';
      return { ...c, retrievability: Number(r.toFixed(4)), primary_domain: primaryDomain };
    });

  const buckets = new Map();
  for (const card of dueCards) {
    if (!buckets.has(card.primary_domain)) buckets.set(card.primary_domain, []);
    buckets.get(card.primary_domain).push(card);
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => a.retrievability - b.retrievability || String(a.due ?? '').localeCompare(String(b.due ?? '')) || a.id.localeCompare(b.id));
  }

  const domainKeys = [...buckets.keys()].sort((a, b) => {
    const ra = buckets.get(a)[0].retrievability;
    const rb = buckets.get(b)[0].retrievability;
    return ra - rb || a.localeCompare(b);
  });

  const picked = [];
  let idx = 0;
  while (picked.length < dailyCap) {
    let added = false;
    for (const d of domainKeys) {
      const list = buckets.get(d);
      if (idx < list.length) {
        picked.push(list[idx]);
        added = true;
        if (picked.length >= dailyCap) break;
      }
    }
    if (!added) break;
    idx += 1;
  }
  return picked;
}
