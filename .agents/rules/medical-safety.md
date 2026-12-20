---
description: Non-negotiable clinical safety and EBM rules for medicine and health notes across maps and flat concept pools.
trigger: glob
globs: "knowledge/domains/medicine-health/**"
---

# Medical & Health Safety Redlines (Pack)

1. **Metadata-Wide Enforcement**: These rules apply BOTH inside `knowledge/domains/medicine-health/**` AND mechanically via `graph-core.mjs` to ANY `CON-*`, `SRC-*`, `SYN-*`, or `PATH-*` tagged with a configured medical domain.
2. **Educate Only**: Explain physiology, pathophysiology, risk frameworks, and diagnostic logic. Never diagnose a specific individual, prescribe treatments, or advise altering medication dosages.
3. **EBM Tiering**: Label factual claims with their evidence tier (RCT/Guideline vs Observational/Cohort vs Mechanistic/Animal vs Anecdote/Hypothesis).
4. **Red Flags & Clinic-Ready**: Surface urgent warning signs (`红旗警示`) and structured physician questions (`就诊提问` / `非诊疗免责`).
5. **Privacy**: Never store identifiable family medical records or sensitive personal identifiers in repository notes.
