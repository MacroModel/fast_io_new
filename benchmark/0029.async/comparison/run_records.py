"""Run matched native and ENOSYS measurements in rotated order and preserve every checked observation."""
import argparse
import csv
import itertools
from pathlib import Path
import subprocess


def main():
    p = argparse.ArgumentParser()
    p.add_argument("bin", type=Path)
    p.add_argument("directory")
    p.add_argument("output", type=Path)
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--count", type=int, default=100000)
    p.add_argument("--versions", nargs="+", default=["old", "new", "hc"])
    p.add_argument("--cpu", default="8")
    p.add_argument("--batch", action="store_true", help="eight concurrently awaited streams")
    args = p.parse_args()
    cases = []
    for op, devices in (("print", ["raw", "buffer", "view", "stack"]),
                        ("fmt-print", ["raw", "buffer", "view", "stack"]),
                        ("scan", ["buffer", "view", "stack"]),
                        ("to", ["value"]), ("fmt-to", ["value"])):
        if args.batch and devices == ["value"]:
            continue
        for device in devices:
            for mark in (["sync"] if device == "value" else ["sync", "async"]):
                configurations = ["native", "no-ring"] if mark == "async" else ["native"]
                for backend, version in itertools.product(configurations, args.versions):
                    cases.append((op, device, mark, backend, version))
    with args.output.open("w", newline="") as dest:
        w = csv.writer(dest)
        w.writerow(["round", "variant", "backend", "operation", "device", "mark", "records",
                    "bytes", "seconds", "records_per_second", "physical_MiB_per_second"])
        for r in range(args.rounds):
            shift = (r * 17) % len(cases)
            for op, device, mark, backend, version in cases[shift:] + cases[:shift]:
                cmd = ["taskset", "-c", args.cpu]
                if backend == "no-ring":
                    cmd += [str(args.bin / "without"), "ring"]
                cmd += [str(args.bin / (("batch-" if args.batch else "records-") + version)), op, device, mark, args.directory, str(args.count)]
                row = subprocess.check_output(cmd, text=True, timeout=180).strip().split(",")
                if len(row) != 8 or row[:3] != [op, device, mark]:
                    raise ValueError(row)
                w.writerow([r + 1, version, backend, *row])
                dest.flush()


if __name__ == "__main__":
    main()
