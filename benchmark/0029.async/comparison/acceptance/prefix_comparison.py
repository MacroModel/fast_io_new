"""Measure equivalent ordered writes with a separate validating reader and Linux hardware counters."""

import argparse
import csv
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile


def measure(args, writer, capacity, counters):
    """Reject unscheduled PMU counters and failed byte checks before accepting a run."""
    command = [
        sys.executable, str(Path(__file__).with_name("prefix_pipe.py")),
        "--reader", str(args.reader.resolve()), "--records", str(args.records),
        "--cpu", str(args.cpu), "--reader-cpu", str(args.reader_cpu), "--capacity", str(capacity),
        "--", "perf", "stat", "--no-big-num", "-x,", "-e", ",".join(args.events),
        "-o", str(counters), "--", str(writer),
    ]
    for _ in range(12):
        result = subprocess.run(command, check=True, text=True, capture_output=True,
                                env={**os.environ, "LC_ALL": "C"}, timeout=120)
        values = [int(value) for value in result.stdout.split()]
        if (len(values) != 5 or values[0] != args.records or min(values[1:]) <= 0
                or values[4] != (args.records + 63) // 64):
            raise ValueError(f"Invalid writer result from {writer}: {values}")
        counts = {}
        with counters.open() as stream:
            for row in csv.reader(stream):
                if len(row) < 5 or row[2] not in args.events or not row[0].isdigit():
                    continue
                if float(row[4]) >= 99 and int(row[0]) > 0:
                    counts[row[2]] = int(row[0])
        if len(counts) == 2:
            return [*values, *(counts[event] for event in args.events)]
    raise RuntimeError(f"PMU could not schedule {args.events} for {writer}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reader", required=True, type=Path)
    parser.add_argument("--writer", required=True, action="append", metavar="NAME=EXECUTABLE")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--records", type=int, default=75000)
    parser.add_argument("--rounds", type=int, default=9)
    parser.add_argument("--cpu", type=int, default=2)
    parser.add_argument("--reader-cpu", type=int, default=0)
    parser.add_argument("--events", nargs=2, metavar=("CYCLES", "INSTRUCTIONS"),
                        default=["cpu_core/cycles/", "cpu_core/instructions/"])
    args = parser.parse_args()
    if min(args.records, args.rounds) < 1 or args.cpu == args.reader_cpu:
        parser.error("choose positive counts and distinct writer and reader CPUs")
    writers = {}
    for spec in args.writer:
        name, separator, path = spec.partition("=")
        if not separator or not name or not path or name in writers:
            parser.error(f"invalid or duplicate writer: {spec}")
        writers[name] = Path(path).resolve(strict=True)
    with tempfile.TemporaryDirectory() as tmp, args.output.open("x", newline="") as stream:
        output = csv.writer(stream)
        output.writerow(["round", "impl", "pipe_bytes", "records", "wall_ns", "issuer_cpu_ns",
                         "issue_sum_ns", "issue_samples", "cpu_cycles", "instructions"])
        for index in range(args.rounds):
            jobs = [(name, capacity) for name in writers for capacity in (4096, 65536)]
            random.Random(9905 + index).shuffle(jobs)
            for name, capacity in jobs:
                values = measure(args, writers[name], capacity, Path(tmp) / "counters")
                output.writerow([index + 1, name, capacity, *values])
                stream.flush()


if __name__ == "__main__":
    main()
