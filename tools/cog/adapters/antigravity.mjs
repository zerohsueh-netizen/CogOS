// Antigravity IDE adapter: native AGENTS.md / .agents/skills / .agents/rules + .agents/hooks.json.
import { mergeNamedHookFile } from './index.mjs';

const HOOK_FILE = '.agents/hooks.json';
const HOOK_KEY = 'cogos-harness';
const EDIT_MATCHER = 'write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content';

export default {
  id: 'antigravity',
  managedDirs: [],
  hookFiles: [HOOK_FILE],

  plan(ctx) {
    const existing = ctx.readExisting(HOOK_FILE);
    const h = ctx.cfg.hooks ?? {};
    if (ctx.targetCfg.enabled && ctx.targetCfg.hooks) {
      const cmd = (g) => `node ../tools/cog/guards/${g} --host antigravity`;
      const hookSpec = { enabled: true };
      if (h['session-start']?.enabled !== false && h['session-start']?.guard) {
        hookSpec.SessionStart = [{ type: 'command', command: cmd(h['session-start'].guard), timeout: 10 }];
      }
      if (h['pre-edit']?.enabled !== false && h['pre-edit']?.guard) {
        hookSpec.PreToolUse = [{ matcher: EDIT_MATCHER, hooks: [{ type: 'command', command: cmd(h['pre-edit'].guard), timeout: 10 }] }];
      }
      if (h['post-edit']?.enabled !== false && h['post-edit']?.guard) {
        hookSpec.PostToolUse = [{ matcher: EDIT_MATCHER, hooks: [{ type: 'command', command: cmd(h['post-edit'].guard), timeout: 10 }] }];
      }
      if (h['stop-gate']?.enabled !== false && h['stop-gate']?.guard) {
        hookSpec.Stop = [{ type: 'command', command: cmd(h['stop-gate'].guard), timeout: 15 }];
      }
      const hasAny = Object.keys(hookSpec).some((k) => k !== 'enabled');
      ctx.applyHookResult(HOOK_FILE, mergeNamedHookFile(existing, HOOK_KEY, hasAny ? hookSpec : null));
    } else {
      ctx.applyHookResult(HOOK_FILE, mergeNamedHookFile(existing, HOOK_KEY, null));
    }
  }
};
