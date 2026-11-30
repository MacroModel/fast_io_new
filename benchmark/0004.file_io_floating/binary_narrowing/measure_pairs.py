"""Measure ordered floating conversions with gated user-mode hardware counters."""

import argparse
import csv
import fcntl
import importlib.util
from pathlib import Path
import random
import statistics
import subprocess
import tempfile


SOFTWARE = (
    "e4m3fn", "e5m2", "binary16", "bfloat16", "binary32", "binary64", "binary128",
    "decimal32_bid", "decimal32_dpd", "decimal64_bid", "decimal64_dpd",
    "decimal128_bid", "decimal128_dpd",
)


def inventories(binary, extended):
    if not extended:
        return [(a, b, a, b, "library") for a in SOFTWARE for b in SOFTWARE]
    listing = subprocess.check_output([binary, "inventory"], text=True)
    types = {}
    pairs = []
    for line in listing.splitlines():
        if line.startswith("T "):
            _, index, _, _, _, software, name = line.split(" ", 6)
            types[index] = (name, int(software))
        elif line.startswith("C "):
            _, source, target, _, linked = line.split()
            if int(linked):
                a, library_source = types[source]
                b, library_target = types[target]
                scope = "library" if library_source or library_target else "compiler"
                pairs.append((a, b, source, target, scope))
    return pairs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cpu", type=int, default=6)
    parser.add_argument("--native", action="store_true",
                        help="use the full linked inventory reported by native_pairs")
    args = parser.parse_args()
    binary = args.binary.resolve()
    spec = importlib.util.spec_from_file_location(
        "pmu", Path(__file__).resolve().parents[1] / "ofp8_comparison/measure.py"
    )
    pmu = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pmu)
    pairs = inventories(binary, args.native)
    rng = random.Random(2017)
    rows = {}
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as scratch, (args.out / "pair-rounds.csv").open("w", newline="") as raw:
        writer = csv.writer(raw)
        writer.writerow(["source", "destination", "scope", "round", "values", "ns", "cycles",
                         "instructions", "checksum", "sibling_busy_percent"])
        for trial in range(1, 4):
            rng.shuffle(pairs)
            for a, b, source_id, target_id, scope in pairs:
                with pmu.LOCK.open("a") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    sample = pmu.measure(binary, target_id, "cast", source_id, 256, args.cpu,
                                         Path(scratch) / "events")
                writer.writerow([a, b, scope, trial, *sample])
                rows.setdefault((a, b), []).append(sample)
            raw.flush()
            print(f"Finished round {trial} of 3 ({len(pairs)} ordered pairs)", flush=True)

    with (args.out / "pair-summary.csv").open("w", newline="") as result:
        writer = csv.writer(result)
        writer.writerow(["source", "destination", "scope", "median_cycles_per_value",
                         "median_instructions_per_value"])
        for a, b, _, _, scope in sorted(pairs):
            trials = rows[a, b]
            if len({v[4] for v in trials}) != 1:
                raise ValueError(f"Checksum changed between rounds for {a} -> {b}")
            costs = [statistics.median(v[i] / v[0] for v in trials) for i in (2, 3)]
            writer.writerow([a, b, scope, *(f"{cost:.3f}" for cost in costs)])


if __name__ == "__main__":
    main()
