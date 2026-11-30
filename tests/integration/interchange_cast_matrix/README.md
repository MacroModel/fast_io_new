# Floating interchange cast matrix

The Linux test driver instantiates the public C++ `static_cast` expression for each ordered pair in the compiler's supported inventory. The inventory starts with the 13 software interchange types and adds the distinct native binary and decimal floating types, integers, and character code-unit types. The driver deduplicates C++ aliases by type identity and exchanges the object bits as pairs of 64-bit words.

The oracle uses Python rational arithmetic for binary conversion and Python's independently rounded decimal context for decimal conversion. It checks result object bits, including sign, NaN diagnostics, and decimal quantum. IBM double-double results are compared using their exact component sum and special-value fields. The decimal encoding logic follows the published interchange formats and DPD declet encoding. [IEEE 754-2019](https://standards.ieee.org/standard/754-2019.html) · [Cowlishaw's DPD encoding](https://www.speleotrove.com/decimal/DPDecimal.html)

Every library pair receives exact values, source endpoints, and representable source values around destination rounding, underflow, normal/subnormal, and overflow boundaries. Source range and precision determine which boundaries are reachable. Cases cover both signs, the source format's NaN classes, and raw same-type copies. Both profiles exhaust the two FP8 formats. The `full` profile also exhausts the 65,536 source encodings of each software binary16 and bfloat16. The other formats use deterministic boundary cases and seeded samples. The driver verifies representative invalid integer conversions in child processes.

The per-pair CSV records the planned and completed counts, boundary labels, and selected termination probes. Pairs with two native operands exercise compiler casts with small finite values. Their rows record syntax, link availability, and runtime behavior. Some libgcc builds lack native decimal helpers. The `FAST_IO_CAST_MATRIX_LIBRARY_ONLY` option preserves syntax coverage for these builds and runs all library casts.

The runner also compiles and links each of the six native BF16 and decimal directions independently when the compiler exposes both types. It passes the measured availability to the matrix driver and saves each link diagnostic. The standalone probe and oracle can exercise one of those directions exhaustively for BF16 sources, or at adjacent decimal encodings around each BF16 midpoint in the opposite direction. Building the probe with `FAST_IO_CAST_MATRIX_PROBE_SOFTWARE_BFLOAT16` uses the public alias, which can be selected with `FAST_IO_FORCE_SOFTWARE_BFLOAT16`. The oracle's `--software-bfloat` mode checks every output bit, including the library's NaN diagnostic and decimal quantum.

## Run from the repository root

```sh
output=/tmp/fast-io-interchange-cast-matrix
mkdir -p "$output"
g++-15 -std=c++23 -O2 -Iinclude \
    tests/integration/interchange_cast_matrix/driver.cc -o "$output/driver"
python3 tests/integration/interchange_cast_matrix/oracle.py \
    --profile full "$output/gcc15" -- "$output/driver"
```

The oracle requires Python 3.10 with the integer-string limit API. The full profile writes reproducible input, reference, and observed streams totaling roughly 500 MiB per build. The boundary profile writes roughly 12 MiB. Each run writes a per-pair CSV and a fault log beside the streams.

The workspace runner also covers the provisioned Clang and GCC compilers, four Clang with Herbceptions configurations, POWER9 under the IBM and IEEE long-double ABIs, s390x, and i686 under x87 and SSE2.

```sh
test_runner=.tmp/utf-perf-20261123/run
"$test_runner" bash tests/integration/interchange_cast_matrix/run.sh gcc-portable full
"$test_runner" bash tests/integration/interchange_cast_matrix/run.sh power9-ibm
```
