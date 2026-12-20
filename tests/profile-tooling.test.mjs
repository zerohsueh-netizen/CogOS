import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, loadConfig } from '../tools/cog/lib/common.mjs';
import { readProfileSignals, summarizeSignals } from '../tools/cog/lib/profile-core.mjs';
import { cleanVttToText, detectTooling, buildSqliteFts, searchSqliteFts } from '../tools/cog/lib/tooling.mjs';
import { extractTocAndSlices, sliceLines, buildBookFts, searchBookFts } from '../tools/cog/lib/book-core.mjs';

test('profile-core validates tacit_insight and sycophancy_check signals and aggregates digest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-prof-'));
  try {
    fs.mkdirSync(path.join(dir, 'state'), { recursive: true });
    const lines = [
      JSON.stringify({ ts: '2026-12-20T10:00:00.000Z', kind: 'analogy_hit', domain: 'philosophy', signal: 'Map analogy clicked immediately' }),
      JSON.stringify({ ts: '2026-12-20T10:05:00.000Z', kind: 'tacit_insight', domain: 'tech-systems', signal: 'Hunch touched TOC-first retrieval' }),
      JSON.stringify({ ts: '2026-12-20T10:10:00.000Z', kind: 'sycophancy_check', domain: 'philosophy', signal: 'Caught hidden assumption in premise' })
    ];
    fs.writeFileSync(path.join(dir, 'state/profile-signals.jsonl'), lines.join('\n') + '\n', 'utf8');
    const cfg = { domains: ['philosophy', 'tech-systems'] };
    const res = readProfileSignals(dir, cfg);
    assert.deepEqual(res.errors, []);
    assert.equal(res.active.length, 3);
    const digest = summarizeSignals(res.active);
    assert.equal(digest.count, 3);
    assert.ok(digest.markdown.includes('隐性直觉显性化'));
    assert.ok(digest.markdown.includes('反迎合纠偏记录'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cleanVttToText strips headers, timestamps, tags, and duplicate rolling captions', () => {
  const sample = `WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:03.000
<c>Hello</c> <00:00:01.500>world

00:00:03.000 --> 00:00:05.000
Hello world

00:00:05.000 --> 00:00:07.000
Next line &amp; more
`;
  const out = cleanVttToText(sample);
  assert.equal(out, 'Hello world\nNext line & more');
});

test('detectTooling reports all 7 adapter slots cleanly without throwing', () => {
  const info = detectTooling(ROOT, loadConfig(ROOT));
  for (const key of ['markitdown', 'ytDlp', 'qmd', 'rg', 'sqlite3', 'agentBrowser', 'graphify']) {
    assert.ok(key in info, `missing tooling slot ${key}`);
    assert.equal(typeof info[key].active, 'boolean');
  }
});

test('buildSqliteFts and searchSqliteFts roundtrip CJK and ASCII queries', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-fts-'));
  try {
    const info = detectTooling(dir, {});
    if (!info.sqlite3.active) return;
    const docs = [
      { id: 'CON-1', title: '渐进式披露', data: { domains: ['cognition-psych'] }, path: 'knowledge/concepts/CON-1.md', body: 'Progressive disclosure protects working memory.' },
      { id: 'CON-2', title: '阈值概念', data: { domains: ['philosophy'] }, path: 'knowledge/concepts/CON-2.md', body: 'Threshold concepts transform a worldview.' }
    ];
    const b = buildSqliteFts(dir, docs, '.harness/test-fts.db');
    assert.equal(b.ok, true);
    const s1 = searchSqliteFts(dir, '渐进式', '.harness/test-fts.db', 5);
    assert.equal(s1.ok, true);
    assert.equal(s1.hits[0].id, 'CON-1');
    const s2 = searchSqliteFts(dir, 'Threshold', '.harness/test-fts.db', 5);
    assert.equal(s2.ok, true);
    assert.equal(s2.hits[0].id, 'CON-2');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('book-core extracts Markdown and Chinese chapter TOCs, falls back on plain text, and searches chapters', () => {
  const mdBook = '# Intro\nHello intro\n## Chapter Two\nSecond part with uniqueKeyword99.\n```\n# NotAHeading\n```\n';
  const mdToc = extractTocAndSlices(mdBook);
  assert.equal(mdToc.strategy, 'headings');
  assert.equal(mdToc.chapterCount, 2);

  const cnBook = '第一章 认识论起点\n关于隐性知识。\n第二章 边界与反例\n关于反迎合。\n';
  const cnToc = extractTocAndSlices(cnBook);
  assert.equal(cnToc.strategy, 'headings');
  assert.equal(cnToc.chapterCount, 2);
  assert.equal(cnToc.chapters[0].title, '第一章 认识论起点');

  const plainLines = Array.from({ length: 120 }, (_, i) => `Plain line ${i + 1}`).join('\n');
  const plainToc = extractTocAndSlices(plainLines, { fallbackChunkLines: 50 });
  assert.equal(plainToc.strategy, 'segments');
  assert.equal(plainToc.chapterCount, 3);

  const sliced = sliceLines(plainLines, 1, 10, 50);
  assert.equal(sliced.truncated, true);
  assert.ok(sliced.nextStartLine > 1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-book-'));
  try {
    fs.writeFileSync(path.join(dir, 'full.md'), mdBook, 'utf8');
    fs.writeFileSync(path.join(dir, 'toc.json'), JSON.stringify(mdToc, null, 2), 'utf8');
    buildBookFts(dir, mdToc.chapters, mdBook);
    const hits = searchBookFts(dir, 'uniqueKeyword99', 5);
    assert.equal(hits.ok, true);
    assert.equal(hits.hits[0].idx, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
