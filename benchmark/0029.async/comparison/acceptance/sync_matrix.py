#!/usr/bin/env python3
"""Run interleaved, byte-verified copies through each ordered file pair."""

import argparse
import csv
from pathlib import Path
import random
import subprocess


def providers_spec(value):
    """Parse a provider label and resolve its executable path."""
    label, separator, path = value.partition("=")
    if not separator or not label or not path:
        raise argparse.ArgumentTypeError("expected NAME=EXECUTABLE")
    return label, Path(path).resolve()


def main():
    """Randomize provider order independently for each fixture and round."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path)
    parser.add_argument("table", type=Path)
    parser.add_argument("providers", nargs="+", type=providers_spec)
    parser.add_argument("--rounds", type=int, default=11)
    parser.add_argument("--pairs", type=int, default=9)
    parser.add_argument("--element-only", action="append", default=[], metavar="NAME",
                        help="provider exposes the public element transfer only (repeatable)")
    args = parser.parse_args()
    names = [label for label, _ in args.providers]
    if len(set(names)) != len(names) or set(args.element_only).difference(names):
        parser.error("use unique provider names and name an existing provider in --element-only")
    byte_providers = [p for p in args.providers if p[0] not in args.element_only]
    args.scratch.mkdir(parents=True, exist_ok=True)
    generator = random.Random(279698603)
    fixtures = [(pair, count, mode)
                for pair in range(args.pairs)
                for count in (31, 4097, 1 << 20, 8 << 20)
                for mode in (0, 8)]
    with args.table.open("w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(("round", "provider", "input", "output", "source_bytes", "mode",
                         "cases", "copied_bytes", "window_ns", "total_seconds"))
        for round_index in range(args.rounds):
            generator.shuffle(fixtures)
            for pair, count, mode in fixtures:
                available = byte_providers if mode == 8 else args.providers
                providers = generator.sample(available, k=len(available))
                minimum = 24 if count < 8192 else 3
                for label, executable in providers:
                    command = [str(part) for part in (executable, args.scratch, pair, count, 0, minimum, mode)]
                    row = next(csv.reader([subprocess.check_output(command, text=True, timeout=30).strip()]))
                    if (len(row) != 8 or int(row[2]) != count or int(row[3]) != mode
                            or int(row[4]) != minimum or int(row[5]) != minimum * count):
                        raise RuntimeError(f"{command!r} returned {row!r}")
                    writer.writerow((round_index, label, *row))
            output.flush()


if __name__ == "__main__":
    main()
