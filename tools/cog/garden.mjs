#!/usr/bin/env node
// Anti-entropy cognitive garden patrol & log archiver.
//   --patrol   Attention firewall: 0 stdout when clean; top findings + WIP<=2 proposals when issues exist
//   --report   Always prints structured audit report
//   --archive  Rolls state/session-log.md entries into state/archive/session-log-archive.md when oversized
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, abs, exists, readJson, loadConfig } from './lib/common.mjs';
import { scanKnowledgeRepo } from './lib/graph-core.mjs';

export function auditGarden(rootDir = ROOT, cfg = loadConfig(rootDir)) {
  const findings = [];
  const proposals = [];
  const staleMs = (cfg.garden?.inboxStaleDays ?? 14) * 86_400_000;
  const docSoftBytes = cfg.budgets?.docSoftBytes ?? 16384;
  const nowMs = Date.now();

  // 1. Stale inbox items
  const inboxDir = path.join(rootDir, 'inbox');
  if (fs.existsSync(inboxDir)) {
    for (const e of fs.readdirSync(inboxDir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'README.md' || !e.isFile()) continue;
      const st = fs.statSync(path.join(inboxDir, e.name));
      if (nowMs - st.mtimeMs > staleMs) {
        findings.push({ kind: 'stale-inbox', target: `inbox/${e.name}`, detail: `unprocessed for > ${cfg.garden?.inboxStaleDays ?? 14}d` });
      }
    }
  }

  // 2. Graph orphans & oversized knowledge docs
  const graph = scanKnowledgeRepo(rootDir, cfg);
  for (const oid of graph.orphans) {
    findings.push({ kind: 'orphan-concept', target: oid, detail: '0 links to other concepts/models/sources' });
  }
  for (const d of graph.docs) {
    if (d.path.startsWith('knowledge/') && d.bytes > docSoftBytes) {
      findings.push({ kind: 'oversized-doc', target: d.path, detail: `${d.bytes}B (> ${docSoftBytes}B); consider splitting` });
    }
  }

  // 3. M1 concepts with 0 FSRS cards
  const queue = exists('state/fsrs-queue.json', rootDir) ? readJson('state/fsrs-queue.json', rootDir) : { cards: [] };
  const mastery = exists('state/mastery.json', rootDir) ? readJson('state/mastery.json', rootDir) : { concepts: {} };
  const cardsByConcept = new Set((queue.cards ?? []).map((c) => c.concept_id));
  for (const [cid, m] of Object.entries(mastery.concepts ?? {})) {
    if (m?.level === 'M1' && !cardsByConcept.has(cid)) {
      findings.push({ kind: 'm1-no-card', target: cid, detail: 'stuck at M1 with no FSRS retrieval card' });
    }
  }

  // 4. Stale open proposals in configured proposalsDir
  for (const d of graph.docs.filter((x) => x.kind === 'proposal' && ['draft', 'ready-for-handoff'].includes(String(x.data.status || '')))) {
    const created = Date.parse(String(d.data.created_at || ''));
    if (!Number.isNaN(created) && nowMs - created > staleMs) {
      findings.push({ kind: 'stale-proposal', target: d.path, detail: 'draft proposal waiting for owner verdict' });
    }
  }

  // Proposed WIP <= 2 tasks
  const seenKinds = new Set();
  for (const f of findings) {
    if (proposals.length >= 2) break;
    if (seenKinds.has(f.kind)) continue;
    seenKinds.add(f.kind);
    if (f.kind === 'stale-inbox') proposals.push(`Run ingest-source triage on ${f.target}`);
    else if (f.kind === 'orphan-concept') proposals.push(`Link or prune orphan concept ${f.target}`);
    else if (f.kind === 'm1-no-card') proposals.push(`Add 1 FSRS recall/transfer card for ${f.target}`);
    else if (f.kind === 'oversized-doc') proposals.push(`Split ${f.target} into atomic concepts`);
    else proposals.push(`Review stale proposal ${f.target}`);
  }

  return { issueCount: findings.length, findings, proposals };
}

function archiveSessionLog() {
  const cfg = loadConfig();
  const maxLines = cfg.garden?.sessionLogMaxLines ?? 220;
  const logPath = abs('state/session-log.md');
  if (!fs.existsSync(logPath)) {
    console.log('garden --archive: no state/session-log.md found');
    return;
  }
  const lines = fs.readFileSync(logPath, 'utf8').split(/\r?\n/);
  if (lines.length <= maxLines) {
    console.log(`garden --archive: session-log.md is ${lines.length} lines (<= ${maxLines}), no archive needed`);
    return;
  }
  const keepCount = Math.floor(maxLines * 0.6);
  const older = lines.slice(0, lines.length - keepCount);
  const kept = lines.slice(lines.length - keepCount);
  const archiveFile = abs('state/archive/session-log-archive.md');
  fs.mkdirSync(path.dirname(archiveFile), { recursive: true });
  const header = fs.existsSync(archiveFile) ? '' : '# 会话日志归档\n\n';
  fs.appendFileSync(archiveFile, `${header}${older.join('\n')}\n`, 'utf8');
  fs.writeFileSync(logPath, `<!-- older entries archived to state/archive/session-log-archive.md -->\n${kept.join('\n')}\n`, 'utf8');
  console.log(`garden --archive: moved ${older.length} line(s) to state/archive/session-log-archive.md`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--archive')) {
    archiveSessionLog();
    process.exit(0);
  }
  const audit = auditGarden(ROOT, loadConfig());
  if (args.has('--patrol')) {
    if (audit.issueCount === 0) process.exit(0); // Attention firewall: strictly silent when clean
    console.log(`[garden patrol] ${audit.issueCount} finding(s):`);
    for (const f of audit.findings.slice(0, 6)) console.log(`- [${f.kind}] ${f.target}: ${f.detail}`);
    if (audit.proposals.length) {
      console.log('Proposed Tasks (WIP <= 2):');
      for (const p of audit.proposals) console.log(`- ${p}`);
    }
    process.exit(0);
  }
  console.log(`CogOS Garden Report: ${audit.issueCount} finding(s)`);
  if (!audit.issueCount) console.log('Repository hygiene: clean.');
  else {
    for (const f of audit.findings) console.log(`- [${f.kind}] ${f.target}: ${f.detail}`);
    if (audit.proposals.length) {
      console.log('Top actions (WIP <= 2):');
      for (const p of audit.proposals) console.log(`- ${p}`);
    }
  }
}
