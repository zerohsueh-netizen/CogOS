---
name: cog-retro
description: Convert a real learning friction, misleading analogy, or harness failure into root-cause lessons, ADRs, schema checks, or tests. Don't use for routine note edits.
---

# Cog Retro (Failure -> Infrastructure Evolution)

Purpose: Ensure CogOS genuinely self-evolves from observed failures instead of accumulating ignored prose reminders.

## Read-First
- Read `meta/evolution/lessons.md`.

## Procedure
1. **Trace Root Cause Upstream**:
   - Distinguish symptom (e.g., "explanation felt bloated" or "analogy misled me") from governing layer (`constitution` -> `profile` -> `schema/validator` -> `rule/skill` -> `content`).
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
