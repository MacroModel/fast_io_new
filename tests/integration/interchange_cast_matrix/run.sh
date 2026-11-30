#!/usr/bin/env bash
set -euo pipefail

# Run from the repository root. Relative paths stay explicit in build logs.
variant=${1:?Pass a target and compiler variant}
src=tests/integration/interchange_cast_matrix
scratch=.tmp/utf-perf-20261123
out=${FAST_IO_CAST_MATRIX_DIR:-.tmp/fp8-followup/cast-matrix}
mkdir -p "$out"
compiler=g++-15
runner=()
flags=(-std=c++23 -O2 -Wall -Wextra -Werror -Wpedantic -Wconversion -Wshadow
       -Wno-psabi -D_FILE_OFFSET_BITS=64 -Iinclude)
case "$variant" in
    gcc|gcc-portable|gcc-software-bfloat16)
        if [[ $variant == gcc-portable ]]; then
            flags+=(-U__SIZEOF_INT128__)
        elif [[ $variant == gcc-software-bfloat16 ]]; then
            flags+=(-DFAST_IO_FORCE_SOFTWARE_BFLOAT16)
        fi
        ;;
    gcc11|gcc12)
        compiler=g++-${variant#gcc}
        flags+=(-DFAST_IO_CAST_MATRIX_LIBRARY_ONLY)
        ;;
    clang|clang-portable|clang-asan)
        compiler=clang++-21
        if [[ $variant == clang-portable ]]; then
            flags+=(-U__SIZEOF_INT128__)
        elif [[ $variant == clang-asan ]]; then
            flags+=(-fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer)
        fi
        ;;
    hc-off|hc-cxx|hc-herb|hc-dual)
        compiler=${FAST_IO_HC_CXX:?Set FAST_IO_HC_CXX to the Herbceptions clang++ executable}
        flags+=(-g1 -pthread -resource-dir .tmp/async/build/herb-clang/lib/clang/24
                 -I.tmp/async/third_party/llvm_herbceptions/libherbceptions/include)
        if [[ $variant == hc-cxx || $variant == hc-dual ]]; then flags+=(-fexceptions); else flags+=(-fno-exceptions); fi
        if [[ $variant == hc-herb || $variant == hc-dual ]]; then
            flags+=(-fherbceptions -Wno-c++26-extensions)
        fi
        ;;
    power9-ibm|power9-ieee|power9-ibm-dfp|power9-ieee-dfp|power9-ieee-soft-dfp)
        source .tmp/fp8-followup/power-env
        export LD_LIBRARY_PATH="$power_stage/usr/lib/x86_64-linux-gnu"
        compiler=$power_compiler
        runner=(qemu-ppc64le -cpu power9)
        power_abi=${variant#power9-}
        power_abi=${power_abi%%-*}
        flags+=(-static -mcpu=power9 "-mabi=${power_abi}longdouble")
        if [[ $variant == *-soft-dfp ]]; then
            flags+=(-mno-hard-dfp)
        elif [[ $variant == *-dfp ]]; then
            flags+=(-mhard-dfp -DFAST_IO_ENABLE_POWER_DFP)
        fi
        ;;
    s390x|s390x-soft-dfp|i686-sse2|i686-x87)
        if [[ $variant == s390x* ]]; then
            arch=s390x
            tuple=s390x-linux-gnu
        else
            arch=i386
            tuple=i686-linux-gnu
        fi
        stage=$scratch/cast-cross/toolchain/$arch
        export PATH="$stage/usr/bin:$PATH"
        export LD_LIBRARY_PATH="$stage/usr/lib/x86_64-linux-gnu"
        compiler=$stage/usr/bin/$tuple-g++-15
        runner=("qemu-$arch")
        flags+=(-static)
        if [[ $variant == i686-sse2 ]]; then flags+=(-msse2 -mfpmath=sse); fi
        if [[ $variant == *-soft-dfp ]]; then flags+=(-mno-hard-dfp); fi
        ;;
    *)
        printf 'Unknown variant %s\n' "$variant" >&2
        exit 2
esac

"$compiler" "${flags[@]}" -dM -E -x c++ /dev/null >"$out/$variant.macros"
link_flags=()
if [[ $variant == hc-herb || $variant == hc-dual ]]; then
    link_flags+=(.tmp/async/build/herb-runtime/libherbceptions.a)
    rg -q '^#define __HERBCEPTIONS__ ' "$out/$variant.macros"
fi
if [[ $variant == hc-cxx || $variant == hc-dual ]]; then
    rg -q '^#define __EXCEPTIONS ' "$out/$variant.macros"
fi
if [[ $variant == hc-off || $variant == hc-herb ]]; then
    if rg -q '^#define __EXCEPTIONS ' "$out/$variant.macros"; then exit 1; fi
fi
if [[ $variant == hc-off || $variant == hc-cxx ]]; then
    if rg -q '^#define __HERBCEPTIONS__ ' "$out/$variant.macros"; then exit 1; fi
fi

if rg -q '^#define __BFLT16_MANT_DIG__ ' "$out/$variant.macros" &&
   rg -q '^#define __DEC32_MANT_DIG__ ' "$out/$variant.macros" &&
   ! rg -q '^#define (FAST_IO_FORCE_SOFTWARE_BFLOAT16|FAST_IO_CAST_MATRIX_LIBRARY_ONLY) ' "$out/$variant.macros"; then
    mask=0
    for pair in 0 1 2 3 4 5; do
        probe="$out/$variant-bfloat-decimal-$pair"
        if "$compiler" "${flags[@]}" "-DFAST_IO_CAST_MATRIX_PROBE_PAIR=$pair" \
            "$src/native_bfloat_decimal_probe.cc" "${link_flags[@]}" -o "$probe" >"$probe.log" 2>&1; then
            mask=$((mask | (1 << pair)))
        fi
    done
    flags+=("-DFAST_IO_CAST_MATRIX_NATIVE_BFLOAT_DECIMAL_MASK=$mask")
fi

{
    "$compiler" --version
    printf '%q ' "$compiler" "${flags[@]}" "$src/driver.cc" "${link_flags[@]}" -o "$out/$variant"
    printf '\n'
    "$compiler" "${flags[@]}" "$src/driver.cc" "${link_flags[@]}" -o "$out/$variant"
} >"$out/$variant.log" 2>&1

python3 "$src/oracle.py" --profile "${2:-boundary}" "$out/$variant-${2:-boundary}" -- "${runner[@]}" "$out/$variant" \
    | tee "$out/$variant-${2:-boundary}.log"
