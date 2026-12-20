// Registry of IDE adapters and shared helpers for deterministic mirror & partial-key hook generation.
import { GEN_MARK } from '../lib/common.mjs';
import antigravity from './antigravity.mjs';
import claude from './claude.mjs';
import codex from './codex.mjs';
import cursor from './cursor.mjs';
import trae from './trae.mjs';

export const ADAPTERS = [antigravity, codex, claude, trae, cursor];

export const header = (src) => `<!-- ${GEN_MARK} from ${src}. DO NOT EDIT. Run: node tools/cog/sync.mjs -->`;

export function renderFrontmatterRule(r, { stripDescOnManual = true } = {}) {
  const fm = [];
  if (!(stripDescOnManual && r.trigger === 'manual')) fm.push(`description: ${r.description || r.name}`);
  if (r.trigger === 'glob' && r.globs.length) fm.push(`globs: ${r.globs.join(',')}`);
  fm.push(`alwaysApply: ${r.trigger === 'always_on'}`);
  return `---\n${fm.join('\n')}\n---\n${header(r.file)}\n\n${r.body}\n`;
}

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isHarnessEntry = (entry) => JSON.stringify(entry).includes('tools/cog/guards/');

function parseJsonObjectSafe(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: true, empty: true, obj: {} };
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) ? { ok: true, empty: false, obj: parsed } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export function mergeNamedHookFile(existingText, key, value) {
  const parsed = parseJsonObjectSafe(existingText);
  if (!parsed.ok) {
    if (value === null) return { kind: 'noop' };
    return { kind: 'file', content: JSON.stringify({ [key]: value }, null, 2) + '\n' };
  }
  const obj = { ...parsed.obj };
  if (value === null) {
    if (parsed.empty || !(key in obj)) return { kind: 'noop' };
    delete obj[key];
    if (Object.keys(obj).length === 0) return { kind: 'delete' };
    return { kind: 'file', content: JSON.stringify(obj, null, 2) + '\n' };
  }
  obj[key] = value;
  return { kind: 'file', content: JSON.stringify(obj, null, 2) + '\n' };
}

export function mergeHooksSettingsFile(existingText, desiredHooks, style = 'claude') {
  const parsed = parseJsonObjectSafe(existingText);
  if (desiredHooks === null) {
    if (!parsed.ok || parsed.empty) return { kind: 'noop' };
    if (!existingText.includes('tools/cog/guards/')) return { kind: 'noop' };
    const nextObj = { ...parsed.obj };
    if (isPlainObject(nextObj.hooks)) {
      const nextHooks = {};
      for (const [ev, list] of Object.entries(nextObj.hooks)) {
        if (!Array.isArray(list)) {
          nextHooks[ev] = list;
          continue;
        }
        const kept = list.filter((e) => !isHarnessEntry(e));
        if (kept.length) nextHooks[ev] = kept;
      }
      if (Object.keys(nextHooks).length) nextObj.hooks = nextHooks;
      else delete nextObj.hooks;
    }
    if (style === 'cursor' && !('hooks' in nextObj) && Object.keys(nextObj).length === 1 && 'version' in nextObj) {
      delete nextObj.version;
    }
    if (Object.keys(nextObj).length === 0) return { kind: 'delete' };
    return { kind: 'file', content: JSON.stringify(nextObj, null, 2) + '\n' };
  }

  const base = parsed.ok ? parsed.obj : {};
  const existingHooks = isPlainObject(base.hooks) ? base.hooks : {};
  const nextHooks = {};
  const eventNames = [...new Set([...Object.keys(desiredHooks), ...Object.keys(existingHooks)])];
  for (const ev of eventNames) {
    const prev = Array.isArray(existingHooks[ev]) ? existingHooks[ev].filter((e) => !isHarnessEntry(e)) : [];
    const want = Array.isArray(desiredHooks[ev]) ? desiredHooks[ev] : [];
    const combined = [...want, ...prev];
    if (combined.length) nextHooks[ev] = combined;
  }

  const nextObj = {};
  if (style === 'cursor') nextObj.version = base.version ?? 1;
  for (const [k, v] of Object.entries(base)) {
    if (k === 'hooks' || (style === 'cursor' && k === 'version')) continue;
    nextObj[k] = v;
  }
  nextObj.hooks = nextHooks;
  return { kind: 'file', content: JSON.stringify(nextObj, null, 2) + '\n' };
}
