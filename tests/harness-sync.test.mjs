import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from '../tools/cog/lib/common.mjs';
import { mergeHooksSettingsFile } from '../tools/cog/adapters/index.mjs';
import { auditHarnessAuthoring } from '../tools/cog/lib/authoring-lint.mjs';

const isPopulatedVault = fs.existsSync(path.join(ROOT, 'meta/constitution/constitution.md'));

test('live repo passes integrity checks (vault sync/index/doctor OR open-core PACK-INFO verify)', () => {
  if (isPopulatedVault) {
    execFileSync(process.execPath, ['tools/cog/sync.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
    execFileSync(process.execPath, ['tools/cog/index.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
    execFileSync(process.execPath, ['tools/cog/doctor.mjs'], { cwd: ROOT, stdio: 'pipe' });
  } else {
    assert.ok(fs.existsSync(path.join(ROOT, 'PACK-INFO.json')));
    execFileSync(process.execPath, ['cogos/pack.mjs', '--verify', '.'], { cwd: ROOT, stdio: 'pipe' });
  }
});

test('mergeHooksSettingsFile preserves custom user keys and hooks', () => {
  const existing = JSON.stringify({
    permissions: { allow: ['Bash(git status)'] },
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'echo user-custom' }] }]
    }
  });
  const desired = {
    SessionStart: [{ hooks: [{ type: 'command', command: 'node tools/cog/guards/session-start.mjs --host claude' }] }]
  };
  const res = mergeHooksSettingsFile(existing, desired, 'claude');
  assert.equal(res.kind, 'file');
  const parsed = JSON.parse(res.content);
  assert.deepEqual(parsed.permissions, { allow: ['Bash(git status)'] });
  assert.equal(parsed.hooks.SessionStart.length, 2);
  assert.ok(res.content.includes('echo user-custom'));
  assert.ok(res.content.includes('tools/cog/guards/session-start.mjs'));
});

test('authoring-lint catches CJK prose leak and volatile date in AGENTS.md', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cogos-lint-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'AGENTS.md'),
      '# Test\n今天是 2026-12-20，这是一段非常长的中文说明用来测试控制平面语言检测规则是否正常工作。\n',
      'utf8'
    );
    const { findings } = auditHarnessAuthoring(dir);
    assert.ok(findings.some((f) => f.rule === 'execution-lang-cjk'));
    assert.ok(findings.some((f) => f.rule === 'agents-md-volatile-state'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
