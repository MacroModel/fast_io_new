"""Record paired PMU measurements for the scalar OFP8/APFloat comparison."""

import argparse
import csv
import fcntl
import os
from pathlib import Path
import random
import statistics
import subprocess
import tempfile


LOCK = Path("/tmp/fastio-nov23-vtune.lock")
EVENTS = ("cycles", "instructions")


def sibling_ticks(cpu):
    prefix = f"cpu{cpu ^ 1} "
    row = next(row for row in Path("/proc/stat").read_text().splitlines() if row.startswith(prefix))
    return tuple(map(int, row.split()[1:9]))


def measure(binary, implementation, operation, layout, repeats, cpu, events_path):
    signal_read, signal_write = os.pipe()
    reply_read, reply_write = os.pipe()
    env = {**os.environ, "FAST_IO_BENCH_CONTROL": f"{signal_write},{reply_read}"}
    group = "{" + ",".join(f"cpu_core/{event}/u" for event in EVENTS) + "}"
    command = [
        "taskset", "-c", str(cpu), "perf", "stat", "-x", ",", "--no-big-num",
        "--delay=-1", "--control", f"fd:{signal_read},{reply_write}",
        "-e", group, "-o", str(events_path), "--", str(binary),
        layout, implementation, operation, str(repeats),
    ]
    before = sibling_ticks(cpu)
    try:
        run = subprocess.run(command, env=env, pass_fds=(signal_read, signal_write, reply_read, reply_write),
                             text=True, capture_output=True, timeout=30)
        if run.returncode:
            raise RuntimeError(f"{command} returned {run.returncode}\n{run.stdout}\n{run.stderr}")
    finally:
        for descriptor in (signal_read, signal_write, reply_read, reply_write):
            os.close(descriptor)
    differences = [end - start for start, end in zip(before, sibling_ticks(cpu))]
    total = sum(differences)
    busy = 100.0 * (total - differences[3] - differences[4]) / total if total else None
    operations, elapsed_ns, checksum = map(int, run.stdout.strip().split(","))
    counts = {}
    with events_path.open() as source:
        for count, _, name, running, percent, *_ in csv.reader(
            line for line in source if line.strip() and not line.startswith("#")
        ):
            assert int(running) and float(percent) >= 99.9, (name, running, percent)
            counts[name.split("/")[1]] = int(count)
    assert set(counts) == set(EVENTS), counts
    return operations, elapsed_ns, counts["cycles"], counts["instructions"], checksum, busy


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clang", type=Path, required=True)
    parser.add_argument("--gcc", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cpu", default=14, type=int)
    parser.add_argument("--rounds", default=7, type=int)
    parser.add_argument("--repeats", default=1024, type=int)
    args = parser.parse_args()
    assert args.rounds >= 3 and args.repeats > 0
    assert args.clang.is_file() and args.gcc.is_file()
    args.out.mkdir(parents=True, exist_ok=True)
    binaries = {"clang++-21": args.clang.resolve(), "g++-16": args.gcc.resolve()}
    tasks = [(compiler, operation, layout) for compiler in binaries for operation in ("print", "parse")
             for layout in ("e4m3", "e5m2")]
    rng = random.Random(0x0F8)
    pairs = {task: [] for task in tasks}
    with tempfile.TemporaryDirectory() as scratch, (args.out / "apfloat-rounds.csv").open("w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(("compiler", "operation", "encoding", "round", "implementation", "operations",
                         "ns", "cycles", "instructions", "checksum", "smt_sibling_busy_percent"))
        for round_number in range(1, args.rounds + 1):
            rng.shuffle(tasks)
            for compiler, operation, layout in tasks:
                implementations = ["fast_io", "llvm"]
                rng.shuffle(implementations)
                pair = {}
                with LOCK.open("a") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    for implementation in implementations:
                        observation = measure(binaries[compiler], implementation, operation, layout, args.repeats,
                                              args.cpu, Path(scratch) / "events")
                        pair[implementation] = observation
                        writer.writerow((compiler, operation, layout, round_number, implementation, *observation))
                assert pair["fast_io"][0] == pair["llvm"][0]
                if operation == "parse":
                    assert pair["fast_io"][4] == pair["llvm"][4], pair
                pairs[compiler, operation, layout].append(pair)
            output.flush()
            print(f"verified round {round_number}/{args.rounds}", flush=True)

    with (args.out / "apfloat-paired.csv").open("w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(("compiler", "operation", "encoding", "metric", "fast_io", "llvm", "llvm_over_fast_io",
                         "second_low", "second_high", "smt_sibling_busy_percent"))
        for task, trials in sorted(pairs.items()):
            busy = [row[5] for pair in trials for row in pair.values() if row[5] is not None]
            for column, metric in enumerate(("ns/op", "cycles/op", "instructions/op"), 1):
                fast = [pair["fast_io"][column] / pair["fast_io"][0] for pair in trials]
                llvm = [pair["llvm"][column] / pair["llvm"][0] for pair in trials]
                ratios = sorted(external / candidate for external, candidate in zip(llvm, fast))
                writer.writerow((*task, metric, statistics.median(fast), statistics.median(llvm),
                                 statistics.median(ratios), ratios[1], ratios[-2],
                                 statistics.median(busy) if busy else ""))


if __name__ == "__main__":
    main()
