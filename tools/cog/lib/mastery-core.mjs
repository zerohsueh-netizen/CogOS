// Mastery evidence gate & append-only calibration ledger validator (anti-IOED / anti-self-deception).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const VALID_LEVELS = new Set(['M0', 'M1', 'M2', 'M3', 'M4']);
const VALID_MODES = new Set(['recall', 'feynman', 'apply', 'transfer', 'pretest']);
const M2_MODES = new Set(['recall', 'feynman', 'apply', 'transfer']);
const M3_MODES = new Set(['apply', 'transfer']);

export function calibrationPath(rootDir) {
  return path.join(rootDir, 'state/calibration.jsonl');
}

export function readCalibrationLedger(rootDir) {
  const fp = calibrationPath(rootDir);
  if (!fs.existsSync(fp)) return { entries: [], active: [], errors: [] };
  const raw = fs.readFileSync(fp, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const entries = [];
  const errors = [];
  const seenTs = new Set();
  const superseded = new Set();

  lines.forEach((line, idx) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (e) {
      errors.push(`state/calibration.jsonl:${idx + 1}: invalid JSON (${e.message})`);
      return;
    }
    if (!obj || typeof obj !== 'object') {
      errors.push(`state/calibration.jsonl:${idx + 1}: entry must be an object`);
      return;
    }
    if (!obj.ts || Number.isNaN(Date.parse(obj.ts))) {
      errors.push(`state/calibration.jsonl:${idx + 1}: missing/invalid ISO "ts"`);
    } else if (seenTs.has(obj.ts)) {
      errors.push(`state/calibration.jsonl:${idx + 1}: duplicate "ts" (${obj.ts})`);
    } else {
      seenTs.add(obj.ts);
    }
    if (!obj.concept_id || typeof obj.concept_id !== 'string') {
      errors.push(`state/calibration.jsonl:${idx + 1}: missing "concept_id"`);
    }
    if (!VALID_MODES.has(obj.mode)) {
      errors.push(`state/calibration.jsonl:${idx + 1}: invalid mode "${obj.mode}"`);
    }
    if (!Number.isInteger(obj.confidence) || obj.confidence < 1 || obj.confidence > 5) {
      errors.push(`state/calibration.jsonl:${idx + 1}: confidence must be integer 1..5`);
    }
    if (!Number.isInteger(obj.grade) || obj.grade < 1 || obj.grade > 4) {
      errors.push(`state/calibration.jsonl:${idx + 1}: grade must be integer 1..4`);
    }
    if (typeof obj.note !== 'string') {
      errors.push(`state/calibration.jsonl:${idx + 1}: note must be a string`);
    }
    if (obj.supersedes) superseded.add(String(obj.supersedes));
    entries.push(obj);
  });

  const active = entries.filter((e) => !superseded.has(String(e.ts)));
  return { entries, active, errors };
}

/** Verifies committed historical lines in state/calibration.jsonl were never altered or deleted. */
export function checkAppendOnly(rootDir) {
  let committed;
  try {
    committed = execFileSync('git', ['show', 'HEAD:state/calibration.jsonl'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch {
    return { changed: 0 }; // no HEAD commit yet, or file not yet tracked
  }
  const oldLines = committed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!oldLines.length) return { changed: 0 };
  const fp = calibrationPath(rootDir);
  if (!fs.existsSync(fp)) return { changed: oldLines.length };
  const curLines = fs.readFileSync(fp, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
  let changed = 0;
  for (let i = 0; i < oldLines.length; i++) {
    if (curLines[i] !== oldLines[i]) changed += 1;
  }
  return { changed };
}

export function validateMasteryGate(masteryObj, activeCalibration = [], fsrsQueue = { cards: [] }, conceptIds = null) {
  const errors = [];
  const warnings = [];
  const levelDist = { M0: 0, M1: 0, M2: 0, M3: 0, M4: 0 };
  const concepts = masteryObj?.concepts ?? {};
  const cards = fsrsQueue?.cards ?? [];

  const calByConcept = new Map();
  for (const ev of activeCalibration) {
    if (!calByConcept.has(ev.concept_id)) calByConcept.set(ev.concept_id, []);
    calByConcept.get(ev.concept_id).push(ev);
  }
  const maxStabilityByConcept = new Map();
  for (const c of cards) {
    const prev = maxStabilityByConcept.get(c.concept_id) ?? 0;
    const s = Number(c.stability ?? 0);
    if (s > prev) maxStabilityByConcept.set(c.concept_id, s);
  }

  for (const [cid, entry] of Object.entries(concepts)) {
    if (conceptIds && !conceptIds.has(cid)) {
      errors.push(`mastery.json: unknown concept_id "${cid}" (no matching file in knowledge/concepts/)`);
    }
    const lvl = entry?.level;
    if (!VALID_LEVELS.has(lvl)) {
      errors.push(`mastery.json: invalid level "${lvl}" for "${cid}"`);
      continue;
    }
    levelDist[lvl] += 1;
    const evs = calByConcept.get(cid) || [];
    const passM2 = evs.filter((e) => M2_MODES.has(e.mode) && e.grade >= 3);
    const passM3 = evs.filter((e) => M3_MODES.has(e.mode) && e.grade >= 3);
    const distinctPassDays = new Set(passM2.map((e) => String(e.ts).slice(0, 10)));
    const maxS = maxStabilityByConcept.get(cid) ?? 0;

    if (lvl === 'M2' && passM2.length < 1) {
      errors.push(`mastery gate failed: "${cid}" claims M2 without passing recall/feynman/apply/transfer evidence in state/calibration.jsonl`);
    }
    if (lvl === 'M3' && passM3.length < 1) {
      errors.push(`mastery gate failed: "${cid}" claims M3 without passing apply/transfer evidence in state/calibration.jsonl`);
    }
    if (lvl === 'M4') {
      if (passM3.length < 1 || distinctPassDays.size < 2 || maxS < 30) {
        errors.push(
          `mastery gate failed: "${cid}" claims M4 (requires M3 apply/transfer + >=2 distinct pass days + FSRS stability >= 30d; got m3=${passM3.length}, days=${distinctPassDays.size}, S=${maxS})`
        );
      }
    }
  }

  // Calibration metrics (IOED detection)
  const totalEvents = activeCalibration.length;
  let avgConfidenceNorm = 0;
  let passRate = 0;
  let overconfidenceDelta = 0;
  if (totalEvents > 0) {
    avgConfidenceNorm = activeCalibration.reduce((a, e) => a + (e.confidence - 1) / 4, 0) / totalEvents;
    passRate = activeCalibration.filter((e) => e.grade >= 3).length / totalEvents;
    overconfidenceDelta = avgConfidenceNorm - passRate;
    if (totalEvents >= 5 && overconfidenceDelta > 0.2) {
      warnings.push(
        `IOED calibration alert: avg confidence ${(avgConfidenceNorm * 100).toFixed(0)}% vs pass rate ${(passRate * 100).toFixed(0)}% (delta +${(overconfidenceDelta * 100).toFixed(0)}%)`
      );
    }
  }

  return {
    errors,
    warnings,
    stats: {
      levelDist,
      totalTracked: Object.keys(concepts).length,
      totalEvents,
      avgConfidenceNorm: Number(avgConfidenceNorm.toFixed(3)),
      passRate: Number(passRate.toFixed(3)),
      overconfidenceDelta: Number(overconfidenceDelta.toFixed(3))
    }
  };
}
