// OpenAI Codex adapter: native AGENTS.md + .agents/skills, explicit .codex/hooks.json.
import { mergeHooksSettingsFile } from './index.mjs';

const HOOK_FILE = '.codex/hooks.json';

function desiredCodexHooks(cfg) {
  const h = cfg.hooks ?? {};
  const cmd = (g) => `node "$(git rev-parse --show-toplevel)/tools/cog/guards/${g}" --host codex`;
  const desired = {};
  if (h['session-start']?.enabled !== false && h['session-start']?.guard) {
    desired.SessionStart = [{ hooks: [{ type: 'command', command: cmd(h['session-start'].guard) }] }];
  }
  if (h['pre-edit']?.enabled !== false && h['pre-edit']?.guard) {
    desired.PreToolUse = [{ matcher: 'apply_patch|Edit|Write', hooks: [{ type: 'command', command: cmd(h['pre-edit'].guard) }] }];
  }
  if (h['post-edit']?.enabled !== false && h['post-edit']?.guard) {
    desired.PostToolUse = [{ matcher: 'apply_patch|Edit|Write', hooks: [{ type: 'command', command: cmd(h['post-edit'].guard) }] }];
  }
  if (h['stop-gate']?.enabled !== false && h['stop-gate']?.guard) {
    desired.Stop = [{ hooks: [{ type: 'command', command: cmd(h['stop-gate'].guard) }] }];
  }
  return Object.keys(desired).length ? desired : null;
}

export default {
  id: 'codex',
  managedDirs: [],
  hookFiles: [HOOK_FILE],

  plan(ctx) {
    const existingHook = ctx.readExisting(HOOK_FILE);
    const activeHooks = ctx.targetCfg.enabled && ctx.targetCfg.hooks ? desiredCodexHooks(ctx.cfg) : null;
    ctx.applyHookResult(HOOK_FILE, mergeHooksSettingsFile(existingHook, activeHooks, 'codex'));
  }
};
