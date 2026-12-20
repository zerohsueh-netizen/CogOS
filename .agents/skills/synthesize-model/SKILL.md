---
name: synthesize-model
description: Build cross-domain mental models (MOD-*) or multi-source syntopical/Quaestio syntheses (SYN-*). Don't use for single-concept definitions.
---

# Synthesize Model (Isomorphism & Syntopical Dialectics)

Purpose: Connect deep relational structures across domains (Gentner / Munger / Consilience) or resolve conflicting sources via *Quaestio Disputata*.

## Read-First
- Read `.agents/rules/concept-craft.md`.
- Run `node tools/cog/query.mjs models` and `query.mjs search <topic>` to check existing abstractions.

## Procedure
1. **Choose Artifact Type**:
   - `knowledge/models/MOD-<slug>.md`: structural pattern shared by `>= 2` distinct domains.
   - `knowledge/syntheses/SYN-<slug>.md`: Adlerian syntopical reading or *Quaestio Disputata* across `>= 2` sources or contested perspectives.
2. **Enforce Structural Rigor (`MOD-*`)**:
   - Frontmatter: `id`, `title`, `domains` (`>= 2` distinct registered slugs), `evidence_tier`, `status`, `updated`, `related`.
   - Include a Markdown **Isomorphism Table** mapping `核心机制 | 领域A | 领域B | 关键差异` (do not hand-wave superficial metaphors!).
   - Explicitly include **boundary / failure conditions** (`边界` / `失效`) explaining where the model stops generalizing (e.g., Goodhart's Law, domain mismatch).
3. **Enforce Dialectical Rigor (`SYN-*`)**:
   - State the central question cleanly.
   - Translate authors/traditions onto common terms (Adler).
   - Present strongest steelman objections (*Objectiones*), counter-evidence (*Sed Contra*), synthesis (*Respondeo*), and explicit unresolved tension.
4. **Link Bidirectionally & Verify**:
   - Add `[[MOD-...]]` or `[[SYN-...]]` links on relevant `CON-*` cards or `DOM-*` maps.
   - Run `node tools/cog/index.mjs` and `node tools/cog/doctor.mjs --quiet`.

## Stop Conditions
- Never force a fake cross-domain analogy when the causal mechanics genuinely differ; downgrade to a single-domain concept instead.
