"""Measure the matched mixed record, preserving each checked process observation."""
import argparse
import csv
import itertools
from pathlib import Path
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("bin", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--count", type=int, default=50000)
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--cpu", default="8")
    parser.add_argument("--versions", nargs="+", default=["old", "new", "hc", "hc-only"])
    args = parser.parse_args()
    cases = list(itertools.product(args.versions,
                                   ("char", "u8", "u16", "u32", "wchar"),
                                   range(3), ("sync", "async")))
    with args.output.open("w", newline="") as f:
        out = csv.writer(f)
        out.writerow(["round", "variant", "char_type", "tier", "mark", "records", "bytes", "seconds", "records_per_second"])
        for r in range(args.rounds):
            start = 31 * r % len(cases)
            for variant, char, tier, mark in cases[start:] + cases[:start]:
                cmd = ["taskset", "-c", args.cpu, str(args.bin / ("shapes-" + variant)),
                       char, str(tier), mark, str(args.count), "123"]
                count, size, seconds = subprocess.check_output(cmd, text=True).strip().split(",")
                out.writerow([r + 1, variant, char, ("structural", "literal", "runtime")[tier],
                              mark, count, size, seconds, int(count) / float(seconds)])
                f.flush()


if __name__ == "__main__":
    main()
