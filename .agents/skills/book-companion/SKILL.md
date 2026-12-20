---
name: book-companion
description: Run PageIndex TOC-first low-token reading for any eBook format or verified title-only book companion, maintaining PATH-* maps. Don't use for short articles.
---

# Book Companion (TOC-First Low-Token 3-Pass Reading)

Purpose: Digest full books accurately at a fraction of full-text tokens while building a living question-driven `PATH-*` map.

## Read-First
- Run `node tools/cog/query.mjs search <book-or-topic>` to check existing overlap.

## Procedure
1. **Route Input Mode (Zero Manual CLI Burden)**:
   - **Local eBook** (`.epub/.pdf/.docx/.txt/.md/.mobi/.azw3`): run `node tools/cog/ingest-tool.mjs auto "<file>" --json` (invokes `book-index.mjs build` into gitignored `.harness/books/<slug>/`). **NEVER load `full.md` linearly into context.**
   - **Excerpt**: note exact chapters/pages supplied vs unseen.
   - **Title-only** (no file): run web search to verify real TOC, key reviews, and prominent critiques; cross-check against prior knowledge; set `source_mode: title-only` and mark `` `待核对原文` `` / `` `参数记忆边界` `` (zero fabricated quotes/page numbers!).
2. **Pass 1 · Low-Token Structural X-Ray**:
   - For indexed eBooks: read ONLY `node tools/cog/book-index.mjs toc <slug>` + targeted intro/conclusion slices via `slice <slug> --chapter <n>` (saves ~90%+ tokens vs full read).
   - Present: core thesis, argument topology, top 20% threshold chapters, overlap/conflict with existing `CON-*` / `MOD-*`, and prerequisite gaps.
3. **Maintain `knowledge/paths/PATH-<slug>.md`**:
   - Required frontmatter: `id`, `title`, `target_type: book`, `source_mode`, `domains`, `status`, `updated`.
   - Include `` `## 认知路径图` `` tracking explored nodes, friction points, and open branches.
4. **Pass 2 · Question-Driven Deep-Dive**:
   - On each owner question, pull exact passages via `node tools/cog/book-index.mjs slice <slug> --chapter <n>` or `search <slug> "<kw>"`.
   - Apply compact 4-part enrichment (`` `前置补缺` `` / `` `关联挂接` `` / `` `引申与反方` `` / `` `应用迁移` ``), avoid sycophancy, crystallize `CON-*` (cap `M1`), seed FSRS cards, and log `profile.mjs log` signals.
5. **Pass 3 · Syntopical Integration & Verify**:
   - Route cross-book comparisons to `synthesize-model`; run `node tools/cog/index.mjs` and `node tools/cog/doctor.mjs --quiet`.

## Stop Conditions
- Never dump whole books into context or fabricate quotes under `title-only` mode.
- Never promote `M2+` mastery purely from reading a book summary.
