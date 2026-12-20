#!/usr/bin/env node
// CLI for CogOS dual-track dynamic learner profile observations (log | digest | check).
import fs from 'node:fs';
import { ROOT, abs, loadConfig } from './lib/common.mjs';
import {
  VALID_SIGNAL_KINDS,
  profileSignalsPath,
  readProfileSignals,
  checkProfileAppendOnly,
  summarizeSignals
} from './lib/profile-core.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'digest';
const cfg = loadConfig();

function flag(name, fallback = undefined) {
  for (let i = 1; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3);
  }
  return fallback;
}

if (cmd === 'log') {
  const kind = flag('kind');
  const domain = flag('domain', 'general');
  const signal = flag('signal', '');
  const evidence = flag('evidence', '');
  const nowIso = flag('date', new Date().toISOString());
  if (!VALID_SIGNAL_KINDS.has(kind) || !signal.trim()) {
    console.error(`Usage: profile.mjs log --kind <${[...VALID_SIGNAL_KINDS].join('|')}> --domain <slug|general> --signal "<text>" [--evidence "<id>"]`);
    process.exit(1);
  }
  const existing = readProfileSignals(ROOT, cfg);
  let ts = new Date(Date.parse(nowIso)).toISOString();
  const seen = new Set(existing.entries.map((e) => e.ts));
  while (seen.has(ts)) ts = new Date(Date.parse(ts) + 1).toISOString();
  const entry = { ts, kind, domain, signal: signal.trim(), ...(evidence ? { evidence } : {}) };
  fs.mkdirSync(abs('state'), { recursive: true });
  fs.appendFileSync(profileSignalsPath(ROOT), JSON.stringify(entry) + '\n', 'utf8');
  console.log(`Logged profile signal (${kind}, ${domain}): ${entry.signal}`);
  process.exit(0);
}

if (cmd === 'digest') {
  const since = flag('since', null);
  const { active, errors } = readProfileSignals(ROOT, cfg);
  if (errors.length) {
    console.error(`profile digest aborted (invalid ledger):\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
  const summary = summarizeSignals(active, since);
  if (args.includes('--write-proposal')) {
    const dest = abs('state/profile-update-proposal.md');
    fs.writeFileSync(dest, summary.markdown, 'utf8');
    console.log(`Wrote state/profile-update-proposal.md (${summary.count} signal(s))`);
  } else {
    process.stdout.write(summary.markdown);
  }
  process.exit(0);
}

if (cmd === 'check') {
  const { active, errors } = readProfileSignals(ROOT, cfg);
  const ao = checkProfileAppendOnly(ROOT);
  const errs = [...errors];
  if (ao.changed > 0) errs.push(`state/profile-signals.jsonl: ${ao.changed} committed historical line(s) were altered or deleted (append-only!)`);
  if (errs.length) {
    console.error(`profile check failed:\n  - ${errs.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`profile check: OK (${active.length} active signal(s))`);
  process.exit(0);
}

console.error(`Unknown profile subcommand "${cmd}". Expected: log | digest | check`);
process.exit(1);
