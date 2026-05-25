# Native and Ethernal Audit Playbook

This playbook gives Hermes, Codex, and OpenCode a repeatable checklist for C/C++ and Ethernal-focused Code Archaeology runs. Use it before restore-mode edits in native codebases where ownership, ABI, or build flags can change the safety of a refactor.

## 1. Capture the Build Context

Prefer an existing `compile_commands.json` over ad-hoc compiler guesses. Check common locations first:

```bash
find . -name compile_commands.json -not -path '*/node_modules/*' -not -path '*/.git/*'
```

During Hermes cron, survey, or excavate runs, **do not generate or refresh build metadata automatically**. Commands such as `cmake`, `bear`, `intercept-build`, `meson setup`, `meson compile`, or vendor build scripts execute repository-controlled build logic and can have side effects. They require explicit operator approval and an appropriate sandbox before use.

If build metadata is missing, continue with source inventory, AST/manual analysis, and conservative reporting. Record the limitation in `.archaeology/site_survey.md` and defer restore-mode native edits that depend on exact compiler flags, generated headers, or target-specific defines.

## 2. Run the Native Doctor

From the target repository:

```bash
opencode-code-archaeology doctor --native
```

If the compilation database lives outside the common locations, point the doctor at it explicitly:

```bash
CODE_ARCHAEOLOGY_COMPILE_COMMANDS=out/debug/compile_commands.json \
  opencode-code-archaeology doctor --native
```

Missing tools do not block survey-mode work, but restore-mode C/C++ edits should note absent `clang`, `clang++`, `clang-tidy`, `cppcheck`, or `cmake` in the expedition report. Treat doctor warnings about an empty, non-native, malformed, stale, or older-than-source `compile_commands.json` as blockers for claims about full native coverage until the database is regenerated.

When the doctor reports missing compile database entries, copy the printed examples into the expedition report or issue. Use them to identify the stale subtree, generated-header gap, or branch/build mismatch before proposing native cleanup PRs; do not file broad dead-code removals from a database whose sample paths point at absent generated sources.

When the doctor reports repository native source files that are not covered by `compile_commands.json`, treat the database as partial coverage. Copy the uncovered source examples into the report and avoid broad dead-code conclusions for those files until the project-approved build metadata includes them.

When the doctor reports native sources newer than `compile_commands.json`, assume the database predates recent source edits. Re-run the project-approved build metadata generation only with operator approval; otherwise limit the run to conservative survey findings and record the newer source examples in the report.

## 3. Prioritize Risk Hotspots

Review these before mechanical cleanup:

| Hotspot | What to inspect |
| --- | --- |
| Ownership boundaries | `malloc/free`, `new/delete`, raw owning pointers, custom arenas, smart-pointer handoffs |
| Buffer and string operations | `memcpy`, `memmove`, `strcpy`, `strcat`, `sprintf`, length arguments, terminators |
| Integer conversions | signed/unsigned boundaries, narrowing casts, pointer-sized arithmetic, protocol field widths |
| Lifetime assumptions | references into containers, callbacks, async work queues, cached `c_str()` pointers |
| Unchecked API results | syscalls, file/socket I/O, allocator returns, parser status codes |
| ABI and hooks | exported symbols, packed structs, calling conventions, injected/detour functions |

For Ethernal audits, treat runtime addresses, offsets, hooks, and binary-layout assumptions as evidence-backed facts. Preserve comments that cite Ghidra, live dumps, or symbol anchors unless newer evidence is recorded.

## 4. Verification Ladder

Use the narrowest reliable verification after each restore-mode change:

```bash
clang -fsyntax-only path/to/file.c
clang++ -fsyntax-only path/to/file.cpp
clang-tidy path/to/file.cpp -- -Iinclude
cppcheck --enable=warning,style,performance,portability path/to/file.cpp
```

Then run the project-native build/test target. If a target only builds on Windows or inside a game/runtime harness, mark that verification as pending in the PR body instead of claiming it passed locally.

## 5. Report Template

Add this block to the expedition report or PR body for native work:

```markdown
## Native Audit Verification

- Build metadata: compile_commands.json present/missing; generator used: <command or N/A>
- Tools available: clang <yes/no>, clang++ <yes/no>, clang-tidy <yes/no>, cppcheck <yes/no>
- Hotspots reviewed: ownership, buffers, casts, lifetimes, unchecked API results, ABI/hooks
- Local verification: <commands run>
- Pending verification: <platform/runtime-only checks>
```

This keeps Hermes-delivered reports actionable without overstating what the cron environment could prove.

## 6. Restore-Readiness Decision Rule

Before opening a native cleanup PR, classify each finding with this decision
rule:

| Build evidence | Finding evidence | Recommended action |
| --- | --- | --- |
| Complete, fresh compile database | Direct trace or tool output identifies one safe change | Open a small PR after narrow verification |
| Missing, partial, stale, or older-than-source compile database | Direct trace proves a local, non-ABI change independent of global coverage | PR is allowed only with explicit guardrails and pending build verification |
| Missing, partial, stale, or older-than-source compile database | Broad claim such as "unused file", "dead exported function", or "safe to remove fallback" | File an issue or mark `needs-more-evidence`; do not edit source |
| Runtime hooks, packed structs, offsets, or exported ABI involved | Evidence is not tied to runtime symbols, dumps, or documented anchors | File an issue for human/runtime verification |

This rule is intentionally conservative: future archaeology runs should produce
one narrow, evidence-backed PR rather than many speculative native edits that a
later run must rediscover or unwind.

## 7. Native Continuation Notes

Native findings often span several cron runs because build metadata, target
platforms, generated headers, or runtime harnesses are unavailable locally. At
the start of a follow-up run, copy unresolved native items into
`.archaeology/continuation-ledger.md` before searching for new debt. Include:

- the prior report, issue, or PR link;
- whether the current `compile_commands.json` is present, partial, stale, or
  older than source files;
- sample uncovered or newer source paths from `doctor --native`;
- the exact platform/runtime verification still missing; and
- whether the item is safe for a narrow PR, should stay as an issue, or is
  superseded by current `main`.

Do not re-file a native issue or reopen a cleanup PR until the ledger shows what
changed since the last run. This keeps autonomous archaeology focused on new
evidence instead of repeatedly rediscovering the same stale compile-database or
runtime-verification blocker.
