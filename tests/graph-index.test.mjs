import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, loadConfig } from '../tools/cog/lib/common.mjs';
import { scanKnowledgeRepo } from '../tools/cog/lib/graph-core.mjs';

function makeTempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-graph-'));
  for (const [relPath, content] of Object.entries(files)) {
    const dest = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }
  return dir;
}

const VALID_CON = (id, extra = '', bodyExtra = '') => `---
id: ${id}
title: "概念 ${id}"
domains: [philosophy]
ontological_type: process
evidence_tier: moderate
status: active
updated: 2026-12-20
${extra}
---
# ${id}
## 本质与第一性原理
因果机制说明。
## 主动检索题
1. 为什么？
${bodyExtra}
`;

const TEST_CFG = () => ({
  ...loadConfig(ROOT),
  domains: ['philosophy', 'medicine-health', 'cognition-psych'],
  packs: {
    medicalSafety: { enabled: true, domains: ['medicine-health'] },
    repoRadar: { enabled: false, proposalsDir: 'radar' }
  }
});

const isPopulatedVault = fs.existsSync(path.join(ROOT, 'meta/constitution/constitution.md'));

test('live repository passes scanKnowledgeRepo with 0 errors', () => {
  const g = scanKnowledgeRepo(ROOT, loadConfig(ROOT));
  assert.deepEqual(g.errors, []);
  if (isPopulatedVault) assert.ok(g.docs.length >= 20);
  assert.equal(g.orphans.length, 0);
});

test('catches dangling wiki-link', () => {
  const dir = makeTempRepo({
    'knowledge/concepts/CON-a.md': VALID_CON('CON-a', '', '参考 [[CON-does-not-exist]]')
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('CON-does-not-exist')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('catches prerequisite cycle A -> B -> A', () => {
  const dir = makeTempRepo({
    'knowledge/concepts/CON-a.md': VALID_CON('CON-a', 'prerequisites: [CON-b]'),
    'knowledge/concepts/CON-b.md': VALID_CON('CON-b', 'prerequisites: [CON-a]')
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('prerequisite cycle')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects single-domain MOD-* mental model', () => {
  const dir = makeTempRepo({
    'knowledge/models/MOD-bad.md': `---
id: MOD-bad
title: "Bad Model"
domains: [philosophy]
evidence_tier: heuristic
status: active
updated: 2026-12-20
---
# Bad
| a | b |
|---|---|
| 1 | 2 |
边界说明
`
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('>= 2 distinct domains')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects concept with has_analogy: true missing 类比失效边界', () => {
  const dir = makeTempRepo({
    'knowledge/concepts/CON-analogy.md': VALID_CON('CON-analogy', 'has_analogy: true', '## 类比\n像地铁一样。')
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('类比失效边界')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects unregistered domain', () => {
  const dir = makeTempRepo({
    'knowledge/concepts/CON-dom.md': VALID_CON('CON-dom').replace('domains: [philosophy]', 'domains: [astrology]')
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('unregistered domain')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Q2 metadata-driven medicalSafety gate enforces red flags and blocks dosing on flat CON-*', () => {
  const missingMarkers = VALID_CON('CON-med-1').replace('domains: [philosophy]', 'domains: [medicine-health]');
  const withDosing = VALID_CON('CON-med-2', '', '红旗警示：胸痛立刻急诊。\n就诊提问：问医生风险。\n建议服用 50mg。').replace('domains: [philosophy]', 'domains: [medicine-health]');
  const compliant = VALID_CON('CON-med-3', '', '红旗警示：出现晕厥立即急诊。\n就诊提问：这个指标需要多久复查？').replace('domains: [philosophy]', 'domains: [medicine-health]');
  const dir = makeTempRepo({
    'knowledge/concepts/CON-med-1.md': missingMarkers,
    'knowledge/concepts/CON-med-2.md': withDosing,
    'knowledge/concepts/CON-med-3.md': compliant
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('CON-med-1') && e.includes('红旗警示')));
    assert.ok(g.errors.some((e) => e.includes('CON-med-2') && e.includes('dosing')));
    assert.ok(!g.errors.some((e) => e.includes('CON-med-3')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Q3 learning path requires map heading and title-only honesty marker', () => {
  const badPath = `---
id: PATH-book-bad
title: "Bad Book"
target_type: book
source_mode: title-only
domains: [philosophy]
status: active
updated: 2026-12-20
---
# Bad Book
`;
  const okPath = `---
id: PATH-book-ok
title: "OK Book"
target_type: book
source_mode: title-only
domains: [philosophy]
status: active
updated: 2026-12-20
---
# OK Book
> 待核对原文
## 认知路径图
- [x] Pass 1
`;
  const dir = makeTempRepo({
    'knowledge/paths/PATH-book-bad.md': badPath,
    'knowledge/paths/PATH-book-ok.md': okPath
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('PATH-book-bad') && e.includes('认知路径图')));
    assert.ok(g.errors.some((e) => e.includes('PATH-book-bad') && e.includes('待核对原文')));
    assert.ok(!g.errors.some((e) => e.includes('PATH-book-ok')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Q4 active deep-distill source requires all 4 cognitive enrichment items', () => {
  const badSrc = `---
id: SRC-bad
title: "Bad Source"
source_type: article
triage_verdict: deep-distill
domains: [philosophy]
status: active
ingested_at: 2026-12-20
---
# Bad Source
## L0
概要
`;
  const okSrc = `---
id: SRC-ok
title: "OK Source"
source_type: article
triage_verdict: deep-distill
domains: [philosophy]
status: active
ingested_at: 2026-12-20
---
# OK Source
## 认知四联增强
- **前置补缺**：a
- **关联挂接**：b
- **引申与反方**：c
- **应用迁移**：d
`;
  const dir = makeTempRepo({
    'knowledge/sources/SRC-bad.md': badSrc,
    'knowledge/sources/SRC-ok.md': okSrc
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('SRC-bad') && e.includes('认知四联增强')));
    assert.ok(!g.errors.some((e) => e.includes('SRC-ok')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DEC-* decision journal requires stakeholders, pre-mortem, and blind audit; WORK-* validates cleanly', () => {
  const badDec = `---
id: DEC-bad
title: "Bad Decision"
domains: [philosophy]
status: open
decision_date: 2026-12-20
review_date: 2027-01-20
updated: 2026-12-20
---
# Bad Decision
Only summary.
`;
  const okDec = `---
id: DEC-ok
title: "OK Decision"
domains: [philosophy]
status: open
decision_date: 2026-12-20
review_date: 2027-01-20
updated: 2026-12-20
---
# OK Decision
## 利益相关方与激励结构
各方约束。
## 备选动作与事前验尸
假设失败。
## 反迎合盲审与反方检验
反方观点。
`;
  const okWork = `---
id: WORK-timeline
title: "Work Timeline"
domains: [philosophy]
status: active
updated: 2026-12-20
---
# Work Timeline
Links [[DEC-ok]].
`;
  const dir = makeTempRepo({
    'knowledge/decisions/DEC-bad.md': badDec,
    'knowledge/decisions/DEC-ok.md': okDec,
    'knowledge/work/WORK-timeline.md': okWork
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    assert.ok(g.errors.some((e) => e.includes('DEC-bad') && e.includes('利益相关方')));
    assert.ok(g.errors.some((e) => e.includes('DEC-bad') && e.includes('事前验尸')));
    assert.ok(g.errors.some((e) => e.includes('DEC-bad') && e.includes('盲审')));
    assert.ok(!g.errors.some((e) => e.includes('DEC-ok')));
    assert.ok(!g.errors.some((e) => e.includes('WORK-timeline')));
    assert.equal(g.domainCoverage.philosophy.decisions, 2);
    assert.equal(g.domainCoverage.philosophy.workNotes, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('PROP-* proposal validates allowed lifecycle statuses and rejects invalid status', () => {
  const mkProp = (id, status) => `---
id: ${id}
title: "Proposal ${id}"
roi_verdict: experiment
entropy_cost: low
evidence_tier: moderate
status: ${status}
created_at: 2026-12-24
---
# ${id}
`;
  const dir = makeTempRepo({
    'radar/PROP-0001-draft.md': mkProp('PROP-0001', 'draft'),
    'radar/PROP-0002-ready.md': mkProp('PROP-0002', 'ready-for-handoff'),
    'radar/PROP-0003-adopted.md': mkProp('PROP-0003', 'adopted'),
    'radar/PROP-0004-rejected.md': mkProp('PROP-0004', 'rejected-after-spike'),
    'radar/PROP-0005-deferred.md': mkProp('PROP-0005', 'deferred'),
    'radar/PROP-0006-bad.md': mkProp('PROP-0006', 'merged')
  });
  try {
    const g = scanKnowledgeRepo(dir, TEST_CFG());
    for (let i = 1; i <= 5; i++) {
      assert.ok(!g.errors.some((e) => e.includes(`PROP-000${i}`)));
    }
    assert.ok(g.errors.some((e) => e.includes('PROP-0006') && e.includes('invalid proposal status')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
