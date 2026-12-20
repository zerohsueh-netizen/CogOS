// Merge primitives shared by cogos/init.mjs and cogos/upgrade.mjs. Zero dependencies.
import crypto from 'node:crypto';
export { validateManagedRegions } from '../../tools/cog/lib/common.mjs';

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const REGION_BY_STYLE = {
  html: /<!-- cogos:managed (\S+) -->[\s\S]*?<!-- \/cogos:managed -->/g,
  hash: /^[ \t]*# cogos:managed (\S+)[ \t]*\r?\n[\s\S]*?^[ \t]*# \/cogos:managed[ \t]*$/gm
};

const regionRegex = (style = 'html') => {
  const base = REGION_BY_STYLE[style];
  if (!base) throw new Error(`unknown managed-region style: ${style}`);
  return new RegExp(base.source, base.flags);
};

export function regionsOf(text, style = 'html') {
  return new Map([...String(text).matchAll(regionRegex(style))].map((m) => [m[1], m[0]]));
}

/**
 * Replaces managed regions in `existing` with their versions in `fresh`.
 * `allow(name, currentBlock, freshBlock)` can veto a replacement (preserving vault edits).
 */
export function mergeRegions(existing, fresh, allow = () => true, style = 'html') {
  const wanted = regionsOf(fresh, style);
  let changed = false;
  const out = String(existing).replace(regionRegex(style), (block, name) => {
    const w = wanted.get(name);
    if (w && w !== block && allow(name, block, w)) {
      changed = true;
      return w;
    }
    return block;
  });
  return changed ? out : existing;
}

/** Fills in keys missing in `a` from `b`; existing values in `a` are never overwritten. */
export function addMissing(a, b, skip = () => false) {
  if (Array.isArray(a) || typeof a !== 'object' || a === null) return a ?? b;
  const out = { ...a };
  for (const k of Object.keys(b ?? {})) {
    if (k in a) {
      out[k] = typeof a[k] === 'object' && a[k] !== null && !Array.isArray(a[k]) ? addMissing(a[k], b[k], skip) : a[k];
    } else if (!skip(b[k])) {
      out[k] = b[k];
    }
  }
  return out;
}

export function appendMissingLines(existing, fresh) {
  const have = new Set(String(existing).split('\n'));
  const missing = String(fresh).split('\n').filter((l) => l.trim() && !l.startsWith('#') && !have.has(l));
  return missing.length ? `${String(existing).replace(/\n*$/, '\n')}\n# cogos\n${missing.join('\n')}\n` : existing;
}
