# Comparing upstream main with fast_io_new

Both builds use their own public operations. Each pair processes the same records, returns the same values or bytes, and covers the same completion boundary. The official snapshot for the November 24 Linux run was `1660dc48b2b949d6b35558fa0b7e86fac44b43fc`. The local headers included uncommitted development work and were frozen before compilation. [Official upstream snapshot](https://github.com/trcrsired/fast_io/tree/1660dc48b2b949d6b35558fa0b7e86fac44b43fc)

## Line printing on a fixed view and a buffered file

On the i9-14900HX, Clang 24 with C++ exceptions took 17.35 cycles per integer record on a fixed view, down from 36.04 in the preceding working tree. The pinned upstream took 29.97. Moving exact-fit staging out of the direct path let the compiler see the two literal integers at the call site. Only the variable reaches the runtime decimal formatter. Retired instructions fell from 142 to 61 per record. With both exception mechanisms enabled the local change was 39.20 to 17.35 cycles.

The mixed record alternates literals, an integer, a static reserve field, a dynamic reserve field, a scatter and a newline. After projecting the scatter, a destination that permits one bounded, nonthrowing commit can accept the payload and newline together. The capacity check precedes both stores. On a miss the original scatter operation handles flushing and partial progress. GCC 15 with exceptions disabled took 39.33 cycles on the view and 64.32 on the buffered file. The preceding tree took 63.94 and 87.37, and upstream took 50.70 and 68.93. The initial GCC integer-only view took 9.73 cycles against 8.94 upstream. The initial pure HC integer-only buffer took 38.35 cycles against 36.11 in the previous snapshot, with about 99 retired instructions in both.

A later 15-round comparison reduced the GCC integer view from 9.14 to 8.27 cycles per record against 8.37 upstream. The pure HC integer buffer fell from 34.27 to 26.12 against 32.51 for the preserved earlier build. The updated Clang mixed-view controls measured a 3.05% cycle increase under pure HC and 10.11% under dual ABI with essentially identical instruction counts..

Nine interleaved rounds per comparison ran on E-core CPU 20 in a 16 GiB cgroup with swap disabled. Each process-bound PMU window covered 24 passes of 65,536 records. The file fixture used tmpfs and includes open and close for each pass. The view fixture reused its allocation. Every run checked its logical extent and output bytes against independently generated text. The C++23 builds used `-O3 -g -march=native`. Upstream supplied the conventional C++ and exceptions-off comparisons. A separate P-core VTune run used debug symbols to attribute the variable integer path to JEAIII and to examine the buffered write path. QEMU verified AArch64 and RISC-V output. For the all-literal probe, llvm-mca estimated 3.0 cycles per block on Neoverse N2 and 13.0 on SiFive U74. [Portable fixture](print_records.cc)

To repeat the four workloads, build `print_records.cc` twice with the same compiler and an include directory for each revision. Run `python3 run.py print UPSTREAM_BINARY LOCAL_BINARY NEW_OUTPUT_DIRECTORY --cpu 10` from this directory on an Intel P-core Linux host. Choose an output directory on the file system under test. The runner creates and removes its own scratch directory. The standalone binary's last argument is a disposable output filename.

The 60 requested compiler and language-mode combinations for the independent print oracle were tried with GCC 11 through 17 and Clang 17 through 24. The 44 supported modes passed. The other 16 rejected the requested language mode. In three paired C++20 builds per compiler, the GCC 12 stripped executable grew by 4,096 bytes, and Clang 21 and 22 grew by 4,000 and 3,992 bytes. Peak build RSS increased by 12 to 4,680 KiB across the 15 compilers.

## Binary80 and binary128 scientific output

The public formatting benchmark writes 20 fractional digits into a fixed memory view. Each run first compares every output byte with glibc `snprintf` or GNU libquadmath. The hardware-counter window covers six passes over 4,096 values. The CSV lists nine native rounds for each compiler, core type, floating format and exponent distribution. [Fixture](wide_precision_output.cc)

On the Core i9-14900HX P-core, Clang 21 used 473.03 cycles per binary128 field for exponents near zero, compared with 1,420.74 in the previous build and 1,143.17 in GNU libquadmath. On the E-core the corresponding medians were 728.91, 2,092.51 and 1,352.75 cycles. The change batches the low five bits of the power-of-five exponent and uses the product's top bit to select its normalization shift. The reduction varies with the exponent distribution. On large binary80 inputs the Clang P-core paired reduction was 0.39%.

## Single unsigned field on a memory view

On the measured Clang 24 Linux x86-64 target with both exception ABIs disabled, the public scanner now inlines the resident byte-view transaction and calls the ordinary scanner on a miss. This is an explicit specialization of the existing function template. The destination, cursor commit and error behavior follow the existing transaction. A nine-pair confirmation of the specialization reduced cycles on all nine pairs of each priority distribution. Full-magnitude input improved 6.74%, ten-digit input 4.46% and uniformly mixed widths 10.79%. [Source](../../../../include/fast_io_legacy_impl/io.h)

Across the original 14 single-field distributions, the candidate improved 125 of 126 paired cycle measurements. Its code, read-only data and both unwind sections matched the specialization byte for byte. In the balanced comparison, full-magnitude input took 24.09 cycles before, 22.43 after and 20.41 upstream. Uniform widths 1–10 took 41.79, 37.85 and 21.69 respectively. The file and three- and five-field control medians ranged from −2.21% to +1.28%. Shape 0 denotes uniform widths, shapes 1–10 denote fixed widths, and shape 11 covers the full magnitude range. The CSV calls the original measurement binary `hot-inline` and the specialization `preserve-specialization`.

For buffered five-digit signed 32-bit async scan with C++ exceptions, an independent 13-pair run on a fixed E-core measured 11.35% fewer cycles than the immediately preceding release. An eleven-pair repeat measured 16.72% fewer. The earlier width-five regression reported below did not reproduce on these two runs. An experimental eight-digit SIMD path reduced the five-digit cost further but increased broad-distribution cycles by 5.06–11.61% under the other exception configurations.

## Single-field scan after quotient extraction by words

For a unit denominator, the scanner now obtains a fitting quotient from the source words intersecting its bit range. One additional word supplies the upper bits of an unaligned range. The discarded bits still determine the exact midpoint and sticky flag. Both ends of the signed shift range work on targets with 32-bit and 64-bit pointers. The figures below compare this change with the 64-bit radix division reported in the following section. [Quotient implementation](../../../../include/fast_io_unit/floating/decfloat.h) · [Boundary tests](../../../../tests/0004.floating/decfloat_unit_divisor_regression.cc)

- On the mixed scientific-notation corpus, Clang 21 on the P-core used 1,904.88 then 1,449.80 cycles per FP80 field and 2,395.07 then 1,502.50 per FP128 field. GCC 15 used 2,412.06 then 1,966.51 and 2,418.11 then 1,606.73 respectively. The ten-round paired cycle reductions were 18.83–35.23%. Other distributions ranged from a 1.82% reduction to a 1.50% increase. On the FP128 scientific workload, VTune measured the Bad Speculation share at 29.9% before and 14.5% after. The four stripped executables kept their sizes. Clang's text sections shrank by 928 B and GCC's grew by 64 B.
- On the E-core, both endpoints, both operation modes, all four exception combinations and six floating types produced 96 local comparisons on exact eighths. Against radix division, 52 of 96 paired cycle medians improved. HC async buffered FP80 had the largest increase at 2.35%. All 30 available upstream comparisons used fewer cycles in each of seven pairs. HC async buffered FP128 took 607.47 cycles and 179.63 ns per field, compared with 6,491.83 cycles and 1,918.37 ns upstream. In the CSV, `radix` and `unit-window` denote the two consecutive local snapshots.
- Seven configurations each checked 1.8 million unit-denominator cases against GMP and 1,650,014 general divisions. Six configurations checked 405,564 public scan outcomes in total. QEMU executed the boundary regression on ARMv7, AArch64, RV64 and PowerPC64LE. For an inlined three-word extraction with a variable offset and a proven fitting result, llvm-mca estimated 2.0, 5.0 and 2.0 cycles of reciprocal throughput on Neoverse N2, SiFive U74 and POWER9 respectively. The estimate covers the arithmetic body. The native scan includes token recognition, decimal scaling and rounding.

The generator writes the external decimal corpora and their exact nearest-even bit patterns to the directory supplied on the command line. Both the original manifest and all 22 input and result files reproduced byte for byte. To check the public wide scan on little-endian x86-64 Linux, run the following from the repository root. [Generator](generate_wide_scan.py) · [Public scan benchmark](wide_scan.cc)

```bash
fixture=benchmark/0029.async/comparison/upstream-main
out=$(mktemp -d)
python3 "$fixture/generate_wide_scan.py" "$out/corpus"
for cxx in clang++-21 g++-15; do
    for bits in 80 128; do
        exe="$out/$cxx-fp$bits"
        "$cxx" -std=c++20 -O3 -march=native -ffunction-sections -fdata-sections \
            -Wl,--gc-sections -DSTUDY_BITS="$bits" -Iinclude "$fixture/wide_scan.cc" -o "$exe"
        for input in "$out/corpus"/fp"$bits"-*.txt; do
            "$exe" "$input" "${input%.txt}.bin" 2
        done
    done
done
```

## Earlier exact floating-point scan with radix division

Single-field FP80 and FP128 scan now estimates one 64-bit quotient word per iteration when the scaled operands have scratch space for normalization. For at most two words it uses the existing integer divider. The full subtraction and add-back recover the exact remainder, which the existing rounding policies use to distinguish below, at and above a midpoint. The unit-denominator and portable fallback paths continue to handle their respective cases. [Implementation](../../../../include/fast_io_unit/floating/decfloat.h) · [Directed regression](../../../../tests/0004.floating/decfloat_bigint_division_regression.cc)

- On a P-core, GCC 15 and Clang 21 measured lower paired cycles in all 22 public synchronous scan comparisons on FP80 and FP128. Ordinary non-dyadic decimals used 82.91–92.30% fewer cycles. Inputs with 40–128 fractional digits used 62.45–83.80% fewer. The 12,000-significant-digit boundary used 9.06–22.93% fewer. In the Clang FP80 long-tail case, the absolute cycle medians fell from 4,339.76 to 1,582.84 per field. Each of the 440 measured windows checked the final cursor and the output bit patterns against a Python integer-rational oracle.
- On a fixed E-core without SMT, the six-type floating matrix covered 96 local sync/async routes and the 30 available routes on pinned upstream. Each comparison ran seven times. FP80 improved against the immediately preceding local snapshot in all 16 routes by 72.08–87.66%, and FP128 by 82.79–91.98% in its 16 routes. The four smaller types each had a median change within 0.1% across routes. Their largest individual increase was FP32 async buffered scan with exceptions disabled, 171.16 to 178.39 cycles/field, +3.92% paired. All 30 upstream comparisons had lower paired cycle medians. These fixtures read decimal spellings of exact multiples of 1/8. The per-field times and comparisons in each CSV row use the same core class and corpus. [Arithmetic fixture](numeric_scan.cc)
- The public external-decimal executable's text section grew by 2,496 B with GCC and 2,800 B with Clang on both wide types. Stripped ELF size grew by 4,096 B in two of four cases and held steady in the other two. VTune cycle sampling on the FP80/FP128 exceptions-disabled view previously placed the highest weight on the double-word shift in restoring division. After the change the leading addresses were in decimal digit accumulation.
- Seven toolchain/exception configurations each checked 1,650,014 divisions against GMP, including halfway remainders and quotient overflow. Six configurations checked 405,564 public scan outcomes in total with zero differences. The regression reproduces two trial-digit corrections, quotient saturation, the rare add-back, and both signs of binary shift. AArch64, RV64 and PowerPC64LE ran the public regression on QEMU. For the multiply/subtract inner loop, llvm-mca estimated an ideal throughput of 3.4 cycles per limb on Neoverse N2, 7.0 on SiFive U74 and 3.5 on POWER9. Those estimates exclude quotient estimation, memory misses and the caller.

## Single-field integers and the arithmetic scan matrix

The signed 32-bit scan now finishes short resident fields with scalar instructions and reduces longer fields using a checked 16-byte SSE4.1 window. The delimiter stays available to the next call. A split field, overflow or invalid prefix resumes ordinary scanning from the original cursor. On an asynchronous terminal view, the 16-bit scanner can also commit a range-checked fifth digit once it sees the delimiter. These optimizations use the input and destination capabilities available to the public scan call.

- **Signed 32-bit, buffered async.** On the full-magnitude corpus, previous/current/upstream cycle medians per field were 94.71/40.85/51.20 with HC and 100.42/43.03/54.92 with both exception ABIs. Current throughput was 101.33 and 101.01 million fields/s respectively. C++ exceptions took 53.47/28.85 previous/current cycles and exceptions disabled took 55.47/29.60. Across the ten distributions with each upstream ABI, all 20 paired cycle and instruction medians improved. Nineteen cycle comparisons won all 18 rounds. Dual-ABI nine-digit input won 14 of 18. Against the previous local implementation, 30 of 40 paired cycle medians improved and all 40 retired fewer instructions. The largest local regression was C++ exceptions with five digits, 24.40 to 27.83 cycles/field, a paired increase of 12.31%.
- **Signed 32-bit, synchronous.** The six-digit memory view took 38.85/26.28/32.41 previous/current/upstream cycles per field. The buffered file took 52.65/30.44/35.74. All ten fixed widths beat both references on both endpoints. An approximately uniform mixture of widths 1 through 10 took 35.55 cycles on a view and 37.94 on a file, compared with 34.68 and 36.96 upstream. Each of the 28 current medians across both endpoints and 14 distributions was below the corresponding previous median. These measurements use 17 rounds per cell. [Runtime-selected corpus](signed_scan.cc)
- **16-bit, asynchronous.** For signed and unsigned views with HC or dual ABI the full-magnitude workload used 34.61–42.67% fewer paired cycles. Five-digit fields used 45.96–61.17% fewer. One to four digits ranged from a 1.61% decrease to a 3.01% increase. On the seven-round full-magnitude signed buffered run, HC and dual still took 2.67% and 8.78% more paired cycles than upstream.
- **Arithmetic matrix.** The integer optimization snapshot exercised 16 destination types, both backing stores, sync and async calls, and four exception modes. Each of the 256 local routes verified under both snapshots. The pinned upstream measured 90 routes with this compiler. The remaining 166 lacked a supported instantiation. Over five interleaved rounds, 81 of the 90 upstream comparisons reduced paired cycles and 80 reduced elapsed time. Under the previous/current comparison, 112 of 128 executable pairs had identical machine code in the complete text section. Changes were confined to signed 32-bit and asynchronous signed/unsigned 16-bit instantiations. Five-round timing differences also occur with identical code. The largest observed loss to upstream was a synchronous exceptions-disabled unsigned 32-bit view, 48.94% more paired cycles.
- **VTune.** In a separate 201,326,592-field signed mixed-width view run, P-core clockticks dropped from 8.220 to 5.224 billion. Upstream sampled 5.725 billion. Bad Speculation accounted for 25.4% of current slots versus 23.1% previously and 12.7% upstream. Across 104 windows of the asynchronous study, the samples resolved to executable instructions. Broad dual-ABI inputs put the highest cycle weight on the packed multiply-add. Six-digit C++ exception inputs put it on the scalar short-field predicate. The branch and SIMD costs vary with the length distribution.
- **Build costs.** The GCC 11–17 and Clang 17–24 C++20/23/26/29 grid passed 44 combinations and rejected 16 unsupported language modes. GCC 17 and Clang 24 are development builds. Across 44 separate-time comparisons, the median paired compile-and-link CPU change was +22.61%, peak RSS −0.29%, and stripped ELF size 0%. A serialized C++20 ABBA recheck on the same P-core measured 2.450 to 2.405 s with Clang 21 and 2.320 to 2.300 s with GCC 15. Both sets of pair differences crossed zero. The stripped ELFs held their size on those two compilers, while their text sections grew by 832 and 512 bytes respectively.
- **Correctness.** Each of nine native toolchain or sanitizer configurations verified one million signed 32-bit differential cases and 17,544 protected-page cases. The exception and cursor oracle also passed for conventional C++ exceptions, HC only, both enabled and exceptions disabled. AArch64, RISC-V 64 and PowerPC64LE each passed the bounded and asynchronous resident regressions on QEMU. The five-digit narrow scanner's ideal block throughput in llvm-mca was 7.8 cycles on Neoverse N2, 21.5 on SiFive U74 and 7.8 on POWER9. Native performance measurements here use the i9-14900HX in a 16 GiB zero-swap cgroup.

In the follow-up CSVs, `previous` identifies the immediate pre-optimization headers, `current` the integer optimization snapshot, and `upstream` the commit above. Each row reports the independent median for that binary. Paired changes compare samples from the same round. The two statistics can differ when host load changes. The generic numeric corpus covers an integer's magnitude range and exact floating multiples of 1/8. The fixed-width corpus measures decimal magnitudes excluding the sign. Use `FASTIO_DECIMAL_WIDTH=1` through `10` with the signed 32-bit numeric fixture. Unset it for full-magnitude input. For the synchronous signed fixture, the commands below select a mixed-width memory view and a six-digit file. Modes 11, 12 and 13 select broad magnitudes, alternating positive/negative maximum, and broad magnitudes with multiple whitespace characters. Each run verifies the output after timing.

```bash
fixture=benchmark/0029.async/comparison/upstream-main
out=$(mktemp -d)
clang++ -std=c++23 -O3 -g -march=native -Iinclude "$fixture/signed_scan.cc" -o "$out/signed"
"$out/signed" view 0 65536 12 "$out/input"
"$out/signed" buffer 6 65536 12 "$out/input"
```

## Earlier single-target scan snapshot

The measurements below predate the signed 32-bit and narrow terminal-view changes above. Their previous and local labels refer to that earlier series.

A call to `scan(input, value)` scans one field. The continuous-stream workload makes one such public call per field on the same cursor. The asynchronous workload awaits three separate calls per record. Linux hardware counters cover the complete measured loop, including refill and completion. All builds and executions ran in a 16 GiB cgroup with zero swap on an Intel Core i9-14900HX.

For six-digit unsigned input, HC Clang 24 with C++ exceptions took 12.48 cycles per field on a terminal view and 14.42 on a buffered file. The previous local snapshot took 26.30 and 34.75, and pinned upstream took 20.64 and 23.14. At fixed widths 1 through 10, the new implementation reduced the median against both reference implementations on both endpoints. In the equally weighted mixture of widths 1 through 10, the new implementation took 41.03 and 44.10 cycles on the two endpoints, compared with upstream's 22.66 and 25.13. The local branch-miss rate on this mixture reached 0.92 per field, compared with 0.10 upstream. The fixed six-digit corpus recorded fewer than 0.01 branch misses per field on both implementations.

A separate fixture constructs a fresh view for each input. In seven paired C++-exception rounds, a single random-width unsigned ending at EOF took 42.97 cycles, down from 49.92 on the pre-change local implementation. With a trailing delimiter the medians were 41.23 and 54.94. Some fixed widths still favor the older implementation, including three digits ending at EOF. The optimized terminal parser uses the proven readable span for its four- and eight-byte loads. It leaves a delimiter unread and delegates an invalid spelling to the ordinary scanner.

Three historical local commits were rebuilt with the same compiler and data. On the six-digit view, `ee3342ec`, `ed0d5039` and `a58cb984` took 23.28, 26.14 and 26.49 cycles per field. The corresponding buffered results were 25.29, 34.70 and 34.50. For the tested two- and three-target unsigned calls, the complete C++-exceptions and exceptions-disabled assembly listings matched the previous local listings after normalizing the four renamed internal template symbols.

On a buffered file the three-await workload used fewer cycles and less elapsed time than upstream and the previous local snapshot in every one of 18 paired rounds for all 16 combinations of width, lane count and exception configuration. Relative to upstream, the median paired cycle speedup ranged from 1.53–1.59× for one-digit fields, 1.20–1.25× for 3/6/3 digits, 1.11–1.15× for 8/9/9 digits and 1.07–1.10× for ten-digit fields including `UINT32_MAX`. The unit for these rows is one complete three-field record. Run both binaries with the same fixture. `--scan-width tiny`, `eight-nine` and `ten` correspond to compile definitions `FAST_IO_BENCH_SCAN_TINY`, `FAST_IO_BENCH_SCAN_EIGHT_NINE` and `FAST_IO_BENCH_SCAN_TEN`. The default keeps the 3/6/3 workload. [Three-await fixture](async_scan.cc)

The arithmetic matrix covers signed and unsigned 8-, 16-, 32-, 64- and 128-bit targets, binary16, bfloat16, binary32, binary64, x87 extended and binary128. Each timed scan reads one value. The integer fixture varies the magnitude over the type's range. The floating fixture uses exact multiples of 1/8. Each executable checks an independently generated expected value and the final delimiter. In the first four configurations, 346 of 384 version/route combinations ran. Upstream lacked 30 asynchronous view combinations and eight bfloat16 combinations. The C++ and exceptions-disabled configurations in this batch call synchronous scan. The HC and dual configurations call asynchronous scan. [Source and type parameters](numeric_scan.cc)

The complementary configurations exercise synchronous HC and dual mode, and asynchronous C++ exceptions and exceptions disabled. Both local versions measured 128 routes each. For these combinations all 128 upstream compilations failed on the pinned upstream/compiler pair. The two asynchronous modes lack the upstream coroutine declarations gated by `__HERBCEPTIONS__`. The HC compiler rejects iterating expansion statements in the upstream synchronous frontend. Each CSV row lists the operation and ABI explicitly.

The numeric CSV contains 602 measured version/route combinations across the two matrices. The million-fields-per-second column counts all three fields in the three-await fixture and one field per call in the numeric matrix. Buffered pure HC took 27.0 cycles for signed 8-bit and 53.1 for unsigned 64-bit, compared with 34.6 and 63.8 upstream. Signed 32-bit took 56.2 cycles against 34.6 upstream. The binary16 subnormal midpoint regression discovered during differential testing has a dedicated test.

On the identical compile fixture the GCC 11–17 and Clang 17–24 matrix passed 44 supported compiler/language combinations. The other 16 compiler invocations rejected the requested language mode. Across the supported combinations, median peak compiler RSS grew by 0.85% and median stripped executable size by 8.64% compared with the pre-change headers. Per-compiler CPU-time changes ranged from −13.8% to +16.2% in a shared build environment. These timings do not establish a consistent compile-time improvement.

To run the synchronous fixture on a local unsigned 64-bit target, from the repository root run the following. Set the target type, signedness, number of magnitude bits and floating flag for each additional instantiation. The x87 configuration uses 64 significand bits on this host. The pinned upstream floating implementation also requires its matching `fast_io_floating.cppm` object and generated decimal cache.

```bash
fixture=benchmark/0029.async/comparison/upstream-main
out=$(mktemp -d)
g++ -std=c++23 -O3 -g -march=native -Iinclude \
    -DSTUDY_TYPE=std::uint64_t -DSTUDY_SIGNED=0 -DSTUDY_VALUE_BITS=64 -DSTUDY_FLOATING=0 \
    "$fixture/numeric_scan.cc" -o "$out/numeric"
"$out/numeric" view 32768 6 "$out/input"
"$out/numeric" buffer 32768 6 "$out/input"
```

## Reproduction

Build the same source twice with the corresponding include directories. Keep the compiler, optimization, exception mode and standard library the same within a pair. These commands assume an upstream checkout, an unused results directory, Linux perf access and the project root as the working directory. The benchmark creates its own named inputs inside the results directory.

```bash
fixture=benchmark/0029.async/comparison/upstream-main
up=/path/to/upstream/include
results=$(mktemp -d)
cpu=14
for side in upstream local; do
    headers="$up"
    if [ "$side" = local ]; then headers="$PWD/include"; fi
    clang++ -std=c++23 -O3 -g -march=native -I "$headers" "$fixture/fragments.cc" -o "$results/$side-fragments"
done
python3 "$fixture/run.py" fragments "$results/upstream-fragments" "$results/local-fragments" "$results/fragment-runs" --cpu "$cpu"
```

- `fragments.cc` measures returning `to<unsigned>` and `inplace_to`. Each nine-digit decimal has a varying split after digits 1 through 8. Two scatter arguments reference the prebuilt bytes. Independent checks compare every parsed result against its original integer. [Source](fragments.cc)
- `concat.cc` constructs the same `std::string` through `concat_std`. The short and long outputs contain 8 and 32 bytes respectively. The consumer copies the result while timed and verifies each byte afterward. For the pinned upstream use GCC 17 with iterating expansion statements, `-std=c++26 -O3 -g -march=native -DFAST_IO_DISABLE_FLOATING_POINT` on both sides, and pass `concat` to the runner. The feature switch excludes an unrelated floating-point instantiation that triggered a GCC internal error. [Source](concat.cc)
- `async_scan.cc` uses a Herbceptions-capable Clang, its matching resource directory, runtime headers and library. Build both sides with `-std=c++26 -O3 -g -march=native -fherbceptions -pthread`, adding `-fno-exceptions` for HC-only. Define `UPSTREAM` when compiling against the pinned upstream. Pass `scan` to the runner. One and eight buffered streams read three unsigned fields per row through three awaited public calls. Every row and a final sentinel are checked. Both builds warm up before timing, and timing includes opening the named files, joining every lane and closing the files. [Source](async_scan.cc)
- Define `FAST_IO_BENCH_VTUNE` and link the official Intel ITT library to enable collection gates. The runner always uses acknowledged Linux perf event boundaries. Each pair member processes 1,048,576 records. The alternating order balances which executable runs first. Actual core cycles include activity on the selected logical CPU during that window. [Runner](run.py) · [Counter control](../counter_window.h)

On this host, the conventional C++ two-fragment conversion used 178.55 cycles per record upstream and 84.97 locally. Pure HC single-lane async scan used 117.14 and 111.14 cycles per record respectively, with an eight-pair wall-time speedup median of 1.002 and individual pairs on both sides of parity. The grouped upstream HC scan and buffered async print require iterating expansion statements unavailable in the HC compiler used for these measurements.

The portable summary includes scan, print, segmented conversion, concat, UTF and ext4 transmit. Each row gives the unit, pair count, individual medians and the median paired candidate/reference ratio. CPU cost rows favor smaller values. Throughput rows favor larger values.
