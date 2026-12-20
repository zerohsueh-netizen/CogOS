#!/usr/bin/env node
// Progressive-disclosure hybrid query CLI for CogOS.
// Commands: search <kw> [--mode auto|qmd|semantic|fts|basic] | domain <slug> | prereqs <ID> | neighbors <ID> | models | gaps [domain]
import path from 'node:path';
import { ROOT, exists, readJson, loadConfig } from './lib/common.mjs';
import { scanKnowledgeRepo, prereqClosure } from './lib/graph-core.mjs';
import { detectTooling, runQmdSearch, searchSqliteFts } from './lib/tooling.mjs';

const args = process.argv.slice(2);
const [cmd, arg] = args;
const cfg = loadConfig();
const graph = scanKnowledgeRepo(ROOT, cfg);
const mastery = exists('state/mastery.json') ? readJson('state/mastery.json').concepts ?? {} : {};
const lvl = (id) => mastery[id]?.level ?? (id.startsWith('CON-') ? 'M0' : '-');

function flag(name, fallback = undefined) {
  for (let i = 1; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3);
  }
  return fallback;
}

function basicSearch(kw) {
  const q = kw.toLowerCase();
  const scored = [];
  for (const d of graph.docs) {
    let score = 0;
    if (d.id.toLowerCase().includes(q)) score += 10;
    if (d.title.toLowerCase().includes(q)) score += 8;
    if ([].concat(d.data.domains ?? []).some((x) => String(x).toLowerCase().includes(q))) score += 4;
    if (d.body.toLowerCase().includes(q)) score += 2;
    if (score > 0) scored.push({ score, d });
  }
  scored.sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id));
  return scored.slice(0, 10).map(({ d }) => {
    const doms = [].concat(d.data.domains ?? (d.data.domain ? [d.data.domain] : [])).join(',');
    return `${d.id} | ${lvl(d.id)} | ${d.path} | ${d.title} [${doms}] (basic)`;
  });
}

function docByRelPath(rawFile) {
  const norm = String(rawFile || '').replace(/^\.\//, '');
  const rel = path.isAbsolute(norm) ? path.relative(ROOT, norm).split(path.sep).join('/') : norm;
  return graph.docs.find((d) => d.path === rel) || { id: path.posix.basename(rel, '.md'), path: rel, title: rel, data: {} };
}

if (cmd === 'search') {
  const kw = String(arg || '').trim();
  if (!kw) {
    console.error('Usage: query.mjs search <keyword> [--mode auto|qmd|semantic|fts|basic]');
    process.exit(1);
  }
  const mode = flag('mode', 'auto');
  const tools = detectTooling(ROOT, cfg);

  if (mode === 'semantic' || (mode === 'qmd' && tools.qmd.active)) {
    const qMode = mode === 'semantic' ? 'query' : 'search';
    const qRes = runQmdSearch(kw, { mode: qMode, collection: tools.qmd.collection, limit: 10 });
    if (qRes.ok && qRes.hits.length) {
      for (const h of qRes.hits) {
        const d = docByRelPath(h.file);
        console.log(`${d.id} | ${lvl(d.id)} | ${d.path} | ${h.title || d.title} [score=${h.score}] (qmd:${qMode})`);
      }
      process.exit(0);
    }
    if (mode === 'semantic') {
      console.log(`qmd semantic query unavailable (${qRes.error || '0 hits; run: node tools/cog/ingest-tool.mjs qmd-sync --embed'}). Falling back to BM25/basic.`);
    }
  }

  if ((mode === 'auto' || mode === 'qmd') && tools.qmd.active) {
    const qRes = runQmdSearch(kw, { mode: 'search', collection: tools.qmd.collection, limit: 10 });
    if (qRes.ok && qRes.hits.length) {
      for (const h of qRes.hits) {
        const d = docByRelPath(h.file);
        console.log(`${d.id} | ${lvl(d.id)} | ${d.path} | ${h.title || d.title} [score=${h.score}] (qmd)`);
      }
      process.exit(0);
    }
  }

  if ((mode === 'auto' || mode === 'fts') && tools.sqlite3.active && tools.sqlite3.dbExists) {
    const fRes = searchSqliteFts(ROOT, kw, tools.sqlite3.dbPath, 10);
    if (fRes.ok && fRes.hits.length) {
      for (const h of fRes.hits) {
        console.log(`${h.id} | ${lvl(h.id)} | ${h.path} | ${h.title} [${h.domains || ''}] (fts5)`);
      }
      process.exit(0);
    }
  }

  const hits = basicSearch(kw);
  if (!hits.length) {
    console.log(`No matches for "${kw}".`);
    process.exit(0);
  }
  hits.forEach((line) => console.log(line));
  process.exit(0);
}

if (cmd === 'domain') {
  if (!arg || !cfg.domains.includes(arg)) {
    console.error(`Usage: query.mjs domain <slug>\nValid domains: ${cfg.domains.join(', ')}`);
    process.exit(1);
  }
  const cov = graph.domainCoverage[arg];
  console.log(`Domain: ${arg} | map: ${cov?.mapPath ?? '(none)'}`);
  const items = graph.docs.filter((d) => [].concat(d.data.domains ?? []).includes(arg)).sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  for (const d of items) console.log(`- [${d.kind}] ${d.id} (${lvl(d.id)}) · ${d.title} -> ${d.path}`);
  if (!items.length) console.log('(no concepts/models/sources linked to this domain yet)');
  process.exit(0);
}

if (cmd === 'prereqs') {
  if (!arg || !graph.nodesById.has(arg)) {
    console.error(`Unknown document id: ${arg || '(missing)'}`);
    process.exit(1);
  }
  const chain = prereqClosure(graph, arg);
  const target = graph.nodesById.get(arg);
  console.log(`Target: ${arg} (${lvl(arg)}) · ${target.title}`);
  if (!chain.length) {
    console.log('Prerequisites: (none — entry/threshold node)');
    process.exit(0);
  }
  console.log('Prerequisite chain (learn first -> later):');
  for (const pid of chain) {
    const pdoc = graph.nodesById.get(pid);
    console.log(`- ${pid} (${lvl(pid)}) · ${pdoc?.title ?? pid} -> ${pdoc?.path ?? '?'}`);
  }
  process.exit(0);
}

if (cmd === 'neighbors') {
  if (!arg || !graph.nodesById.has(arg)) {
    console.error(`Unknown document id: ${arg || '(missing)'}`);
    process.exit(1);
  }
  const out = graph.edges.filter((e) => e.from === arg);
  const inc = graph.edges.filter((e) => e.to === arg);
  console.log(`Neighbors of ${arg}:\n  Outgoing:`);
  for (const e of out) console.log(`    -[${e.kind}]-> ${e.to} (${lvl(e.to)})`);
  if (!out.length) console.log('    (none)');
  console.log('  Incoming:');
  for (const e of inc) console.log(`    <-[${e.kind}]- ${e.from} (${lvl(e.from)})`);
  if (!inc.length) console.log('    (none)');
  process.exit(0);
}

if (cmd === 'models') {
  const mods = graph.docs.filter((d) => d.kind === 'model').sort((a, b) => a.id.localeCompare(b.id));
  if (!mods.length) { console.log('(no cross-domain models yet)'); process.exit(0); }
  for (const m of mods) console.log(`${m.id} | ${m.title} | domains: ${[].concat(m.data.domains ?? []).join(', ')} | ${m.path}`);
  process.exit(0);
}

if (cmd === 'gaps') {
  const filterDom = arg || null;
  const concepts = graph.docs.filter((d) => {
    if (d.kind !== 'concept') return false;
    if (filterDom && ![].concat(d.data.domains ?? []).includes(filterDom)) return false;
    return ['M0', 'M1'].includes(lvl(d.id));
  });
  if (!concepts.length) { console.log('No M0/M1 concepts found.'); process.exit(0); }
  console.log(`Unmastered concepts (M0/M1)${filterDom ? ` in ${filterDom}` : ''}:`);
  for (const c of concepts) console.log(`- ${c.id} (${lvl(c.id)}) · ${c.title} [${[].concat(c.data.domains ?? []).join(', ')}]`);
  process.exit(0);
}

console.error('Usage: query.mjs <search|domain|prereqs|neighbors|models|gaps> [arg]');
process.exit(1);
