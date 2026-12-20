import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMasteryGate } from '../tools/cog/lib/mastery-core.mjs';

const CONCEPT_IDS = new Set(['CON-a']);

test('M1 requires no calibration evidence', () => {
  const res = validateMasteryGate({ concepts: { 'CON-a': { level: 'M1' } } }, [], { cards: [] }, CONCEPT_IDS);
  assert.deepEqual(res.errors, []);
});

test('M2 fails without passing recall/feynman evidence and passes with it', () => {
  const failRes = validateMasteryGate({ concepts: { 'CON-a': { level: 'M2' } } }, [], { cards: [] }, CONCEPT_IDS);
  assert.ok(failRes.errors.some((e) => e.includes('claims M2')));

  const passRes = validateMasteryGate(
    { concepts: { 'CON-a': { level: 'M2' } } },
    [{ ts: '2026-12-20T10:00:00Z', concept_id: 'CON-a', mode: 'feynman', confidence: 3, grade: 3, note: 'ok' }],
    { cards: [] },
    CONCEPT_IDS
  );
  assert.deepEqual(passRes.errors, []);
});

test('M3 rejects recall-only evidence and requires apply/transfer pass', () => {
  const recallOnly = validateMasteryGate(
    { concepts: { 'CON-a': { level: 'M3' } } },
    [{ ts: '2026-12-20T10:00:00Z', concept_id: 'CON-a', mode: 'recall', confidence: 4, grade: 4, note: 'ok' }],
    { cards: [] },
    CONCEPT_IDS
  );
  assert.ok(recallOnly.errors.some((e) => e.includes('claims M3')));

  const transferPass = validateMasteryGate(
    { concepts: { 'CON-a': { level: 'M3' } } },
    [{ ts: '2026-12-20T10:00:00Z', concept_id: 'CON-a', mode: 'transfer', confidence: 3, grade: 3, note: 'good' }],
    { cards: [] },
    CONCEPT_IDS
  );
  assert.deepEqual(transferPass.errors, []);
});

test('M4 requires M3 + >=2 distinct pass days + FSRS stability >= 30d', () => {
  const evs = [
    { ts: '2026-12-01T10:00:00Z', concept_id: 'CON-a', mode: 'recall', confidence: 3, grade: 3, note: 'd1' },
    { ts: '2026-12-20T10:00:00Z', concept_id: 'CON-a', mode: 'transfer', confidence: 4, grade: 4, note: 'd2' }
  ];
  const lowS = validateMasteryGate(
    { concepts: { 'CON-a': { level: 'M4' } } },
    evs,
    { cards: [{ concept_id: 'CON-a', stability: 15 }] },
    CONCEPT_IDS
  );
  assert.ok(lowS.errors.some((e) => e.includes('claims M4')));

  const highS = validateMasteryGate(
    { concepts: { 'CON-a': { level: 'M4' } } },
    evs,
    { cards: [{ concept_id: 'CON-a', stability: 32 }] },
    CONCEPT_IDS
  );
  assert.deepEqual(highS.errors, []);
});

test('detects IOED overconfidence bias warning over >=5 events', () => {
  const evs = Array.from({ length: 5 }, (_, i) => ({
    ts: `2026-12-1${i}T10:00:00Z`,
    concept_id: 'CON-a',
    mode: 'recall',
    confidence: 5,
    grade: 2,
    note: 'felt sure but missed'
  }));
  const res = validateMasteryGate({ concepts: { 'CON-a': { level: 'M1' } } }, evs, { cards: [] }, CONCEPT_IDS);
  assert.ok(res.stats.overconfidenceDelta > 0.2);
  assert.ok(res.warnings.some((w) => w.includes('IOED calibration alert')));
});
