---
name: repo-radar
description: Evaluate insights against a configured read-only external repository to emit high-ROI proposals or harvest lessons back into CogOS. Never edits the external repo.
---

# Repo Radar (Configurable Read-Only Bridge)

Purpose: Connect CogOS frontier learning with a configured sibling repository (`packs.repoRadar` in `.agents/cog.config.json`) while protecting it from hype-driven churn and cross-repo writes.

## Read-First
- Run `node tools/cog/bridge.mjs status`.
- Confirm `enabled: true` and note `repoName`, `repoPath`, and `proposalsDir`.

## Procedure
1. **Pick Track & Direction**:
   - **Track A — Engineering-First (`external repo -> Knowledge`)**: When the owner already intends to modify the target engineering repo, perform design/code/test inside that repo session, then harvest applied paradigms and real failures back into CogOS via `node tools/cog/bridge.mjs scan-changelog` and `node tools/cog/bridge.mjs scan-lessons`.
   - **Track B — Cognition/Triage-First (`Knowledge -> external repo`)**: When the owner shares casual reading/videos unsure if they merit code changes, digest first in CogOS, apply ROI-vs-entropy filtering below, and emit `PROP-*` only for genuinely high-ROI, low-entropy candidates.
2. **Read External Repo Strictly Read-Only**:
   - For Track B (Forward): inspect its entrypoint docs and exact relevant guard/skill/code file.
   - For Track A (Reverse): run `node tools/cog/bridge.mjs scan-lessons` and `node tools/cog/bridge.mjs scan-changelog --limit 12`.
3. **ROI vs Entropy Filter (Forward)**:
   - Compare against what the repo ALREADY enforces (reject redundant hype).
   - Score: concrete problem solved, blast radius, maintenance entropy (`low | medium | high`), evidence tier (`strong | moderate | heuristic`).
   - Emit verdict: `adopt-candidate` | `experiment` | `watch` | `reject`.
   - Run `node tools/cog/bridge.mjs new-proposal --slug <kebab> --title "<title>" --verdict <v> --entropy <e> --evidence <tier>` and fill the generated `PROP-*.md`.
4. **Harvest Reverse Lessons & Foundations**:
   - Route durable principles into `knowledge/paths/`, `knowledge/concepts/`, or `knowledge/models/` (keeping concepts honestly at `M1` with FSRS cards).
5. **Verify**:
   - Run `node tools/cog/index.mjs` and `node tools/cog/doctor.mjs --quiet`.

## Stop Conditions
- **HARD REDLINE**: NEVER create, edit, delete, or commit anything inside the external repository. Proposals stay inside `proposalsDir`.
