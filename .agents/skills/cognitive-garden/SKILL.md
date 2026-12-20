---
name: cognitive-garden
description: Run periodic anti-entropy review (Examen): garden report, profile digest, calibration bias, stale inbox, orphans, context budgets, and log archiving. Don't use for Q&A.
---

# Cognitive Garden (Periodic Examen & Anti-Entropy)

Purpose: Keep CogOS lean, accurate, navigable, and calibrated as concepts accumulate over months and years.

## Read-First
- Run `node tools/cog/garden.mjs --report`.
- Run `node tools/cog/profile.mjs digest`.
- Run `node tools/cog/doctor.mjs --budget`.

## Procedure
1. **Review Cognitive Health (`state/dashboard.md`)**:
   - Check mastery distribution (`M0-M4`), FSRS stability, and **IOED overconfidence delta**.
   - Review `profile.mjs digest` (use `--write-proposal` if recurring shifts deserve owner approval for `meta/profile/learner-profile.md`).
2. **Clear Backlog (WIP <= 2 Focus)**:
   - Triage stale `inbox/` items via `ingest-source`.
   - Connect or prune orphan concepts (`0` links).
   - Add FSRS cards ONLY for `M1` concepts worth keeping long-term.
   - Review stale `draft` proposals in configured `proposalsDir`.
3. **Refresh Accelerators & Check Budgets**:
   - Run `node tools/cog/ingest-tool.mjs fts-build` (and `qmd-sync` if `qmd` is active).
   - Run `node tools/cog/garden.mjs --archive` if `state/session-log.md` exceeds its line cap.
   - Trim bloated metadata or ablate unused rules if `doctor.mjs --budget` flags pressure.
4. **Verify**:
   - Run `node tools/cog/sync.mjs --check`, `node tools/cog/index.mjs`, and `node tools/cog/doctor.mjs`.

## Stop Conditions
- Never delete owner notes, silently edit `meta/profile/learner-profile.md`, or accept/reject proposals without owner approval.
