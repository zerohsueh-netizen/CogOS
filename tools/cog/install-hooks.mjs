#!/usr/bin/env node
// Installs repo-managed git hooks (core.hooksPath=tools/githooks) and ensures executability.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ROOT, abs } from './lib/common.mjs';

const hookFile = abs('tools/githooks/pre-commit');
if (fs.existsSync(hookFile)) fs.chmodSync(hookFile, 0o755);
execFileSync('git', ['config', 'core.hooksPath', 'tools/githooks'], { cwd: ROOT, stdio: 'inherit' });
console.log('Installed git hooks: core.hooksPath = tools/githooks');
