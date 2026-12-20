---
description: Schema and quality invariants for concept cards and cross-domain mental models.
trigger: glob
globs: "knowledge/concepts/**, knowledge/models/**"
---

# Concept & Mental Model Craft

1. **Mandatory Frontmatter**: Include `id`, `title`, `domains`, `evidence_tier`, `status`, `updated` (plus `ontological_type` on `CON-*`).
2. **Essence First**: Every `active` or `evergreen` concept card MUST include `## 本质与第一性原理` stating causal mechanisms, not dictionary paraphrases.
3. **Bounded Analogies**: Whenever `has_analogy: true` or an analogy section exists, explicitly include `类比失效边界` marking where the structural mapping breaks.
4. **Retrieval Prompts**: Every `active` or `evergreen` concept MUST include `## 主动检索题` with 2-3 non-trivia prompts (Recall, Feynman, Transfer).
5. **Cross-Domain Rule**: Every `MOD-*` MUST span `>= 2` distinct registered domains, include a Markdown isomorphism table, and state failure/boundary conditions (`边界` or `失效`).
6. **Verify**: Run `node tools/cog/index.mjs` after editing to enforce links, acyclic `prerequisites`, and schema compliance.
