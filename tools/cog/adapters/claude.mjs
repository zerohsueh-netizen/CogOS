// Claude Code adapter: CLAUDE.md stub, skills symlink/copy bridge, rules, subagents, partial-key hooks.
import fs from 'node:fs';
import { header, mergeHooksSettingsFile } from './index.mjs';

const HOOK_FILE = '.claude/settings.json';
const CAPABILITY_TOOLS = {
  read: ['Read'],
  search: ['Grep', 'Glob'],
  exec: ['Bash'],
  write: ['Edit', 'Write', 'MultiEdit']
};

function mapAgentFrontmatterForClaude(data) {
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (k === 'capabilities' || k === 'readonly') continue;
    out[k] = v;
  }
  const caps = Array.isArray(data.capabilities) ? data.capabilities : [];
  if (caps.length && out.tools === undefined) {
    out.tools = [...new Set(caps.flatMap((c) => CAPABILITY_TOOLS[c] ?? []))];
  }
  const isReadonly = data.readonly === true || data.readonly === 'true';
  if (isReadonly && out.disallowedTools === undefined) {
    out.disallowedTools = caps.includes('exec')
      ? ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']
      : ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'];
  }
  return out;
}

function desiredClaudeHooks(cfg) {
  const h = cfg.hooks ?? {};
  const cmd = (guard) => `node "$CLAUDE_PROJECT_DIR/tools/cog/guards/${guard}" --host claude`;
  const desired = {};
  if (h['session-start']?.enabled !== false && h['session-start']?.guard) {
    desired.SessionStart = [{ hooks: [{ type: 'command', command: cmd(h['session-start'].guard) }] }];
  }
  if (h['pre-edit']?.enabled !== false && h['pre-edit']?.guard) {
    desired.PreToolUse = [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: cmd(h['pre-edit'].guard) }] }];
  }
  if (h['post-edit']?.enabled !== false && h['post-edit']?.guard) {
    desired.PostToolUse = [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: cmd(h['post-edit'].guard) }] }];
  }
  if (h['stop-gate']?.enabled !== false && h['stop-gate']?.guard) {
    desired.Stop = [{ hooks: [{ type: 'command', command: cmd(h['stop-gate'].guard) }] }];
  }
  return Object.keys(desired).length ? desired : null;
}

export default {
  id: 'claude',
  managedDirs: ['.claude/rules', '.claude/agents'],
  hookFiles: [HOOK_FILE],

  plan(ctx) {
    const existingHook = ctx.readExisting(HOOK_FILE);
    if (!ctx.targetCfg.enabled) {
      ctx.applyHookResult(HOOK_FILE, mergeHooksSettingsFile(existingHook, null, 'claude'));
      return;
    }
    if (ctx.exists('AGENTS.md')) {
      ctx.put('CLAUDE.md', `${header('AGENTS.md')}\n@AGENTS.md\n`);
    }
    ctx.putSkillsBridge('.claude/skills', {
      source: '.agents/skills',
      symlinkTarget: '../.agents/skills',
      mode: ctx.targetCfg.skillsMode ?? 'auto'
    });

    for (const r of ctx.rules) {
      if (r.trigger === 'always_on') ctx.put(`.claude/rules/${r.name}.md`, `${header(r.file)}\n\n${r.body}\n`);
      else if (r.trigger === 'glob' && r.globs.length) {
        const fm = `---\npaths:\n${r.globs.map((g) => `  - "${g}"`).join('\n')}\n---`;
        ctx.put(`.claude/rules/${r.name}.md`, `${fm}\n${header(r.file)}\n\n${r.body}\n`);
      }
    }

    if (ctx.exists('.agents/agents')) {
      for (const f of fs.readdirSync(ctx.abs('.agents/agents')).filter((n) => n.endsWith('.md')).sort()) {
        const { data, body } = ctx.parseFrontmatter(ctx.read(`.agents/agents/${f}`));
        const mapped = mapAgentFrontmatterForClaude(data);
        const fm = Object.entries(mapped).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join('\n');
        ctx.put(`.claude/agents/${f}`, `---\n${fm}\n---\n${header(`.agents/agents/${f}`)}\n\n${body.trim()}\n`);
      }
    }

    ctx.applyHookResult(HOOK_FILE, mergeHooksSettingsFile(existingHook, ctx.targetCfg.hooks ? desiredClaudeHooks(ctx.cfg) : null, 'claude'));
  }
};
