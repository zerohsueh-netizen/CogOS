// Trae IDE adapter: .trae/rules/*.md mirror.
import { renderFrontmatterRule } from './index.mjs';

export default {
  id: 'trae',
  managedDirs: ['.trae/rules'],
  hookFiles: [],

  plan(ctx) {
    if (!ctx.targetCfg.enabled) return;
    for (const r of ctx.rules) {
      ctx.put(`.trae/rules/${r.name}.md`, renderFrontmatterRule(r, { stripDescOnManual: true }));
    }
  }
};
