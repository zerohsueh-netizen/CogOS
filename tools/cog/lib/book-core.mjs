// Pure PageIndex-style TOC-first hierarchical book parser & FTS5 chapter search engine. Zero npm dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolveBinary } from './tooling.mjs';

const MD_HEADING_RE = /^(#{1,3})\s+(.+?)\s*#*\s*$/;
const CN_CHAPTER_RE = /^(第[一二三四五六七八九十百千万零〇0-9]+[章回节部篇])(?:[：:\s]+(.*))?$/;
const EN_CHAPTER_RE = /^((?:Chapter|Part|Book|Section)\s+(?:[0-9]+|[IVXLCDM]+))(?:[：:\s.—–-]+(.*))?$/i;

function excerptEdge(lines, fromEnd = false, maxChars = 180) {
  const ordered = fromEnd ? [...lines].reverse() : lines;
  const collected = [];
  let len = 0;
  for (const raw of ordered) {
    const t = String(raw || '').trim();
    if (!t || /^#+\s/.test(t) || /^---+$/.test(t)) continue;
    collected.push(t);
    len += t.length;
    if (len >= maxChars) break;
  }
  const joined = (fromEnd ? collected.reverse() : collected).join(' ').replace(/\s+/g, ' ').trim();
  if (joined.length <= maxChars) return joined;
  return fromEnd ? `…${joined.slice(-maxChars)}` : `${joined.slice(0, maxChars)}…`;
}

/**
 * Extracts a compact hierarchical Table of Contents (lines are 1-based inclusive).
 * Falls back cleanly to fixed-line segments when a plain text book has no headings.
 */
export function extractTocAndSlices(text, { fallbackChunkLines = 400 } = {}) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const totalLines = lines.length;
  const rawHeadings = [];
  let inFence = false;

  for (let i = 0; i < totalLines; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 120) continue;

    const md = MD_HEADING_RE.exec(trimmed);
    if (md) {
      rawHeadings.push({ level: md[1].length, title: md[2].trim(), startLine: i + 1 });
      continue;
    }
    const cn = CN_CHAPTER_RE.exec(trimmed);
    if (cn) {
      rawHeadings.push({ level: 1, title: trimmed, startLine: i + 1 });
      continue;
    }
    const en = EN_CHAPTER_RE.exec(trimmed);
    if (en) {
      rawHeadings.push({ level: 1, title: trimmed, startLine: i + 1 });
    }
  }

  // If too few headings (< 2) or empty, fall back to uniform segments for predictable low-token slicing
  let chapters = [];
  let strategy = 'headings';
  if (rawHeadings.length >= 2) {
    chapters = rawHeadings.map((h, idx) => {
      const nextStart = idx + 1 < rawHeadings.length ? rawHeadings[idx + 1].startLine : totalLines + 1;
      const endLine = Math.max(h.startLine, nextStart - 1);
      const slice = lines.slice(h.startLine - 1, endLine);
      const charCount = slice.reduce((a, l) => a + l.length + 1, 0);
      return {
        index: idx + 1,
        level: h.level,
        title: h.title,
        startLine: h.startLine,
        endLine,
        lineCount: endLine - h.startLine + 1,
        charCount,
        previewStart: excerptEdge(slice, false, 160),
        previewEnd: excerptEdge(slice, true, 160)
      };
    });
  } else {
    strategy = 'segments';
    const step = Math.max(50, fallbackChunkLines);
    let idx = 1;
    for (let start = 1; start <= totalLines; start += step) {
      const end = Math.min(totalLines, start + step - 1);
      const slice = lines.slice(start - 1, end);
      const charCount = slice.reduce((a, l) => a + l.length + 1, 0);
      chapters.push({
        index: idx,
        level: 1,
        title: `Segment ${idx} (lines ${start}-${end})`,
        startLine: start,
        endLine: end,
        lineCount: end - start + 1,
        charCount,
        previewStart: excerptEdge(slice, false, 160),
        previewEnd: excerptEdge(slice, true, 160)
      });
      idx += 1;
    }
  }

  const totalChars = String(text || '').length;
  const estimatedFullTokens = Math.round(totalChars / 3);
  const compactToc = chapters.map(({ index, level, title, startLine, endLine, previewStart }) => ({
    index,
    level,
    title,
    startLine,
    endLine,
    previewStart
  }));
  const estimatedTocTokens = Math.round(JSON.stringify(compactToc).length / 3);

  return {
    strategy,
    totalLines,
    totalChars,
    chapterCount: chapters.length,
    estimatedFullTokens,
    estimatedTocTokens,
    chapters
  };
}

/** Returns a 1-based inclusive line slice capped at maxChars with clear continuation offset. */
export function sliceLines(text, startLine, endLine, maxChars = 16000) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const s = Math.max(1, Number(startLine) || 1);
  const e = Math.min(lines.length, Math.max(s, Number(endLine) || lines.length));
  const out = [];
  let chars = 0;
  let truncated = false;
  let lastLine = s - 1;
  for (let i = s; i <= e; i++) {
    const l = lines[i - 1];
    if (chars + l.length + 1 > maxChars && out.length > 0) {
      truncated = true;
      break;
    }
    out.push(l);
    chars += l.length + 1;
    lastLine = i;
  }
  return {
    startLine: s,
    endLine: lastLine,
    requestedEndLine: e,
    truncated,
    nextStartLine: truncated ? lastLine + 1 : null,
    content: out.join('\n')
  };
}

const sqlLit = (s) => `'${String(s ?? '').replace(/'/g, "''")}'`;

export function buildBookFts(bookDirAbs, chapters, fullText) {
  const bin = resolveBinary(['sqlite3']);
  if (!bin) return { ok: false, fallback: 'js', error: 'sqlite3 not installed' };
  const lines = String(fullText || '').replace(/\r\n?/g, '\n').split('\n');
  const dbAbs = path.join(bookDirAbs, 'fts.db');
  fs.mkdirSync(bookDirAbs, { recursive: true });
  if (fs.existsSync(dbAbs)) fs.unlinkSync(dbAbs);

  const sql = [
    'PRAGMA journal_mode=OFF;',
    'CREATE VIRTUAL TABLE chapters USING fts5(idx UNINDEXED, title, start_line UNINDEXED, end_line UNINDEXED, body);',
    'BEGIN;'
  ];
  for (const ch of chapters) {
    const body = lines.slice(ch.startLine - 1, ch.endLine).join('\n');
    sql.push(`INSERT INTO chapters(idx, title, start_line, end_line, body) VALUES (${ch.index}, ${sqlLit(ch.title)}, ${ch.startLine}, ${ch.endLine}, ${sqlLit(body)});`);
  }
  sql.push('COMMIT;');
  const res = spawnSync(bin.path, [dbAbs], { input: sql.join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  if (res.error || res.status !== 0) {
    return { ok: false, fallback: 'js', error: String(res.error?.message || res.stderr || `exit ${res.status}`).trim() };
  }
  return { ok: true, dbPath: dbAbs, count: chapters.length, error: null };
}

export function searchBookFts(bookDirAbs, queryText, limit = 5) {
  const q = String(queryText || '').trim();
  if (!q) return { ok: true, hits: [], engine: 'none' };
  const dbAbs = path.join(bookDirAbs, 'fts.db');
  const bin = resolveBinary(['sqlite3']);
  if (bin && fs.existsSync(dbAbs)) {
    const tokens = q.split(/\s+/).filter(Boolean).map((t) => `"${t.replace(/"/g, '""')}"`);
    const matchExpr = tokens.join(' ');
    const sql = `SELECT idx, title, start_line, end_line, snippet(chapters, 4, '[', ']', '…', 20) AS snippet FROM chapters WHERE chapters MATCH ${sqlLit(matchExpr)} ORDER BY bm25(chapters) LIMIT ${Number(limit) || 5};`;
    const res = spawnSync(bin.path, ['-json', dbAbs, sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (res.status === 0 && res.stdout.trim()) {
      const rows = JSON.parse(res.stdout);
      if (rows.length) return { ok: true, hits: rows, engine: 'fts5' };
    }
    const likeSql = `SELECT idx, title, start_line, end_line, substr(body, max(1, instr(lower(body), lower(${sqlLit(q)})) - 40), 140) AS snippet FROM chapters WHERE lower(title) LIKE ${sqlLit(`%${q}%`)} OR lower(body) LIKE ${sqlLit(`%${q}%`)} LIMIT ${Number(limit) || 5};`;
    const fb = spawnSync(bin.path, ['-json', dbAbs, likeSql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (fb.status === 0 && fb.stdout.trim()) {
      return { ok: true, hits: JSON.parse(fb.stdout), engine: 'sqlite-like' };
    }
    if (fb.status === 0) return { ok: true, hits: [], engine: 'sqlite-like' };
  }

  // Pure JS fallback when sqlite3 is unavailable
  const tocPath = path.join(bookDirAbs, 'toc.json');
  const fullPath = path.join(bookDirAbs, 'full.md');
  if (!fs.existsSync(tocPath) || !fs.existsSync(fullPath)) return { ok: false, hits: [], engine: 'missing' };
  const toc = JSON.parse(fs.readFileSync(tocPath, 'utf8'));
  const lines = fs.readFileSync(fullPath, 'utf8').replace(/\r\n?/g, '\n').split('\n');
  const ql = q.toLowerCase();
  const hits = [];
  for (const ch of toc.chapters ?? []) {
    const body = lines.slice(ch.startLine - 1, ch.endLine).join('\n');
    const pos = body.toLowerCase().indexOf(ql);
    if (pos >= 0 || ch.title.toLowerCase().includes(ql)) {
      const start = Math.max(0, pos - 40);
      hits.push({
        idx: ch.index,
        title: ch.title,
        start_line: ch.startLine,
        end_line: ch.endLine,
        snippet: pos >= 0 ? body.slice(start, start + 140).replace(/\s+/g, ' ') : ch.previewStart
      });
      if (hits.length >= limit) break;
    }
  }
  return { ok: true, hits, engine: 'js' };
}
