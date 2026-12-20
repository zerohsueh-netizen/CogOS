#!/usr/bin/env node
// Initializes a standalone CogOS vault from a package (or source repo) and records SHA-256 baselines.
//   node cogos/init.mjs --target <dir> [--source <pkgDir>] [--values <values.json>] [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesAny } from '../tools/cog/lib/common.mjs';
import { sha256, regionsOf } from './lib/merge.mjs';
import { renderTemplate } from './render.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const DRY = args.includes('--dry-run');

function walkFiles(dir) {
  const out = [];
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['.git', 'node_modules', '.harness', 'graphify-out'].includes(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) go(full);
      else out.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  if (fs.existsSync(dir)) go(dir);
  return out.sort();
}

export function initVault({ target, source = path.join(HERE, '..'), values = {}, dryRun = false }) {
  const srcRoot = path.resolve(source);
  const dstRoot = path.resolve(target);
  const manifest = JSON.parse(fs.readFileSync(path.join(srcRoot, '.agents/cogos-manifest.json'), 'utf8'));
  const defaults = JSON.parse(fs.readFileSync(path.join(srcRoot, 'tools/cog/defaults.json'), 'utf8'));
  const ph = JSON.parse(fs.readFileSync(path.join(srcRoot, 'cogos/placeholders.json'), 'utf8'));
  const mergedValues = {
    ...ph.example,
    CREATED_DATE: new Date().toISOString().slice(0, 10),
    ...values
  };

  const installExclude = manifest.installExclude ?? [];
  const coreGlobs = [...(manifest.core ?? []), ...(manifest.packs ?? [])];
  const fileHashes = {};
  const managedRegions = {};
  const planned = [];

  // 1. Copy core & packs (excluding installer-only files)
  for (const rel of walkFiles(srcRoot)) {
    if (rel === 'PACK-INFO.json' || matchesAny(installExclude, rel)) continue;
    if (!matchesAny(coreGlobs, rel)) continue;
    if (rel.startsWith('cogos/templates/')) continue;
    const buf = fs.readFileSync(path.join(srcRoot, rel));
    fileHashes[rel] = sha256(buf);
    planned.push({ kind: 'core', rel, buf, mode: fs.statSync(path.join(srcRoot, rel)).mode & 0o777 });
  }

  // 2. Render templates -> target root (never overwrite existing vault files)
  const tplDir = path.join(srcRoot, 'cogos/templates');
  const tplMap = {
    'cog.config.json': '.agents/cog.config.json'
  };
  const tplSkip = new Set(['cogos-ci.yml', 'core-package.json']);
  for (const rel of walkFiles(tplDir)) {
    if (tplSkip.has(rel)) continue;
    const destRel = tplMap[rel] ?? rel;
    const raw = fs.readFileSync(path.join(tplDir, rel), 'utf8');
    const rendered = renderTemplate(raw, mergedValues);
    if (destRel === 'AGENTS.md') {
      const regions = regionsOf(rendered, 'html');
      managedRegions['AGENTS.md'] = Object.fromEntries([...regions].map(([k, v]) => [k, sha256(Buffer.from(v))]));
    }
    const destAbs = path.join(dstRoot, destRel);
    if (!fs.existsSync(destAbs)) {
      planned.push({ kind: 'template', rel: destRel, buf: Buffer.from(rendered, 'utf8'), mode: 0o644 });
    }
  }

  // 3. Emit target vault manifest
  const vaultManifest = {
    $comment: 'CogOS vault file ownership manifest. Every tracked file belongs to exactly one class.',
    core: (manifest.core ?? []).filter((g) => !installExclude.includes(g)),
    packs: manifest.packs ?? [],
    template: [],
    shared: manifest.shared ?? [],
    vault: ['meta/**', 'knowledge/**', 'inbox/**', 'radar/**', 'state/**', 'README.md'],
    leakExempt: manifest.leakExempt ?? []
  };
  planned.push({
    kind: 'shared',
    rel: '.agents/cogos-manifest.json',
    buf: Buffer.from(JSON.stringify(vaultManifest, null, 2) + '\n', 'utf8'),
    mode: 0o644
  });

  if (!dryRun) {
    fs.mkdirSync(dstRoot, { recursive: true });
    for (const item of planned) {
      const dest = path.join(dstRoot, item.rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, item.buf);
      fs.chmodSync(dest, item.mode);
    }
    const installRecord = {
      schemaVersion: 1,
      cogosVersion: defaults.cogosVersion,
      installedAt: new Date().toISOString(),
      fileHashes,
      managedRegions
    };
    fs.mkdirSync(path.join(dstRoot, '.agents'), { recursive: true });
    fs.writeFileSync(path.join(dstRoot, '.agents/cogos-install.json'), JSON.stringify(installRecord, null, 2) + '\n', 'utf8');
  }

  return { cogosVersion: defaults.cogosVersion, filesWritten: planned.length, dryRun };
}

if (process.argv[1] && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const target = opt('target');
  if (!target) {
    console.error('usage: cogos/init.mjs --target <dir> [--source <pkgDir>] [--values <values.json>] [--dry-run]');
    process.exit(2);
  }
  const source = opt('source') ? path.resolve(opt('source')) : path.join(HERE, '..');
  const values = opt('values') ? JSON.parse(fs.readFileSync(path.resolve(opt('values')), 'utf8')) : {};
  const res = initVault({ target, source, values, dryRun: DRY });
  console.log(`cogos init${DRY ? ' (dry-run)' : ''}: CogOS v${res.cogosVersion}, ${res.filesWritten} file(s) -> ${path.resolve(target)}`);
}
