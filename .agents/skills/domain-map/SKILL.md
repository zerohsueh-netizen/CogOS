---
name: domain-map
description: Create or refine a living Domain Cognitive Puzzle Map (map.md) organized into Tier 0/1/2 concepts and epistemic standards. Don't use for single concept notes.
---

# Domain Map (Living Cognitive Puzzle Architecture)

Purpose: Maintain a clear big-picture map for each domain so individual questions immediately snap into place and expose foundation gaps.

## Read-First
- Read `meta/constitution/evidence-levels.md`.
- Run `node tools/cog/query.mjs domain <slug>` (if domain already exists).

## Procedure
1. **Check Domain Registration**:
   - Verify `<slug>` is listed in `tools/cog/defaults.json` or `.agents/cog.config.json` (`domains.extend`).
   - If adding a new domain, extend `.agents/cog.config.json` FIRST and run `node tools/cog/sync.mjs`.
2. **Draft or Update `knowledge/domains/<slug>/map.md`**:
   - Required frontmatter: `id: DOM-<slug>`, `domain: <slug>`, `title`, `status`, `epistemic_style`, `read_when`.
   - Include 5 concise sections in Simplified Chinese:
     1. **Domain Positioning**: why it matters to the owner (PM + whole-person growth).
     2. **Epistemic Standard**: what counts as reliable evidence vs opinion here (include clinical warning banner if medical).
     3. **Puzzle Skeleton**: `Tier 0` Threshold Concepts -> `Tier 1` Core Pillars -> `Tier 2` Frontier & Applied (ASCII/Mermaid DAG where helpful).
     4. **Current Nodes & Gaps**: wikilinks to live `CON-*` / `MOD-*` / `SRC-*` plus explicit blank slots awaiting study.
     5. **Cross-Domain Bridges**: links to neighboring domain maps or shared `MOD-*` models.
3. **Verify**:
   - Run `node tools/cog/index.mjs` and `node tools/cog/doctor.mjs --quiet`.

## Stop Conditions
- Do not populate placeholder `CON-*` files blindly just to inflate map counts; keep blank slots visibly marked as gaps.
