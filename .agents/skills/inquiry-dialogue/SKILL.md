---
name: inquiry-dialogue
description: Answer owner questions, externalize tacit intuitions, and deliver anti-sycophancy critiques with bounded analogies. Don't use for raw URL/book drops or FSRS drills.
---

# Inquiry Dialogue (Clue / Claim -> Calibrated Mental Model)

Purpose: Turn questions or rough intuitions into rigorous mental-model upgrades without flattery or walls of text.

## Read-First
- Run `node tools/cog/query.mjs search <keyword>` to locate existing concepts/models.
- Check `meta/profile/learner-profile.md` when framing an unfamiliar domain.

## Procedure
1. **Classify Friction Mode**:
   - Mode A (quick factual lookup): answer directly; skip scaffolding and quizzes.
   - Mode B (deep concept question OR owner hypothesis/intuition): run steps 2-6.
2. **Diagnose Before Explaining**:
   - Restate the underlying question or bare claim in 1 line.
   - Check `state/mastery.json` and run `node tools/cog/query.mjs prereqs <CON-id>` when matching nodes exist.
   - Check for ontological category errors or jargon gaps.
3. **Anti-Sycophancy & Tacit Intuition Path (When Owner Shares a View or Hunch)**:
   - Ban flattery openers (`你说得太对了`, `一针见血`, `非常有洞察力`).
   - For high-confidence theses or original frameworks, invoke read-only `socratic-challenger` in **Blind Claim Audit** mode passing ONLY the stripped bare proposition.
   - Evaluate objectively with 3-4 concise blocks: `Hit / 成立部分` (tied to principle/evidence) -> `Gap / 隐含前提与缺口` -> `Failure Mode / 最强反例` -> `校准后的升级表述`.
   - Connect explicit intuition to formal `CON-*` / `MOD-*` nodes.
4. **Locate & Deliver Progressive Disclosure (Simplified Chinese)**:
   - Position on `knowledge/domains/<slug>/map.md` (`Tier 0/1/2`) and fill ONLY load-bearing prerequisites.
   - Layer `L0` Essence (<= 3 lines) -> `L1` Causal Mechanism + diagram/table + bounded analogy with `` `类比失效边界` `` -> `L2` Pull-on-demand debates/resonances.
   - Follow `.agents/rules/medical-safety.md` for health topics.
5. **Log Signals & Offer Low-Friction Harvest**:
   - Offer 1 optional 30-second active check or note crystallization (never force).
   - Log clear signals (`tacit_insight`, `sycophancy_check`, `analogy_hit`, `misconception_observed`) via `node tools/cog/profile.mjs log ...`.
6. **Verify (Only If Files Edited)**:
   - Run `node tools/cog/index.mjs` and `node tools/cog/doctor.mjs --quiet`.

## Guided Path Study Mode
- Triggers: `"今日学习"`, `"继续学"`, `"学 [路线/概念]"`.
- Silently inspect `state/mastery.json` and active `knowledge/paths/PATH-*.md` to pick **1 next concept** (never dump a raw batch of file links).
- Deliver structured `L0 -> L1` teaching directly in chat (inline diagram/table + bounded analogy with `` `类比失效边界` ``), offer 1 optional 30-second recall/transfer check, and end with a compact `1 / 2 / 3` next-step reply menu (zero CLI commands shown to owner).

## Stop Conditions
- Never promote `M2+` mastery during dialogue alone; only `spaced-drill` via `fsrs.mjs review` promotes mastery.
- Never silently edit `meta/profile/learner-profile.md` or offer medical dosing advice.
