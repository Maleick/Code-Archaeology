---
name: code-archaeology
description: Start a Code Archaeology expedition to excavate, catalog, and restore a codebase by removing technical debt systematically
trigger:
  - "start archaeology"
  - "run archaeology"
  - "code archaeology"
  - "/archaeology"
  - "/code-archaeology"
---

# Code Archaeology — Systematic Codebase Excavation

Excavate, catalog, and restore a codebase by removing accumulated sediment: dead code, legacy fallbacks, circular dependencies, weak types, and defensive programming slop. Produces human-reviewable site reports before any artifacts are disturbed. Non-destructive by default.

By default, `/code-archaeology` runs the full 10-phase survey chain without stopping for a prompt between phases. It generates the complete report set in `.archaeology/` and makes zero source-code changes. To apply changes after review, use `/code-archaeology-restore` explicitly. To run full unattended restoration, use `--yolo`.

## Quick Start

```
/code-archaeology
/code-archaeology --yolo
```

### YOLO mode

`--yolo` runs the full expedition in an unattended restore flow with `strict_mode: true`.
It applies `HIGH` and `MEDIUM` confidence fixes directly and runs verification between phases.

Use this only in throwaway branches because it applies code changes without per-phase manual review.

## What It Does

1. **Surveys** the codebase — inventory, metrics, baseline
2. **Excavates** dead code — unused exports, unreachable functions
3. **Removes** legacy stratum — deprecated APIs, polyfills, shims
4. **Maps** circular dependencies — cartography and remediation
5. **Consolidates** types — deduplicate type definitions
6. **Hardens** types — replace `any`/`unknown` with precise types
7. **Enforces** DRY — extract semantic duplications
8. **Fixes** error handling — remove suppression, add proper handling
9. **Cleans** artifacts — documentation, formatting, remaining slop
10. **Preserves** the site — final verification and catalog

## Available Commands

| Command | Description |
|---------|-------------|
| `/code-archaeology` | Run the full 10-phase survey chain without per-phase prompts |
| `/code-archaeology-survey` | Site survey only — zero file changes |
| `/code-archaeology-excavate` | Generate reports + mock patches for review |
| `/code-archaeology-restore` | Execute approved changes after review |

## Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `repo_path` | `.` | Target repository |
| `language` | `typescript` | Primary language |
| `mode` | `survey` | `survey`, `excavate`, `restore`, or `yolo` |
| `yolo` | `false` | If `true`, force `restore` mode with `strict_mode: true` and no manual handoff |
| `strict_mode` | `false` | Auto-restore medium-confidence findings |
| `test_command` | `npm test` | Recorded session default only; verification uses `CODE_ARCHAEOLOGY_TEST_COMMAND` for operator-approved overrides |
| `typecheck_command` | `npx tsc --noEmit` | Recorded session default only; verification uses `CODE_ARCHAEOLOGY_TYPECHECK_COMMAND` for operator-approved overrides |
| `branch_name` | `refactor/archaeology` | Git branch to create |

## Requirements

- Git repo with clean working tree
- Passing test suite (even if minimal)
- Type checker / linter installed
- `opencode` CLI available

## Safety

- **Survey mode (default)**: Zero file changes. Runs every phase and generates the full report set.
- **Excavate mode**: Mock patches for human review. No actual modifications.
- **Restore mode**: Applies approved changes only when explicitly requested with `/code-archaeology-restore`. Always runs tests between phases.
- **YOLO mode (`--yolo`)**: Applies restore actions with `strict_mode` enabled and proceeds automatically without the review handoff.
- **Branch isolation**: All work happens on `refactor/archaeology` (configurable).
- **Test gating**: Any phase that breaks tests is automatically reverted.

## Output Artifacts

All artifacts are written to `.archaeology/`:

- `site_survey.md` — baseline inventory and stratum graph
- `expedition1-report.md` through `expedition8-report.md` — per-expedition findings
- `FINAL_CATALOG.md` — completed excavation metrics and recommendations
- `excavation_log.txt` — `git diff --stat`

## Expedition Order (Fixed)

The expeditions MUST run in this order due to stratigraphic dependencies:

1. Site Survey & Baseline
2. Dead Code Excavation
3. Legacy Stratum Removal
4. Circular Dependency Cartography
5. Type Catalog Consolidation
6. Type Restoration & Hardening
7. DRY Stratification
8. Error Handling Stratigraphy
9. Artifact Cleaning & Documentation
10. Site Preservation & Final Catalog

## Language Support

| Language | Dead Code | Dependencies | Types | DRY |
|----------|-----------|--------------|-------|-----|
| TypeScript | `knip` | `madge` | `tsc` | `jscpd` |
| JavaScript | `knip` | `madge` | N/A | `jscpd` |
| Python | `vulture` | `pydeps` | `mypy` | `pylint` |
| Go | `deadcode` | `godepgraph` | `go vet` | `golangci-lint` |
| Rust | `cargo-udeps` | `cargo-deps` | `rustc` | `clippy` |
| C | `clang-tidy`, `cppcheck` | `include-what-you-use`, CMake graph | `clang -fsyntax-only` | `clang-tidy` |
| C++ | `clang-tidy`, `cppcheck` | `include-what-you-use`, CMake graph | `clang++ -fsyntax-only` | `clang-tidy` |

For C/C++ and Ethernal audits, use an existing `compile_commands.json` when present. Do **not** generate or refresh build metadata during survey/excavate flows; invoking repository-controlled configure or build scripts (for example CMake, Bear, or intercept-build) requires explicit operator approval and a sandbox. If build metadata is absent, continue with AST/manual analysis and record the limitation before proposing restore-mode edits.

If tools are missing, falls back to AST-based manual analysis.
