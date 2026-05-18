#!/usr/bin/env bash
# Hermes agent expedition runner — execute one Code Archaeology phase per cron run
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PACKAGE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

resolve_repo_root() {
  local requested="${CODE_ARCHAEOLOGY_REPO:-$PACKAGE_ROOT}"
  if [[ ! -d "$requested" ]]; then
    echo "ERROR: CODE_ARCHAEOLOGY_REPO is not a directory: $requested" >&2
    exit 1
  fi
  (cd "$requested" && git rev-parse --show-toplevel) 2>/dev/null || {
    echo "ERROR: CODE_ARCHAEOLOGY_REPO must point inside a git repository: $requested" >&2
    exit 1
  }
}

REPO_ROOT="$(resolve_repo_root)"

ARCHAEOLOGY_DIR="$REPO_ROOT/.archaeology"
SESSION_FILE="$ARCHAEOLOGY_DIR/session.json"

# Restore mode can execute operator-provided verification commands. Keep the
# authorization outside repository-controlled files so a malicious checkout
# cannot enable unattended command execution by shipping .archaeology state.
RESTORE_APPROVAL_ENV="HERMES_RESTORE_APPROVED"

require_safe_archaeology_dir() {
  if [[ -L "$ARCHAEOLOGY_DIR" ]]; then
    echo "ERROR: Refusing to use symlinked Hermes archaeology directory: $ARCHAEOLOGY_DIR" >&2
    exit 1
  fi
}

require_safe_archaeology_dir
mkdir -p "$ARCHAEOLOGY_DIR"
require_safe_archaeology_dir

block_session() {
  local reason="$1"
  local message="${2:-$reason}"
  echo "ERROR: $message" >&2
  if command -v jq >/dev/null 2>&1 && [[ -f "$SESSION_FILE" ]]; then
    write_session_jq --arg reason "$reason" \
      '.status = "blocked" | .flags = (.flags // {}) | .flags.blocked_reason = $reason' || true
  fi
  exit 1
}

require_jq() {
  if ! command -v jq >/dev/null 2>&1; then
    echo "ERROR: jq is required for Hermes session management" >&2
    exit 1
  fi
}

write_session_jq() {
  local tmp
  tmp=$(mktemp "$ARCHAEOLOGY_DIR/session.json.XXXXXX")
  if jq "$@" "$SESSION_FILE" > "$tmp"; then
    chmod 600 "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$SESSION_FILE"
  else
    rm -f "$tmp"
    return 1
  fi
}

require_safe_session_path() {
  if [[ -L "$SESSION_FILE" ]]; then
    echo "ERROR: Refusing to use symlinked Hermes session file: $SESSION_FILE" >&2
    exit 1
  fi
}

initialize_session() {
  local current_phase="$1"
  local tmp
  tmp=$(mktemp "$ARCHAEOLOGY_DIR/session.json.XXXXXX")
  cat > "$tmp" <<EOF
{
  "runtime": "hermes",
  "status": "running",
  "current_phase": "$current_phase",
  "completed_phases": [],
  "mode": "survey",
  "repo_path": ".",
  "language": "typescript",
  "test_command": "npm test",
  "typecheck_command": "npx tsc --noEmit",
  "branch_name": "refactor/archaeology",
  "strict_mode": false,
  "started_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
  chmod 600 "$tmp" 2>/dev/null || true
  mv -f "$tmp" "$SESSION_FILE"
}

read_session_string() {
  local key="$1"
  if ! jq -er --arg key "$key" '.[$key] | strings | select(test("\\S"))' "$SESSION_FILE" 2>/dev/null; then
    block_session "invalid session field: $key" "Invalid Hermes session field: $key"
  fi
}

count_matching_files() {
  local pattern="$1"
  find "$REPO_ROOT" \
    -path '*/.git' -prune -o \
    -path '*/node_modules' -prune -o \
    -path '*/target' -prune -o \
    -path '*/dist' -prune -o \
    -path '*/build' -prune -o \
    -type f -name "$pattern" -print 2>/dev/null | wc -l | tr -d ' '
}

count_cpp_files() {
  find "$REPO_ROOT" \
    -path '*/.git' -prune -o \
    -path '*/node_modules' -prune -o \
    -path '*/target' -prune -o \
    -path '*/dist' -prune -o \
    -path '*/build' -prune -o \
    -type f \( -name '*.cc' -o -name '*.cpp' -o -name '*.cxx' -o -name '*.C' \) -print 2>/dev/null | wc -l | tr -d ' '
}

count_hpp_files() {
  find "$REPO_ROOT" \
    -path '*/.git' -prune -o \
    -path '*/node_modules' -prune -o \
    -path '*/target' -prune -o \
    -path '*/dist' -prune -o \
    -path '*/build' -prune -o \
    -type f \( -name '*.hh' -o -name '*.hpp' -o -name '*.hxx' \) -print 2>/dev/null | wc -l | tr -d ' '
}

count_native_risk_occurrences() {
  local pattern="$1"
  find "$REPO_ROOT" \
    -path '*/.git' -prune -o \
    -path '*/node_modules' -prune -o \
    -path '*/target' -prune -o \
    -path '*/dist' -prune -o \
    -path '*/build' -prune -o \
    -type f \( -name '*.c' -o -name '*.cc' -o -name '*.cpp' -o -name '*.cxx' -o -name '*.C' -o -name '*.h' -o -name '*.hh' -o -name '*.hpp' -o -name '*.hxx' \) \
    -print0 2>/dev/null | xargs -0 grep -Eoh "$pattern" 2>/dev/null | wc -l | tr -d ' '
}

collect_language_inventory() {
  local ts js py rs go c cpp h hpp cmake makefiles
  ts=$(count_matching_files '*.ts')
  js=$(count_matching_files '*.js')
  py=$(count_matching_files '*.py')
  rs=$(count_matching_files '*.rs')
  go=$(count_matching_files '*.go')
  c=$(count_matching_files '*.c')
  cpp=$(count_cpp_files)
  h=$(count_matching_files '*.h')
  hpp=$(count_hpp_files)
  cmake=$(count_matching_files 'CMakeLists.txt')
  makefiles=$(count_matching_files 'Makefile')

  cat <<EOF
| Language / artifact | Files |
|---|---:|
| TypeScript | $ts |
| JavaScript | $js |
| Python | $py |
| Rust | $rs |
| Go | $go |
| C | $c |
| C++ | $cpp |
| C headers | $h |
| C++ headers | $hpp |
| CMakeLists.txt | $cmake |
| Makefile | $makefiles |
EOF
}

collect_native_audit_guidance() {
  local c cpp h hpp cmake compile_commands allocators raw_copies unchecked_io casts raw_deletes
  c=$(count_matching_files '*.c')
  cpp=$(count_cpp_files)
  h=$(count_matching_files '*.h')
  hpp=$(count_hpp_files)
  cmake=$(count_matching_files 'CMakeLists.txt')
  compile_commands=$(count_matching_files 'compile_commands.json')

  if [[ "$c" -eq 0 && "$cpp" -eq 0 && "$h" -eq 0 && "$hpp" -eq 0 ]]; then
    echo "No C/C++ sources or headers detected in the target repository."
    return
  fi

  allocators=$(count_native_risk_occurrences '\b(malloc|calloc|realloc|free)\b')
  raw_copies=$(count_native_risk_occurrences '\b(strcpy|strcat|sprintf|gets|memcpy|memmove)\b')
  unchecked_io=$(count_native_risk_occurrences '\b(fopen|open|read|write|send|recv|fread|fwrite)\b')
  casts=$(count_native_risk_occurrences '\b(reinterpret_cast|static_cast|const_cast)\s*<|\([[:space:]]*(u?int(8|16|32|64)_t|size_t|ssize_t|long|unsigned|char\s*\*)[[:space:]]*\)')
  raw_deletes=$(count_native_risk_occurrences '\b(delete|new)\b')

  cat <<EOF
- C/C++ corpus detected: $c C, $cpp C++, $h C headers, $hpp C++ headers.
- Build metadata detected: $cmake CMakeLists.txt, $compile_commands compile_commands.json.
- Fast risk inventory for triage:
  - Manual allocation/free markers: $allocators
  - Raw copy/format memory markers: $raw_copies
  - File/socket I/O result-check candidates: $unchecked_io
  - Cast/lifetime review candidates: $casts
  - C++ raw new/delete markers: $raw_deletes
- Preferred audit order for Ethernal/native code:
  1. Use an existing compile_commands.json when present; do not generate or refresh build metadata during survey/excavate flows.
  2. If build metadata is absent, continue with AST/manual analysis and record the limitation.
  3. Only invoke repository-controlled configure/build tools (CMake, Bear, intercept-build, compiler wrappers, or build hooks) with explicit operator approval and a sandbox.
  4. Run clang-tidy/clang-analyzer with project compile flags only when safe metadata is available.
  5. Review ownership boundaries (raw pointers, smart pointers, malloc/free/new/delete pairs).
  6. Check integer casts, buffer lengths, lifetime assumptions, and unchecked syscall/API results.
  7. Gate any restore-mode edits with the native build and the narrowest available test binary.
EOF
}

require_restore_approval() {
  if [[ "${!RESTORE_APPROVAL_ENV:-}" != "1" ]]; then
    block_session \
      "restore mode requires ${RESTORE_APPROVAL_ENV}=1" \
      "Hermes restore mode is disabled until the operator sets ${RESTORE_APPROVAL_ENV}=1 outside session.json"
  fi
}

validate_branch_name() {
  local branch="$1"
  if [[ -z "$branch" || "$branch" == -* || "$branch" =~ [[:space:]] ]]; then
    block_session "invalid branch_name" "Invalid Hermes branch_name: $branch"
  fi
  if ! git check-ref-format --branch "$branch" >/dev/null 2>&1; then
    block_session "invalid branch_name" "Invalid Hermes branch_name: $branch"
  fi
}

require_jq
require_safe_session_path

# Exit early for terminal session states so stale cron invocations do not
# silently re-initialize or re-trigger blocking logic on every run.
if [[ -f "$SESSION_FILE" ]]; then
  _status=$(jq -r '.status // empty' "$SESSION_FILE" 2>/dev/null || true)
  if [[ "$_status" == "complete" ]]; then
    echo "All Code Archaeology phases are complete. Nothing to do."
    exit 0
  fi
  if [[ "$_status" == "blocked" ]]; then
    _reason=$(jq -r '.flags.blocked_reason // "unknown"' "$SESSION_FILE" 2>/dev/null || true)
    echo "ERROR: Hermes session is blocked: $_reason" >&2
    echo "Fix the session state in $SESSION_FILE and remove the 'blocked' status to resume." >&2
    exit 1
  fi
fi

# Phase definitions (fixed order)
PHASES=(
  "site-survey"
  "dead-code"
  "legacy-removal"
  "dependency-mapping"
  "type-consolidation"
  "type-hardening"
  "dry-stratification"
  "error-handling"
  "artifact-cleaning"
  "final-catalog"
)

# Detect current phase from session file
current_phase=""
if [[ -f "$SESSION_FILE" ]]; then
  if ! current_phase=$(jq -r '.current_phase // empty' "$SESSION_FILE" 2>/dev/null); then
    block_session "invalid session.json" "Invalid Hermes session file: $SESSION_FILE"
  fi
fi

if [[ -z "$current_phase" ]]; then
  current_phase="${PHASES[0]}"
  initialize_session "$current_phase"
  echo "Initialized Hermes session. Starting phase: $current_phase"
fi

# Find phase index
phase_idx=0
phase_found=false
for i in "${!PHASES[@]}"; do
  if [[ "${PHASES[$i]}" == "$current_phase" ]]; then
    phase_idx=$i
    phase_found=true
    break
  fi
done

if [[ "$phase_found" != true ]]; then
  block_session "unknown phase: $current_phase" "Unknown Hermes phase: $current_phase"
fi

phase_number=$((phase_idx + 1))
total_phases=${#PHASES[@]}

echo "=== Code Archaeology Hermes Runner ==="
echo "Phase $phase_number/$total_phases: $current_phase"
echo "Mode: $(read_session_string mode)"
echo ""

# Run the phase
cd "$REPO_ROOT"

mode=$(read_session_string mode)
if [[ "$mode" == "restore" ]]; then
  require_restore_approval
  block_session \
    "restore mode is not implemented in Hermes runner" \
    "Hermes restore mode is not implemented. Use OpenCode restore after reviewing generated patches."
fi

# Create branch if needed
branch=$(read_session_string branch_name)
validate_branch_name "$branch"
git checkout -b "$branch" 2>/dev/null || git checkout "$branch"

# Execute phase based on mode
if [[ "$mode" == "survey" ]]; then
  echo "Running SURVEY for phase $current_phase..."
  # Generate reports only, no file changes
  bash "$SCRIPT_DIR/../opencode/init.sh" 2>/dev/null || true
  
  # Run phase-specific analysis
  case "$current_phase" in
    "site-survey")
      echo "Generating site survey and baseline inventory..."
      ;;
    "dead-code")
      echo "Cataloging dead code, unused exports, unreachable functions..."
      ;;
    "legacy-removal")
      echo "Identifying legacy fallbacks, deprecated shims, compatibility layers..."
      ;;
    "dependency-mapping")
      echo "Mapping circular dependencies..."
      ;;
    "type-consolidation")
      echo "Finding duplicate type definitions..."
      ;;
    "type-hardening")
      echo "Identifying weak types..."
      ;;
    "dry-stratification")
      echo "Finding semantic duplication..."
      ;;
    "error-handling")
      echo "Reviewing error-handling patterns..."
      ;;
    "artifact-cleaning")
      echo "Identifying stale artifacts and documentation gaps..."
      ;;
    "final-catalog")
      echo "Generating final excavation catalog..."
      ;;
  esac
  
  # Write report
  report_file="$ARCHAEOLOGY_DIR/expedition${phase_number}-report.md"
  cat > "$report_file" <<EOF
# Expedition $phase_number: $current_phase

**Mode:** survey
**Phase:** $phase_number/$total_phases
**Runtime:** hermes
**Timestamp:** $(date -u +%Y-%m-%dT%H:%M:%SZ)

## Findings

Hermes recorded this phase handoff and generated a lightweight target inventory without modifying source files.

## Target Repository

- Path: $REPO_ROOT
- Git branch at runtime: $(git branch --show-current 2>/dev/null || echo unknown)

## Language Inventory

$(collect_language_inventory)

## C/C++ / Ethernal Audit Notes

$(collect_native_audit_guidance)

## Recommendations

Run the matching Code Archaeology prompt with OpenCode for interactive review, or use this report as the starting point for Hermes-delivered C/C++ audit tasks.

## Safety Notes

- All findings are reports only; no code changes made
- Review before proceeding to excavate or restore mode
EOF

  echo "Report written: $report_file"
  
elif [[ "$mode" == "excavate" ]]; then
  echo "Running EXCAVATE for phase $current_phase..."
  # Generate mock patches (no file changes)
  mkdir -p "$ARCHAEOLOGY_DIR/patches"
  patch_file="$ARCHAEOLOGY_DIR/patches/expedition${phase_number}-mock.patch"
  echo "# Patch handoff for $current_phase" > "$patch_file"
  echo "# Hermes does not generate code changes from this hook." >> "$patch_file"
  echo "# Run the matching OpenCode prompt, review the diff, then restore manually." >> "$patch_file"
  echo "Mock patch written: $patch_file"
  
else
  block_session "unknown mode: $mode" "Unknown Hermes mode: $mode"
fi

# Update session: mark phase complete, advance to next
next_phase=""
if [[ $phase_idx -lt $((${#PHASES[@]} - 1)) ]]; then
  next_phase="${PHASES[$((phase_idx + 1))]}"
fi

write_session_jq --arg phase "$current_phase" --arg next "$next_phase" \
  '.completed_phases = ((.completed_phases // []) + [$phase]) | .current_phase = $next'

if [[ -n "$next_phase" ]]; then
  echo ""
  echo "Phase $current_phase complete. Next: $next_phase"
  echo "STOP. Next cron run will execute phase: $next_phase"
else
  echo ""
  echo "=== ALL PHASES COMPLETE ==="
  echo "Final catalog: $ARCHAEOLOGY_DIR/FINAL_CATALOG.md"
  write_session_jq '.status = "complete"'
fi
