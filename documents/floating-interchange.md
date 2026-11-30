# Floating interchange I/O

Include `<fast_io_fp8.h>` for `fast_io::float8_e4m3fn` and `fast_io::float8_e5m2`. Include `<fast_io_decimal.h>` for `decimal32`, `decimal64` and `decimal128`. The decimal aliases select the compiler's decimal type on supported GCC targets. Each width also has explicit `_bid` and `_dpd` software carriers. The suffix specifies the interchange encoding. The decimal precision is 7, 16 or 34 significant digits respectively.

Include `<fast_io_binary.h>` for `fast_io::float16`, `bfloat16`, `float32`, `float64` and `float128`. These aliases use a matching compiler type when the text I/O implementation supports its representation. On i386, for example, the compiler exposes a quad type but lacks the 128-bit integer carrier used by native quad text I/O, so `fast_io::float128` selects `software_float128`. The explicit `software_float16`, `software_bfloat16`, `software_float32`, `software_float64` and `software_float128` names select the interchange carrier on every target. Use `static_cast<T>(value)` in either direction, including across radices.

When the target lacks native BF16, `fast_io::bfloat16` is an alias of `fast_io::software_bfloat16`. This includes GCC 11 and 12 on x86-64. The alias supports decimal and hexadecimal I/O, formatting, bit access, and numeric casts. A build can define `FAST_IO_FORCE_SOFTWARE_BFLOAT16` consistently across its translation units to use the same public alias on a target with native BF16. Use the explicit `software_bfloat16` type when only individual values need the library's nearest-even casts between BF16 and native or software decimal formats.

GCC's direct casts between two native types use compiler runtime helpers. The tested GNU BID runtimes link native BF16 to decimal64 and decimal128. They lack helpers for the three native decimal widths to BF16 and for native BF16 to decimal32. Use the software alias or `software_bfloat16` as the BF16 endpoint for those conversions.

If an interface needs the native BF16 type, place a `static_cast<fast_io::software_bfloat16>(value)` inside the cast to the final native type. The software intermediary performs the radix conversion directly.

```cpp
#include <fast_io.h>
#include <fast_io_fp8.h>
#include <fast_io_decimal.h>
#include <fast_io_binary.h>

using byte_float = fast_io::float8_e4m3fn;
constexpr auto one = byte_float::from_bits(0x38u);
static_assert(static_cast<float>(one) == 1.0f);
static_assert(static_cast<byte_float>(2).to_bits() == 0x40u);
static_assert(static_cast<int>(static_cast<fast_io::decimal64_dpd>(-42)) == -42);

// One binary128 ULP above the binary16 midpoint 1 + 2^-11.
constexpr auto above = fast_io::software_float128::from_bits(
    fast_io::binary128_words{1, UINT64_C(0x3fff002000000000)});
static_assert(static_cast<fast_io::software_float16>(above).to_bits() == 0x3c01u);
static_assert(static_cast<fast_io::software_float16>(static_cast<double>(above)).to_bits() == 0x3c00u);

void write_amount(fast_io::obuffer_view &out)
#if defined(__HERBCEPTIONS__)
    throws
#endif
{
    auto amount = fast_io::to<fast_io::decimal64_dpd>("-1.2500");
    fast_io::io::print(out, fast_io::mnp::hexfloat(amount)); // -1.2500
}
```

A software type's `from_bits` and `to_bits` import and export its representation, including signed zero, signaling NaNs and redundant decimal encodings. An explicit `static_cast` requests the numeric value. Text input through `to` or `scan` also interprets a value. For example, the encoded byte `0x38` denotes 1 in E4M3FN, while decimal text `"56"` denotes 56.

Finite floating conversions round directly to the destination using nearest, ties to even. Conversion to an integer truncates toward zero. For a software carrier the implementation terminates if that truncated value lies outside the destination, or if the source is a NaN or infinity. Conversion to `bool` maps both signed zeroes to false and every other value to true. Distinct-format numeric casts quiet signaling NaNs, preserve sign and retain payload bits or digits according to the destination. E4M3FN has a single NaN magnitude and uses it for floating overflow. E5M2 has infinity. These software rules describe the returned value; the implementation does not reproduce hardware floating status flags. A same-type copy preserves the representation.

For OFP8 the default spelling round-trips to the source format. `mnp::exact_decimal` emits its finite value exactly. Fixed, scientific and hexadecimal presentations accept the ordinary binary floating manipulators. Decimal and hexadecimal scans accept fragmented tokens, retain partial numeric state and publish the destination on success. A token that overflows the scanner reports a range error.

For decimal floating values the C23 `a` presentation retains the stored quantum. Consequently, `-1.2500` and `-1.25` can produce different output. Decimal length modifiers in `fast_io::fmt::printf`-style formats are `H`, `D` and `DD` for decimal32, decimal64 and decimal128. The binary hexadecimal presentation uses a hexadecimal significand and a binary exponent. [C23 decimal formatting clarification](https://www.open-std.org/JTC1/SC22/WG14/issues/cfp-c11/issue0CFP.14.html) · [OCP FP8 specification](https://www.opencompute.org/documents/ocp-8-bit-floating-point-specification-ofp8-revision-1-0-2023-12-01-pdf-1)

## Software cast validation

The 2026-11-24 regression covers explicit casts among OFP8, BID and DPD decimal, software IEEE binary and integers. It checks signed zero, NaN sign and payload, native binary endpoints enabled by the toolchain, and direct rounding across adjacent binary128 encodings and 12,001 decimal digits. Compile-time assertions and runtime checks passed in each configuration below. [Conversion regression](../tests/0004.floating/interchange_numeric_cast.cc)

- Clang with Herbceptions 24.0.0git (`218014296779772a4edbe63eff3fe6fe0ba92390`) compiled and ran the conversion regression with `-std=c++23 -O2 -g1 -pthread -Iinclude`. The four modes were `-fno-exceptions`, `-fexceptions`, `-fherbceptions -fno-exceptions` and `-fherbceptions -fexceptions`. The runner verified `__EXCEPTIONS` and `__HERBCEPTIONS__` for each mode. The compiler used `.tmp/async/build/herb-clang/lib/clang/24` as its resource directory and `.tmp/async/third_party/llvm_herbceptions/libherbceptions/include` as an include directory. The two `-fherbceptions` modes linked `.tmp/async/build/herb-runtime/libherbceptions.a`.
- GCC 15.2 built the conversion regression with `-std=c++20 -O2 -static -Wall -Wextra -Wpedantic -Wconversion -Wshadow -Werror -Wno-psabi -Iinclude`. It passed under QEMU on POWER9 little-endian with `-mcpu=power9` and both `-mabi=ibmlongdouble` and `-mabi=ieeelongdouble`, on big-endian s390x with default target flags, and on i686 with `-msse2 -mfpmath=sse` and default x87 target flags. The POWER9 IBM ABI exercises sparse double-double conversion. The i686 x87 build uses software short-float aliases.
- GCC 15.2 and Clang 23.0.0git (`4c4c1db7c69a6fda6cfa6bc6066bb09a433edc89`) ran the binary16 environment test with `-std=c++20 -O2 -frounding-math`. GCC also used `-fsignaling-nans`. Each compiler ran with its default 128-bit integer support and with `-U__SIZEOF_INT128__`. Each run checked 544 conversions and copies across both signs, all four `FE_*` rounding directions and initially clear flags or a preexisting `FE_DIVBYZERO`. Software binary32 and binary128 narrowed to binary16 with nearest, ties to even at zero, subnormal, normal and overflow boundaries. Distinct-format casts quieted signaling NaNs and retained their sign and leading diagnostic bits. A same-type copy preserved the signaling bit pattern. Every check preserved the rounding direction and status flags. [Binary16 environment regression](../tests/0004.floating/interchange_binary16_fenv.cc)

In this workspace, the per-mode build and run logs, compiler macros and source checksums are in `.tmp/utf-perf-20261123/software-cast-acceptance/`. Run from the repository root with the provisioned compilers and QEMU installations. The runner enforces a 16 GiB memory limit and zero swap.

```bash
(
    set -e
    scratch=.tmp/utf-perf-20261123
    for group in exceptions fenv power s390x i686; do
        "$scratch/run" bash -x "$scratch/software-cast-acceptance/reproduce.sh" "$group"
    done
)
```

The original host, sanitizer, native radix and QEMU results are in `.tmp/utf-perf-20261123/software-cast-final.log` with their commands in `reproduce-software-casts.sh` in that directory. After the binary16 optimization, `cast-perf/oracle-final.log` recorded 1,182,900 matching LLVM APFloat conversions in each of the default and `-U__SIZEOF_INT128__` builds. The source is `llvm-software-casts.cc` beside the original log. It covers every OFP8, binary16 and bfloat16 encoding plus seeded binary32, binary64 and binary128 inputs across distinct software destinations. The original log also records 9,600 GCC native decimal/binary128 comparisons and 100 long decimal input comparisons with libquadmath per build.

## POWER decimal hardware

On GCC POWER targets with native DPD and hardware decimal floating point, build with `-mhard-dfp -DFAST_IO_ENABLE_POWER_DFP` to use DFP in text I/O. The generic implementation supports constant evaluation. GCC 15.2 reports identical predefined macros with `-mhard-dfp` and `-mno-hard-dfp`, and reports the built-ins present under both flags. Make the feature selection consistently across translation units. [GCC POWER DFP built-ins](https://gcc.gnu.org/onlinedocs/gcc-14.3.0/gcc/Basic-PowerPC-Built-in-Functions-Available-on-ISA-2_002e05.html)

The decimal64 formatter decodes packed digits with `ddedpd` and extracts the quantum with `dxex`. The scanner encodes digits with `denbcd` and inserts the exponent with `diex`. Decimal32 widens exactly through decimal64 for this operation. Decimal128 uses the quadword forms. Its coefficient can contain 34 digits and the instruction supplies 32, so the formatter recovers the leading two from the combination field and first declet. Signed zero and the quantum remain observable in the text. The POWER9 QEMU comparison exercises generated machine code and output correctness. Native POWER cycle data is still outstanding.
