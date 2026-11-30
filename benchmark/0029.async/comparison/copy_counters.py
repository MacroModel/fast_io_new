"""Measure open-to-EOF copies with acknowledged Linux hardware-counter start/stop and independent hashes."""

import argparse
import csv
import hashlib
import os
from pathlib import Path
import random
import subprocess


def digest(path):
    with path.open("rb") as stream:
        value = hashlib.sha256()
        for block in iter(lambda: stream.read(1 << 20), b""):
            value.update(block)
        return value.digest()


def sample(command, cpus, report, first_copy):
    """Pass perf's two control descriptors to the workload. Count user and kernel execution on its CPUs."""
    rd, wr = os.pipe()
    ack_rd, ack_wr = os.pipe()
    try:
        cmd = [
            "perf",
            "stat",
            "-a",
            "-C",
            cpus,
            "-x",
            ",",
            "--no-big-num",
            "--delay=-1",
            "--control",
            f"fd:{rd},{ack_wr}",
            "-o",
            report,
            "-e",
            "{cpu_core/cycles/,cpu_core/instructions/}",
            "--",
            "taskset",
            "-c",
            cpus,
            *command,
        ]
        environment = {**os.environ, "FAST_IO_BENCH_CONTROL": f"{wr},{ack_rd}"}
        if first_copy:
            environment["FAST_IO_BENCH_FIRST_COPY"] = "1"
        child = subprocess.run(
            cmd,
            pass_fds=(rd, wr, ack_rd, ack_wr),
            text=True,
            capture_output=True,
            env=environment,
            timeout=180,
            check=True,
        )
    finally:
        for fd in (rd, wr, ack_rd, ack_wr):
            os.close(fd)
    if first_copy and "fast_io-bench first copy, no warmup" not in child.stderr.splitlines():
        raise ValueError(f"{command[0]} did not acknowledge its first-copy boundary")
    events = {}
    with report.open() as stream:
        for row in csv.reader(stream):
            if len(row) > 4 and row[2] in ("cpu_core/cycles/", "cpu_core/instructions/"):
                if float(row[4]) < 99.9:
                    raise ValueError(f"multiplexed event: {row}")
                events[row[2]] = int(row[0])
    return child.stdout.strip().splitlines()[-1], events["cpu_core/cycles/"], events["cpu_core/instructions/"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("commands", nargs="+", help="engine=absolute-executable")
    parser.add_argument("--cpu", default="14")
    parser.add_argument("--rounds", type=int, default=13)
    volume = parser.add_mutually_exclusive_group()
    volume.add_argument("--gib", type=int, help="GiB per timed window (default 8)")
    volume.add_argument("--mib", type=int, help="MiB per timed window for small-file trials")
    parser.add_argument("--lanes", nargs="+", type=int, default=[1, 8])
    parser.add_argument("--seed", type=int, default=895033, help="randomize engine order within each round")
    parser.add_argument("--drain-fixtures", action="store_true",
                        help="flush the verified outputs after each sample, outside the timed window")
    parser.add_argument("--first-copy", action="store_true",
                        help="require one unprimed copy per lane and acknowledgment from every binary")
    args = parser.parse_args()
    budget = args.mib * 2**20 if args.mib is not None else (8 if args.gib is None else args.gib) * 2**30
    if budget <= 0:
        parser.error("the timed byte budget must be positive")
    engines = [s.split("=", 1) for s in args.commands]
    checks = [digest(args.directory / f"in-{i}") for i in range(max(args.lanes))]
    sizes = [(args.directory / f"in-{i}").stat().st_size for i in range(max(args.lanes))]
    raw = args.output.parent / (args.output.stem + "-events")
    raw.mkdir(exist_ok=True)
    rng = random.Random(args.seed)
    with args.output.open("w", newline="") as stream:
        out = csv.writer(stream)
        out.writerow(
            [
                "round",
                "engine",
                "cpu",
                "lanes",
                "file_bytes",
                "repeats",
                "bytes",
                "seconds",
                "GiB_s",
                "cycles",
                "instructions",
                "cycles_per_byte",
                "cycles_per_file",
            ]
        )
        for run in range(1, args.rounds + 1):
            for n in args.lanes:
                group = list(engines)
                rng.shuffle(group)
                for label, program in group:
                    for i in range(n):
                        (args.directory / f"out-{i}").write_bytes(b"")
                    batch = sum(sizes[:n])
                    reps = 1 if args.first_copy else max(1, budget // batch)
                    amount = batch * reps
                    stdout, cycles, insns = sample(
                        [program, args.directory, str(n), str(reps)], args.cpu, raw / f"{run}-{label}-{n}.csv", args.first_copy
                    )
                    elapsed = float(stdout)
                    for i in range(n):
                        path = args.directory / f"out-{i}"
                        if path.stat().st_size != sizes[i] or digest(path) != checks[i]:
                            raise RuntimeError(f"{label} lane {i} length or SHA-256 mismatch")
                        if args.drain_fixtures:
                            with path.open("rb") as destination:
                                os.fsync(destination.fileno())
                    out.writerow(
                        [
                            run,
                            label,
                            args.cpu,
                            n,
                            sizes[0],
                            reps,
                            amount,
                            elapsed,
                            amount / elapsed / 2**30,
                            cycles,
                            insns,
                            cycles / amount,
                            cycles / (reps * n),
                        ]
                    )
                    stream.flush()


if __name__ == "__main__":
    main()
