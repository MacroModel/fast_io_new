"""Compare named buffered file print and scan, including file open and close in all runtimes."""
import argparse
import csv
import os
import statistics
import hashlib
from pathlib import Path
import shlex
import subprocess
import tempfile


def main():
    p = argparse.ArgumentParser()
    p.add_argument("directory", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("commands", nargs="+", help="engine=command prefix")
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--records", type=int, default=250000)
    p.add_argument("--repeat", type=int, default=4)
    p.add_argument("--cpu", default="8")
    p.add_argument("--operations", choices=("print", "scan"), nargs="+", default=("print", "scan"))
    p.add_argument("--phases", action="store_true", help="include the median submission, completion, issuer and process CPU durations of the timed batches")
    args = p.parse_args()
    programs = [s.split("=", 1) for s in args.commands]
    if args.records % 8:
        raise ValueError("record count must be divisible by eight")
    with args.output.open("w", newline="") as dest, tempfile.TemporaryDirectory(dir=args.directory) as directory:
        w = csv.writer(dest)
        w.writerow(["round", "engine", "operation", "lanes", "records_per_lane", "repetitions", "seconds",
                    "records_per_second", "physical_MiB_per_second"] + (["submission_ns","completion_ns","issuer_ns","process_ns"] if args.phases else []))
        root = Path(directory)
        for lanes in (1, 8):
            count = args.records // lanes
            data = b"".join(b"123 %d 456\n" % (100000 + i % 900000) for i in range(count))
            expected = hashlib.sha256(data).digest()
            for i in range(lanes):
                (root / f"in-{i}").write_bytes(data)
            for r in range(args.rounds):
                for op in args.operations:
                    order = (r + (op == "scan")) % len(programs)
                    for engine, command in programs[order:] + programs[:order]:
                        for i in range(lanes):
                            (root / f"out-{i}").write_bytes(b"")
                        cmd = ["taskset", "-c", args.cpu, *shlex.split(command), op, directory, str(lanes), str(count),
                               str(args.repeat)]
                        result = subprocess.check_output(cmd, text=True, timeout=180,env={**os.environ, **({"FAST_IO_BENCH_PHASES":"1"} if args.phases else {})})
                        phases=[]
                        if args.phases:
                            observed=[list(map(int,s.split(",")[1:])) for s in result.splitlines() if s.startswith("phase,")]
                            if len(observed)!=args.repeat+1: raise ValueError((engine,len(observed),args.repeat))
                            phases=[statistics.median(col) for col in zip(*observed[1:])]
                        seconds = float(result.strip().splitlines()[-1])
                        if op == "print":
                            for i in range(lanes):
                                if hashlib.sha256((root / f"out-{i}").read_bytes()).digest() != expected:
                                    raise ValueError((engine, op, i))
                        w.writerow([r + 1, engine, op, lanes, count, args.repeat, seconds, args.records*args.repeat/seconds,
                                    len(data)*lanes*args.repeat/seconds/1048576,*phases])
                        dest.flush()


if __name__ == "__main__":
    main()
