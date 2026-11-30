#!/usr/bin/env bash
# Collect ITT-gated Linux profiles for memory, buffered input, nested conversion and parallel file transfer.
set -euo pipefail
results=${1:?private result directory required}
scratch=${2:?existing scratch directory on ext4 required}
vtune=${VTUNE_HOME:-/opt/intel/oneapi/vtune/latest}
compiler=${CXX:-clang++}
repo=$(git rev-parse --show-toplevel)
bench="$repo/benchmark/0029.async/comparison"
mkdir -p "$results"
files=$(mktemp -d "$scratch/scenarios.XXXXXXXX")
trap 'rm -rf -- "$files"' EXIT
flags=(-std=c++20 -O3 -g -march=native -fno-omit-frame-pointer -pthread -DFAST_IO_BENCH_VTUNE
       "-I$repo/include" "-I$vtune/include")
"$compiler" "${flags[@]}" "$bench/issuer.cc" "$vtune/lib64/libittnotify.a" -ldl -o "$results/issuer"
"$compiler" "${flags[@]}" "$bench/languages/copy.cc" "$vtune/lib64/libittnotify.a" -ldl -o "$results/copy"
for n in {0..7}; do
    dd if=/dev/urandom of="$files/in-$n" bs=1M count=8 status=none
    touch "$files/out-$n"
done
export DEBUGINFOD_URLS=
for scenario in print-view print-stack scan-file transmit-eight; do
    cpu=${CPU:-4}
    if [[ $scenario == transmit-eight ]]; then
        cpu=${CPUS:-0,2,4,6,8,10,12,14}
        command=("$results/copy" "$files" 8 "${COPY_BATCHES:-2048}")
    else
        command=(env FAST_IO_BENCH_PROFILE_PASSES="${PROFILE_PASSES:-32}" "$results/issuer" "${scenario%-*}" "${scenario#*-}" await work "${RECORDS:-16000000}" "$files/record")
    fi
    for kind in hotspots microarch kernel; do
        case "$kind" in
            hotspots) opts=(-collect hotspots -knob sampling-mode=hw -knob enable-stack-collection=false);;
            microarch) opts=(-collect uarch-exploration -knob collect-memory-bandwidth=false);;
            kernel) opts=(-collect-with runsa -knob event-mode=os -knob enable-driverless-collection=true
                          -knob event-config=CPU_CLK_UNHALTED.THREAD:sa=80003,INST_RETIRED.ANY:sa=80003);;
        esac
        path="$results/$scenario-$kind"
        "$vtune/bin64/vtune" "${opts[@]}" -start-paused -r "$path" -source-search-dir "$repo" -- \
            taskset -c "$cpu" "${command[@]}" >"$path.log" 2>&1
        "$vtune/bin64/vtune" -report hw-events -group-by address -r "$path" -format csv -csv-delimiter comma \
            -report-output "$path.address.csv" >>"$path.log" 2>&1
        report=summary
        if [[ $kind == kernel ]]; then report=hw-events; fi
        "$vtune/bin64/vtune" -report "$report" -r "$path" -format csv -csv-delimiter comma \
            -report-output "$path.$report.csv" >>"$path.log" 2>&1
        test -s "$path.$report.csv"
        if [[ $kind == hotspots ]]; then
            "$vtune/bin64/vtune" -report hotspots -r "$path" -format csv -csv-delimiter comma \
                -report-output "$path.hotspots.csv" >>"$path.log" 2>&1
        fi
        if [[ $scenario == transmit-eight ]]; then
            for n in {0..7}; do cmp "$files/in-$n" "$files/out-$n"; done
        fi
        echo "$scenario $kind complete"
    done
done
