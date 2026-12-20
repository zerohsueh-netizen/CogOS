import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FSRS5_DEFAULT_WEIGHTS,
  initStability,
  initDifficulty,
  nextInterval,
  retrievability,
  reviewCard,
  pickDueCards
} from '../tools/cog/lib/fsrs-core.mjs';

test('retrievability equals 0.9 when elapsedDays == stability', () => {
  for (const s of [0.5, 3, 10, 45, 120]) {
    assert.ok(Math.abs(retrievability(s, s) - 0.9) < 1e-9, `failed for S=${s}`);
  }
});

test('nextInterval round-trips stability at desiredRetention=0.9', () => {
  for (const s of [1, 5, 14, 30, 90]) {
    const ivl = nextInterval(s, 0.9, 365);
    assert.equal(ivl, Math.round(s));
  }
});

test('initial stability and difficulty follow FSRS-5 equations', () => {
  assert.equal(initStability(1), FSRS5_DEFAULT_WEIGHTS[0]);
  assert.equal(initStability(3), FSRS5_DEFAULT_WEIGHTS[2]);
  const w = FSRS5_DEFAULT_WEIGHTS;
  const expectedD1 = Math.min(10, Math.max(1, w[4] - Math.exp(w[5] * 0) + 1));
  const expectedD3 = Math.min(10, Math.max(1, w[4] - Math.exp(w[5] * 2) + 1));
  assert.ok(Math.abs(initDifficulty(1) - expectedD1) < 1e-9);
  assert.ok(Math.abs(initDifficulty(3) - expectedD3) < 1e-9);
  assert.ok(initDifficulty(4) < initDifficulty(1));
});

test('spaced review grows stability, lapse drops stability, same-day uses short-term update', () => {
  const fresh = { id: 'CARD-1', concept_id: 'CON-a', stability: 0, difficulty: 5, reps: 0, lapses: 0, last_review: null, due: '2026-01-01T00:00:00.000Z' };
  const r1 = reviewCard(fresh, 3, '2026-01-01T09:00:00.000Z');
  assert.equal(r1.reps, 1);
  assert.equal(r1.state, 'review');
  assert.ok(r1.stability > 3);

  // Same-day review uses shortTermStability
  const rSame = reviewCard(r1, 4, '2026-01-01T15:00:00.000Z');
  assert.equal(rSame.reps, 2);
  assert.ok(rSame.stability > r1.stability);

  // Spaced review 10 days later with Good grows stability
  const rSpaced = reviewCard(r1, 3, '2026-01-11T09:00:00.000Z');
  assert.ok(rSpaced.stability > r1.stability);

  // Lapse (Again=1) drops or caps stability <= previous and increments lapses
  const rLapse = reviewCard(rSpaced, 1, '2026-02-01T09:00:00.000Z');
  assert.ok(rLapse.stability <= rSpaced.stability);
  assert.equal(rLapse.lapses, 1);
  assert.equal(rLapse.state, 'relearning');
  assert.equal(rLapse.interval_days, 1);
});

test('pickDueCards interleaves round-robin across domains and respects dailyCap', () => {
  const cards = [
    { id: 'C1', concept_id: 'A1', domains: ['d1'], reps: 1, stability: 2, last_review: '2026-01-01T00:00:00Z', due: '2026-01-03T00:00:00Z' },
    { id: 'C2', concept_id: 'A2', domains: ['d1'], reps: 1, stability: 2, last_review: '2026-01-01T00:00:00Z', due: '2026-01-04T00:00:00Z' },
    { id: 'C3', concept_id: 'A3', domains: ['d1'], reps: 1, stability: 2, last_review: '2026-01-01T00:00:00Z', due: '2026-01-05T00:00:00Z' },
    { id: 'C4', concept_id: 'B1', domains: ['d2'], reps: 1, stability: 2, last_review: '2026-01-01T00:00:00Z', due: '2026-01-03T00:00:00Z' },
    { id: 'C5', concept_id: 'C1', domains: ['d3'], reps: 1, stability: 2, last_review: '2026-01-01T00:00:00Z', due: '2026-01-03T00:00:00Z' }
  ];
  const picked = pickDueCards(cards, '2026-01-10T00:00:00Z', { dailyCap: 3 });
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked.map((c) => c.primary_domain)).size, 3);
});
