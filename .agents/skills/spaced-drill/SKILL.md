---
name: spaced-drill
description: Run interleaved FSRS-5 spaced retrieval, pretest confidence calibration, and Feynman/transfer drills to promote mastery honestly. Don't use for passive summaries.
---

# Spaced Drill (FSRS-5 + Calibration + Mastery Gate)

Purpose: Counter the Illusion of Explanatory Depth (IOED) and promote concepts from `M1` to `M4` strictly through verified human recall and transfer.

## Read-First
- Natural triggers: `"复习"`, `"抽测"`, `"今日热身"`, `"测我"`.
- Silently run `node tools/cog/fsrs.mjs due` (interleaved across domains, default cap 5) behind the scenes; NEVER ask the owner to type CLI commands.

## Procedure
1. **Pick One Card at a Time**:
   - Present the top due card prompt in Simplified Chinese WITHOUT revealing hints or the note body.
   - Ask for a quick **Confidence Rating (`1-5`)** BEFORE the owner answers (Pretesting + calibration).
2. **Wait for Owner's Actual Response**:
   - Never answer the prompt yourself or guess the owner's score.
3. **Diagnose & Grade Honestly (`1=Again, 2=Hard, 3=Good, 4=Easy`)**:
   - Compare against `` `## 本质与第一性原理` `` (and `类比失效边界` if relevant).
   - If the response uses fluent jargon without causal steps (IOED), gently ask 1 causal follow-up probe before grading.
   - Assign `mode`: `recall` | `feynman` | `apply` | `transfer`.
4. **Log Evidence via CLI (Never Hand-Edit `mastery.json`)**:
   - Run `node tools/cog/fsrs.mjs review --card <CARD-id> --grade <1..4> --confidence <1..5> --mode <mode> --note "<brief summary>"`.
   - If the drill exposed a clear misconception or breakthrough, log it via `node tools/cog/profile.mjs log ...`.
5. **Close the Loop Briefly**:
   - Share the 1-line gap/highlight, next interval, and end with a crisp reply menu (`"继续下一题 / 结束今日练习"`).
   - Run `node tools/cog/index.mjs` to refresh `state/dashboard.md`.

## Stop Conditions
- Never fabricate or batch-approve `fsrs.mjs review` calls without actual owner answers.
- Stop when the owner says done or daily cap is reached.
