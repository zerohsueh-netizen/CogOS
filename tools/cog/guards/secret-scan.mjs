#!/usr/bin/env node
// Scans staged git files (or --all tracked/workspace files) for accidental API tokens or private keys.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ROOT, abs, walk } from '../lib/common.mjs';

const ALL = process.argv.includes('--all');
const PATTERNS = [
  { name: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{24,}\b/ },
  { name: 'github-pat', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ }
];

function targetFiles() {
  if (ALL) return walk('.').filter((f) => !f.startsWith('.git/'));
  try {
    const out = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return out.split('\n').map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

const hits = [];
for (const file of targetFiles()) {
  if (file === 'tools/cog/guards/secret-scan.mjs') continue;
  const fp = abs(file);
  if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) continue;
  let text;
  try {
    text = fs.readFileSync(fp, 'utf8');
  } catch {
    continue;
  }
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const p of PATTERNS) {
      if (p.re.test(lines[i])) hits.push(`${file}:${i + 1} [${p.name}]`);
    }
  }
}

if (hits.length) {
  console.error(`secret-scan blocked potential credential(s):\n  - ${hits.join('\n  - ')}`);
  process.exit(1);
}
if (!process.argv.includes('--quiet')) console.log('secret-scan: OK');
