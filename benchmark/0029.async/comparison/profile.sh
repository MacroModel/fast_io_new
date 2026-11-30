#!/usr/bin/env bash
# Collect hardware events on the issuer's P-core and export process-filtered tables.
set -eu
if (( $# < 5 )); then
    echo "Usage: profile.sh {hotspots|uarch-exploration} executable result-dir cpu arguments..." >&2
    exit 2
fi
analysis=$1
binary=$(realpath "$2")
result=$(realpath -m "$3")
cpu=$4
shift 4
vtune=${VTUNE:-/opt/intel/oneapi/vtune/latest/bin64/vtune}
repo=$(cd "$(dirname "$0")/../../.." && pwd)
options=()
if [[ $analysis == hotspots ]]; then
    options=(-knob sampling-mode=hw -knob enable-stack-collection=false)
elif [[ $analysis != uarch-exploration ]]; then
    echo "Unknown VTune analysis $analysis" >&2
    exit 2
fi
# System-wide collection also works when this kernel filters task-attached PMU events.
# Distinct short executable names identify the measured issuer in the exported records.
UV_THREADPOOL_SIZE=8 "$vtune" -collect "$analysis" -analyze-system -cpu-mask "$cpu" "${options[@]}" \
    -result-dir "$result" -source-search-dir "$repo" -source-search-dir "$repo/include" \
    -- taskset -c "$cpu" "$binary" "$@"
filter="process=$(basename "$binary")"
"$vtune" -report hotspots -r "$result" -filter "$filter" -format csv -csv-delimiter comma \
    -limit 100 -report-output "$result.functions.csv"
"$vtune" -report summary -r "$result" -filter "$filter" -format csv -csv-delimiter comma \
    -report-output "$result.summary.csv"
