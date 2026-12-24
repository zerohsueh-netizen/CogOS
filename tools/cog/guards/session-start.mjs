#!/usr/bin/env node
// SessionStart guard: emits a compact Cognitive Brief (due FSRS drills, inbox queue, mastery summary)
// and appends a best-effort canary log line to .harness/canary.log.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ROOT, abs, exists, readJson, loadConfig } from '../lib/common.mjs';
import { pickDueCards } from '../lib/fsrs-core.mjs';
import { detectHost, emitSessionStart, readStdinJson } from '../lib/hook-io.mjs';
import { auditGarden } from '../garden.mjs';
import { readProfileSignals } from '../lib/profile-core.mjs';

const payload = await readStdinJson();
const host = detectHost(process.argv, payload);
const cfg = loadConfig();

const git = (...a) => {
  try {
    return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

try {
  fs.mkdirSync(abs('.harness'), { recursive: true });
  fs.appendFileSync(abs('.harness/canary.log'), JSON.stringify({ ts: new Date().toISOString(), host, event: 'session-start' }) + '\n');
} catch { /* best-effort canary log */ }

const out = [];
const branch = git('rev-parse', '--abbrev-ref', 'HEAD') || 'main (no commits yet)';
const dirty = git('status', '--porcelain').split('\n').filter(Boolean).length;
out.push(`[cogos] Knowledge OS · branch ${branch} · ${dirty} uncommitted file(s)`);

if (exists('state/fsrs-queue.json')) {
  try {
    const queue = readJson('state/fsrs-queue.json');
    const due = pickDueCards(queue.cards ?? [], new Date().toISOString(), { dailyCap: cfg.fsrs?.dailyCap ?? 5 });
    const top = due.slice(0, 3).map((c) => `${c.concept_id}(${c.card_type ?? 'recall'})`).join(', ');
    out.push(`[fsrs] ${due.length} card(s) ready${top ? `: ${top}` : ''}`);
  } catch { /* skip unreadable queue */ }
}

if (exists('inbox')) {
  try {
    const pending = fs.readdirSync(abs('inbox'), { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && e.name !== 'README.md')
      .map((e) => e.name);
    if (pending.length) out.push(`[inbox] ${pending.length} unprocessed item(s): ${pending.slice(0, 3).join(', ')}`);
  } catch { /* skip inbox scan errors */ }
}

if (exists('state/mastery.json')) {
  try {
    const dist = { M0: 0, M1: 0, M2: 0, M3: 0, M4: 0 };
    for (const v of Object.values(readJson('state/mastery.json').concepts ?? {})) {
      if (v?.level && dist[v.level] !== undefined) dist[v.level] += 1;
    }
    out.push(`[mastery] M0:${dist.M0} M1:${dist.M1} M2:${dist.M2} M3:${dist.M3} M4:${dist.M4}`);
  } catch { /* skip unreadable mastery */ }
}

try {
  const sig = readProfileSignals(ROOT, cfg);
  if (sig.active.length >= 5) {
    out.push(`[profile] ${sig.active.length} signal(s) -> run: node tools/cog/profile.mjs digest`);
  }
} catch { /* best-effort profile nudge */ }

try {
  const audit = auditGarden(ROOT, cfg);
  if (audit.issueCount > 0) {
    out.push(`[garden] ${audit.issueCount} hygiene item(s) -> run: node tools/cog/garden.mjs --report`);
  }
} catch { /* best-effort garden check */ }

out.push('Start from AGENTS.md and INDEX.md. Diagnose level before lecturing. Deliver chat-first guided steps (never ask owner to run CLI). Respect anti-IOED & medical redlines.');
emitSessionStart(host, out.join('\n'));
