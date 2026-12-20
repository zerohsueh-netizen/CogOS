import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from '../tools/cog/lib/common.mjs';
import { initVault } from '../cogos/init.mjs';
import { runUpgrade } from '../cogos/upgrade.mjs';
import { detect as reconcileDetect } from '../cogos/reconcile.mjs';

const isPopulatedVault = fs.existsSync(path.join(ROOT, 'meta/constitution/constitution.md'));

function makeTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('pack -> init -> sync -> index -> doctor creates a healthy standalone vault with zero vault leakage', () => {
  const pkgDir = makeTmp('cogos-pkg-');
  const vaultDir = makeTmp('cogos-vault-');
  try {
    execFileSync(process.execPath, ['cogos/pack.mjs', '--out', pkgDir], { cwd: ROOT, stdio: 'pipe' });
    execFileSync(process.execPath, ['cogos/pack.mjs', '--verify', pkgDir], { cwd: ROOT, stdio: 'pipe' });
    assert.ok(fs.existsSync(path.join(pkgDir, 'PACK-INFO.json')));
    assert.ok(!fs.existsSync(path.join(pkgDir, 'knowledge/concepts/CON-progressive-disclosure.md')));

    initVault({
      target: vaultDir,
      source: pkgDir,
      values: {
        VAULT_NAME: 'FreshVault',
        OWNER_NAME: ['alice', 'private', '99'].join('_'),
        LANGUAGE: 'zh-CN',
        DOMAINS_JSON: '["philosophy", "cognition-psych"]',
        DOMAIN_LABELS_JSON: '{"philosophy":"哲学","cognition-psych":"认知"}'
      }
    });

    execFileSync(process.execPath, ['tools/cog/sync.mjs'], { cwd: vaultDir, stdio: 'pipe' });
    execFileSync(process.execPath, ['tools/cog/index.mjs'], { cwd: vaultDir, stdio: 'pipe' });
    execFileSync(process.execPath, ['tools/cog/doctor.mjs'], { cwd: vaultDir, stdio: 'pipe' });
  } finally {
    fs.rmSync(pkgDir, { recursive: true, force: true });
    fs.rmSync(vaultDir, { recursive: true, force: true });
  }
});

test('pack --repo outputs root-layout open-core repository with CI and zero vault dirs', () => {
  if (!isPopulatedVault) return; // avoid recursive pack inside already-packed repo
  const repoDir = makeTmp('cogos-repo-');
  try {
    execFileSync(process.execPath, ['cogos/pack.mjs', '--repo', repoDir], { cwd: ROOT, stdio: 'pipe' });
    execFileSync(process.execPath, ['cogos/pack.mjs', '--verify', repoDir], { cwd: ROOT, stdio: 'pipe' });
    assert.ok(fs.existsSync(path.join(repoDir, 'README.md')));
    assert.ok(fs.existsSync(path.join(repoDir, 'package.json')));
    assert.ok(fs.existsSync(path.join(repoDir, '.github/workflows/cogos-ci.yml')));
    assert.ok(fs.existsSync(path.join(repoDir, 'PACK-INFO.json')));
    assert.ok(!fs.existsSync(path.join(repoDir, 'payload')));
    assert.ok(!fs.existsSync(path.join(repoDir, 'knowledge')));
    assert.ok(!fs.existsSync(path.join(repoDir, 'meta')));
    assert.ok(!fs.existsSync(path.join(repoDir, 'state')));
  } finally {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('upgrade updates untouched core file, preserves vault files, and emits .cogos-incoming on conflict', () => {
  const pkg1 = makeTmp('cogos-pkg1-');
  const pkg2 = makeTmp('cogos-pkg2-');
  const vaultDir = makeTmp('cogos-upg-');
  try {
    execFileSync(process.execPath, ['cogos/pack.mjs', '--out', pkg1], { cwd: ROOT, stdio: 'pipe' });
    initVault({ target: vaultDir, source: pkg1, values: { VAULT_NAME: 'UpgVault', OWNER_NAME: ['bob', 'private', '77'].join('_') } });

    const personalNote = path.join(vaultDir, 'knowledge/note.md');
    fs.mkdirSync(path.dirname(personalNote), { recursive: true });
    fs.writeFileSync(personalNote, 'my private insight\n', 'utf8');

    fs.cpSync(pkg1, pkg2, { recursive: true });
    const cleanRuleRel = '.agents/rules/concept-craft.md';
    const conflictRuleRel = '.agents/rules/source-distill.md';
    fs.appendFileSync(path.join(pkg2, cleanRuleRel), '\n# v0.3.1 clean update\n', 'utf8');
    fs.appendFileSync(path.join(pkg2, conflictRuleRel), '\n# upstream edit\n', 'utf8');
    fs.appendFileSync(path.join(vaultDir, conflictRuleRel), '\n# local edit\n', 'utf8');

    const res = runUpgrade({ target: vaultDir, source: pkg2, mode: 'apply' });
    assert.ok(res.updates.includes(cleanRuleRel));
    assert.ok(res.conflicts.includes(conflictRuleRel));
    assert.ok(fs.readFileSync(path.join(vaultDir, cleanRuleRel), 'utf8').includes('# v0.3.1 clean update'));
    assert.ok(fs.readFileSync(path.join(vaultDir, conflictRuleRel), 'utf8').includes('# local edit'));
    assert.ok(fs.existsSync(path.join(vaultDir, `${conflictRuleRel}.cogos-incoming`)));
    assert.equal(fs.readFileSync(personalNote, 'utf8'), 'my private insight\n');
  } finally {
    fs.rmSync(pkg1, { recursive: true, force: true });
    fs.rmSync(pkg2, { recursive: true, force: true });
    fs.rmSync(vaultDir, { recursive: true, force: true });
  }
});

test('reconcile detect reports 0 gaps on live vault and flags missing headings on incomplete doc', () => {
  if (isPopulatedVault) {
    const live = reconcileDetect(ROOT);
    assert.deepEqual(live.gaps, []);
  }

  const tmp = makeTmp('cogos-rec-');
  try {
    const dest = path.join(tmp, 'meta/constitution/constitution.md');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, '---\nid: CONST-main\nlayer: L0\n---\n# Title\n## 使命\nonly mission\n', 'utf8');
    const res = reconcileDetect(tmp);
    assert.ok(res.gaps.some((g) => g.id === 'fm:status'));
    assert.ok(res.gaps.some((g) => g.what.includes('红线')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
