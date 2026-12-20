// Dual-track learner profile signal ledger & digest aggregator (append-only, owner-ratified).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const VALID_SIGNAL_KINDS = new Set([
  'misconception_observed',
  'misconception_resolved',
  'analogy_hit',
  'analogy_miss',
  'expertise_confirmed',
  'prereq_gap',
  'interest_shift',
  'friction_preference',
  'tacit_insight',
  'sycophancy_check'
]);

const KIND_LABELS = {
  misconception_observed: '暴露的误解 / 类别错位',
  misconception_resolved: '已纠偏的误解',
  analogy_hit: '有效的类比锚点',
  analogy_miss: '失灵/别扭的类比',
  expertise_confirmed: '已确认的熟手区（可降脚手架）',
  prereq_gap: '反复出现的先修缺口',
  interest_shift: '兴趣重心迁移',
  friction_preference: '互动节奏/摩擦偏好',
  tacit_insight: '隐性直觉显性化',
  sycophancy_check: '反迎合纠偏记录'
};

export function profileSignalsPath(rootDir) {
  return path.join(rootDir, 'state/profile-signals.jsonl');
}

export function readProfileSignals(rootDir, cfg = {}) {
  const fp = profileSignalsPath(rootDir);
  if (!fs.existsSync(fp)) return { entries: [], active: [], errors: [] };
  const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
  const validDomains = new Set([...(cfg.domains ?? []), 'general']);
  const entries = [];
  const errors = [];
  const seenTs = new Set();
  const superseded = new Set();

  lines.forEach((line, idx) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (e) {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: invalid JSON (${e.message})`);
      return;
    }
    if (!obj || typeof obj !== 'object') {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: entry must be an object`);
      return;
    }
    if (!obj.ts || Number.isNaN(Date.parse(obj.ts))) {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: missing/invalid ISO "ts"`);
    } else if (seenTs.has(obj.ts)) {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: duplicate "ts" (${obj.ts})`);
    } else {
      seenTs.add(obj.ts);
    }
    if (!VALID_SIGNAL_KINDS.has(obj.kind)) {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: invalid kind "${obj.kind}"`);
    }
    if (typeof obj.signal !== 'string' || !obj.signal.trim()) {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: signal must be a non-empty string`);
    }
    if (obj.domain && cfg.domains?.length && !validDomains.has(String(obj.domain))) {
      errors.push(`state/profile-signals.jsonl:${idx + 1}: unregistered domain "${obj.domain}"`);
    }
    if (obj.supersedes) superseded.add(String(obj.supersedes));
    entries.push(obj);
  });

  const active = entries.filter((e) => !superseded.has(String(e.ts)));
  return { entries, active, errors };
}

export function checkProfileAppendOnly(rootDir) {
  let committed;
  try {
    committed = execFileSync('git', ['show', 'HEAD:state/profile-signals.jsonl'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch {
    return { changed: 0 };
  }
  const oldLines = committed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!oldLines.length) return { changed: 0 };
  const fp = profileSignalsPath(rootDir);
  if (!fs.existsSync(fp)) return { changed: oldLines.length };
  const curLines = fs.readFileSync(fp, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
  let changed = 0;
  for (let i = 0; i < oldLines.length; i++) {
    if (curLines[i] !== oldLines[i]) changed += 1;
  }
  return { changed };
}

export function summarizeSignals(activeSignals = [], sinceIso = null) {
  const sinceMs = sinceIso ? Date.parse(sinceIso) : NaN;
  const filtered = Number.isNaN(sinceMs)
    ? activeSignals
    : activeSignals.filter((s) => Date.parse(s.ts) >= sinceMs);

  const byKind = {};
  const byDomain = {};
  for (const s of filtered) {
    byKind[s.kind] = byKind[s.kind] || [];
    byKind[s.kind].push(s);
    const d = s.domain || 'general';
    byDomain[d] = (byDomain[d] ?? 0) + 1;
  }

  const lines = [
    `# 认知画像动态观测摘要`,
    '',
    `> 有效观测：${filtered.length} 条${sinceIso ? `（自 ${sinceIso} 起）` : ''} ｜ **注意**：系统不会静默改写 \`meta/profile/learner-profile.md\`，请负责人审阅后批准合入。`,
    ''
  ];

  if (!filtered.length) {
    lines.push('暂无新增认知观测信号。在日常深度对话、整书伴读或 FSRS 训练中，Agent 会按需记录关键信号。');
    return { count: 0, byKind, byDomain, markdown: lines.join('\n') + '\n' };
  }

  lines.push('## 领域分布', '');
  for (const [dom, cnt] of Object.entries(byDomain).sort((a, b) => b[1] - a[1])) {
    lines.push(`- \`${dom}\`：${cnt} 条`);
  }
  lines.push('', '## 分类明细与建议动作', '');
  for (const [kind, items] of Object.entries(byKind)) {
    lines.push(`### ${KIND_LABELS[kind] ?? kind}（${items.length}）`);
    for (const item of items.slice(-8)) {
      const ev = item.evidence ? `（证据：\`${item.evidence}\`）` : '';
      lines.push(`- [${String(item.ts).slice(0, 10)}] \`${item.domain || 'general'}\`：${item.signal}${ev}`);
    }
    lines.push('');
  }
  lines.push('## 待负责人确认合入', '', '- [ ] 勾选上述确认长期成立的观察，再更新 `meta/profile/learner-profile.md`。');
  return { count: filtered.length, byKind, byDomain, markdown: lines.join('\n') + '\n' };
}
