# CogOS · Open Personal Cognitive Operating System Method

> Version: `0.3.0` ｜ Zero external npm dependencies (Node >= 20.11). Purely owner-agnostic core.

## 1. Optimization Inversion

Software delivery harnesses maximize *agent throughput and build reliability*. **CogOS** inverts that target: it maximizes *human mental-model upgrading* while offloading compilation, indexing, scheduling, and entropy policing to deterministic tooling.

## 2. Six-Class Ownership Model

Every file in a CogOS repository belongs to exactly one ownership class declared in `.agents/cogos-manifest.json`:

| Class | Contents | Upgrade Behavior |
|---|---|---|
| `core` | `tools/cog/**`, `tools/githooks/**`, `cogos/**` (excluding templates), core `.agents/{skills,rules,agents}`, `tests/**` | Deterministically updated when unchanged vs baseline hash |
| `packs` | Optional capability plugins (e.g., medical safety rule, external repo radar) | Enabled per vault via `.agents/cog.config.json` |
| `template` | Parameterized vault starters under `cogos/templates/**` | Rendered once during `init.mjs`; never overwritten |
| `shared` | Mixed files (`AGENTS.md`, `cog.config.json`, manifest, `package.json`, `.gitignore`) | Managed regions (`<!-- cogos:managed ... -->`) updated; owner sections preserved |
| `vault` | Personal `meta/`, `knowledge/`, `inbox/`, `state/`, custom rules/skills | **Never touched by `upgrade.mjs`** |
| `generated` | `CLAUDE.md`, `INDEX.md`, IDE mirrors, hook configs, `state/{index,graph}.json`, `state/dashboard.md` | Rebuilt by `sync.mjs` / `index.mjs` |

## 3. Core Cognitive Loops (v0.3)

1. **Auto-Routed Ingestion (`ingest-tool.mjs auto`)**: Pasted video URLs (`yt-dlp`), web/PDF files (`markitdown`), and eBooks (`book-index.mjs`) automatically route into 30s ROI triage + 4-part cognitive enrichment (`前置补缺 / 关联挂接 / 引申与反方 / 应用迁移`).
2. **PageIndex TOC-First Book Companion (`book-index.mjs`)**: Parses eBooks into compact `toc.json` + chapter-level FTS5 index (`.harness/books/<slug>/`) so agents slice chapters on demand instead of reading whole books linearly; title-only mode enforces verified outline lookup + `` `待核对原文` `` honesty marker.
3. **Inquiry Dialogue + Tacit Intuition + Anti-Sycophancy**: Bans flattery openers, delivers 4-lens objective critique, runs identity-stripped **Blind Claim Audits** via `socratic-challenger`, formalizes tacit hunches (`Hit | Gap | Failure Mode`), and logs `tacit_insight` / `sycophancy_check` signals.
4. **Spaced Retrieval & Anti-IOED Gate**: Interleaved FSRS-5 scheduling -> Confidence rating (1-5) before recall -> Append-only `state/calibration.jsonl` gating `M2/M3/M4`.
5. **Dual-Track Dynamic Profile & Anti-Entropy Garden**: Append-only `state/profile-signals.jsonl` -> owner-reviewed digests; silent patrol (`garden.mjs --patrol`).
