#!/usr/bin/env node
// Stop hook guard: prevents concluding while dirty governance, knowledge, or state files fail checks.
import { execFileSync } from 'node:child_process';
import { ROOT, loadConfig } from '../lib/common.mjs';
import { detectHost, emitStopDecision, isStopContinuation, readStdinJson } from '../lib/hook-io.mjs';

const payload = await readStdinJson();
const host = detectHost(process.argv, payload);
const cfg = loadConfig();

if (cfg.hooks?.['stop-gate']?.enabled === false || isStopContinuation(payload)) {
  emitStopDecision(host, { block: false });
}

function dirtyFilesList() {
  try {
    const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return out.split('\n').map((l) => l.trimEnd()).filter(Boolean).map((line) => {
      let p = line.slice(3).trim();
      if (p.includes(' -> ')) p = p.split(' -> ').pop().trim();
      return p.replace(/^"|"$/g, '');
    });
  } catch {
    return null;
  }
}

const dirtyFiles = dirtyFilesList();
if (!dirtyFiles || !dirtyFiles.length) {
  emitStopDecision(host, { block: false });
}

const reasons = [];

if (dirtyFiles.some((f) => f === 'AGENTS.md' || (f.startsWith('.agents/') && f !== '.agents/hooks.json'))) {
  try {
    execFileSync(process.execPath, ['tools/cog/sync.mjs', '--check', '--quiet'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    reasons.push('IDE mirrors are out of sync — run: node tools/cog/sync.mjs');
  }
}

if (dirtyFiles.some((f) => (f.startsWith('meta/') || f.startsWith('knowledge/') || f.startsWith('radar/')) && f.endsWith('.md'))) {
  try {
    execFileSync(process.execPath, ['tools/cog/index.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const first = String(e.stderr || e.stdout || '').trim().split('\n')[0];
    reasons.push(`Knowledge index/validation failed (${first || 'stale'}) — run: node tools/cog/index.mjs`);
  }
}

if (dirtyFiles.some((f) => f.startsWith('state/') && !['state/index.json', 'state/graph.json', 'state/dashboard.md'].includes(f))) {
  try {
    execFileSync(process.execPath, ['tools/cog/fsrs.mjs', 'check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const first = String(e.stderr || e.stdout || '').trim().split('\n')[0];
    reasons.push(`State/mastery gate failed: ${first}`);
  }
}

if (dirtyFiles.some((f) => f === 'state/profile-signals.jsonl')) {
  try {
    execFileSync(process.execPath, ['tools/cog/profile.mjs', 'check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const first = String(e.stderr || e.stdout || '').trim().split('\n')[0];
    reasons.push(`Profile signal ledger invalid: ${first}`);
  }
}

if (reasons.length) {
  emitStopDecision(host, { block: true, reason: `[cogos stop-gate] Fix before concluding:\n- ${reasons.join('\n- ')}` });
}
emitStopDecision(host, { block: false });
