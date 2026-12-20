#!/usr/bin/env node
// CogOS health check: 19 deterministic validations covering harness, graph, FSRS mastery gate,
// profile ledger, 6-class ownership, zero-leak portability, optional tooling, reconcile & context budget.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ROOT, abs, exists, read, readJson, loadConfig, parseFrontmatter, walk, lstat, matchesAny, validateManagedRegions } from './lib/common.mjs';
import { auditHarnessAuthoring } from './lib/authoring-lint.mjs';
import { detectTooling } from './lib/tooling.mjs';
import { ADAPTERS } from './adapters/index.mjs';

const QUIET = process.argv.includes('--quiet');
const BUDGET = process.argv.includes('--budget');
const cfg = loadConfig();
const results = [];
const ok = (m) => results.push(['ok', m]);
const warn = (m) => results.push(['warn', m]);
const fail = (m) => results.push(['fail', m]);

// 1. AGENTS.md budget + local links + managed regions
if (!exists('AGENTS.md')) fail('AGENTS.md missing');
else {
  const t = read('AGENTS.md');
  const lines = t.split('\n').length;
  const bytes = Buffer.byteLength(t, 'utf8');
  if (lines > cfg.budgets.agentsMdMaxLines) fail(`AGENTS.md has ${lines} lines (> ${cfg.budgets.agentsMdMaxLines})`);
  else if (bytes > cfg.budgets.agentsMdMaxBytes) fail(`AGENTS.md is ${bytes} bytes (> ${cfg.budgets.agentsMdMaxBytes})`);
  else ok(`AGENTS.md within budget (${lines} lines, ${bytes}B)`);
  for (const m of t.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)) {
    const target = m[1].split('#')[0];
    if (target && !exists(target)) fail(`AGENTS.md links to missing file: ${target}`);
  }
  const regionErrs = validateManagedRegions(t, 'html');
  if (regionErrs.length) fail(`AGENTS.md managed regions: ${regionErrs.join('; ')}`);
  else ok('AGENTS.md managed regions valid');
}

// 2. Skills compliance
const skillsDir = '.agents/skills';
const skillNames = exists(skillsDir) ? fs.readdirSync(abs(skillsDir), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];
for (const name of skillNames) {
  const f = `${skillsDir}/${name}/SKILL.md`;
  if (!exists(f)) { fail(`${f} missing`); continue; }
  const { data, body, hasFrontmatter } = parseFrontmatter(read(f));
  const errs = [];
  if (!hasFrontmatter) errs.push('no front matter');
  if (data.name !== name) errs.push(`name "${data.name}" != dir "${name}"`);
  if (!data.description || String(data.description).length > 1024) errs.push('description required <=1024 chars');
  if (body.split('\n').length > cfg.budgets.skillMdMaxLines) errs.push(`body > ${cfg.budgets.skillMdMaxLines} lines`);
  for (const m of body.matchAll(/\]\((?!https?:|#)([^)\s]+)\)/g)) {
    if (!exists(`${skillsDir}/${name}/${m[1].split('#')[0]}`)) errs.push(`broken link: ${m[1]}`);
  }
  errs.length ? fail(`skill ${name}: ${errs.join('; ')}`) : ok(`skill ${name}`);
}

// 3. Rules compliance
if (exists('.agents/rules')) {
  for (const f of fs.readdirSync(abs('.agents/rules')).filter((n) => n.endsWith('.md')).sort()) {
    const p = `.agents/rules/${f}`;
    const text = read(p);
    const { data, hasFrontmatter } = parseFrontmatter(text);
    const errs = [];
    if (!hasFrontmatter) errs.push('missing front matter');
    if (!['always_on', 'glob', 'model_decision', 'manual'].includes(data.trigger)) errs.push('invalid trigger');
    if (Array.isArray(data.globs)) errs.push('globs must be comma-separated string (Antigravity rejects YAML list)');
    if (data.trigger === 'glob' && !(data.globs || data.paths)) errs.push('glob trigger requires globs');
    if (!data.description) errs.push('description required');
    if (text.split('\n').length > cfg.budgets.ruleMaxLines) errs.push(`lines > ${cfg.budgets.ruleMaxLines}`);
    if (Buffer.byteLength(text, 'utf8') > cfg.budgets.ruleMaxBytes) errs.push(`bytes > ${cfg.budgets.ruleMaxBytes}`);
    errs.length ? fail(`rule ${f}: ${errs.join('; ')}`) : ok(`rule ${f}`);
  }
}

// 4. Subagents compliance
const validCaps = new Set(['read', 'search', 'exec', 'write']);
if (exists('.agents/agents')) {
  for (const f of fs.readdirSync(abs('.agents/agents')).filter((n) => n.endsWith('.md')).sort()) {
    const base = f.replace(/\.md$/, '');
    const { data, body, hasFrontmatter } = parseFrontmatter(read(`.agents/agents/${f}`));
    const errs = [];
    if (!hasFrontmatter) errs.push('missing front matter');
    if (data.name !== base) errs.push(`name "${data.name}" != "${base}"`);
    if (!data.description) errs.push('description required');
    for (const c of Array.isArray(data.capabilities) ? data.capabilities : []) {
      if (!validCaps.has(c)) errs.push(`invalid capability "${c}"`);
    }
    if (body.split('\n').length > cfg.budgets.skillMdMaxLines) errs.push('body too long');
    errs.length ? fail(`subagent ${base}: ${errs.join('; ')}`) : ok(`subagent ${base}`);
  }
}

// 5. IDE mirrors synced
try {
  execFileSync(process.execPath, ['tools/cog/sync.mjs', '--check', '--quiet'], { cwd: ROOT, stdio: 'pipe' });
  ok('generated IDE mirrors match sources');
} catch (e) {
  fail('mirrors out of sync: ' + String(e.stderr || e.message).trim().split('\n')[0]);
}

// 6. Hook JSON files & guard script existence
{
  const hookFiles = [...new Set(ADAPTERS.flatMap((a) => a.hookFiles ?? []))];
  const errs = [];
  for (const hf of hookFiles) {
    if (!exists(hf)) continue;
    try {
      const raw = read(hf);
      JSON.parse(raw);
      for (const m of raw.matchAll(/tools\/cog\/guards\/([A-Za-z0-9._-]+\.mjs)/g)) {
        if (!exists(`tools/cog/guards/${m[1]}`)) errs.push(`${hf} references missing guard ${m[1]}`);
      }
    } catch (e) {
      errs.push(`${hf}: invalid JSON (${e.message})`);
    }
  }
  errs.length ? fail(`hooks: ${errs.join('; ')}`) : ok('IDE hook configs valid & guards present');
}

// 7. Knowledge graph index & schema check
try {
  const out = execFileSync(process.execPath, ['tools/cog/index.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  ok(out);
} catch (e) {
  fail('index/graph check: ' + String(e.stderr || e.stdout || e.message).trim().split('\n').slice(0, 4).join(' | '));
}

// 8. FSRS queue, append-only calibration ledger & mastery gate
try {
  const out = execFileSync(process.execPath, ['tools/cog/fsrs.mjs', 'check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  ok(out);
} catch (e) {
  fail('fsrs/mastery check: ' + String(e.stderr || e.stdout || e.message).trim().split('\n').slice(0, 4).join(' | '));
}

// 9. Constitution & enabled pack invariants (conditional medicalSafety pack)
{
  const reqFiles = ['meta/constitution/constitution.md'];
  if (cfg.packs?.medicalSafety?.enabled) reqFiles.push('.agents/rules/medical-safety.md');
  const missing = reqFiles.filter((f) => !exists(f));
  if (missing.length) fail(`constitution/pack invariants missing: ${missing.join(', ')}`);
  else ok(`constitution & enabled packs valid (medicalSafety=${Boolean(cfg.packs?.medicalSafety?.enabled)}, repoRadar=${Boolean(cfg.packs?.repoRadar?.enabled)})`);
}

// 10. Git hooks wiring
try {
  const hp = execFileSync('git', ['config', '--get', 'core.hooksPath'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  hp === 'tools/githooks' ? ok('git hooks installed') : warn(`core.hooksPath is "${hp}" (run: npm run hooks:install)`);
} catch {
  warn('git hooks not installed (run: npm run hooks:install)');
}

// 11. Context budget accounting
{
  const bytes = (t) => Buffer.byteLength(t, 'utf8');
  const fixed = [];
  const bodies = [];
  if (exists('AGENTS.md')) fixed.push(['AGENTS.md', bytes(read('AGENTS.md'))]);
  for (const name of skillNames) {
    const f = `${skillsDir}/${name}/SKILL.md`;
    if (!exists(f)) continue;
    const { data, body } = parseFrontmatter(read(f));
    fixed.push([`skill:${name} (meta)`, bytes(String(data.name ?? '')) + bytes(String(data.description ?? ''))]);
    bodies.push([name, bytes(body)]);
  }
  if (exists('.agents/rules')) {
    for (const f of fs.readdirSync(abs('.agents/rules')).filter((n) => n.endsWith('.md')).sort()) {
      const text = read(`.agents/rules/${f}`);
      if (parseFrontmatter(text).data.trigger === 'always_on') fixed.push([`rule:${f} (always_on)`, bytes(text)]);
    }
  }
  const total = fixed.reduce((a, [, n]) => a + n, 0);
  const soft = cfg.budgets.alwaysOnSoftBytes ?? 16384;
  ok(`context fixed per session: ${total}B (soft limit ${soft}B)`);
  if (total > soft) warn(`fixed context ${total}B exceeds soft limit ${soft}B`);
  if (BUDGET) {
    console.log('Context budget breakdown (bytes):');
    for (const [k, v] of [...fixed].sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(6)}  ${k}`);
    console.log('  on-demand skill bodies:');
    for (const [k, v] of [...bodies].sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(6)}  skill:${k}`);
    console.log('');
  }
}

// 12. Harness authoring hygiene
{
  const { findings } = auditHarnessAuthoring(ROOT, cfg);
  if (!findings.length) ok('authoring hygiene: clean');
  else findings.forEach((x) => warn(`${x.file} [${x.rule}]: ${x.message}`));
}

// 13. Canary rule present
exists('.agents/rules/canary.md') ? ok('canary rule present') : fail('canary rule missing');

// 14. Six-class file ownership (cogos-manifest.json)
if (exists('.agents/cogos-manifest.json')) {
  const man = readJson('.agents/cogos-manifest.json');
  const classes = { core: man.core ?? [], packs: man.packs ?? [], template: man.template ?? [], shared: man.shared ?? [], vault: man.vault ?? [] };
  let files = [];
  try {
    files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
  } catch {
    files = walk('.');
  }
  const unclassified = [];
  const doubled = [];
  let n = 0;
  for (const f of files) {
    if (!lstat(f)) continue;
    n += 1;
    if (matchesAny(cfg.generatedGlobs ?? [], f) || f === '.agents/cogos-install.json') continue;
    const hit = Object.entries(classes).filter(([, globs]) => matchesAny(globs, f)).map(([k]) => k);
    if (hit.length === 0) unclassified.push(f);
    else if (hit.length > 1) doubled.push(`${f} (${hit.join(' + ')})`);
  }
  if (unclassified.length) fail(`unclassified file(s) in cogos-manifest.json: ${unclassified.slice(0, 10).join(', ')}`);
  if (doubled.length) fail(`doubly classified file(s) in cogos-manifest.json: ${doubled.slice(0, 10).join(', ')}`);
  if (!unclassified.length && !doubled.length) ok(`file ownership: all ${n} files classified uniquely`);

  // 15. Zero-leak portability check (core, packs, template must not contain owner.terms)
  const terms = (cfg.owner?.terms ?? []).map((t) => String(t).toLowerCase()).filter(Boolean);
  const portableGlobs = [...(man.core ?? []), ...(man.packs ?? []), ...(man.template ?? [])];
  const leakExempt = man.leakExempt ?? [];
  const leaks = [];
  if (terms.length) {
    for (const f of files) {
      if (!lstat(f) || lstat(f).isSymbolicLink()) continue;
      if (!matchesAny(portableGlobs, f) || matchesAny(leakExempt, f)) continue;
      const text = read(f).toLowerCase();
      for (const term of terms) {
        if (text.includes(term)) leaks.push(`${f} mentions "${term}"`);
      }
    }
  }
  leaks.length ? fail(`zero-leak portability failed: ${leaks.slice(0, 8).join('; ')}`) : ok('zero-leak portability: clean');
}

// 16. Profile signal ledger check
try {
  const out = execFileSync(process.execPath, ['tools/cog/profile.mjs', 'check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  ok(out);
} catch (e) {
  fail('profile check: ' + String(e.stderr || e.stdout || e.message).trim().split('\n')[0]);
}

// 17. Optional tooling status + gitignore hygiene
{
  const t = detectTooling(ROOT, cfg);
  const active = Object.entries(t).filter(([, v]) => v.active).map(([k]) => k);
  ok(`optional tooling active: ${active.join(', ') || '(zero-dep fallback)'}`);
  if (t.graphify.outExists && !t.graphify.ignoredInGit) {
    fail(`${t.graphify.outDir}/ exists without .gitignore coverage`);
  }
}

// 18. Unresolved upgrade conflicts (*.cogos-incoming)
{
  const incoming = walk('.').filter((f) => f.endsWith('.cogos-incoming'));
  if (incoming.length) fail(`unresolved upgrade conflict(s): ${incoming.join(', ')}`);
  else ok('no unresolved upgrade conflicts');
}

// 19. Living-document shape reconcile preview (informational only)
if (cfg.reconcile?.enabled !== false && exists('cogos/reconcile.mjs') && exists('cogos/shapes')) {
  try {
    const rec = await import(pathToFileURL(abs('cogos/reconcile.mjs')).href);
    const res = rec.detect(ROOT);
    ok(`living-doc shapes: ${res.checked.length} checked, ${res.gaps.length} gap(s)`);
  } catch (e) {
    warn(`reconcile preview skipped: ${String(e.message).split('\n')[0]}`);
  }
}

let failed = 0;
let warnings = 0;
for (const [lvl, msg] of results) {
  if (lvl === 'fail') failed++;
  if (lvl === 'warn') warnings++;
  if (QUIET && lvl === 'ok') continue;
  console.log(`${lvl === 'ok' ? '✔' : lvl === 'warn' ? '⚠' : '✖'} ${msg}`);
}
console.log(failed ? `\ncog doctor: ${failed} failure(s), ${warnings} warning(s)` : `\ncog doctor: all checks passed (${warnings} warning(s))`);
process.exit(failed ? 1 : 0);
