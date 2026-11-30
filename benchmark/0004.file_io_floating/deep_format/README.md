# Floating-point formatting against Deep Format and Żmij

The article benchmarks Deep Format, a compile-time formatter that uses a modified Żmij floating-point writer. This experiment exercises the public fast_io brace-format entry point, the Deep Format string literal and the copy of Żmij shipped in the author's checkout. It covers the common binary32, binary64 and x87 binary80 output types on x86-64 Linux. [Article](https://zhuanlan.zhihu.com/p/2082175158341613441) · [Pinned Deep Format source](https://github.com/Pure-Happiness/Deep-Format/tree/dd26f07cc487af25afc55b469f756673989b3fc3)

## Native Linux measurements after VTune tuning

On an Intel Core i9-14900HX P-core, fast_io used fewer cycles than Deep Format in **54 of 54** public formatting comparisons. The frozen previous build led Deep Format in 41 of these cases and the current build retained 41 of those leads. The bundled Żmij writer called directly had the lower median in 3 cases. Each result is the median of seven interleaved hardware-counter measurements. All fast_io output checksums matched the previous build.

The following results are in actual cycles per field, in the order previous fast_io / current fast_io / Deep Format.

- GCC 15 binary32 shortest measured 92.66 / 45.32 / 46.79. Six-place scientific measured 171.37 / 39.90 / 60.30. The 24-place scientific measurements were 283.34 / 193.34 / 444.14.
- GCC 15 binary64 24-place scientific measured 177.55 / 97.10 / 9305.44. Clang 21 measured 173.02 / 78.51 / 8968.75.
- GCC 15 x87 24-place hexadecimal measured 162.81 / 35.01 / 124.60. Clang 21 measured 64.44 / 31.52 / 124.99.

VTune traced the six-place scientific cost to computing a shortest decimal and then rounding it again. The new 1–9 significant digit path multiplies by a cached power and sends ambiguous rounding intervals to the exact writer. General format selects the notation from the rounded coefficient. The binary32 six-place fixed writer emits the integer and fractional parts directly. For binary64 with 24 fractional digits the scientific writer requests 25 significant digits directly. For binary80 and binary128 the precision window reuses an upper-decade result when its prefix and sticky bit determine rounding.

In the GCC binary32 shortest writer the eight-digit coefficient now uses the existing scalar reciprocal encoder. Writing the four exponent bytes directly to the output removes their table-load dependency from the coefficient shuffle. In a 13-round test of that change alone, GCC 15 went from 43.03 to 39.91 cycles per field and Deep Format took 45.17. VTune samples attributed 15.7% of CPU time to scientific emission before that change and 11.2% after. All 100 million eight-digit blocks and their spans matched the former SIMD path. The short-exponent cache occupies 4,080 bytes when the selected GCC speed path is used.

Hexadecimal literals with enough fractional places to retain every significand bit carry their fields and static precision through the reserve protocol, avoiding repeated x87 loads and stores. The exact writer bounds every store by the logical end of the field. The six rounded decimal formats agreed byte for byte with libstdc++. Shortest decimal had different valid spellings on 281 of 4,096 binary32 values and 37 of 4,096 binary64 values. All shortest and hexadecimal results round-tripped, including negative zero.

For fixed binary64 output, the writer locates the leading nonzero base-10⁹ limb once. Each subsequent limb emits exactly nine digits. For x87 shortest output, the value and its two rounding boundaries share one cached-power product. Both changes cut retired instructions on GCC and Clang. Across all 54 cases the seven-round median also improved over the frozen previous fast_io build.

GCC 15 built the dynamic-precision binary32/binary64 e/f/g fixture with `-O3 -march=native` in 7.64 seconds for the previous build and 5.74 for the current one. Peak RSS changed from 580,248 to 584,820 KiB. Stripping the ELF gave 501,960 and 350,408 bytes respectively. The earlier compact algorithm measured 215,240 bytes. The current `-Os` fixture measured 80,072 bytes. Values for time and memory are medians of three builds per configuration.

## Prior comparison

For binary32 scientific output with six fractional digits, Deep Format led on both compilers. GCC 15 measured 49.01 cycles per value against 170.54 for fast_io. Clang 21 measured 64.85 against 131.81. For 24 fractional digits the order reversed. GCC measured 278.87 for fast_io and 432.88 for Deep Format. Clang measured 187.21 and 453.26. All four pairs wrote identical bytes.

For binary64 scientific output with 24 fractional digits, GCC measured 175.92 cycles per value for fast_io, 9,148.85 for Deep Format and 9,250.39 for the bundled Żmij. On the six decimal precision formats and the x87 shortest row, every implementation agreed byte for byte with libstdc++. Of the 19 such rows per compiler, fast_io led Deep Format in 14 with GCC and 15 with Clang. The exponent distribution is uniform over finite bit patterns. In particular the x87 fixed-format rows include very long integer parts. Short exponent ranges and application-specific workloads can have a different ordering.

The shortest decimal outputs used different spellings on 281 of 4,096 binary32 inputs and 37 of 4,096 binary64 inputs. fast_io also emits a hexadecimal prefix, and x87 hexadecimal normalization differs. Every shortest decimal, shortest hexadecimal and 24-place hexadecimal field emitted by the three providers parsed back to the original finite value, including the sign of zero, with the corresponding glibc parser. The six deliberately rounded decimal formats were checked byte for byte against libstdc++.

## Earlier fixed-width alias optimization

VTune attributed the three largest GCC binary32 scientific hotspots in the original run to exact expansion, small-integer multiplication and exact rounding. The public field normalizes its operand to the compiler's fixed-width float type. GCC treats that as a distinct C++ type, which previously bypassed the precision windows specialized for ordinary float and double. Reusing the existing writer for its identical IEEE bit representation preserves the sign, exponent, mantissa and NaN payload. The fixed formatter now expresses its integer zero suffix directly as the carrier exponent. In the nine-round paired GCC experiment, binary64 scientific at 24 fractional digits dropped from 4,875.31 to 175.00 cycles and from 16,519.52 to 560.75 retired instructions per field. After the change VTune's binary32 scientific profile showed the native precision writer and its two scientific windows. Its P-core microarchitecture pass attributed 31.0% of pipeline slots to bad speculation and 0.3% to memory stalls.

The optimized binary64 writer brings in two Ryu split tables when the program also uses its fixed-format path. A separate GCC probe of binary32 and binary64 dynamic-precision e/f/g formatting measured a stripped ELF size of 215,240 bytes before and 501,960 bytes after at `-O3`. Size-optimized builds select the compact writer. The same test at `-Os` measured 80,072 bytes on each build. The same build measured 5.36 s and 575,648 KiB peak RSS before, and 8.14 s and 579,936 KiB after at `-O3`. These are single compilation samples for that executable.

## Reproduction

Use GCC 15 and Clang 21 with the same libstdc++, Linux perf user-mode hardware counters and an x86-64 machine with the 16-byte x87 long double ABI. Compile each provider into the same executable for its compiler. The benchmark writes into caller-provided contiguous storage. The counter window excludes input generation, allocation, correctness checks and hashing. The runs used P-core logical CPU 6 on an i9-14900HX in a 16 GiB cgroup with zero swap. The first comparison used five rounds and the final comparison used seven. Both interleaved providers in a deterministic shuffled order. Each binary32/64 row used 4,096 distinct finite values repeated 32 times per round, and each binary80 row used 512 values repeated four times. The corpus includes both zero signs, the largest finite value and the minimum subnormal. Medians are hardware cycles per formatted value.

```sh
checkout=.tmp/deep-format-compare/deep
build=.tmp/deep-format-compare/replay
source_dir=benchmark/0004.file_io_floating/deep_format
git clone https://github.com/Pure-Happiness/Deep-Format.git "$checkout"
git -C "$checkout" checkout dd26f07cc487af25afc55b469f756673989b3fc3
mkdir -p "$build"
for compiler in g++-15 clang++-21; do
  "$compiler" -std=c++26 -O3 -g1 -march=native -Iinclude \
    -I"$checkout/include" -I"$checkout/benchmark" -Ibenchmark/0029.async/comparison \
    "$source_dir/compare.cc" "$checkout/benchmark/zmij/zmij.cc" -o "$build/$compiler"
done
python3 "$source_dir/measure.py" --binaries "$build" --out "$build/measured" --cpu 6 --rounds 7
# Include a frozen previous build with --baseline /path/to/previous/binaries.
```
