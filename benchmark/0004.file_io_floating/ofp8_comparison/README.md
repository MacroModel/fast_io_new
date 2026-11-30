# OFP8 decimal I/O and LLVM APFloat

The harness exercises OCP E4M3 and E5M2 using the corresponding LLVM APFloat semantics. It checks all 512 encodings and 7,530 decimal midpoint observations across the five rounding directions supported by both APIs. Each implementation also parses all 502 finite spellings emitted by the other. [OCP OFP8 Revision 1.0](https://www.opencompute.org/documents/ocp-8-bit-floating-point-specification-ofp8-revision-1-0-2023-12-01-pdf-1) · [LLVM APFloat](https://llvm.org/docs/doxygen/classllvm_1_1APFloat.html)

The print benchmark renders finite values into local buffers through fast_io's reserve CPO and APFloat's `toString`. The parse benchmark supplies identical fast_io-generated shortest tokens to fast_io's scan context and APFloat's `convertFromString`. The setup verifies both implementations before measurement. Each timed repeat visits every finite encoding in the selected format, including both zeros. The measurement script randomizes both case order and pair order and checks equal parse checksums.

## Reproduction

The optional harness uses the LLVM 21 development headers and shared library. The Linux measurement script uses a CPU-core PMU and the existing counter-control handshake. For this experiment, the Ubuntu `llvm-21-dev` package was extracted beside the binaries and linked against the matching installed `libllvm21`.

Run from the repository root with `OFP8_LLVM_INCLUDE` pointing to the LLVM include directory. The default CPU is 14 and `--cpu` selects another available P-core. The output files contain each observation and the median of within-round APFloat-to-fast_io ratios.

```bash
ofp8_runner=./.tmp/utf-perf-20261123/run
ofp8_source=benchmark/0004.file_io_floating/ofp8_comparison
ofp8_output=.tmp/ofp8-checks
mkdir -p "$ofp8_output"
for ofp8_compiler in clang++-21 g++-16; do
  "$ofp8_runner" "$ofp8_compiler" -std=c++20 -O3 -march=native \
    -Iinclude -Itests/0004.floating -Ibenchmark/0029.async/comparison \
    -isystem "$OFP8_LLVM_INCLUDE" "$ofp8_source/apfloat.cc" \
    -l:libLLVM.so.21.1 -o "$ofp8_output/apfloat-$ofp8_compiler"
  "$ofp8_runner" "$ofp8_output/apfloat-$ofp8_compiler" verify
done
"$ofp8_runner" python3 "$ofp8_source/measure.py" \
  --clang "$ofp8_output/apfloat-clang++-21" --gcc "$ofp8_output/apfloat-g++-16" \
  --out "$ofp8_output/pmu"
```
