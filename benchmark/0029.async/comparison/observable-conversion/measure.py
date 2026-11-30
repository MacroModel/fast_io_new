"""Measure checked conversion binaries in interleaved order using a single physical core."""
import argparse
import csv
import os
from pathlib import Path
import random
import subprocess
import tempfile


def checksum(count):
    """Compute the numeric result independently of the programs under test."""
    seed, total = 31337, 0
    for _ in range(count):
        seed = (1664525 * seed + 1013904223) & 0xffffffff
        suffix = seed % 10000
        scale = 10 if suffix < 10 else 100 if suffix < 100 else 1000 if suffix < 1000 else 10000
        total += (1 + (seed >> 16) % 9) * scale + suffix
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cpu", required=True, type=int)
    parser.add_argument("--count", type=int, default=2500000)
    parser.add_argument("--rounds", type=int, default=11)
    parser.add_argument("--case", action="append", nargs=3, required=True, metavar=("NAME", "BINARY", "MODE"))
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--events", default="cpu_core/cycles/,cpu_core/instructions/")
    args = parser.parse_args()
    if args.count <= 0 or args.rounds <= 0:
        parser.error("count and rounds must be positive")
    expected = checksum(args.count)
    environment = dict(os.environ, LC_ALL="C")
    with tempfile.TemporaryDirectory() as temporary, args.output.open("w", newline="") as out:
        events_file = Path(temporary) / "events"
        writer = csv.writer(out)
        writer.writerow(["round", "engine", "mode", "records", "checksum", "ns_per_op", "cycles_per_op", "instructions_per_op"])
        for trial in range(args.rounds):
            cases = list(args.case)
            random.Random(88793 + trial).shuffle(cases)
            for name, executable, mode in cases:
                command = ["taskset", "-c", str(args.cpu), "perf", "stat", "-x", ";", "-e", args.events,
                           "-o", str(events_file), "--", str(Path(executable).resolve()), mode, str(args.count)]
                run = subprocess.run(command, check=True, env=environment, capture_output=True, text=True)
                count, actual, ns = map(int, run.stdout.strip().split(","))
                if (count, actual) != (args.count, expected):
                    raise ValueError((name, mode, count, actual, expected))
                rows = [line.split(";") for line in events_file.read_text().splitlines() if ";" in line]
                if len(rows) != 2 or any(float(row[4]) < 98 for row in rows):
                    raise ValueError(("missing or multiplexed counter", rows))
                cycles, instructions = (int(row[0]) for row in rows)
                writer.writerow([trial, name, mode, count, actual, ns/count, cycles/count, instructions/count])
            out.flush()


if __name__ == "__main__":
    main()
