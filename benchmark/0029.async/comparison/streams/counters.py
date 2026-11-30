"""Count hardware cycles and instructions inside acknowledged, independently checked stream windows."""
from pathlib import Path
import argparse
import csv
import random
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("bin", type=Path)
parser.add_argument("comparison", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--issuer", default="4")
parser.add_argument("--driver", default="6")
parser.add_argument("--rounds", type=int, default=9)
parser.add_argument("--program", action="append", help="label=server command, repeat for each implementation")
args = parser.parse_args()
sys.path.insert(0, str(args.comparison))
from copy_counters import sample

path = args.bin.resolve()
regions = args.output.parent / "network-perf-events"
regions.mkdir(exist_ok=True)
one = Path(__file__).with_name("measure_one.py")
rng = random.Random(9791)
programs = {
    "adjacent epoll": f"{path/'without'} ring {path/'net-base'}",
    "fast_io epoll": f"{path/'without-final'} ring {path/'net-final'}",
    "fast_io ring": str(path/'net-final'),
    "Go io.Copy": str(path/'net-go'),
    "libuv 1.53": str(path/'net-uv-latest'),
}
if args.program:
    programs = dict(spec.split("=", 1) for spec in args.program)
with args.output.open("w", newline="") as stream:
    out = csv.writer(stream)
    out.writerow(("round", "transport", "lanes", "engine", "payload_bytes", "round_trips", "seconds",
                  "round_trips_per_second", "issuer_cycles", "issuer_instructions", "issuer_cycles_per_round_trip",
                  "issuer_instructions_per_round_trip", "p50_ns", "p95_ns", "p99_ns"))
    for turn in range(1, args.rounds + 1):
        for transport in ("tcp", "unix", "pipe"):
            for count in (1, 8):
                names = list(programs)
                rng.shuffle(names)
                for name in names:
                    iterations = 16384
                    command = [sys.executable, one, programs[name], path/"net-peer", transport, str(count), "64",
                               str(iterations), args.issuer, args.driver]
                    logfile = regions / f"{turn}-{name.replace(' ', '-')}-{transport}-{count}.csv"
                    for attempt in range(4):
                        try:
                            stdout, cycles, instructions = sample(command, args.issuer, logfile)
                            break
                        except ValueError as failure:
                            if "multiplexed event:" not in str(failure) or attempt == 3:
                                raise
                            logfile.rename(logfile.with_suffix(f".rejected-{attempt}.csv"))
                    elapsed, p50, p95, p99 = map(float, stdout.split(","))
                    total = count * iterations
                    out.writerow((turn, transport, count, name, 64, total, elapsed, total/elapsed, cycles,
                                  instructions, cycles/total, instructions/total, p50, p95, p99))
                    stream.flush()
