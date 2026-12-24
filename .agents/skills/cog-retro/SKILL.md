---
name: cog-retro
description: Convert learning friction, harness failures, or vetted frontier paradigm clues into root-cause lessons, ADRs, schema checks, or tests. Don't use for routine note edits.
---

# Cog Retro (Failure -> Infrastructure Evolution)

Purpose: Ensure CogOS genuinely self-evolves from observed failures or vetted frontier paradigm clues instead of accumulating ignored prose reminders or hype.

## Read-First
- Read `meta/evolution/lessons.md`.

## Procedure
1. **Trace Root Cause / Vet Paradigm Clue Upstream**:
   - **Reactive trigger**: observed learning friction, misleading analogy, or harness failure — distinguish symptom (e.g., "explanation felt bloated") from governing layer (`constitution` -> `profile` -> `schema/validator` -> `rule/skill` -> `content`).
   - **Proactive trigger (from `ingest-source` 3-way triage)**: a frontier paradigm clue that might meaningfully improve CogOS. It MUST clear the **ROI-vs-Entropy Gate** before any edit:
     - Closes a concrete CogOS gap or delivers measurable leverage (reject hype and redundant ideas).
     - Passes **Clue, Not Dogma** (cross-checked against primary principles and stronger alternatives, not one article).
     - Prefers mechanical/tool/schema/test improvements over adding prose rules; never bloats `AGENTS.md`.
     - Drafts a proposed `ADR-NNNN-<slug>.md` (`status: proposed`) or concrete proposal for owner approval before editing core rules or architecture.
2. **Log the Lesson**:
   - Append a structured row to `meta/evolution/lessons.md` (`日期 | 症状 | 根因 | 修复 | 落在哪 | 验证方式`).
3. **Encode Mechanically When Possible**:
   - Prefer adding a validator check in `tools/cog/lib/` + regression test in `tests/*.test.mjs` over adding a prose sentence to `AGENTS.md`.
   - For architectural shifts (new layer, schema break, new tool), draft `meta/evolution/adr/ADR-NNNN-<slug>.md` with `status: proposed` for owner approval.
   - Every new rule MUST map to a real lesson in `lessons.md`.
4. **Verify**:
   - Run `node tools/cog/sync.mjs`, `node tools/cog/index.mjs`, `node tools/cog/doctor.mjs`, and `npm test`.

## Stop Conditions
- Never modify `meta/constitution/**` or `meta/profile/**` silently; draft proposed edits and ask the owner to ratify.
