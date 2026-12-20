// Unified stdin/stdout hook protocol adapter across IDEs (Antigravity, Claude Code, Codex, Cursor).
import fs from 'node:fs';
import path from 'node:path';

const PATH_KEYS = new Set([
  'file_path', 'path', 'notebook_path', 'filePath', 'target_file', 'target_notebook',
  'Path', 'TargetFile', 'AbsolutePath', 'TargetNotebook', 'file', 'files'
]);
const PATCH_RE = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm;

function parseHostFlag(argv = process.argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    if (a === '--host' && i + 1 < argv.length) return String(argv[i + 1]).trim();
    if (a.startsWith('--host=')) return a.slice('--host='.length).trim();
  }
  return '';
}

export function detectHost(argv = process.argv, payload = {}, env = process.env) {
  const cliHost = parseHostFlag(argv);
  if (payload && typeof payload === 'object') {
    if (payload.toolCall && typeof payload.toolCall === 'object') return 'antigravity';
    if ('conversationId' in payload && ('workspacePaths' in payload || 'artifactDirectoryPath' in payload || 'stepIdx' in payload)) {
      return 'antigravity';
    }
  }
  if (env.CODEX_CI || env.CODEX_THREAD_ID || env.CODEX_SANDBOX) return 'codex';
  if ((cliHost === 'claude' || !cliHost) && !env.CLAUDE_PROJECT_DIR) {
    if (payload?.tool_name === 'apply_patch' || payload?.toolName === 'apply_patch') return 'codex';
  }
  return cliHost || 'unknown';
}

export async function readStdinJson(stdin = process.stdin) {
  if (!stdin || stdin.isTTY) return {};
  let raw = '';
  for await (const chunk of stdin) raw += chunk;
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function realpathSafe(p) {
  const resolved = path.resolve(p);
  try {
    return fs.realpathSync(resolved);
  } catch {
    const parent = path.dirname(resolved);
    if (parent === resolved) return resolved;
    return path.join(realpathSafe(parent), path.basename(resolved));
  }
}

export function extractPaths(payload, { baseDir, rootDir, env = process.env } = {}) {
  const files = new Set();
  const addPatchMatches = (text) => {
    PATCH_RE.lastIndex = 0;
    for (const m of text.matchAll(PATCH_RE)) {
      if (m[1]?.trim()) files.add(m[1].trim());
    }
  };
  const scan = (v, key) => {
    if (typeof v === 'string') {
      if (PATH_KEYS.has(key)) files.add(v);
      addPatchMatches(v);
    } else if (Array.isArray(v)) {
      for (const x of v) {
        if (typeof x === 'string' && PATH_KEYS.has(key)) files.add(x);
        else scan(x, key);
      }
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) scan(x, k);
    }
  };
  scan(payload, '');

  const workspaceBase = Array.isArray(payload?.workspacePaths) ? payload.workspacePaths[0] : '';
  const base = baseDir || env.CLAUDE_PROJECT_DIR || payload?.cwd || workspaceBase || rootDir;
  if (!rootDir) return [...files].sort();

  const realRoot = realpathSafe(rootDir);
  const normalized = new Set();
  for (const f of files) {
    const targetAbs = realpathSafe(path.resolve(base, f));
    const rel = path.relative(realRoot, targetAbs).split(path.sep).join('/');
    if (rel && rel !== '.' && !rel.startsWith('..')) normalized.add(rel);
  }
  return [...normalized].sort();
}

export function formatSessionStart(host, text) {
  if (host === 'antigravity') {
    return JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: text } }] }) + '\n';
  }
  return `${text}\n`;
}

export function emitSessionStart(host, text) {
  process.stdout.write(formatSessionStart(host, text));
}

export function formatPreToolDecision(host, { decision, reason = '' }) {
  if (host === 'antigravity') {
    const body = reason ? { decision, reason } : { decision };
    return { exitCode: 0, stdout: JSON.stringify(body) + '\n', stderr: '' };
  }
  if (decision === 'allow') return { exitCode: 0, stdout: '', stderr: '' };
  if (host === 'claude' && decision === 'ask') {
    return {
      exitCode: 0,
      stdout: JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: reason
        }
      }) + '\n',
      stderr: ''
    };
  }
  const suffix = decision === 'ask' ? ' (set COGOS_ALLOW_PROTECTED=1 to override for this session)' : '';
  return { exitCode: 2, stdout: '', stderr: `[cogos] ${reason}${suffix}\n` };
}

export function emitPreToolDecision(host, decisionObj) {
  const { exitCode, stdout, stderr } = formatPreToolDecision(host, decisionObj);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(exitCode);
}

export function formatPostToolFeedback(host, { summary = '', hasErrors = false } = {}) {
  if (host === 'antigravity') return { exitCode: 0, stdout: '{}\n', stderr: '' };
  if (!summary) return { exitCode: 0, stdout: '', stderr: '' };
  if (host === 'claude') {
    return {
      exitCode: 0,
      stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: summary } }) + '\n',
      stderr: ''
    };
  }
  if (hasErrors) return { exitCode: 2, stdout: '', stderr: `${summary}\n` };
  return { exitCode: 0, stdout: `${summary}\n`, stderr: '' };
}

export function emitPostToolFeedback(host, opts) {
  const { exitCode, stdout, stderr } = formatPostToolFeedback(host, opts);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(exitCode);
}

export function isStopContinuation(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.continuationActive === true || payload.stop_hook_active === true) return true;
  if (typeof payload.terminationReason === 'string' && payload.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL') {
    return true;
  }
  return false;
}

export function formatStopDecision(host, { block = false, reason = '' } = {}) {
  if (!block) return { exitCode: 0, stdout: host === 'antigravity' ? '{}\n' : '', stderr: '' };
  const decision = host === 'antigravity' ? 'continue' : 'block';
  return { exitCode: 0, stdout: JSON.stringify({ decision, reason }) + '\n', stderr: '' };
}

export function emitStopDecision(host, opts) {
  const { exitCode, stdout, stderr } = formatStopDecision(host, opts);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(exitCode);
}
