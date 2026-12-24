#!/usr/bin/env node
// Strictly READ-ONLY bridge to an optional external repository configured in packs.repoRadar.
// Never creates, modifies, or deletes anything outside this vault.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, abs, loadConfig, parseFrontmatter } from './lib/common.mjs';

const VALID_PROP_STATUSES = new Set(['draft', 'ready-for-handoff', 'adopted', 'rejected-after-spike', 'deferred']);

const args = process.argv.slice(2);
const cmd = args[0] || 'status';
const cfg = loadConfig();
const radar = cfg.packs?.repoRadar ?? { enabled: false, repoName: '', repoPath: '', proposalsDir: 'radar' };
const proposalsDirRel = String(radar.proposalsDir || 'radar').replace(/^\/+|\/+$/g, '');
const externalRoot = radar.repoPath ? path.resolve(ROOT, radar.repoPath) : '';

function configuredContextRepos() {
  const list = Array.isArray(cfg.contextRepos) ? cfg.contextRepos : [];
  if (list.length) {
    return list.filter((r) => r && r.path).map((r) => ({
      id: String(r.id || r.name || 'repo').toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      name: String(r.name || r.id || 'external'),
      path: path.resolve(ROOT, String(r.path)),
      role: String(r.role || 'reference'),
      confidential: Boolean(r.confidential),
      readOnly: true
    }));
  }
  if (radar.enabled && externalRoot) {
    return [{
      id: String(radar.repoName || 'radar').toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      name: String(radar.repoName || 'external'),
      path: externalRoot,
      role: 'radar-reference',
      confidential: false,
      readOnly: true
    }];
  }
  return [];
}

function listTopDirs(dirAbs) {
  if (!dirAbs || !fs.existsSync(dirAbs)) return [];
  try {
    return fs.readdirSync(dirAbs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

function findChangelog(repoRoot) {
  const direct = [path.join(repoRoot, 'CHANGELOG.md'), path.join(repoRoot, 'docs', 'CHANGELOG.md')];
  for (const cand of direct) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  for (const sub of listTopDirs(repoRoot)) {
    const cand = path.join(repoRoot, sub, 'CHANGELOG.md');
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}

function parseChangelogReleases(raw, limit = 12) {
  const lines = String(raw || '').split(/\r?\n/);
  const releases = [];
  let current = null;
  for (const line of lines) {
    const h = /^##\s+(.+)$/.exec(line);
    if (h) {
      if (current) releases.push(current);
      current = { heading: h[1].trim(), bullets: [] };
      continue;
    }
    if (current) {
      const b = /^\s*[-*]\s+(.+)$/.exec(line);
      if (b) current.bullets.push(b[1].trim());
    }
  }
  if (current) releases.push(current);
  return releases.slice(0, Math.max(1, Number(limit) || 12));
}

function flag(name, fallback = undefined) {
  for (let i = 1; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3);
  }
  return fallback;
}

function countEntries(dirAbs, predicate) {
  if (!dirAbs || !fs.existsSync(dirAbs)) return 0;
  return fs.readdirSync(dirAbs, { withFileTypes: true }).filter(predicate).length;
}

function localProposals() {
  const dir = abs(proposalsDirRel);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^PROP-\d{4}-.*\.md$/.test(f)).sort();
}

if (cmd === 'status') {
  const enabled = Boolean(radar.enabled && externalRoot);
  const connected = enabled && fs.existsSync(externalRoot);
  const info = {
    enabled,
    repoName: radar.repoName || null,
    repoPath: externalRoot || null,
    proposalsDir: proposalsDirRel,
    connected,
    mode: 'read-only',
    contextReposCount: configuredContextRepos().length,
    version: null,
    skillsCount: 0,
    rulesCount: 0,
    lessonsFileExists: false,
    localProposals: localProposals()
  };
  if (connected) {
    const defaultsFile = path.join(externalRoot, 'tools/harness/defaults.json');
    if (fs.existsSync(defaultsFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(defaultsFile, 'utf8'));
        info.version = parsed.harnessVersion ?? parsed.version ?? null;
      } catch { /* unreadable defaults */ }
    }
    info.skillsCount = countEntries(path.join(externalRoot, '.agents/skills'), (e) => e.isDirectory());
    info.rulesCount = countEntries(path.join(externalRoot, '.agents/rules'), (e) => e.isFile() && e.name.endsWith('.md'));
    info.lessonsFileExists = fs.existsSync(path.join(externalRoot, 'docs/00-foundation/lessons.md'));
  }
  console.log(JSON.stringify(info, null, 2));
  process.exit(0);
}

if (cmd === 'scan-lessons') {
  if (!radar.enabled || !externalRoot) {
    console.log('repoRadar pack is disabled in .agents/cog.config.json');
    process.exit(0);
  }
  const lessonsFile = path.join(externalRoot, 'docs/00-foundation/lessons.md');
  if (!fs.existsSync(lessonsFile)) {
    console.log(`lessons.md not found at ${lessonsFile}`);
    process.exit(0);
  }
  const lines = fs.readFileSync(lessonsFile, 'utf8').split(/\r?\n/);
  console.log(`Read-only tail of ${lessonsFile} (${lines.length} lines):`);
  console.log(lines.slice(-40).join('\n'));
  process.exit(0);
}

if (cmd === 'new-proposal') {
  const slug = String(flag('slug', '')).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  const title = flag('title', '');
  const verdict = flag('verdict', 'watch');
  const entropy = flag('entropy', 'medium');
  const evidence = flag('evidence', 'heuristic');
  const status = flag('status', 'draft');
  if (!slug || !title) {
    console.error('Usage: bridge.mjs new-proposal --slug <kebab> --title "<title>" --verdict <adopt-candidate|experiment|watch|reject> [--entropy <low|medium|high>] [--evidence <strong|moderate|heuristic>] [--status <draft|ready-for-handoff>]');
    process.exit(1);
  }
  if (!VALID_PROP_STATUSES.has(status) || !['draft', 'ready-for-handoff'].includes(status)) {
    console.error(`Invalid initial proposal status "${status}". Expected: draft | ready-for-handoff`);
    process.exit(1);
  }
  const existing = localProposals();
  let maxN = 0;
  for (const f of existing) {
    const m = /^PROP-(\d{4})-/.exec(f);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  const id = `PROP-${String(maxN + 1).padStart(4, '0')}`;
  const fileName = `${id}-${slug}.md`;
  const dest = abs(`${proposalsDirRel}/${fileName}`);
  const today = new Date().toISOString().slice(0, 10);
  const label = radar.repoName || 'external repository';
  const content = `---
id: ${id}
title: "${title.replace(/"/g, '\\"')}"
roi_verdict: ${verdict}
entropy_cost: ${entropy}
evidence_tier: ${evidence}
status: ${status}
created_at: ${today}
sources: []
---

# ${title}

> 状态：**${status}（待负责人审查）**｜本提案仅为线索与假设引子（非施工指令）；接收仓库会话 \`${label}\` 须结合自身现状、前沿最佳范式独立调研与全局系统思考后再决定采纳、缩切片实验、暂缓或拒绝。本仓绝不直接修改只读目标仓库。

## 1. 原始引子线索与顺势调研

- 原始引子线索：〈待补充〉
- 顺势拓展（前沿替代方案 / 一手证据 / 反例）：〈待补充〉

## 2. ${label} 现状对照（只读勘察）

- 对应现有机制/文件：〈待补充〉
- 真正缺口或摩擦点：〈待补充〉

## 3. ROI vs 熵增评估

- 预期收益：〈待补充〉
- 复杂度与维护熵增成本：${entropy}
- 结论建议：\`${verdict}\`

## 4. 最小实验方案与回退判据

1. 〈最小可验证切片〉
2. 〈回退条件〉
`;
  fs.mkdirSync(abs(proposalsDirRel), { recursive: true });
  fs.writeFileSync(dest, content, 'utf8');
  console.log(`Created ${proposalsDirRel}/${fileName}`);
  process.exit(0);
}

if (cmd === 'repos') {
  const repos = configuredContextRepos().map((r) => {
    const connected = fs.existsSync(r.path);
    return {
      id: r.id,
      name: r.name,
      path: r.path,
      role: r.role,
      confidential: r.confidential,
      mode: 'read-only',
      connected,
      hasGit: connected && fs.existsSync(path.join(r.path, '.git')),
      topDirs: connected ? listTopDirs(r.path) : []
    };
  });
  console.log(JSON.stringify(repos, null, 2));
  process.exit(0);
}

if (cmd === 'scan-changelog') {
  const wanted = flag('repo', '');
  const limit = Number(flag('limit', '12')) || 12;
  const asJson = args.includes('--json');
  const repos = configuredContextRepos();
  const target = wanted
    ? repos.find((r) => r.id === wanted || r.name.toLowerCase() === wanted.toLowerCase())
    : repos[0];
  if (!target) {
    console.error(`Repository "${wanted || '(default)'}" not found in contextRepos or packs.repoRadar.`);
    process.exit(1);
  }
  if (!fs.existsSync(target.path)) {
    console.error(`Repository path not accessible: ${target.path}`);
    process.exit(1);
  }
  const changelogPath = findChangelog(target.path);
  if (!changelogPath) {
    const empty = { repo: target.id, name: target.name, mode: 'read-only', changelogPath: null, releases: [] };
    if (asJson) console.log(JSON.stringify(empty, null, 2));
    else console.log(`No CHANGELOG.md found under ${target.path}`);
    process.exit(0);
  }
  const raw = fs.readFileSync(changelogPath, 'utf8');
  const releases = parseChangelogReleases(raw, limit);
  const relChangelog = path.relative(target.path, changelogPath).split(path.sep).join('/');
  if (asJson) {
    console.log(JSON.stringify({ repo: target.id, name: target.name, mode: 'read-only', changelogPath: relChangelog, releaseCount: releases.length, releases }, null, 2));
  } else {
    console.log(`Read-only changelog scan: ${target.name} (${relChangelog}, top ${releases.length} release(s))`);
    for (const rel of releases) {
      console.log(`\n## ${rel.heading}`);
      for (const b of rel.bullets.slice(0, 8)) console.log(`- ${b}`);
      if (rel.bullets.length > 8) console.log(`- ... (${rel.bullets.length - 8} more)`);
    }
  }
  process.exit(0);
}

if (cmd === 'queue') {
  const showAll = args.includes('--all');
  const asJson = args.includes('--json');
  const dir = abs(proposalsDirRel);
  const allItems = localProposals().map((file) => {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const { data } = parseFrontmatter(raw);
    return {
      id: String(data.id || file.replace(/\.md$/, '')),
      title: String(data.title || file),
      path: `${proposalsDirRel}/${file}`,
      status: String(data.status || 'draft'),
      roi_verdict: String(data.roi_verdict || 'watch'),
      entropy_cost: String(data.entropy_cost || 'medium'),
      evidence_tier: String(data.evidence_tier || 'heuristic'),
      created_at: String(data.created_at || '')
    };
  });
  const items = showAll
    ? allItems
    : allItems.filter((it) => ['draft', 'ready-for-handoff'].includes(it.status) && ['adopt-candidate', 'experiment'].includes(it.roi_verdict));
  const vaultBase = path.basename(ROOT);
  const label = radar.repoName || 'target repository';
  const handoffPrompt = `只读查看 ../${vaultBase}/${proposalsDirRel}/ 下待评估提案（重点看 adopt-candidate 与 experiment）；请把这些提案仅视作线索与假设引子（非施工指令），结合 ${label} 现状、lessons.md 与前沿最佳范式做独立深度调研与全局系统思考，先输出「采纳 / 缩切片实验 / 暂缓 / 拒绝」排序表与理由，勿直接改代码。`;
  if (asJson) {
    console.log(JSON.stringify({
      repoName: radar.repoName || null,
      proposalsDir: proposalsDirRel,
      mode: 'read-only',
      totalProposals: allItems.length,
      count: items.length,
      items,
      handoffPrompt
    }, null, 2));
  } else if (!items.length) {
    console.log(`Handoff queue empty (${allItems.length} total proposal(s) in ${proposalsDirRel}/).`);
    console.log(`\nCopy-ready handoff prompt for ${label} when proposals arrive:\n${handoffPrompt}`);
  } else {
    console.log(`Handoff queue (${items.length}/${allItems.length} actionable in ${proposalsDirRel}/):`);
    for (const it of items) {
      console.log(`- ${it.id} | ${it.status} | ${it.roi_verdict} | entropy=${it.entropy_cost} | ${it.title} (${it.path})`);
    }
    console.log(`\nCopy-ready handoff prompt for ${label}:\n${handoffPrompt}`);
  }
  process.exit(0);
}

console.error(`Unknown bridge subcommand "${cmd}". Expected: status | repos | queue | scan-lessons | scan-changelog | new-proposal`);
process.exit(1);
