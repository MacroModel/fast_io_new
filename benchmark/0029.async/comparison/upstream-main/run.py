"""Measure prebuilt upstream and local public operations in alternating, independently verified pairs."""
import argparse
import csv
import os
from pathlib import Path
import statistics
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from copy_counters import sample


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("scan", "fragments", "concat", "print"))
    parser.add_argument("upstream", type=Path)
    parser.add_argument("local", type=Path)
    parser.add_argument("output", type=Path, help="A new directory on the filesystem to benchmark")
    parser.add_argument("--scan-width", choices=("short", "tiny", "eight-nine", "ten"), default="short",
                        help="Field widths compiled into both scan executables")
    parser.add_argument("--pairs", type=int, default=8)
    parser.add_argument("--cpu", type=int, required=True, help="Linux Intel P-core logical CPU")
    args = parser.parse_args()
    if args.pairs < 2 or args.pairs % 2 or args.cpu not in os.sched_getaffinity(0):
        parser.error("Use an even number of pairs and a CPU within this process's affinity")
    binaries = {name: binary.resolve(strict=True) for name, binary in
                (("upstream", args.upstream), ("local", args.local))}
    args.output.mkdir(parents=True, exist_ok=False)
    output = args.output.resolve()
    totals = {}
    with tempfile.TemporaryDirectory(dir=output) as fixtures:
        if args.operation == "scan":
            fields = {
                "short": lambda row: (123, 100000 + row, 456),
                "tiny": lambda row: (1, row % 10, 7),
                "eight-nine": lambda row: (12345678, 100000000 + row, 987654321),
                "ten": lambda row: (4000000001, 1000000000 + row, 4294967295),
            }[args.scan_width]
            data = "".join("{} {} {}\n".format(*fields(i)) for i in range(32768)) + "918273\n"
            for lane in range(8):
                (Path(fixtures) / f"in-{lane}").write_bytes(data.encode("ascii"))
            routes = {f"{lanes}-lane": [fixtures, str(lanes), "32768", str(32 // lanes)] for lanes in (1, 8)}
        elif args.operation == "print":
            scratch = str(Path(fixtures) / "print-output")
            routes = {name: [name, "65536", "16", scratch]
                      for name in ("view-int", "view-mixed", "buffer-int", "buffer-mixed")}
        else:
            names = ("to", "inplace") if args.operation == "fragments" else ("short", "long")
            routes = {name: [name, "65536", "16"] for name in names}
        with (output / "trials.csv").open("w", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(("route", "pair", "build", "records", "ns", "cycles", "instructions"))
            for pair in range(args.pairs):
                for route, arguments in routes.items():
                    times = {}
                    for version in (("upstream", "local") if pair % 2 == 0 else ("local", "upstream")):
                        cmd = [str(binaries[version]), *arguments]
                        prefix = output / f"{route}-{pair}-{version}.events"
                        line, cycles, instructions = sample(cmd, str(args.cpu), prefix, False)
                        records, elapsed = map(int, line.split(","))
                        if records != 1048576 or min(cycles, instructions, elapsed) <= 0:
                            raise ValueError(f"Unexpected count from {cmd}")
                        writer.writerow((route, pair, version, records, elapsed, cycles, instructions))
                        stream.flush()
                        times[version] = elapsed
                    totals.setdefault(route, []).append(times["upstream"] / times["local"])
    for route, ratios in totals.items():
        print(f"{route}: median paired throughput ratio {statistics.median(ratios):.3f}x")


if __name__ == "__main__":
    main()
