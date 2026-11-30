"""Interleave full-work, instrumented latency, and empty-clock runs on the same pinned Linux issuer."""
import argparse
import csv
import random
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path, help="directory for the three independent raw reports")
parser.add_argument("fixture", type=Path, help="private disposable ext4 output file")
parser.add_argument("commands", nargs="+", help="version=path-to-issuer")
parser.add_argument("--cpu", default="10")
parser.add_argument("--rounds", type=int, default=11)
parser.add_argument("--records", type=int, default=1048576)
args = parser.parse_args()
versions = dict(s.split("=", 1) for s in args.commands)
if args.fixture.exists():
    parser.error("the fixture must be a fresh file path")
if args.records < 1 or args.rounds < 1:
    parser.error("both records and rounds must be positive")
args.output.mkdir(parents=True, exist_ok=True)
rng = random.Random(320146)
keys = ["round", "version", "operation", "device", "mode"]
with (args.output / "work.csv").open("w", newline="") as fwork, (args.output / "latency.csv").open("w", newline="") as flat, (args.output / "clock.csv").open("w", newline="") as fclock:
    work, lat, clock = map(csv.writer, [fwork, flat, fclock])
    work.writerow(keys + ["records","wall_ns","issuer_ns","process_ns","issuer_cycles","final_flush_ns","voluntary_switches","involuntary_switches"])
    lat.writerow(keys + ["state","interval","samples","p50_ns","p95_ns","p99_ns"])
    clock.writerow(["round","p50_ns","p95_ns","p99_ns"])
    for turn in range(1, args.rounds + 1):
        cells = [(ver, op, dev, mode, run) for ver in versions for op in ("print","scan") for dev in ("view","buffer","file","stack")
                 for mode in ("sync","get","await") for run in ("work","latency")]
        rng.shuffle(cells)
        for ver, op, dev, mode, run in cells:
            result = subprocess.check_output(["taskset","-c",args.cpu,versions[ver],op,dev,mode,run,str(args.records),args.fixture],text=True)
            for row in csv.reader(result.splitlines()):
                writer = {"work": work, "latency": lat}[row[0]]
                writer.writerow([turn,ver,op,dev,mode,*row[1:]])
        blank = subprocess.check_output(["taskset","-c",args.cpu,next(iter(versions.values())),"print","view","await","clock","65536",args.fixture],text=True)
        clock.writerow([turn,*next(csv.reader(blank.splitlines()))[1:]])
        for stream in (fwork,flat,fclock):
            stream.flush()
args.fixture.unlink(missing_ok=True)
