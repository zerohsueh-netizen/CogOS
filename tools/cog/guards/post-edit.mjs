#!/usr/bin/env node
// PostToolUse guard: instant feedback when governance, knowledge, or state files are edited.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ROOT, abs, loadConfig } from '../lib/common.mjs';
import { detectHost, emitPostToolFeedback, extractPaths, readStdinJson } from '../lib/hook-io.mjs';

const payload = await readStdinJson();
const host = detectHost(process.argv, payload);
const cfg = loadConfig();

if (payload?.error || cfg.hooks?.['post-edit']?.enabled === false) {
  emitPostToolFeedback(host, { summary: '', hasErrors: false });
}

const files = extractPaths(payload, { rootDir: ROOT });
if (!files.length) {
  emitPostToolFeedback(host, { summary: '', hasErrors: false });
}

const hints = [];
let hasErrors = false;

const touchedGov = files.some((f) =>
  f === 'AGENTS.md' ||
  ((f.startsWith('.agents/rules/') || f.startsWith('.agents/skills/') || f.startsWith('.agents/agents/') || f === '.agents/cog.config.json') && f !== '.agents/hooks.json')
);
if (touchedGov) hints.push('Governance source edited — run: node tools/cog/sync.mjs');

const touchedKnowledge = files.some((f) =>
  (f.startsWith('meta/') || f.startsWith('knowledge/') || f.startsWith('radar/')) && f.endsWith('.md')
);
if (touchedKnowledge) {
  try {
    execFileSync(process.execPath, ['tools/cog/index.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const first = String(e.stderr || e.stdout || '').trim().split('\n').slice(0, 2).join(' | ');
    hints.push(`Knowledge index/schema check: ${first || 'run: node tools/cog/index.mjs'}`);
    if (/missing|invalid|unregistered|duplicate|cycle|analogy|cross-domain|does not resolve/i.test(first)) hasErrors = true;
  }
}

const touchedState = files.some((f) => f.startsWith('state/') && !['state/index.json', 'state/graph.json', 'state/dashboard.md'].includes(f));
if (touchedState) {
  try {
    execFileSync(process.execPath, ['tools/cog/fsrs.mjs', 'check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const first = String(e.stderr || e.stdout || '').trim().split('\n').slice(0, 2).join(' | ');
    hints.push(`State/mastery gate check failed: ${first}`);
    hasErrors = true;
  }
}

try {
  fs.mkdirSync(abs('.harness'), { recursive: true });
  fs.writeFileSync(abs('.harness/last-post-edit.json'), JSON.stringify({ ts: new Date().toISOString(), host, files, hints, hasErrors }, null, 2) + '\n');
} catch { /* best-effort diagnostic cache */ }

const summary = hints.length ? `[cogos post-edit]\n${hints.map((h) => `${hasErrors ? '✖' : 'ℹ'} ${h}`).join('\n')}` : '';
emitPostToolFeedback(host, { summary, hasErrors });
