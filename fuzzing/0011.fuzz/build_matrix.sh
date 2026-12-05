#!/usr/bin/env bash
# Build the fast_io libFuzzer matrix: clang 19/20/21/22 x 13 fuzzers,
# ASan+UBSan+libFuzzer. clang17/18 are excluded (incompatible with this
# system's GCC-16 libstdc++). 16-way parallel.
set -u
FUZZ_DIR=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$FUZZ_DIR/../.." && pwd)
INC=$SRC/include
ROOT=$SRC/.tmp/fuzzing_0011
BUILD=$ROOT/build
mkdir -p "$BUILD" "$ROOT/corpus" "$ROOT/issues" "$ROOT/fuzz_runs"

FUZZERS="p1_print_narrow_int p2_print_narrow_float p3_print_narrow_text p4_print_wide p5_print_std_string s1_scan_eight_digit s2_scan_bases t1_to_bounded c1_concat_dynamic c2_concat_wide c3_concat_mixed d1_decfloat e1_eol i1_signed_int i2_uint_extremes i3_int_base f2_float_edges f3_hexfloat s3_scan_float s5_scan_skipzero c4_concat_float s4_scan_overflow pf1_hexfloat_print pf2_fixed_precision pf3_sci_precision pf4_hexfloat_precision pf5_wide_float ps1_hex_int_prefix ps2_wide_int_base ps3_bool_char sc1_hexfloat_scan ps4_scan_widths ps5_int_base_scan sc2_concat_precision ps6_eol_char"

build_one() {
  local name=$1 f=$2
  local cc="/usr/lib/llvm-${name#clang}/bin/clang++"
  local out="$BUILD/${name}_${f}"
  local log="$BUILD/${name}_${f}.build.log"
  local warnflag="-Wno-unused-result"
  if "$cc" -std=c++20 -O1 -g -fsanitize=address,undefined,fuzzer \
      -fno-sanitize-recover=all -fno-omit-frame-pointer $warnflag \
      -I"$INC" "$FUZZ_DIR/${f}.cc" -o "$out" 2> "$log"; then
    echo "OK   ${name}_${f}"
  else
    echo "FAIL ${name}_${f}  (see $log)"
  fi
}
export -f build_one
export BUILD ROOT

ok=0; fail=0
for c in clang19 clang20 clang21 clang22; do
  for f in $FUZZERS; do
    build_one "$c" "$f" &
    while [ "$(jobs -r | wc -l)" -ge 16 ]; do wait -n; done
  done
done
wait
echo "=== build complete ==="
