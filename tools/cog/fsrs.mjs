#!/usr/bin/env node
// CLI for FSRS-5 spaced retrieval scheduling, calibration logging & mastery promotion.
// Commands: due | add | review | stats | check
import fs from 'node:fs';
import { ROOT, abs, exists, readJson, writeJson, loadConfig } from './lib/common.mjs';
import { pickDueCards, reviewCard, retrievability } from './lib/fsrs-core.mjs';
import { scanKnowledgeRepo } from './lib/graph-core.mjs';
import { calibrationPath, checkAppendOnly, readCalibrationLedger, validateMasteryGate } from './lib/mastery-core.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'due';
const cfg = loadConfig();

function flag(name, fallback = undefined) {
  for (let i = 1; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3);
  }
  return fallback;
}
const hasFlag = (name) => args.includes(`--${name}`);

const queueFile = 'state/fsrs-queue.json';
const masteryFile = 'state/mastery.json';
const loadQueue = () => (exists(queueFile) ? readJson(queueFile) : { version: 1, cards: [] });
const loadMastery = () => (exists(masteryFile) ? readJson(masteryFile) : { version: 1, concepts: {} });

function domainMap() {
  const g = scanKnowledgeRepo(ROOT, cfg);
  const map = {};
  const conceptIds = new Set();
  for (const d of g.docs) {
    if (d.kind === 'concept') {
      conceptIds.add(d.id);
      map[d.id] = [].concat(d.data.domains ?? [])[0] || 'general';
    }
  }
  return { domainByConcept: map, conceptIds };
}

function nextCardId(cards) {
  let maxN = 0;
  for (const c of cards) {
    const m = /^CARD-(\d+)$/.exec(String(c.id || ''));
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  return `CARD-${String(maxN + 1).padStart(4, '0')}`;
}

if (cmd === 'due') {
  const nowIso = flag('date', new Date().toISOString());
  const limit = Number(flag('limit', cfg.fsrs?.dailyCap ?? 5));
  const queue = loadQueue();
  const { domainByConcept } = domainMap();
  const due = pickDueCards(queue.cards ?? [], nowIso, { dailyCap: limit, domainByConcept });
  if (hasFlag('json')) {
    console.log(JSON.stringify(due, null, 2));
    process.exit(0);
  }
  if (!due.length) {
    console.log('FSRS: no cards due.');
    process.exit(0);
  }
  console.log(`FSRS due (${due.length}, interleaved across domains):`);
  for (const c of due) {
    console.log(`- ${c.id} | ${c.concept_id} | ${c.primary_domain} | ${c.card_type} | R=${c.retrievability} | ${c.prompt}`);
  }
  process.exit(0);
}

if (cmd === 'add') {
  const conceptId = flag('concept');
  const cardType = flag('type', 'recall');
  const prompt = flag('prompt');
  if (!conceptId || !prompt) {
    console.error('Usage: fsrs.mjs add --concept <CON-id> --type <recall|feynman|transfer> --prompt "<text>"');
    process.exit(1);
  }
  if (!['recall', 'feynman', 'transfer'].includes(cardType)) {
    console.error(`Invalid card type "${cardType}" (expected recall|feynman|transfer)`);
    process.exit(1);
  }
  const { domainByConcept, conceptIds } = domainMap();
  if (!conceptIds.has(conceptId)) {
    console.error(`Unknown concept_id "${conceptId}" (must exist in knowledge/concepts/)`);
    process.exit(1);
  }
  const queue = loadQueue();
  const id = nextCardId(queue.cards);
  const nowIso = flag('date', new Date().toISOString());
  const card = {
    id,
    concept_id: conceptId,
    card_type: cardType,
    domains: [domainByConcept[conceptId] || 'general'],
    prompt,
    stability: 0,
    difficulty: 5,
    reps: 0,
    lapses: 0,
    interval_days: 0,
    last_review: null,
    due: nowIso,
    state: 'new'
  };
  queue.cards.push(card);
  writeJson(queueFile, queue);
  console.log(`Added ${id} for ${conceptId} (${cardType})`);
  process.exit(0);
}

if (cmd === 'review') {
  const cardId = flag('card');
  const grade = Number(flag('grade'));
  const confidence = Number(flag('confidence'));
  const mode = flag('mode', 'recall');
  const note = flag('note', '');
  const nowIso = flag('date', new Date().toISOString());

  if (!cardId || ![1, 2, 3, 4].includes(grade) || !Number.isInteger(confidence) || confidence < 1 || confidence > 5) {
    console.error('Usage: fsrs.mjs review --card <CARD-id> --grade <1..4> --confidence <1..5> --mode <recall|feynman|apply|transfer> --note "<summary>"');
    process.exit(1);
  }
  if (!['recall', 'feynman', 'apply', 'transfer', 'pretest'].includes(mode)) {
    console.error(`Invalid mode "${mode}"`);
    process.exit(1);
  }

  const queue = loadQueue();
  const idx = queue.cards.findIndex((c) => c.id === cardId);
  if (idx === -1) {
    console.error(`Card not found: ${cardId}`);
    process.exit(1);
  }
  const updated = reviewCard(queue.cards[idx], grade, nowIso, cfg.fsrs);
  queue.cards[idx] = updated;
  writeJson(queueFile, queue);

  // Ensure unique ISO timestamp in append-only calibration ledger
  const cal = readCalibrationLedger(ROOT);
  let ts = new Date(Date.parse(nowIso)).toISOString();
  const existingTs = new Set(cal.entries.map((e) => e.ts));
  while (existingTs.has(ts)) ts = new Date(Date.parse(ts) + 1).toISOString();
  const entry = { ts, concept_id: updated.concept_id, card_id: updated.id, mode, confidence, grade, note };
  fs.mkdirSync(abs('state'), { recursive: true });
  fs.appendFileSync(calibrationPath(ROOT), JSON.stringify(entry) + '\n', 'utf8');

  // Auto-promote mastery strictly based on verified evidence
  const mastery = loadMastery();
  const cur = mastery.concepts[updated.concept_id] ?? { level: 'M1', last_evidence_ts: null };
  const allActive = [...cal.active, entry];
  const evs = allActive.filter((e) => e.concept_id === updated.concept_id);
  const passM2 = evs.filter((e) => ['recall', 'feynman', 'apply', 'transfer'].includes(e.mode) && e.grade >= 3);
  const passM3 = evs.filter((e) => ['apply', 'transfer'].includes(e.mode) && e.grade >= 3);
  const distinctPassDays = new Set(passM2.map((e) => String(e.ts).slice(0, 10)));
  const maxS = Math.max(...queue.cards.filter((c) => c.concept_id === updated.concept_id).map((c) => Number(c.stability ?? 0)));

  let newLevel = cur.level;
  if (passM3.length >= 1 && distinctPassDays.size >= 2 && maxS >= 30) newLevel = 'M4';
  else if (passM3.length >= 1 && ['M0', 'M1', 'M2'].includes(newLevel)) newLevel = 'M3';
  else if (passM2.length >= 1 && ['M0', 'M1'].includes(newLevel)) newLevel = 'M2';

  mastery.concepts[updated.concept_id] = { level: newLevel, last_evidence_ts: ts };
  writeJson(masteryFile, mastery);

  console.log(`Reviewed ${cardId} (${updated.concept_id}): grade=${grade} conf=${confidence} -> S=${updated.stability}d D=${updated.difficulty} next=${updated.interval_days}d | mastery=${newLevel}`);
  process.exit(0);
}

if (cmd === 'stats') {
  const queue = loadQueue();
  const mastery = loadMastery();
  const cal = readCalibrationLedger(ROOT);
  const gate = validateMasteryGate(mastery, cal.active, queue, null);
  const nowMs = Date.now();
  const avgR = queue.cards.length
    ? queue.cards.reduce((a, c) => a + (!c.reps ? 0 : retrievability(Math.max(0, (nowMs - Date.parse(c.last_review)) / 86_400_000), c.stability)), 0) / queue.cards.length
    : 0;
  console.log(JSON.stringify({
    cards: queue.cards.length,
    avgRetrievabilityNow: Number(avgR.toFixed(3)),
    ...gate.stats,
    warnings: gate.warnings
  }, null, 2));
  process.exit(0);
}

if (cmd === 'check') {
  const queue = loadQueue();
  const mastery = loadMastery();
  const cal = readCalibrationLedger(ROOT);
  const ao = checkAppendOnly(ROOT);
  const { conceptIds } = domainMap();
  const gate = validateMasteryGate(mastery, cal.active, queue, conceptIds);

  const errs = [...cal.errors, ...gate.errors];
  if (ao.changed > 0) errs.push(`state/calibration.jsonl: ${ao.changed} committed historical line(s) were altered or deleted (append-only!)`);
  const seenCardIds = new Set();
  for (const c of queue.cards ?? []) {
    if (!c.id || seenCardIds.has(c.id)) errs.push(`fsrs-queue.json: missing or duplicate card id "${c.id}"`);
    seenCardIds.add(c.id);
    if (!conceptIds.has(c.concept_id)) errs.push(`fsrs-queue.json: card ${c.id} references unknown concept_id "${c.concept_id}"`);
  }
  if (errs.length) {
    console.error(`fsrs check failed:\n  - ${errs.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`fsrs check: OK (${queue.cards.length} cards, ${cal.active.length} calibration events, ${gate.stats.totalTracked} tracked concepts)`);
  process.exit(0);
}

console.error(`Unknown fsrs subcommand "${cmd}". Expected: due | add | review | stats | check`);
process.exit(1);
