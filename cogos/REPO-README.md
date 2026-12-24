# CogOS — Open Personal Cognitive Operating System (Core v0.4.1)

> An owner-agnostic, zero-dependency kernel for turning raw reading, videos, books, questions, and intuitions into verified, cross-domain human mental models — built with cognitive science, classical dialectic, and mechanical harness engineering.

**Core inversion**: Software agent harnesses maximize *agent delivery throughput*. **CogOS** maximizes **human mental-model upgrading** — countering the Illusion of Explanatory Depth (IOED), cognitive debt, and RLHF sycophancy.

---

## Core Architecture

- **Zero npm Dependencies (`Node >= 20.11`)**: Pure ESM engine (`tools/cog/`), deterministic validators, FSRS-5 memory scheduler, PageIndex TOC-first book indexer, dual-track learner profile ledger, and multi-IDE single-source sync (Antigravity, Claude Code, Codex, Cursor, Trae).
- **Six-Class Ownership Model** (`.agents/cogos-manifest.json`): `core` · `packs` · `template` · `shared` · `vault` · `generated` — upgrading the open kernel never overwrites personal notes or managed-region customizations.
- **Anti-Sycophancy & Tacit Intuition Externalization**: Bans empty flattery openers, enforces 4-lens objective critique (`Verified Core | Hidden Assumptions | Steelman Counter-Case | Refined Claim`), supports identity-stripped **Blind Claim Audits** via read-only `socratic-challenger`, and formalizes tacit hunches (`Hit | Gap | Failure Mode`).
- **Chat-First Guided Delivery**: Zero manual CLI burden; agents run `tools/cog/*` silently, teach 1–2 concepts per turn (`L0 -> L1` + bounded analogy), and end with `1 / 2 / 3` guided menus plus natural retrieval triggers.
- **Low-Token Book & Source Pipelines**:
  - `node tools/cog/ingest-tool.mjs auto <url-or-file>` automatically dispatches videos (`yt-dlp` cleaned WebVTT + chapters), shared AI chats (`agent-browser` via `browser` with honest login/anti-bot gate detection — never bypasses), eBooks (`book-index.mjs` TOC-first indexing), and web/PDF documents (`markitdown`).
  - Supports **Multi-Link 3-Way ROI Triage** (personal cognition, external `repo-radar`, and ROI-vs-entropy-gated CogOS self-evolution via `cog-retro`) with **Clue, Not Dogma** outward expansion before deep distillation.
  - `book-index.mjs` builds lightweight `toc.json` + chapter-level SQLite FTS5 search under `.harness/books/<slug>/` so agents never dump whole books into context.
- **Multi-Repo Read-Only Context & Work Decision Pack**:
  - `contextRepos` config registry + `node tools/cog/bridge.mjs repos | scan-changelog | queue` enables strictly read-only reverse paradigm harvesting alongside forward `repo-radar` ROI-vs-entropy triage and a 5-state proposal handoff lifecycle (`draft | ready-for-handoff | adopted | rejected-after-spike | deferred`) with stale-proposal patrol.
  - Optional `work-decision` pack & `DEC-*` / `WORK-*` vault schemas enforce stakeholder incentive mapping, pre-mortem, anti-sycophancy blind audit, and dated post-mortem review while keeping private work notes isolated from portable core layers.
- **Evidence-Gated Mastery (`M0–M4`)**: Passive consumption caps at `M1`; `M2+` requires passing recall/application events logged in append-only `state/calibration.jsonl` with pretest confidence (`1–5`).

---

## Quickstart: Create Your Own Personal Vault

1. Prepare a `values.json` matching `cogos/placeholders.json` (vault name, owner handle, language, domain list).
2. Initialize a new vault:
   ```sh
   node cogos/init.mjs --target ../my-vault --source . --values values.json
   cd ../my-vault
   node tools/cog/sync.mjs
   node tools/cog/index.mjs
   node tools/cog/install-hooks.mjs
   node tools/cog/doctor.mjs
   ```
3. Upgrade an existing vault without touching personal `vault/` files:
   ```sh
   node /path/to/CogOS/cogos/upgrade.mjs --target . --source /path/to/CogOS --audit
   node /path/to/CogOS/cogos/upgrade.mjs --target . --source /path/to/CogOS --apply
   ```

---

## Optional External Accelerators (Graceful Zero-Dep Fallbacks)

| Tool | Role |
|---|---|
| `yt-dlp` | Video subtitle & chapter extraction (`ingest-tool.mjs auto`) |
| `markitdown` | PDF / EPUB / DOCX / HTML -> Markdown conversion |
| `qmd` | On-device BM25 / hybrid markdown retrieval (isolated under `~/.cache/qmd`) |
| `sqlite3` (FTS5) | Zero-dep local BM25 full-text & per-book chapter search |
| `rg` / `agent-browser` / `graphify` | Fast search, dynamic web capture, community graph discovery |

*(Optional for `.mobi`/`.azw3`: Calibre `ebook-convert`.)*

---

## Verify

```sh
npm test
```

See [cogos/METHOD.md](cogos/METHOD.md) and [cogos/BOOTSTRAP.md](cogos/BOOTSTRAP.md) for full architecture and lifecycle documentation.
