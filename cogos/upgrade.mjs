#!/usr/bin/env node
// Deterministic baseline-hash upgrader for CogOS vaults. Never touches vault/** files.
//   node cogos/upgrade.mjs --target <dir> --source <pkgDir> --audit
//   node cogos/upgrade.mjs --target <dir> --source <pkgDir> --apply
//   node cogos/upgrade.mjs --target <dir> --source <pkgDir> --resolve <file>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesAny } from '../tools/cog/lib/common.mjs';
import { sha256, regionsOf, mergeRegions } from './lib/merge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

export function runUpgrade({ target, source = path.join(HERE, '..'), mode = 'audit', resolveFile = null }) {
  const srcRoot = path.resolve(source);
  const dstRoot = path.resolve(target);
  const installPath = path.join(dstRoot, '.agents/cogos-install.json');
  if (!fs.existsSync(installPath)) {
    throw new Error(`missing .agents/cogos-install.json in ${dstRoot}`);
  }
  const install = JSON.parse(fs.readFileSync(installPath, 'utf8'));
  const srcDefaults = JSON.parse(fs.readFileSync(path.join(srcRoot, 'tools/cog/defaults.json'), 'utf8'));
  const srcManifest = JSON.parse(fs.readFileSync(path.join(srcRoot, '.agents/cogos-manifest.json'), 'utf8'));

  if (mode === 'resolve') {
    if (!resolveFile) throw new Error('--resolve requires a file path');
    const incoming = path.join(dstRoot, `${resolveFile}.cogos-incoming`);
    if (fs.existsSync(incoming)) fs.unlinkSync(incoming);
    const srcCandidate = path.join(srcRoot, resolveFile);
    if (fs.existsSync(srcCandidate)) {
      install.fileHashes[resolveFile] = sha256(fs.readFileSync(srcCandidate));
    }
    fs.writeFileSync(installPath, JSON.stringify(install, null, 2) + '\n', 'utf8');
    return { resolved: resolveFile, updates: [], conflicts: [], added: [] };
  }

  const installExclude = srcManifest.installExclude ?? [];
  const coreGlobs = [...(srcManifest.core ?? []), ...(srcManifest.packs ?? [])];
  const updates = [];
  const conflicts = [];
  const added = [];
  const regionUpdates = [];
  const regionConflicts = [];

  const packInfoPath = path.join(srcRoot, 'PACK-INFO.json');
  const candidateFiles = fs.existsSync(packInfoPath)
    ? Object.keys(JSON.parse(fs.readFileSync(packInfoPath, 'utf8')).fileHashes ?? {})
    : Object.keys(install.fileHashes ?? {});

  for (const rel of candidateFiles.sort()) {
    if (matchesAny(installExclude, rel) || rel.startsWith('cogos/templates/') || rel === '.agents/cogos-manifest.json') continue;
    if (!matchesAny(coreGlobs, rel)) continue;
    const srcFile = path.join(srcRoot, rel);
    if (!fs.existsSync(srcFile)) continue;
    const freshBuf = fs.readFileSync(srcFile);
    const freshHash = sha256(freshBuf);
    const baseHash = install.fileHashes?.[rel];
    const dstFile = path.join(dstRoot, rel);

    if (!fs.existsSync(dstFile)) {
      added.push(rel);
      if (mode === 'apply') {
        fs.mkdirSync(path.dirname(dstFile), { recursive: true });
        fs.writeFileSync(dstFile, freshBuf);
        fs.chmodSync(dstFile, fs.statSync(srcFile).mode & 0o777);
        install.fileHashes[rel] = freshHash;
      }
      continue;
    }

    const curBuf = fs.readFileSync(dstFile);
    const curHash = sha256(curBuf);
    if (curHash === freshHash) continue;

    if (!baseHash || curHash === baseHash) {
      updates.push(rel);
      if (mode === 'apply') {
        fs.writeFileSync(dstFile, freshBuf);
        fs.chmodSync(dstFile, fs.statSync(srcFile).mode & 0o777);
        install.fileHashes[rel] = freshHash;
      }
    } else {
      conflicts.push(rel);
      if (mode === 'apply') {
        fs.writeFileSync(`${dstFile}.cogos-incoming`, freshBuf);
      }
    }
  }

  // Managed regions in AGENTS.md
  const freshAgentsPath = path.join(srcRoot, 'cogos/templates/AGENTS.md');
  const dstAgentsPath = path.join(dstRoot, 'AGENTS.md');
  if (fs.existsSync(freshAgentsPath) && fs.existsSync(dstAgentsPath)) {
    const freshText = fs.readFileSync(freshAgentsPath, 'utf8');
    const curText = fs.readFileSync(dstAgentsPath, 'utf8');
    const baseRegions = install.managedRegions?.['AGENTS.md'] ?? {};
    const freshRegions = regionsOf(freshText, 'html');
    const nextRegions = { ...baseRegions };

    const merged = mergeRegions(
      curText,
      freshText,
      (name, curBlock, freshBlock) => {
        const curH = sha256(Buffer.from(curBlock));
        const freshH = sha256(Buffer.from(freshBlock));
        const baseH = baseRegions[name];
        if (!baseH || curH === baseH) {
          regionUpdates.push(`AGENTS.md#${name}`);
          nextRegions[name] = freshH;
          return true;
        }
        regionConflicts.push(`AGENTS.md#${name}`);
        return false;
      },
      'html'
    );

    if (mode === 'apply' && merged !== curText) {
      fs.writeFileSync(dstAgentsPath, merged, 'utf8');
      install.managedRegions = { ...(install.managedRegions ?? {}), 'AGENTS.md': nextRegions };
    }
    if (mode === 'apply' && regionConflicts.length) {
      const incomingPath = path.join(dstRoot, 'AGENTS.md.cogos-incoming');
      const snippets = regionConflicts
        .map((id) => id.split('#')[1])
        .map((name) => freshRegions.get(name))
        .filter(Boolean)
        .join('\n\n');
      fs.writeFileSync(incomingPath, `${snippets}\n`, 'utf8');
    }
  }

  if (mode === 'apply') {
    install.cogosVersion = srcDefaults.cogosVersion;
    install.updatedAt = new Date().toISOString();
    fs.writeFileSync(installPath, JSON.stringify(install, null, 2) + '\n', 'utf8');
  }

  return {
    cogosVersion: srcDefaults.cogosVersion,
    mode,
    added,
    updates,
    conflicts,
    regionUpdates,
    regionConflicts
  };
}

if (process.argv[1] && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const target = opt('target');
  const source = opt('source') ? path.resolve(opt('source')) : path.join(HERE, '..');
  if (!target) {
    console.error('usage: cogos/upgrade.mjs --target <dir> [--source <pkgDir>] [--audit | --apply | --resolve <file>]');
    process.exit(2);
  }
  const mode = opt('resolve') ? 'resolve' : args.includes('--apply') ? 'apply' : 'audit';
  const res = runUpgrade({ target, source, mode, resolveFile: opt('resolve') });
  console.log(JSON.stringify(res, null, 2));
}
