# Native and Ethernal Audit Playbook

This playbook gives Hermes, Codex, and OpenCode a repeatable checklist for C/C++ and Ethernal-focused Code Archaeology runs. Use it before restore-mode edits in native codebases where ownership, ABI, or build flags can change the safety of a refactor.

## 1. Capture the Build Context

Prefer a fresh compilation database over ad-hoc compiler guesses:

```bash
cmake -S . -B build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
ln -sf build/compile_commands.json compile_commands.json
```

If the repository is not CMake-based, use the project-native generator (`bear`, `intercept-build`, `meson compile`, or vendor build scripts) and record the command in `.archaeology/site_survey.md`.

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

Missing tools do not block survey-mode work, but restore-mode C/C++ edits should note absent `clang`, `clang++`, `clang-tidy`, `cppcheck`, or `cmake` in the expedition report. Treat doctor warnings about an empty, non-native, malformed, or stale `compile_commands.json` as blockers for claims about full native coverage until the database is regenerated.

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
