# Decimal interchange text I/O on x86-64

The benchmarks used an Intel Core i9-14900HX pinned to P-core logical CPU 6, GCC 16 and Clang 21, and `-O3 -march=native`. They compare the public fast_io `io::print` and `parse_by_scan` entry points with Boost.Decimal `to_chars` and `from_chars` at revision `f6ff635`, and libdfp 1.0.17 `strfromdN` and `strtodN`.

Each operation visits 1,024 finite signed decimal32, decimal64 or decimal128 values. The fixed workload sets two fractional places and uses at most seven significant digits. The scientific workload sets 6, 15 or 33 fractional places with two-digit signed exponents. Setup checks each emitted spelling byte for byte and validates each scan result. Tokens are zero terminated for libdfp and use explicit end pointers for fast_io and Boost. Each result covers five batches. The programs consume the end of every printed spelling and all words of each parsed result in a checksum.,.

## Results

- The paired GCC decimal128 DPD fixed print median fell from 222.64 to 94.70 reference TSC ticks per value. Clang fell from 156.93 to 106.77. Actual GCC core cycles fell from 355.00 to 147.53, with 1,247.13 to 566.90 retired instructions per value.
- GCC decimal128 BID scientific print fell from 267.17 to 234.65 reference ticks. The longer PMU run measured 360.13 to 350.34 core cycles and 1,255.51 to 1,171.47 instructions per value. GCC BID scan improvements were strongest for short decimal64 inputs, from 79.72 to 68.41 reference ticks.
- GCC decimal128 DPD scientific print rose from 151.72 to 161.48 reference ticks. Clang fell from 141.64 to 130.39. Other small changes varied by workload and build.
- Boost.Decimal led every GCC comparison and 11 of 12 Clang workload pairs. On Clang, short decimal128 parsing used 89.23 reference ticks per value for fast_io DPD and 131.31 for Boost. In the GCC comparison, decimal128 fixed print used 40.52 ticks for Boost, 83.61 for fast_io DPD and 118.30 for fast_io BID. GCC decimal128 scientific scan used 89.81 ticks for Boost, 163.05 for fast_io BID and 198.12 for fast_io DPD. Fast_io led the libdfp entry points on these workloads. Native POWER throughput is still unmeasured.

Reference ticks are invariant TSC ticks. The separate PMU run used three process runs of 41,943,040 timed conversions and includes setup and process overhead.,,.

VTune hardware sampling attributed 0.522 seconds to decimal128 DPD coefficient decode before the change and 0.090 seconds after it for identical loop counts. The old fixed path materialized the eleven declets and scanned leading zero digits in both size and write passes. The short path indexes two declets and emits their significant digits. On GCC the wide BID formatter now uses `divq` after reducing the high word modulo a billion. The previous binary called `__udivmodti4` for the wide block division.

## Correctness

The differential generates 400,000 decimal strings per width, including subnormal and overflow ranges and midpoint cases. It compares 4.8 million contiguous and 4.8 million split scans to the independent decNumber BID and DPD encoders over seven rounding policies. A failed scan must preserve the destination. It also compares the cohort output of 2,250,236 randomly selected raw finite encodings to decNumber. Noncanonical BID coefficients are mapped independently to signed zero at their original exponent before asking decNumber to print them. A decimal32 subnormal carry is covered by the permanent regression in `decimal_interchange.cc`.

The differential passed with GCC 15 and 16, Clang 21 with exceptions disabled and with ASan and UBSan, and Clang 24 in off, C++ exceptions, Herbceptions and dual configurations. Libdfp disagreed with decNumber on 22,086 of 795,187 nearest-even inputs outside the excluded overflow, underflow, subnormal and clamped cases. The benchmark uses a separate finite, exactly representable corpus verified before timing.

## Reproduction

Run from the repository root. Set `DECIMAL_LIBDFP_ROOT` to the directory containing `include/dfp`, `include/decnumber` and `lib/x86_64-linux-gnu`. Set `DECIMAL_BOOST_ROOT` to the Boost.Decimal checkout and `DECIMAL_RUNNER` to the local memory-limited runner. Use a GCC C compiler for the libdfp bridge.

```bash
decimal_sources=benchmark/0004.file_io_floating/decimal_interchange
decimal_output=.tmp/decimal-interchange
decimal_libs="$DECIMAL_LIBDFP_ROOT/lib/x86_64-linux-gnu"
mkdir -p "$decimal_output"

"$DECIMAL_RUNNER" gcc-16 -std=gnu17 -O3 \
  -I"$DECIMAL_LIBDFP_ROOT/include/dfp" -c "$decimal_sources/libdfp_bridge.c" \
  -o "$decimal_output/libdfp_bridge.o"
for decimal_compiler in g++-16 clang++-21; do
  "$DECIMAL_RUNNER" "$decimal_compiler" -std=c++23 -O3 -g -march=native \
    -Iinclude -I"$DECIMAL_BOOST_ROOT/include" "$decimal_sources/benchmark.cc" \
    "$decimal_output/libdfp_bridge.o" "$decimal_libs/libdfp-1.0.17.so" \
    -Wl,-rpath,"$decimal_libs" -o "$decimal_output/bench-$decimal_compiler"
  "$DECIMAL_RUNNER" taskset -c 6 "$decimal_output/bench-$decimal_compiler" \
    0 '' '' '' 64 > "$decimal_output/$decimal_compiler.csv"
done

"$DECIMAL_RUNNER" g++-16 -std=c++23 -O2 -Iinclude \
  -I"$DECIMAL_LIBDFP_ROOT/include/decnumber" "$decimal_sources/differential.cc" \
  "$decimal_output/libdfp_bridge.o" "$decimal_libs/libdecnumber.a" \
  "$decimal_libs/libdfp-1.0.17.so" -Wl,-rpath,"$decimal_libs" \
  -o "$decimal_output/differential"
"$DECIMAL_RUNNER" "$decimal_output/differential" 400000
```

For paired timing runs, build the same harness against the include directories of the baseline and current checkouts. Run each width, notation and encoding in baseline, current, current, baseline order, using 256 rounds. The optional arguments select width, notation, operation, implementation and rounds.

```bash
"$DECIMAL_RUNNER" flock /tmp/fastio-nov23-vtune.lock taskset -c 6 \
  perf stat -r 3 -e cpu_core/cycles/,cpu_core/instructions/ \
  "$decimal_output/bench-g++-16" 128 fixed print dpd 8192

"$DECIMAL_RUNNER" flock /tmp/fastio-nov23-vtune.lock taskset -c 6 \
  vtune -collect hotspots -knob sampling-mode=hw \
  -knob enable-stack-collection=false -result-dir "$decimal_output/dpd128-vtune" \
  -- "$decimal_output/bench-g++-16" 128 fixed print dpd 6144

"$DECIMAL_RUNNER" vtune -report hotspots -group-by=address \
  -r "$decimal_output/dpd128-vtune" -format csv
```
