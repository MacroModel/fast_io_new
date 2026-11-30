# Binary32 and binary128 narrowing to binary16

The integer specializations round the original binary significand directly to binary16. They use fixed shifts for values in the binary16 normal range. The binary128 specialization folds its low word into a sticky bit below every rounding position. Both specializations keep the sign of zero and retain leading NaN diagnostic bits while quieting signaling NaNs.

The measurement used an Intel Core i9-14900HX with each process pinned to P-core logical CPU 6. It ran GCC 16 and Clang 21 with `-O3 -march=native` and LLVM APFloat from the LLVM 23 development toolchain. Each input batch contains 2,048 raw values. The finite batch uses signed normal values whose unbiased exponents range from −12 to 12. The boundary batch adds signed zeros, source subnormals, infinities, NaNs, underflow, overflow and values on both sides of halfway cases. Setup compares each provider against APFloat. Five interleaved measurement rounds include 2,097,152 values per provider and workload. Every result contributes all 16 output bits to an ordered checksum. All compared checksums matched.

## Hardware cycles per converted value

- GCC binary128 finite measured 39.73 cycles with the generic integer path, 6.61 with the specialization, 214.06 with APFloat and 20.14 with the native cast through libgcc. The boundary batch measured 21.73, 8.55, 235.58 and 155.53 cycles respectively.
- Clang binary128 finite measured 93.98 cycles with the generic path, 6.67 with the specialization, 213.43 with APFloat and 47.70 with the native cast through compiler-rt. The boundary batch measured 62.81, 7.34, 228.52 and 48.07 cycles respectively.
- GCC binary32 finite measured 27.70 cycles with the generic path, 5.96 with the specialization, 155.77 with APFloat and 4.42 with the native F16C cast. The boundary batch measured 14.93, 8.42, 131.84 and 4.12 cycles respectively.
- Clang binary32 finite measured 95.57 cycles with the generic path, 8.25 with the specialization, 130.01 with APFloat and 4.73 with the native F16C cast. The boundary batch measured 75.60, 11.88, 136.58 and 4.08 cycles respectively. F16C led the binary32 comparisons on both compilers.

These are scalar measurements. They include the same function-call and checksum work for every provider. Perf counts user-mode hardware cycles and instructions only between the benchmark's enable and disable acknowledgments. The native F16C wrapper uses the current hardware rounding direction, set to nearest-even by the harness. The specialized software casts always use nearest-even and leave the hardware environment untouched.,.

In the baseline GCC assembly, the two generic wrappers expanded to 655 bytes for binary32 and 955 bytes for binary128, with significand-width scans and variable multiword shifts. The specialized wrappers occupy 200 and 225 bytes. Clang's generic wrappers call an 883-byte common routine and the specialized wrappers inline the integer computation. Both native binary32 wrappers emit `vcvtps2ph`. The binary128 native wrappers call `__trunctfhf2` in libgcc or compiler-rt.

The conversion oracle matched 1,182,900 APFloat comparisons in each of two builds. One build uses native 128-bit integer storage and the other explicitly selects two-word storage. The portable binary I/O regression also passed after the shortest-format search change.

## Reproduction

Run from the repository root on x86-64 Linux with GCC 16, Clang 21 and its compiler-rt, Python 3, Linux Perf, and matching LLVM headers and shared libraries. Set `BINARY_RUNNER` to the memory-limited build and run command and `BINARY_LLVM_ROOT` to the LLVM toolchain prefix. Set `BINARY_BASELINE_INCLUDE` to the include directory of the baseline checkout.

```bash
binary_sources=benchmark/0004.file_io_floating/binary_narrowing
binary_output=.tmp/binary-narrowing
mkdir -p "$binary_output"

for binary_compiler in g++-16 clang++-21; do
  binary_flags=()
  if [[ $binary_compiler == clang++-21 ]]; then
    binary_flags=(-rtlib=compiler-rt -unwindlib=libgcc)
  fi
  for binary_variant in before current; do
    binary_headers=include
    if [[ $binary_variant == before ]]; then
      binary_headers="$BINARY_BASELINE_INCLUDE"
    fi
    "$BINARY_RUNNER" "$binary_compiler" -std=c++23 -O3 -g -march=native \
      "${binary_flags[@]}" -I"$binary_headers" -Ibenchmark/0029.async/comparison \
      -isystem "$BINARY_LLVM_ROOT/include" "$binary_sources/narrow.cc" \
      -L"$BINARY_LLVM_ROOT/lib" -Wl,-rpath,"$BINARY_LLVM_ROOT/lib" -lLLVM \
      -o "$binary_output/$binary_compiler-$binary_variant"
  done
done

"$BINARY_RUNNER" python3 "$binary_sources/measure.py" \
  --gcc-before "$binary_output/g++-16-before" --gcc "$binary_output/g++-16-current" \
  --clang-before "$binary_output/clang++-21-before" --clang "$binary_output/clang++-21-current" \
  --out "$binary_output/pmu"

for binary_storage in native words; do
  binary_flags=()
  if [[ $binary_storage == words ]]; then
    binary_flags=(-U__SIZEOF_INT128__)
  fi
  "$BINARY_RUNNER" "$BINARY_LLVM_ROOT/bin/clang++" -std=c++23 -O2 \
    "${binary_flags[@]}" -Iinclude -isystem "$BINARY_LLVM_ROOT/include" \
    "$binary_sources/oracle.cc" -L"$BINARY_LLVM_ROOT/lib" \
    -Wl,-rpath,"$BINARY_LLVM_ROOT/lib" -lLLVM -o "$binary_output/oracle-$binary_storage"
  "$BINARY_RUNNER" "$binary_output/oracle-$binary_storage"
done

"$BINARY_RUNNER" objdump -dC --disassemble=fast_quad "$binary_output/g++-16-current"
"$BINARY_RUNNER" objdump -dC --disassemble=native_single "$binary_output/clang++-21-current"
```

## All ordered software floating-point pairs

The full matrix measures each of the 13 software interchange types as both source and destination. Its 169 rows include 13 identity copies, both OFP8 formats, five IEEE binary formats and six decimal BID/DPD formats. For each source, the input fixture rounds 256 precomputed signed near-unit binary64 values to the source format before enabling the counters. Each of three shuffled rounds then converts 65,536 values per pair. The measurement includes consuming the destination representation in an ordered checksum. All 507 before/after checksums matched. The independent correctness suite separately exercises numerical boundaries, non-finite values and platform-native endpoints. [Pairwise reference tests](../../../tests/integration/interchange_cast_matrix)

For an ordinary finite source with a normal exponent, a target with at least as many exponent and fraction bits represents its value exactly. Rebiasing the exponent and appending zero fraction bits therefore suffices. The specialized path uses the existing bit-field helpers and the general path handles subnormals, signed zeros, infinities and NaNs. On GCC 15 binary16 to binary128 fell from 28.86 to 4.32 cycles and binary64 to binary128 from 34.85 to 4.48 on this corpus. Cross-radix conversions use their own algorithms. Their costs depend on the coefficient and exponent distribution.

```sh
matrix=benchmark/0004.file_io_floating/binary_narrowing
out=.tmp/binary-pair-measure
mkdir -p "$out"
g++-15 -std=c++23 -O3 -g1 -march=native -Iinclude -Ibenchmark/0029.async/comparison \
  "$matrix/pair_cycles.cc" -o "$out/pairs"
python3 "$matrix/measure_pairs.py" --binary "$out/pairs" --out "$out/current" --cpu 6
```

### Native types and compiler coverage

The GCC 15 C++23 x86-64 inventory has 43 distinct C++ types after alias deduplication. In the 43 × 43 grid, 949 pairs have a fast_io endpoint and 900 contain only compiler types. The native timing harness exercises every one of the 1,843 linkable pairs, including 894 compiler controls. The six remaining compiler pairs have no linked runtime helper in this configuration. It uses exactly the correctness driver's cast functions. Its positive multiples of 1/256 from 0 through 63 have defined integer conversions. Input preparation is outside the counter window. Each conversion includes the same dispatch call, unpacking, packing and digest update, so very short conversions can approach the harness overhead. The near-unit, directly instantiated 169-pair results above use a different harness and corpus.

The boundary suites also ran on GCC 11–17 and Clang 17–24, each in the supported modes among C++20, C++23, C++26 and C++29. The table identifies development compiler builds and unsupported language modes. The 44 accepted combinations exercised all available library pairs. GCC 11–13 lack some native decimal libgcc entry points and Clang 17–19 failed code generation for the full set of native controls. Their library-only runs retain the complete available fast_io matrix.

```sh
g++-15 -std=c++23 -O3 -g1 -march=native -Iinclude -Ibenchmark/0029.async/comparison \
  -Itests/integration/interchange_cast_matrix "$matrix/native_pairs.cc" -o "$out/native-pairs"
python3 "$matrix/measure_pairs.py" --binary "$out/native-pairs" --native --out "$out/native" --cpu 6
```
