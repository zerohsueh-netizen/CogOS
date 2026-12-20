#!/usr/bin/env node
// PreToolUse guard shared by IDEs: blocks direct edits to generated files and asks before protected paths.
import { ROOT, loadConfig, matchesAny } from '../lib/common.mjs';
import { detectHost, emitPreToolDecision, extractPaths, readStdinJson } from '../lib/hook-io.mjs';

const payload = await readStdinJson();
const host = detectHost(process.argv, payload);
const cfg = loadConfig();
const normalized = extractPaths(payload, { rootDir: ROOT });

const generatedHits = [];
const protectedHits = [];

for (const f of normalized) {
  if (matchesAny(cfg.generatedGlobs, f)) generatedHits.push(f);
  else if (matchesAny(cfg.protectedPaths, f)) protectedHits.push(f);
}

if (generatedHits.length) {
  emitPreToolDecision(host, {
    decision: 'deny',
    reason: `Blocked: ${generatedHits.join(', ')} is generated. Edit the source and run node tools/cog/sync.mjs or node tools/cog/index.mjs.`
  });
}

if (protectedHits.length && process.env.COGOS_ALLOW_PROTECTED !== '1') {
  emitPreToolDecision(host, {
    decision: 'ask',
    reason: `Protected path(s) require owner confirmation: ${protectedHits.join(', ')}.`
  });
}

emitPreToolDecision(host, { decision: 'allow' });
