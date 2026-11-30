#!/usr/bin/env bash
# Build a matched old/new Linux print fixture and retain three native VTune analyses for each endpoint.
set -euo pipefail
repo=$(git rev-parse --show-toplevel)
baseline=${1:?frozen include directory}
results=${2:?private result directory}
fixture=${3:?fresh directory on the measured filesystem}
cpu=${4:-8}
vtune=${VTUNE_HOME:-/opt/intel/oneapi/vtune/latest}
compiler=${CXX:-clang++}
mkdir -p "$results" "$fixture"
work=$(mktemp -d "$fixture/print.XXXXXXXX")
trap 'rm -f "$work/output"; rmdir "$work"' EXIT
export DEBUGINFOD_URLS=
for tree in old new; do
    inc="$repo/include"
    flag=-DFAST_IO_BENCH_KERNEL_PRINT
    if [[ $tree == old ]]; then inc=$baseline; flag=-DFAST_IO_BENCH_SINGLE_STAGE; fi
    for variant in wall pmu; do
        opts=()
        if [[ $variant == pmu ]]; then
            opts=(-DFAST_IO_BENCH_VTUNE "-I$vtune/include" "$vtune/lib64/libittnotify.a" -ldl)
        fi
        "$compiler" -std=c++20 -O3 -g -march=native -fno-omit-frame-pointer -pthread "$flag" -I"$inc" \
            "$repo/benchmark/0029.async/comparison/issuer.cc" "${opts[@]}" -o "$results/$tree-$variant"
    done
done
if [[ ${BUILD_ONLY:-0} == 1 ]]; then exit 0; fi
for device in raw file; do
    # A continuously running issuer provides enough samples even when the put area absorbs most records.
    count=${BUFFER_RECORDS:-16000000}
    passes=${BUFFER_PASSES:-32}
    if [[ $device == raw ]]; then count=${RAW_RECORDS:-2000000}; passes=${RAW_PASSES:-4}; fi
    for tree in old new; do
        for kind in hotspots microarch kernel; do
            path="$results/$tree-$device-$kind"
            case "$kind" in
                hotspots) opts=(-collect hotspots -knob sampling-mode=hw -knob enable-stack-collection=false) ;;
                microarch) opts=(-collect uarch-exploration -knob collect-memory-bandwidth=false) ;;
                kernel) opts=(-collect-with runsa -knob event-mode=os -knob enable-driverless-collection=true
                              -knob event-config=CPU_CLK_UNHALTED.THREAD:sa=80003,INST_RETIRED.ANY:sa=80003) ;;
            esac
            "$vtune/bin64/vtune" "${opts[@]}" -start-paused -result-dir "$path" -source-search-dir "$repo" -- \
                env FAST_IO_BENCH_PROFILE_PASSES="$passes" taskset -c "$cpu" "$results/$tree-pmu" print "$device" await work "$count" "$work/output" >"$path.log" 2>&1
            # A custom OS-event analysis has no summary view. Its hardware-event tables carry the counts.
            reports=(hotspots summary)
            if [[ $kind == kernel ]]; then reports=(hotspots); fi
            for report in "${reports[@]}"; do
                "$vtune/bin64/vtune" -report "$report" -r "$path" -format csv -csv-delimiter comma \
                    -report-output "$path.$report.csv" >>"$path.log" 2>&1
                test -s "$path.$report.csv"
            done
            "$vtune/bin64/vtune" -report hw-events -group-by address -r "$path" -format csv -csv-delimiter comma \
                -report-output "$path.address.csv" >>"$path.log" 2>&1
            if [[ $kind == kernel ]]; then
                "$vtune/bin64/vtune" -report hw-events -group-by process -r "$path" -format csv -csv-delimiter comma \
                    -report-output "$path.process.csv" >>"$path.log" 2>&1
                # Validate actual kernel instruction bins on the measured Linux x86-64 host.
                python3 - "$path.address.csv" <<'PY'
import csv
import sys

with open(sys.argv[1], newline="") as stream:
    rows = (row for row in csv.DictReader(stream) if row["Code Location"].startswith("0x")
            and int(row["Code Location"], 16) >= 1 << 63)
    cycles = instructions = 0
    for row in rows:
        cycles += int(row["Hardware Event Count:CPU_CLK_UNHALTED.THREAD"])
        instructions += int(row["Hardware Event Count:INST_RETIRED.ANY"])
    if min(cycles, instructions) <= 0:
        sys.exit("Missing kernel cycle or retired-instruction samples")
PY
            else
                "$vtune/bin64/vtune" -report summary -r "$path" -format text -report-output "$path.summary.txt" >>"$path.log" 2>&1
            fi
            echo "$tree $device $kind complete"
        done
    done
done
