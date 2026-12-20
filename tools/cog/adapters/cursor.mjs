// Cursor IDE adapter: .cursor/rules/*.mdc mirror + optional .cursor/hooks.json.
import { mergeHooksSettingsFile, renderFrontmatterRule } from './index.mjs';

const HOOK_FILE = '.cursor/hooks.json';

export default {
  id: 'cursor',
  managedDirs: ['.cursor/rules'],
  hookFiles: [HOOK_FILE],

  plan(ctx) {
    const existingHook = ctx.readExisting(HOOK_FILE);
    if (!ctx.targetCfg.enabled) {
      ctx.applyHookResult(HOOK_FILE, mergeHooksSettingsFile(existingHook, null, 'cursor'));
      return;
    }
    for (const r of ctx.rules) {
      ctx.put(`.cursor/rules/${r.name}.mdc`, renderFrontmatterRule(r, { stripDescOnManual: true }));
    }
    if (ctx.targetCfg.hooks) {
      const h = ctx.cfg.hooks ?? {};
      const cmd = (g) => `node tools/cog/guards/${g} --host cursor`;
      const desired = {};
      if (h['session-start']?.enabled !== false && h['session-start']?.guard) {
        desired.sessionStart = [{ command: cmd(h['session-start'].guard) }];
      }
      if (h['pre-edit']?.enabled !== false && h['pre-edit']?.guard) {
        desired.preToolUse = [{ command: cmd(h['pre-edit'].guard), matcher: 'Write|Edit|Delete' }];
      }
      if (h['post-edit']?.enabled !== false && h['post-edit']?.guard) {
        desired.postToolUse = [{ command: cmd(h['post-edit'].guard), matcher: 'Write|Edit' }];
      }
      if (h['stop-gate']?.enabled !== false && h['stop-gate']?.guard) {
        desired.stop = [{ command: cmd(h['stop-gate'].guard) }];
      }
      ctx.applyHookResult(HOOK_FILE, mergeHooksSettingsFile(existingHook, Object.keys(desired).length ? desired : null, 'cursor'));
    } else {
      ctx.applyHookResult(HOOK_FILE, mergeHooksSettingsFile(existingHook, null, 'cursor'));
    }
  }
};
