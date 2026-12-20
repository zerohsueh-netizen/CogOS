#!/usr/bin/env node
// PageIndex-style TOC-first hierarchical book indexer for low-token companion reading.
// All caches live strictly inside gitignored .harness/books/<slug>/.
// Commands: build <file> [--slug <s>] [--json] | toc <slug> [--json] | slice <slug> --chapter <n>|--lines <a:b> | search <slug> <kw> | list
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, abs } from './lib/common.mjs';
import { resolveBinary, runMarkitdown } from './lib/tooling.mjs';
import { extractTocAndSlices, sliceLines, buildBookFts, searchBookFts } from './lib/book-core.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'list';
const booksRoot = abs('.harness/books', ROOT);

function flag(name, fallback = undefined) {
  for (let i = 1; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3);
  }
  return fallback;
}

const slugify = (s) =>
  String(s || 'book')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'book';

function readBookAsMarkdown(filePath) {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    return { ok: false, markdown: '', error: `File not found: ${absPath}` };
  }
  const ext = path.extname(absPath).toLowerCase();
  if (['.md', '.markdown', '.txt'].includes(ext)) {
    return { ok: true, markdown: fs.readFileSync(absPath, 'utf8'), error: null };
  }
  if (['.epub', '.pdf', '.docx', '.html', '.htm'].includes(ext)) {
    return runMarkitdown(absPath, { timeoutMs: 180000 });
  }
  if (['.mobi', '.azw3'].includes(ext)) {
    const conv = resolveBinary(['ebook-convert']);
    if (!conv) {
      return { ok: false, markdown: '', error: `${ext} requires Calibre (ebook-convert). Install: brew install --cask calibre` };
    }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-ebook-'));
    try {
      const tmpEpub = path.join(tmpDir, 'converted.epub');
      const r = spawnSync(conv.path, [absPath, tmpEpub], { encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] });
      if (r.status !== 0 || !fs.existsSync(tmpEpub)) {
        return { ok: false, markdown: '', error: `ebook-convert failed: ${String(r.stderr || r.stdout).trim()}` };
      }
      return runMarkitdown(tmpEpub, { timeoutMs: 180000 });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  return { ok: false, markdown: '', error: `Unsupported book format "${ext}". Supported: .md, .txt, .epub, .pdf, .docx, .html, .mobi, .azw3` };
}

if (cmd === 'list') {
  if (!fs.existsSync(booksRoot)) {
    console.log('No indexed books in .harness/books/ yet.');
    process.exit(0);
  }
  const dirs = fs.readdirSync(booksRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  if (!dirs.length) {
    console.log('No indexed books in .harness/books/ yet.');
    process.exit(0);
  }
  for (const slug of dirs) {
    const tp = path.join(booksRoot, slug, 'toc.json');
    if (!fs.existsSync(tp)) continue;
    const toc = JSON.parse(fs.readFileSync(tp, 'utf8'));
    console.log(`- ${slug} | ${toc.title || slug} | ${toc.chapterCount} chapters | full ~${toc.estimatedFullTokens} tok vs TOC ~${toc.estimatedTocTokens} tok`);
  }
  process.exit(0);
}

if (cmd === 'build') {
  const input = args[1];
  if (!input) {
    console.error('Usage: book-index.mjs build <file> [--slug <slug>] [--json]');
    process.exit(1);
  }
  const title = path.basename(input, path.extname(input));
  const slug = slugify(flag('slug', title));
  const res = readBookAsMarkdown(input);
  if (!res.ok) {
    console.error(`book-index build failed: ${res.error}`);
    process.exit(1);
  }
  const bookDir = path.join(booksRoot, slug);
  fs.mkdirSync(bookDir, { recursive: true });
  const fullPath = path.join(bookDir, 'full.md');
  fs.writeFileSync(fullPath, res.markdown, 'utf8');

  const toc = extractTocAndSlices(res.markdown);
  const tocPayload = {
    slug,
    title,
    sourceFile: path.resolve(input),
    indexedAt: new Date().toISOString(),
    ...toc
  };
  const tocPath = path.join(bookDir, 'toc.json');
  fs.writeFileSync(tocPath, JSON.stringify(tocPayload, null, 2) + '\n', 'utf8');
  const fts = buildBookFts(bookDir, toc.chapters, res.markdown);

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      slug,
      title,
      tocPath: `.harness/books/${slug}/toc.json`,
      chapterCount: toc.chapterCount,
      strategy: toc.strategy,
      estimatedFullTokens: toc.estimatedFullTokens,
      estimatedTocTokens: toc.estimatedTocTokens,
      ftsOk: fts.ok
    }, null, 2));
  } else {
    const savings = toc.estimatedFullTokens > 0
      ? Math.max(0, Math.round((1 - toc.estimatedTocTokens / toc.estimatedFullTokens) * 100))
      : 0;
    console.log(`Book indexed: ${slug} (${toc.chapterCount} ${toc.strategy}, full ~${toc.estimatedFullTokens} tok -> TOC ~${toc.estimatedTocTokens} tok, ~${savings}% smaller, fts=${fts.ok ? 'ready' : 'js-fallback'})`);
    for (const ch of toc.chapters.slice(0, 20)) {
      console.log(`  [${ch.index}] ${'  '.repeat(Math.max(0, ch.level - 1))}${ch.title} (L${ch.startLine}-${ch.endLine})`);
    }
    if (toc.chapters.length > 20) console.log(`  ... (+${toc.chapters.length - 20} more; run: node tools/cog/book-index.mjs toc ${slug})`);
  }
  process.exit(0);
}

if (cmd === 'toc') {
  const slug = args[1];
  const tp = path.join(booksRoot, slug || '', 'toc.json');
  if (!slug || !fs.existsSync(tp)) {
    console.error(`Unknown book slug "${slug || ''}". Run: node tools/cog/book-index.mjs list`);
    process.exit(1);
  }
  const toc = JSON.parse(fs.readFileSync(tp, 'utf8'));
  if (args.includes('--json')) {
    console.log(JSON.stringify(toc, null, 2));
  } else {
    console.log(`# ${toc.title} (${toc.chapterCount} ${toc.strategy}, full ~${toc.estimatedFullTokens} tok vs TOC ~${toc.estimatedTocTokens} tok)`);
    for (const ch of toc.chapters) {
      console.log(`[${ch.index}] ${'  '.repeat(Math.max(0, ch.level - 1))}${ch.title} (L${ch.startLine}-${ch.endLine}, ${ch.lineCount} lines)`);
    }
  }
  process.exit(0);
}

if (cmd === 'slice') {
  const slug = args[1];
  const bookDir = path.join(booksRoot, slug || '');
  const tp = path.join(bookDir, 'toc.json');
  const fp = path.join(bookDir, 'full.md');
  if (!slug || !fs.existsSync(tp) || !fs.existsSync(fp)) {
    console.error(`Unknown book slug "${slug || ''}". Run: node tools/cog/book-index.mjs list`);
    process.exit(1);
  }
  const toc = JSON.parse(fs.readFileSync(tp, 'utf8'));
  const full = fs.readFileSync(fp, 'utf8');
  const chNum = flag('chapter');
  const linesArg = flag('lines');
  const maxChars = Number(flag('max-chars', 16000));
  let s = 1;
  let e = toc.totalLines;
  let label = `L1-${e}`;
  if (chNum) {
    const ch = toc.chapters.find((c) => c.index === Number(chNum));
    if (!ch) {
      console.error(`Chapter ${chNum} not found (1..${toc.chapters.length})`);
      process.exit(1);
    }
    s = ch.startLine;
    e = ch.endLine;
    label = `[${ch.index}] ${ch.title} (L${s}-${e})`;
  } else if (linesArg && /^\d+:\d+$/.test(linesArg)) {
    [s, e] = linesArg.split(':').map(Number);
    label = `L${s}-${e}`;
  }
  const sliced = sliceLines(full, s, e, maxChars);
  console.log(`--- ${label} ---`);
  console.log(sliced.content);
  if (sliced.truncated) {
    console.log(`\n--- [truncated at L${sliced.endLine}; continue with --lines ${sliced.nextStartLine}:${sliced.requestedEndLine}] ---`);
  }
  process.exit(0);
}

if (cmd === 'search') {
  const slug = args[1];
  const kw = args[2];
  if (!slug || !kw) {
    console.error('Usage: book-index.mjs search <slug> <keyword> [--limit 5]');
    process.exit(1);
  }
  const bookDir = path.join(booksRoot, slug);
  if (!fs.existsSync(bookDir)) {
    console.error(`Unknown book slug "${slug}". Run: node tools/cog/book-index.mjs list`);
    process.exit(1);
  }
  const res = searchBookFts(bookDir, kw, Number(flag('limit', 5)));
  if (!res.hits.length) {
    console.log(`No matches in "${slug}" for "${kw}".`);
    process.exit(0);
  }
  console.log(`Matches in "${slug}" (${res.engine}):`);
  for (const h of res.hits) {
    console.log(`- [${h.idx}] ${h.title} (L${h.start_line}-${h.end_line}): ${String(h.snippet || '').replace(/\s+/g, ' ').trim()}`);
  }
  process.exit(0);
}

console.error(`Unknown book-index subcommand "${cmd}". Expected: build | toc | slice | search | list`);
process.exit(1);
