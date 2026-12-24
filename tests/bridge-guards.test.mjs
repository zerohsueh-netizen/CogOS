import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { ROOT } from '../tools/cog/lib/common.mjs';
import { detectBlockedPage } from '../tools/cog/lib/tooling.mjs';

function runProtect(host, payload) {
  return spawnSync(process.execPath, ['tools/cog/guards/protect-files.mjs', '--host', host], {
    cwd: ROOT,
    input: JSON.stringify(payload),
    encoding: 'utf8'
  });
}

test('protect-files denies edits to generated INDEX.md and CLAUDE.md', () => {
  const ag = runProtect('antigravity', { toolCall: { name: 'edit_file', args: { Path: `${ROOT}/INDEX.md` } } });
  assert.equal(ag.status, 0);
  assert.equal(JSON.parse(ag.stdout).decision, 'deny');

  const cl = runProtect('claude', { cwd: ROOT, tool_input: { file_path: 'CLAUDE.md' } });
  assert.equal(cl.status, 2);
  assert.ok(cl.stderr.includes('generated'));
});

test('protect-files asks confirmation for meta/constitution files', () => {
  const ag = runProtect('antigravity', { toolCall: { name: 'edit_file', args: { Path: `${ROOT}/meta/constitution/constitution.md` } } });
  assert.equal(ag.status, 0);
  assert.equal(JSON.parse(ag.stdout).decision, 'ask');

  const cl = runProtect('claude', { cwd: ROOT, tool_input: { file_path: 'meta/constitution/constitution.md' } });
  assert.equal(cl.status, 0);
  assert.equal(JSON.parse(cl.stdout).hookSpecificOutput.permissionDecision, 'ask');
});

test('garden --patrol stays completely silent when live repo is healthy', () => {
  const out = execFileSync(process.execPath, ['tools/cog/garden.mjs', '--patrol'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(out, '');
});

test('bridge status operates strictly read-only against configured repoRadar target', () => {
  const out = execFileSync(process.execPath, ['tools/cog/bridge.mjs', 'status'], { cwd: ROOT, encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.mode, 'read-only');
  assert.equal(typeof parsed.enabled, 'boolean');
  assert.equal(typeof parsed.connected, 'boolean');
  assert.ok(Array.isArray(parsed.localProposals));
});

test('bridge repos lists configured context repos strictly read-only', () => {
  const out = execFileSync(process.execPath, ['tools/cog/bridge.mjs', 'repos'], { cwd: ROOT, encoding: 'utf8' });
  const repos = JSON.parse(out);
  assert.ok(Array.isArray(repos));
  for (const r of repos) {
    assert.equal(r.mode, 'read-only');
    assert.equal(typeof r.connected, 'boolean');
    assert.equal(typeof r.confidential, 'boolean');
  }
});

test('bridge queue returns read-only actionable proposal view with clue-not-blueprint prompt', () => {
  const out = execFileSync(process.execPath, ['tools/cog/bridge.mjs', 'queue', '--json'], { cwd: ROOT, encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.mode, 'read-only');
  assert.ok(Array.isArray(parsed.items));
  assert.ok(typeof parsed.handoffPrompt === 'string' && parsed.handoffPrompt.includes('线索'));
});

test('detectBlockedPage catches gated search redirects, login walls, and captcha markers', () => {
  assert.equal(detectBlockedPage('https://www.google.com/search?q=test&udm=50', '').blocked, true);
  assert.equal(detectBlockedPage('https://accounts.google.com/signin', '').blocked, true);
  assert.equal(detectBlockedPage('https://example.com/sorry/index', '').blocked, true);
  assert.equal(detectBlockedPage('https://example.com/share/abc', 'Please verify you are human to continue').blocked, true);
  assert.equal(detectBlockedPage('https://example.com/share/abc', 'Normal shared conversation text about strategy and incentives.').blocked, false);
});
