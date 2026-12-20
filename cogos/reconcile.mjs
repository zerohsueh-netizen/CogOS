#!/usr/bin/env node
// Living-document shape reconciler for CogOS vaults. Never edits owner prose.
//   node cogos/reconcile.mjs detect [--target <dir>] [--json]
//   node cogos/reconcile.mjs plan [--target <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, parseFrontmatter } from '../tools/cog/lib/common.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const norm = (s) => String(s).replace(/\*\*/g, '').replace(/`/g, '').replace(/^\d+(\.\d+)*\.?\s*/, '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim();

export function loadShapes(dir = path.join(HERE, 'shapes')) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

function parseHeadings(text) {
  const headings = [];
  let fence = false;
  const body = String(text).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) headings.push({ level: m[1].length, text: norm(m[2]) });
  }
  return headings;
}

function matchFiles(root, pattern) {
  if (!pattern.includes('*')) {
    const abs = path.join(root, pattern);
    return fs.existsSync(abs) ? [pattern] : [];
  }
  // Supports single segment wildcard like knowledge/domains/*/map.md
  const parts = pattern.split('*');
  const baseDir = path.join(root, parts[0]);
  if (!fs.existsSync(baseDir)) return [];
  const out = [];
  for (const e of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const rel = `${parts[0]}${e.name}${parts[1]}`;
    if (fs.existsSync(path.join(root, rel))) out.push(rel);
  }
  return out.sort();
}

export function detect(root = ROOT, shapes = loadShapes()) {
  const gaps = [];
  const notStarted = [];
  const checked = [];

  for (const shape of shapes) {
    const files = matchFiles(root, shape.path);
    if (!files.length) {
      notStarted.push({ doc: shape.doc, path: shape.path });
      continue;
    }
    for (const rel of files) {
      checked.push(rel);
      const raw = fs.readFileSync(path.join(root, rel), 'utf8');
      const { data } = parseFrontmatter(raw);
      const headings = parseHeadings(raw);
      for (const k of shape.frontMatter ?? []) {
        if (!(k in data)) gaps.push({ doc: shape.doc, path: rel, id: `fm:${k}`, what: `frontmatter missing "${k}"` });
      }
      for (const h of shape.headings ?? []) {
        const cands = [h.text, ...(h.aliases ?? [])].map((x) => norm(x).toLowerCase());
        const hit = headings.some((x) => x.level === h.level && cands.some((c) => x.text.toLowerCase().includes(c)));
        if (!hit) gaps.push({ doc: shape.doc, path: rel, id: `h:${h.level}:${h.text}`, what: `missing H${h.level} heading "${h.text}"` });
      }
    }
  }
  return { checked, gaps, notStarted };
}

export function writePlan(root = ROOT) {
  const defaults = JSON.parse(fs.readFileSync(path.join(root, 'tools/cog/defaults.json'), 'utf8'));
  const res = detect(root);
  const outRel = `state/cogos-reconcile-${defaults.cogosVersion}.md`;
  const lines = [
    `# CogOS Living-Document Reconcile Work Order (v${defaults.cogosVersion})`,
    '',
    `> Checked: ${res.checked.length} file(s) · Gaps: ${res.gaps.length} · Not started: ${res.notStarted.length}`,
    ''
  ];
  if (!res.gaps.length) lines.push('No structural gaps detected.');
  else {
    for (const g of res.gaps) lines.push(`- [ ] \`${g.path}\` — ${g.what} (\`${g.id}\`)`);
  }
  fs.mkdirSync(path.join(root, 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, outRel), lines.join('\n') + '\n', 'utf8');
  return outRel;
}

if (process.argv[1] && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'detect';
  const ti = args.indexOf('--target');
  const target = ti >= 0 ? path.resolve(args[ti + 1]) : ROOT;
  if (cmd === 'plan') {
    console.log(`wrote ${writePlan(target)}`);
  } else {
    const res = detect(target);
    if (args.includes('--json')) console.log(JSON.stringify(res, null, 2));
    else console.log(`reconcile detect: ${res.checked.length} checked, ${res.gaps.length} gap(s), ${res.notStarted.length} not started${res.gaps.length ? '\n' + res.gaps.map((g) => `  - ${g.path}: ${g.what}`).join('\n') : ''}`);
  }
}
