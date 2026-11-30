"""Measure verified ordered print pairs and device transfers on a pinned CPU with alternating binary order."""
import argparse
import csv
import itertools
from pathlib import Path
import subprocess


def sample(cpu, path, args):
    """Return one row per independently verified case. Any failed process invalidates the run."""
    command = ["taskset", "-c", str(cpu), str(path), *map(str, args)]
    text = subprocess.check_output(command, text=True)
    return csv.reader(text.splitlines())


def main():
    p = argparse.ArgumentParser(__doc__)
    p.add_argument("kind", choices=["print", "transmit", "memory", "scan", "scan-pairs"])
    p.add_argument("directory", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("engines", nargs="+", help="label=/path/to/executable")
    p.add_argument("--rounds", type=int, default=9)
    p.add_argument("--cpu", type=int, default=14)
    p.add_argument("--count", type=int, default=20000, help="Records per print or scan row")
    p.add_argument("--bytes", type=int, default=131073, help="Physical input size for the device Cartesian product")
    args = p.parse_args()
    engines = [x.split("=", 1) for x in args.engines]
    if args.kind == "print":
        cols = "left right output tier mark records physical_bytes seconds"
        cases = [(-1, device, tier, mark, args.count, 123, args.directory)
                 for device, tier, mark in itertools.product(("view", "buffer"), range(3), range(2))]
    elif args.kind == "scan-pairs":
        cols = "left right input mark records physical_bytes seconds"
        cases = [(-1, device, mark, args.count, args.directory) for device, mark in
                 itertools.product(("view", "padded", "refill", "buffer"), range(2))]
    elif args.kind == "scan":
        cols = "operation device mark records bytes seconds records_per_second MiB_per_second"
        cases = [("scan", d, m, args.directory, args.count) for d, m in
                 itertools.product(("view", "buffer", "stack"), ("sync", "async"))]
    else:
        cols = "input output mark physical_input logical_elements physical_output repetitions seconds"
        if args.kind == "transmit":
            devices = ("view", "buffer", "raw", "stack")
            cases = [(a, b, mark, args.bytes, 4, args.directory)
                     for a, b, mark in itertools.product(devices, devices, range(4))]
        else:
            cases = [("view", "view", mark, n, max(64, 64 * 1048576 // max(n, 1024)), args.directory)
                     for n, mark in itertools.product((8, 128, 4096, 131071, 131072, 131073, 1048576, 8388608), range(5))]
    with args.output.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["round", "engine", *cols.split()])
        for r in range(args.rounds):
            for idx, case in enumerate(cases):
                offset = (r + idx) % len(engines)
                for label, path in engines[offset:] + engines[:offset]:
                    for row in sample(args.cpu, path, case):
                        w.writerow([r + 1, label, *row])
                f.flush()


if __name__ == "__main__":
    main()
