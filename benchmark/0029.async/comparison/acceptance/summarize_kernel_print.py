"""Reduce matched print windows and three VTune analyses without publishing runtime addresses."""
import argparse
import collections
import csv
import json
import math
import re
import statistics
from pathlib import Path


def read(path, delimiter=","):
    with path.open(newline="") as stream:
        return list(csv.DictReader(stream, delimiter=delimiter))


def microarchitecture(path):
    """Keep the complete VTune metric tree up to the local collection metadata."""
    metrics = []
    for row in read(path):
        if row["Hierarchy Level"] == "0" and row["Metric Name"] == "Collection and Platform Info":
            break
        if None in row:
            raise ValueError(f"malformed VTune metric in {path.name}")
        metrics.append(row)
    if not any(row["Metric Name"] == "Retiring" for row in metrics):
        raise ValueError(f"missing top-down metrics in {path.name}")
    return metrics


def quartiles(numbers):
    if not numbers:
        raise ValueError("empty measurement")
    if len(numbers) == 1:
        return [numbers[0]] * 3
    return [round(x, 6) for x in statistics.quantiles(numbers, n=4, method="inclusive")]


def paired_change(changes):
    """Invert the two-sided sign test for a distribution-free interval on a paired median."""
    changes = sorted(changes)
    count = len(changes)
    k = 0
    tail = 0
    while k < count // 2 and (tail + math.comb(count, k)) * 40 <= 2 ** count:
        tail += math.comb(count, k)
        k += 1
    if not k:
        return {"median_percent": statistics.median(changes)}
    return {"median_percent": round(statistics.median(changes), 4),
            "interval_percent": [round(changes[k-1], 4), round(changes[-k], 4)],
            "minimum_coverage": 1 - 2 * tail / 2 ** count}


def timing(pairs, rounds):
    work = collections.defaultdict(dict)
    for row in read(pairs / "work.csv"):
        key = (row["device"], row["mode"])
        sample = (row["tree"], int(row["round"]))
        per = int(row["records"])
        if sample in work[key] or per <= 0 or int(row["issuer_cycles"]) <= 0:
            raise ValueError((key, sample))
        work[key][sample] = {name: int(row[name]) / per for name in
                             ("wall_ns", "issuer_ns", "process_ns", "issuer_cycles")}
        work[key][sample].update(records_s=per * 1e9 / int(row["wall_ns"]),
                                 voluntary_switches=int(row["voluntary_switches"]),
                                 final_flush_ns=int(row["final_flush_ns"]))
    result = []
    if len(work) != 6:
        raise ValueError("expected two devices and three consumption modes")
    for (device, mode), observations in sorted(work.items()):
        if set(observations) != {(t, i) for t in ("old", "new") for i in range(1, rounds+1)}:
            raise ValueError((device, mode, "incomplete pairs"))
        item = dict(device=device, mode=mode, pairs=rounds)
        for tree in ("old", "new"):
            subset = [observations[tree, i] for i in range(1, rounds+1)]
            item[tree] = {name: quartiles([s[name] for s in subset]) for name in subset[0]}
        item["paired_wall_change"] = paired_change([
            100 * (observations["new", i]["wall_ns"] / observations["old", i]["wall_ns"] - 1)
            for i in range(1, rounds+1)])
        result.append(item)
    latency = collections.defaultdict(list)
    for row in read(pairs / "latency.csv"):
        latency[tuple(row[k] for k in ("device", "mode", "tree", "state", "interval"))].append(row)
    return result, [dict(zip(("device", "mode", "tree", "state", "interval"), key),
                         windows=len(rows), samples=sum(int(r["samples"]) for r in rows),
                         **{m: quartiles([int(r[m]) for r in rows]) for m in ("p50_ns","p95_ns","p99_ns")})
                    for key, rows in sorted(latency.items())]


def kernel_summary(path):
    symbols = collections.defaultdict(lambda: [0, 0])
    totals = [0, 0]
    for row in read(path, "\t"):
        for i, metric in enumerate(("cycles", "instructions")):
            symbols[row["function"]][i] += int(row[metric])
            totals[i] += int(row[metric])
    if min(totals) <= 0:
        raise ValueError(f"unresolved kernel samples in {path.name}")
    return {"resolved_cycles": totals[0], "resolved_instructions": totals[1],
            "top_functions": [{"function": name, "cycles": v[0], "instructions": v[1]}
                              for name, v in sorted(symbols.items(), key=lambda pair: -pair[1][0])[:12]]}


def profiles(folder, symbols):
    result = []
    for device in ("file", "raw"):
        for tree in ("old", "new"):
            tag = tree + "-" + device
            sample = read(folder / (tag + "-hotspots.hotspots.csv"))
            hottest = [dict(function=row["Function"], source=row["Source File"],
                            seconds=float(row["CPU Time"])) for row in sample[:8]]
            mca = (folder / (tag + ".mca.txt")).read_text()
            rthroughput = float(re.search(r"Block RThroughput:\s*([\d.]+)", mca)[1])
            result.append(dict(tree=tree, device=device, hotspots=hottest,
                               microarchitecture=microarchitecture(folder / (tag + "-microarch.summary.csv")),
                               kernel=kernel_summary(symbols / (tag + "-kernel.resolved.tsv")),
                               model_cycles_per_block=rthroughput))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("pairs", "profiles", "symbols", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--rounds", type=int, default=31)
    args = parser.parse_args()
    work, latency = timing(args.pairs, args.rounds)
    report = dict(baseline="d1a14db25a41fb9600eddc2b7e963adb5de37dd4", record_bytes=15,
                  quartiles="p25, median, p75; inclusive interpolation across windows",
                  work=work, latency=latency, profiles=profiles(args.profiles, args.symbols))
    args.output.write_text(json.dumps(report, indent=1) + "\n")


if __name__ == "__main__":
    main()
