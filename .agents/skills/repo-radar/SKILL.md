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
1. **Pick Direction**:
   - **Forward (`Knowledge -> external repo`)**: Owner shares an insight and wants high-ROI optimization candidates for the configured repo.
   - **Reverse (`external repo -> Knowledge`)**: Harvest real engineering failures/lessons into CogOS mental models.
2. **Read External Repo Strictly Read-Only**:
   - For Forward: inspect its entrypoint docs and exact relevant guard/skill/code file.
   - For Reverse: run `node tools/cog/bridge.mjs scan-lessons`.
3. **ROI vs Entropy Filter (Forward)**:
   - Compare against what the repo ALREADY enforces (reject redundant hype).
   - Score: concrete problem solved, blast radius, maintenance entropy (`low | medium | high`), evidence tier (`strong | moderate | heuristic`).
   - Emit verdict: `adopt-candidate` | `experiment` | `watch` | `reject`.
   - Run `node tools/cog/bridge.mjs new-proposal --slug <kebab> --title "<title>" --verdict <v> --entropy <e> --evidence <tier>` and fill the generated `PROP-*.md`.
4. **Harvest Reverse Lessons**:
   - Route durable principles into `knowledge/concepts/` or `knowledge/models/`.
5. **Verify**:
   - Run `node tools/cog/index.mjs` and `node tools/cog/doctor.mjs --quiet`.

## Stop Conditions
- **HARD REDLINE**: NEVER create, edit, delete, or commit anything inside the external repository. Proposals stay inside `proposalsDir`.
