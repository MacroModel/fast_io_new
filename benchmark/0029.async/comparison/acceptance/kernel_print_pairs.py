"""Pair the frozen single-stage and kernel-only print binaries on the same Linux CPU and ext4 mount."""
import argparse
import csv
import itertools
import random
import subprocess
import tempfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old", type=Path)
    parser.add_argument("new", type=Path)
    parser.add_argument("filesystem", type=Path)
    parser.add_argument("results", type=Path)
    parser.add_argument("--rounds", type=int, default=31)
    parser.add_argument("--raw-records", type=int, default=1048576)
    parser.add_argument("--buffered-records", type=int, default=4194304)
    parser.add_argument("--cpu", default="8")
    args = parser.parse_args()
    if min(args.rounds, args.raw_records, args.buffered_records) < 1:
        parser.error("sample sizes must be positive")
    args.results.mkdir(parents=True, exist_ok=True)
    order = random.Random(724061)
    keys = ["round", "tree", "device", "mode"]
    with tempfile.TemporaryDirectory(dir=args.filesystem) as scratch, (
        args.results / "work.csv"
    ).open("x", newline="") as work, (args.results / "latency.csv").open("x", newline="") as latency:
        work_rows, latency_rows = csv.writer(work), csv.writer(latency)
        work_rows.writerow(keys + ["records", "wall_ns", "issuer_ns", "process_ns", "issuer_cycles",
                                   "final_flush_ns", "voluntary_switches", "involuntary_switches"])
        latency_rows.writerow(keys + ["state", "interval", "samples", "p50_ns", "p95_ns", "p99_ns"])
        for round_id in range(args.rounds):
            cells = list(itertools.product(("raw", "file"), ("sync", "get", "await"), ("work", "latency")))
            order.shuffle(cells)
            for index, (device, mode, phase) in enumerate(cells):
                count = args.raw_records if device == "raw" else args.buffered_records
                # Each cell is paired before moving to another device or consumption mode.
                trees = [("old", args.old), ("new", args.new)]
                if (round_id + index) % 2:
                    trees.reverse()
                for tree, binary in trees:
                    output = subprocess.check_output(
                        ["taskset", "-c", args.cpu, binary.resolve(), "print", device, mode, phase,
                         str(count), str(Path(scratch) / "output")], text=True, timeout=180)
                    rows = list(csv.reader(output.splitlines()))
                    if not rows or any(r[0] != phase for r in rows):
                        raise ValueError((tree, device, mode, phase, output))
                    for row in rows:
                        if phase == "work":
                            if len(rows) != 1 or int(row[1]) != count or int(row[5]) <= 0:
                                raise ValueError(("invalid measured count", row))
                            work_rows.writerow([round_id + 1, tree, device, mode, *row[1:]])
                        else:
                            latency_rows.writerow([round_id + 1, tree, device, mode, *row[1:]])
            work.flush()
            latency.flush()
            print(f"completed pair round {round_id + 1}", flush=True)


if __name__ == "__main__":
    main()
