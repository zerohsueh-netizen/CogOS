#!/usr/bin/env node
// Assembles the owner-agnostic CogOS distribution package (core + packs + template).
//   node cogos/pack.mjs --out <dir>      write flat package to <dir>
//   node cogos/pack.mjs --repo <dir>     write standard root-layout open-core git repo (no payload/ wrapper)
//   node cogos/pack.mjs --verify <dir>   exit 1 if <dir> differs from a fresh package
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sha256 } from './lib/merge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.resolve(process.env.COGOS_SOURCE ?? path.join(HERE, '..'));
const common = await import(pathToFileURL(path.join(SOURCE, 'tools/cog/lib/common.mjs')).href);
const { matchesAny } = common;

const manifest = JSON.parse(fs.readFileSync(path.join(SOURCE, '.agents/cogos-manifest.json'), 'utf8'));
const defaults = JSON.parse(fs.readFileSync(path.join(SOURCE, 'tools/cog/defaults.json'), 'utf8'));
const REPO_WRAPPERS = new Set(['README.md', 'package.json', '.gitignore', '.github/workflows/cogos-ci.yml', 'PACK-INFO.json']);

function listSource() {
  try {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: SOURCE,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .split('\n')
      .filter(Boolean)
      .filter((f) => fs.existsSync(path.join(SOURCE, f)));
  } catch {
    const out = [];
    const go = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) {
          if (!['.git', 'node_modules', '.harness', 'graphify-out'].includes(e.name)) go(full);
        } else {
          out.push(path.relative(SOURCE, full).split(path.sep).join('/'));
        }
      }
    };
    go(SOURCE);
    return out.sort();
  }
}

function sourceCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: SOURCE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'uncommitted';
  }
}

export function packageFiles() {
  const files = new Map();
  const includeGlobs = [...(manifest.core ?? []), ...(manifest.packs ?? []), ...(manifest.template ?? [])];
  for (const f of listSource()) {
    if (matchesAny(defaults.generatedGlobs ?? [], f)) continue;
    const full = path.join(SOURCE, f);
    if (!fs.existsSync(full) || fs.lstatSync(full).isSymbolicLink()) continue;
    if (matchesAny(includeGlobs, f)) files.set(f, fs.readFileSync(full));
  }
  const pkgManifest = {
    $comment: 'CogOS open core package manifest (no personal vault files).',
    core: manifest.core ?? [],
    packs: manifest.packs ?? [],
    template: manifest.template ?? [],
    shared: manifest.shared ?? [],
    vault: [],
    installExclude: manifest.installExclude ?? [],
    leakExempt: manifest.leakExempt ?? []
  };
  files.set('.agents/cogos-manifest.json', Buffer.from(JSON.stringify(pkgManifest, null, 2) + '\n'));
  return files;
}

function writePackage(dir) {
  const files = packageFiles();
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, buf] of files) {
    const dest = path.join(dir, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    const src = path.join(SOURCE, f);
    if (fs.existsSync(src)) fs.chmodSync(dest, fs.statSync(src).mode & 0o777);
  }
  const fileHashes = Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, buf]) => [f, sha256(buf)]));
  const info = {
    cogosVersion: defaults.cogosVersion,
    sourceCommit: sourceCommit(),
    files: files.size,
    fileHashes
  };
  fs.writeFileSync(path.join(dir, 'PACK-INFO.json'), JSON.stringify(info, null, 2) + '\n');
  return files.size;
}

function walkDir(dir) {
  const out = [];
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (['.git', 'node_modules', '.harness', 'graphify-out'].includes(e.name)) continue;
        go(full);
      } else {
        out.push(path.relative(dir, full).split(path.sep).join('/'));
      }
    }
  };
  if (fs.existsSync(dir)) go(dir);
  return out.sort();
}

export function verify(dir) {
  const isRepoRoot = fs.existsSync(path.join(dir, '.github/workflows/cogos-ci.yml')) && fs.existsSync(path.join(dir, 'PACK-INFO.json'));
  const pkg = fs.existsSync(path.join(dir, 'payload')) ? path.join(dir, 'payload') : dir;
  const fresh = packageFiles();
  const have = walkDir(pkg).filter((f) => f !== 'PACK-INFO.json' && !(isRepoRoot && REPO_WRAPPERS.has(f)));
  const problems = [];
  for (const [f, buf] of fresh) {
    const p = path.join(pkg, f);
    if (!fs.existsSync(p)) problems.push(`missing: ${f}`);
    else if (!fs.readFileSync(p).equals(buf)) problems.push(`differs: ${f}`);
  }
  for (const f of have) if (!fresh.has(f)) problems.push(`extra: ${f}`);
  const infoPath = path.join(pkg, 'PACK-INFO.json');
  if (fs.existsSync(infoPath)) {
    const info = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
    if (!info.fileHashes) problems.push('PACK-INFO.json has no fileHashes');
    else {
      for (const [f, buf] of fresh) {
        if (info.fileHashes[f] !== sha256(buf)) problems.push(`PACK-INFO hash differs: ${f}`);
      }
    }
  }
  return problems;
}

const args = process.argv.slice(2);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

if (process.argv[1] && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]))) {
  if (opt('verify')) {
    const problems = verify(path.resolve(opt('verify')));
    if (problems.length) {
      console.error(`drift between ${opt('verify')} and source:\n  ${problems.join('\n  ')}`);
      process.exit(1);
    }
    console.log('cogos pack --verify: OK (no drift)');
  } else if (opt('out')) {
    const out = path.resolve(opt('out'));
    if (fs.existsSync(out) && fs.readdirSync(out).length) {
      console.error(`refusing to write into non-empty ${out}`);
      process.exit(1);
    }
    console.log(`package written: ${writePackage(out)} files -> ${out}`);
  } else if (opt('repo')) {
    const repo = path.resolve(opt('repo'));
    fs.mkdirSync(repo, { recursive: true });
    // Clear everything except .git so removed core files don't linger
    for (const e of fs.readdirSync(repo)) {
      if (e === '.git') continue;
      fs.rmSync(path.join(repo, e), { recursive: true, force: true });
    }
    const n = writePackage(repo);
    fs.writeFileSync(path.join(repo, 'README.md'), fs.readFileSync(path.join(SOURCE, 'cogos/REPO-README.md')));
    fs.writeFileSync(path.join(repo, 'package.json'), fs.readFileSync(path.join(SOURCE, 'cogos/templates/core-package.json')));
    fs.writeFileSync(path.join(repo, '.gitignore'), fs.readFileSync(path.join(SOURCE, 'cogos/templates/.gitignore')));
    fs.mkdirSync(path.join(repo, '.github/workflows'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.github/workflows/cogos-ci.yml'), fs.readFileSync(path.join(SOURCE, 'cogos/templates/cogos-ci.yml')));

    const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (!fs.existsSync(path.join(repo, '.git'))) git('init', '-q', '-b', 'main');
    git('add', '-A');
    if (git('status', '--porcelain').trim()) {
      git('-c', 'user.name=CogOS pack', '-c', 'user.email=cogos@localhost', 'commit', '-q', '-m', `feat: CogOS open core v${defaults.cogosVersion}`);
      console.log(`open-core repository updated: ${n} files committed locally (not pushed) -> ${repo}`);
    } else {
      console.log(`repository unchanged -> ${repo}`);
    }
    const tag = `v${defaults.cogosVersion}`;
    if (!git('tag', '--list', tag).trim()) {
      git('-c', 'user.name=CogOS pack', '-c', 'user.email=cogos@localhost', 'tag', '-a', tag, '-m', `CogOS open core v${defaults.cogosVersion}`);
      console.log(`tagged ${tag} (local only)`);
    }
  } else {
    console.error('usage: cogos/pack.mjs --out <dir> | --repo <dir> | --verify <dir>');
    process.exit(2);
  }
}
