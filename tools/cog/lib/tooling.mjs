// Zero-dependency optional external tooling adapter layer for CogOS.
// Detects & wraps: markitdown, yt-dlp, qmd, rg, sqlite3 (FTS5), agent-browser, graphify.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const INSTALL_HINTS = {
  markitdown: 'pip install markitdown',
  ytDlp: 'brew install yt-dlp',
  qmd: 'npm install -g @tobilu/qmd',
  rg: 'brew install ripgrep',
  sqlite3: 'built-in on macOS / apt install sqlite3',
  agentBrowser: 'npm install -g agent-browser',
  graphify: 'uv tool install graphifyy'
};

function isExecutable(filePath) {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveBinary(names) {
  const list = Array.isArray(names) ? names : [names];
  const exts = process.platform === 'win32' ? ['', '.cmd', '.exe', '.bat'] : [''];
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const name of list) {
    for (const dir of pathDirs) {
      for (const ext of exts) {
        const candidate = path.join(dir, name + ext);
        if (isExecutable(candidate)) return { name, path: candidate };
      }
    }
  }
  return null;
}

function checkIgnored(rootDir, targetRel) {
  const r = spawnSync('git', ['check-ignore', '-q', targetRel], { cwd: rootDir, stdio: 'ignore' });
  return r.status === 0;
}

function isGitRepo(rootDir) {
  return spawnSync('git', ['rev-parse', '--git-dir'], { cwd: rootDir, stdio: 'ignore' }).status === 0;
}

export function detectTooling(rootDir, cfg = {}) {
  const t = cfg.tooling ?? {};
  const specs = [
    ['markitdown', ['markitdown'], t.markitdown?.enabled],
    ['ytDlp', ['yt-dlp'], t.ytDlp?.enabled],
    ['qmd', ['qmd'], t.qmd?.enabled],
    ['rg', ['rg'], t.rg?.enabled],
    ['sqlite3', ['sqlite3'], t.sqlite3?.enabled],
    ['agentBrowser', ['agent-browser'], t.agentBrowser?.enabled],
    ['graphify', ['graphify'], t.graphify?.enabled]
  ];
  const out = {};
  for (const [key, bins, enabled] of specs) {
    const bin = enabled === false ? null : resolveBinary(bins);
    out[key] = {
      enabled: enabled !== false,
      active: Boolean(bin),
      binary: bin?.name ?? null,
      binaryPath: bin?.path ?? null,
      installHint: INSTALL_HINTS[key]
    };
  }
  const dbRel = t.sqlite3?.dbPath ?? '.harness/cogos-fts.db';
  out.sqlite3.dbPath = dbRel;
  out.sqlite3.dbExists = fs.existsSync(path.join(rootDir, dbRel));

  const outDir = t.graphify?.outDir ?? 'graphify-out';
  out.graphify.outDir = outDir;
  const inGit = isGitRepo(rootDir);
  out.graphify.ignoredInGit = !inGit || checkIgnored(rootDir, `${outDir}/graph.json`);
  out.graphify.outExists = fs.existsSync(path.join(rootDir, outDir));
  out.qmd.collection = t.qmd?.collection ?? 'cogos-knowledge';
  return out;
}

/** Pure WebVTT cleaner: strips headers, timestamps, cue markup & consecutive duplicate lines. */
export function cleanVttToText(vttRaw) {
  const lines = String(vttRaw || '').replace(/\r\n?/g, '\n').split('\n');
  const cleaned = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(WEBVTT|Kind:|Language:|NOTE\b|STYLE\b|REGION\b)/i.test(line)) continue;
    if (/^\d+$/.test(line)) continue;
    if (/-->/.test(line)) continue;
    const text = line
      .replace(/<\d{2}:\d{2}:\d{2}\.\d{3}>/g, '')
      .replace(/<\/?[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    if (cleaned.length && cleaned[cleaned.length - 1] === text) continue;
    cleaned.push(text);
  }
  return cleaned.join('\n');
}

export function runMarkitdown(fileOrUrl, { timeoutMs = 60000 } = {}) {
  const bin = resolveBinary(['markitdown']);
  if (!bin) return { ok: false, markdown: '', error: `markitdown not installed (${INSTALL_HINTS.markitdown})` };
  const res = spawnSync(bin.path, [fileOrUrl], {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  if (res.error || res.status !== 0) {
    return { ok: false, markdown: '', error: String(res.error?.message || res.stderr || `exit ${res.status}`).trim() };
  }
  return { ok: true, markdown: String(res.stdout || '').trim(), error: null };
}

export function runYtDlpTranscript(url, { langs = 'zh-Hans,zh-Hant,zh,en', timeoutMs = 120000 } = {}) {
  const bin = resolveBinary(['yt-dlp']);
  if (!bin) return { ok: false, error: `yt-dlp not installed (${INSTALL_HINTS.ytDlp})` };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-yt-'));
  try {
    const metaRes = spawnSync(bin.path, ['--dump-json', '--no-playlist', '--skip-download', url], {
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let meta = {};
    if (metaRes.status === 0 && metaRes.stdout.trim()) {
      try { meta = JSON.parse(metaRes.stdout.trim().split('\n')[0]); } catch { meta = {}; }
    }
    const subRes = spawnSync(
      bin.path,
      ['--no-playlist', '--skip-download', '--write-subs', '--write-auto-subs', '--sub-format', 'vtt', '--sub-langs', langs, '-o', path.join(tmpDir, 'vid.%(ext)s'), url],
      { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const vtts = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.vtt')).sort();
    let transcript = '';
    let subtitleLang = null;
    if (vtts.length) {
      const preferred = langs.split(',').map((s) => s.trim()).filter(Boolean);
      let chosen = vtts[0];
      for (const l of preferred) {
        const hit = vtts.find((f) => f.includes(`.${l}.vtt`));
        if (hit) { chosen = hit; subtitleLang = l; break; }
      }
      if (!subtitleLang) {
        const m = /\.([^.]+)\.vtt$/.exec(chosen);
        subtitleLang = m ? m[1] : 'unknown';
      }
      transcript = cleanVttToText(fs.readFileSync(path.join(tmpDir, chosen), 'utf8'));
    }
    if (!meta.title && !transcript) {
      return { ok: false, error: String(metaRes.stderr || subRes.stderr || 'yt-dlp returned no metadata or subtitles').trim() };
    }
    return {
      ok: true,
      title: meta.title || 'Untitled Video',
      uploader: meta.uploader || meta.channel || '',
      duration: meta.duration ?? null,
      chapters: Array.isArray(meta.chapters) ? meta.chapters.map((c) => ({ start: c.start_time, title: c.title })) : [],
      subtitleLang,
      transcript,
      error: null
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const sqlLit = (s) => `'${String(s ?? '').replace(/'/g, "''")}'`;

export function buildSqliteFts(rootDir, docs, dbRelPath = '.harness/cogos-fts.db') {
  const bin = resolveBinary(['sqlite3']);
  if (!bin) return { ok: false, error: 'sqlite3 not installed' };
  const dbAbs = path.join(rootDir, dbRelPath);
  fs.mkdirSync(path.dirname(dbAbs), { recursive: true });
  if (fs.existsSync(dbAbs)) fs.unlinkSync(dbAbs);

  const sql = [
    'PRAGMA journal_mode=OFF;',
    'CREATE VIRTUAL TABLE docs USING fts5(id UNINDEXED, title, domains, path UNINDEXED, body);',
    'BEGIN;'
  ];
  for (const d of docs) {
    const doms = [].concat(d.data?.domains ?? (d.data?.domain ? [d.data.domain] : [])).join(' ');
    sql.push(`INSERT INTO docs(id, title, domains, path, body) VALUES (${sqlLit(d.id)}, ${sqlLit(d.title)}, ${sqlLit(doms)}, ${sqlLit(d.path)}, ${sqlLit(d.body)});`);
  }
  sql.push('COMMIT;');

  const res = spawnSync(bin.path, [dbAbs], { input: sql.join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  if (res.error || res.status !== 0) {
    return { ok: false, error: String(res.error?.message || res.stderr || `exit ${res.status}`).trim() };
  }
  return { ok: true, dbPath: dbRelPath, count: docs.length, error: null };
}

export function searchSqliteFts(rootDir, queryText, dbRelPath = '.harness/cogos-fts.db', limit = 10) {
  const bin = resolveBinary(['sqlite3']);
  const dbAbs = path.join(rootDir, dbRelPath);
  if (!bin || !fs.existsSync(dbAbs)) return { ok: false, hits: [], error: 'sqlite3 FTS index unavailable' };
  const tokens = String(queryText || '').trim().split(/\s+/).filter(Boolean).map((t) => `"${t.replace(/"/g, '""')}"`);
  if (!tokens.length) return { ok: true, hits: [], error: null };
  const matchExpr = tokens.join(' ');
  const sql = `SELECT id, title, domains, path, bm25(docs) AS score FROM docs WHERE docs MATCH ${sqlLit(matchExpr)} ORDER BY score LIMIT ${Number(limit) || 10};`;
  const res = spawnSync(bin.path, ['-json', dbAbs, sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.error || res.status !== 0) {
    // Fallback for CJK substring when FTS5 unicode61 tokenizer splits whole runs
    const likeSql = `SELECT id, title, domains, path, 0 AS score FROM docs WHERE id LIKE ${sqlLit(`%${queryText}%`)} OR title LIKE ${sqlLit(`%${queryText}%`)} OR body LIKE ${sqlLit(`%${queryText}%`)} LIMIT ${Number(limit) || 10};`;
    const fb = spawnSync(bin.path, ['-json', dbAbs, likeSql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (fb.status !== 0) return { ok: false, hits: [], error: String(fb.stderr || res.stderr).trim() };
    const rows = fb.stdout.trim() ? JSON.parse(fb.stdout) : [];
    return { ok: true, hits: rows, error: null };
  }
  const rows = res.stdout.trim() ? JSON.parse(res.stdout) : [];
  if (rows.length) return { ok: true, hits: rows, error: null };
  // CJK exact substring fallback inside sqlite when unicode61 misses partial CJK word
  const likeSql = `SELECT id, title, domains, path, 0 AS score FROM docs WHERE id LIKE ${sqlLit(`%${queryText}%`)} OR title LIKE ${sqlLit(`%${queryText}%`)} OR body LIKE ${sqlLit(`%${queryText}%`)} LIMIT ${Number(limit) || 10};`;
  const fb = spawnSync(bin.path, ['-json', dbAbs, likeSql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const fbRows = fb.status === 0 && fb.stdout.trim() ? JSON.parse(fb.stdout) : [];
  return { ok: true, hits: fbRows, error: null };
}

export function runQmdSearch(queryText, { mode = 'search', collection = 'cogos-knowledge', limit = 10, timeoutMs = 45000 } = {}) {
  const bin = resolveBinary(['qmd']);
  if (!bin) return { ok: false, hits: [], error: `qmd not installed (${INSTALL_HINTS.qmd})` };
  const sub = ['search', 'query', 'vsearch'].includes(mode) ? mode : 'search';
  const args = [sub, String(queryText), '-n', String(limit), '--format', 'json', '--full-path'];
  if (collection) args.push('-c', String(collection));
  const res = spawnSync(bin.path, args, { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.error || res.status !== 0) {
    return { ok: false, hits: [], error: String(res.error?.message || res.stderr || res.stdout || `exit ${res.status}`).trim() };
  }
  try {
    const parsed = res.stdout.trim() ? JSON.parse(res.stdout.trim()) : [];
    const hits = Array.isArray(parsed) ? parsed : [];
    return { ok: true, hits, error: null };
  } catch (e) {
    return { ok: false, hits: [], error: `failed to parse qmd JSON: ${e.message}` };
  }
}

export function syncQmdCollection(rootDir, { collection = 'cogos-knowledge', embed = false, timeoutMs = 300000 } = {}) {
  const bin = resolveBinary(['qmd']);
  if (!bin) return { ok: false, error: `qmd not installed (${INSTALL_HINTS.qmd})` };
  const targetDir = path.join(rootDir, 'knowledge');
  const listRes = spawnSync(bin.path, ['collection', 'list'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (!String(listRes.stdout || '').includes(collection)) {
    const addRes = spawnSync(bin.path, ['collection', 'add', targetDir, '--name', collection], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (addRes.status !== 0) return { ok: false, error: String(addRes.stderr || addRes.stdout).trim() };
  }
  const updRes = spawnSync(bin.path, ['update'], { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] });
  if (updRes.status !== 0) return { ok: false, error: String(updRes.stderr || updRes.stdout).trim() };
  let embedStatus = 'skipped';
  if (embed) {
    const emRes = spawnSync(bin.path, ['embed'], { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] });
    embedStatus = emRes.status === 0 ? 'ok' : `failed: ${String(emRes.stderr || emRes.stdout).trim().split('\n')[0]}`;
  }
  return { ok: true, collection, embedStatus, error: null };
}
