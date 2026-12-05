#!/usr/bin/env bash
# Run the fast_io fuzzer matrix: 24 binaries (clang19/20/21/22 x 6 fuzzers),
# 16 parallel workers, each worker cycles through binaries. Crashes are
# reported immediately to $ROOT/issues and summarized to fast_io_new_issue.txt.
set -u

FUZZ_DIR=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$FUZZ_DIR/../.." && pwd)
ROOT=$SRC/.tmp/fuzzing_0011
BUILD=$ROOT/build
ISSUE=$ROOT/fast_io_new_issue.txt
WORKERS=16
DURATION="${1:-1800}"   # seconds per binary run (default 30 min)

# all built fuzz binaries: clang{19,20,21,22}_<fuzzer>  (fuzzer = p*/s*/t*/c*/d*/e*)
mapfile -t BINS < <(find "$BUILD" -maxdepth 1 -type f -perm -u+x -name 'clang*_*' ! -name '*.log' ! -name '*.cc' | sort)
N=${#BINS[@]}
if (( N == 0 )); then
  printf "%s\n" "Run fuzzing/0011.fuzz/build_matrix.sh before starting the fuzzers." >&2
  exit 1
fi
echo "fuzzing $N binaries with $WORKERS workers, ${DURATION}s each" | tee "$ISSUE"

# seed initial corpus
for cdir in "$ROOT"/corpus/clang*_f*; do
  [ -d "$cdir" ] || continue
  if [ -z "$(ls -A "$cdir" 2>/dev/null)" ]; then
    printf '123'      > "$cdir/seed_num"
    printf '\x00'     > "$cdir/seed_nul"
    printf '3.14e9'   > "$cdir/seed_float"
    printf '42\n\r\n' > "$cdir/seed_eol"
  fi
done

report_crash() {
  local bin="$1" logfile="$2"
  local base="${bin##*/}"
  local ts; ts=$(date '+%Y-%m-%d %H:%M:%S')
  {
    echo "===================================================================="
    echo "[CRASH] $ts  target=$base"
    echo "--------------------------------------------------------------------"
    grep -aE "ERROR|SUMMARY|AddressSanitizer|UndefinedBehaviorSanitizer|LeakSanitizer|LeakSanitizer|runtime error|SEGV|ABRT|SIGILL|fast_terminate|crashed|Deterministic fuzzing" "$logfile" | head -30
    echo "--- stack (top) ---"
    grep -aE "#[0-9]+ " "$logfile" | head -25
    echo "--- crash artifacts ---"
    ls -1 "$ROOT/corpus/${base}" 2>/dev/null | tail -5
    find "$ROOT/issues" -maxdepth 1 -name 'crash-*' -newer "$logfile" 2>/dev/null | head -5
  } >> "$ISSUE"
  echo "[CRASH] $base reported"
}
export -f report_crash
export ROOT SRC ISSUE

run_one() {
  local bin="$1"
  local base="${bin##*/}"
  local corpus="$ROOT/corpus/$base"
  local log="$ROOT/fuzz_runs/${base}.log"
  mkdir -p "$corpus" "$ROOT/fuzz_runs" "$ROOT/issues"
  ( cd "$ROOT/issues" && "$bin" -max_total_time="$DURATION" -rss_limit_mb=4096 \
      -close_fd_mask=0 -print_ascii=0 -use_tmp=0 > "$log" 2>&1 )
  local rc=$?
  if [ $rc -ne 0 ]; then
    if grep -qaE "ERROR|crashed|Sanitizer|runtime error|SEGV|ABRT|SIGILL" "$log"; then
      report_crash "$bin" "$log"
    else
      echo "[non-zero exit, likely timeout/OOM, rc=$rc] $base"
    fi
  fi
}
export -f run_one

worker() {
  local wid="$1"; local i=$wid
  while [ $i -lt $N ]; do
    run_one "${BINS[$i]}"
    i=$((i + WORKERS))
  done
}
export -f worker
export N BINS DURATION

pids=()
for ((w=0; w<WORKERS && w<N; w++)); do
  worker $w &
  pids+=($!)
done
echo "worker pids: ${pids[*]}" | tee -a "$ISSUE"
for p in "${pids[@]}"; do wait "$p"; done
echo "=== ALL FUZZING DONE ===" | tee -a "$ISSUE"
echo "crashes reported: $(grep -ac CRASH "$ISSUE")"
