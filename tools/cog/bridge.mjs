#!/usr/bin/env node
// Strictly READ-ONLY bridge to an optional external repository configured in packs.repoRadar.
// Never creates, modifies, or deletes anything outside this vault.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, abs, loadConfig } from './lib/common.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'status';
const cfg = loadConfig();
const radar = cfg.packs?.repoRadar ?? { enabled: false, repoName: '', repoPath: '', proposalsDir: 'radar' };
const proposalsDirRel = String(radar.proposalsDir || 'radar').replace(/^\/+|\/+$/g, '');
const externalRoot = radar.repoPath ? path.resolve(ROOT, radar.repoPath) : '';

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
  if (!slug || !title) {
    console.error('Usage: bridge.mjs new-proposal --slug <kebab> --title "<title>" --verdict <adopt-candidate|experiment|watch|reject> [--entropy <low|medium|high>] [--evidence <strong|moderate|heuristic>]');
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
status: draft
created_at: ${today}
sources: []
---

# ${title}

> 状态：**draft（待负责人审查）**｜本提案不会直接修改只读目标仓库 \`${label}\`。

## 1. 背景与外部引子

- 来源与核心观察：〈待补充〉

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

console.error(`Unknown bridge subcommand "${cmd}". Expected: status | scan-lessons | new-proposal`);
process.exit(1);
