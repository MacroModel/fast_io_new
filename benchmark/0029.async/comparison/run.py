"""Run verified EOF-copy workloads in reproducibly shuffled order on Linux."""
import argparse
import csv
import os
from pathlib import Path
import random
import subprocess

ENGINES = {
    "fast_io": ("copy", "fast_io"),
    "fast_io-hc": ("copy-hc", "fast_io"),
    "fast_io-hc-only": ("copy-hc-only", "fast_io"),
    "upstream": ("upstream", "upstream"),
    "upstream-sqpoll": ("upstream", "upstream-sqpoll"),
    "liburing": ("reference", "liburing"),
    "liburing-splice": ("reference", "liburing-splice"),
    "libuv": ("reference", "libuv"),
}

BEFORE = {
    "before-standard": ("copy-before", "fast_io"),
    "before-hc": ("copy-hc-before", "fast_io"),
    "before-hc-only": ("copy-hc-only-before", "fast_io"),
}
COMPILERS = {
    "fast_io-gcc": ("copy-gcc", "fast_io"),
    "fast_io-hc-compiler-std": ("copy-hc-compiler-std", "fast_io"),
}
AVAILABLE = {**ENGINES, **BEFORE, **COMPILERS}


def main():
    """Run one warmup and the requested timed passes in each independent process."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary_dir", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--disk", type=Path, required=True, help="writable ext4 directory")
    parser.add_argument("--tmpfs", type=Path, default=Path("/dev/shm"))
    parser.add_argument("--cpu", type=int, default=4)
    parser.add_argument("--rounds", type=int, default=8)
    parser.add_argument("--engines", choices=AVAILABLE, nargs="+", default=list(ENGINES))
    parser.add_argument("--resume", action="store_true",
                        help="retain completed rows and resume the same seeded run after an interruption")
    args = parser.parse_args()
    rng = random.Random(1193)
    header = ("filesystem", "round", "engine", "lanes", "bytes_per_lane",
              "repetitions", "seconds", "GiB_per_second")
    completed = set()
    if args.resume and args.output.exists():
        with args.output.open(newline="") as previous:
            reader = csv.DictReader(previous)
            if tuple(reader.fieldnames or ()) != header:
                raise ValueError("Unexpected benchmark CSV header")
            for row in reader:
                key = (row["filesystem"], int(row["round"]), row["engine"], int(row["lanes"]))
                if (key in completed or row["engine"] not in args.engines
                        or int(row["bytes_per_lane"]) != 8388608
                        or int(row["repetitions"]) != 768 // int(row["lanes"])
                        or float(row["GiB_per_second"]) <= 0):
                    raise ValueError(f"Invalid completed measurement {row!r}")
                completed.add(key)
    with args.output.open("a" if completed else "w", newline="", buffering=1) as output:
        writer = csv.writer(output, lineterminator="\n")
        if not completed:
            writer.writerow(header)
        for lanes in (1, 8):
            for directory, filesystem in ((args.disk, "ext4"), (args.tmpfs, "tmpfs")):
                for turn in range(args.rounds):
                    order = list(args.engines)
                    rng.shuffle(order)
                    for engine in order:
                        if (filesystem, turn, engine, lanes) in completed:
                            continue
                        executable, argument = AVAILABLE[engine]
                        command = ["taskset", "-c", str(args.cpu),
                                   str((args.binary_dir / executable).resolve()), argument,
                                   str(directory), "8", str(lanes), str(768 // lanes)]
                        result = subprocess.check_output(
                            command, text=True, env={**os.environ, "UV_THREADPOOL_SIZE": "8"})
                        fields = next(csv.reader([result.strip()]))
                        if len(fields) != 6 or fields[0] != argument:
                            raise ValueError(f"Unexpected benchmark output {result!r}")
                        writer.writerow((filesystem, turn, engine, *fields[1:]))


if __name__ == "__main__":
    main()
