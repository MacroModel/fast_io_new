"""Compare raw-bit narrowing with gated Linux user-mode PMU counters."""
import argparse
import csv
import fcntl
import importlib.util
from pathlib import Path
import random
import statistics
import tempfile


def load_counter_driver():
    path = Path(__file__).resolve().parent.parent / "ofp8_comparison" / "measure.py"
    spec = importlib.util.spec_from_file_location("counter_driver", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gcc-before", required=True, type=Path)
    parser.add_argument("--gcc", required=True, type=Path)
    parser.add_argument("--clang-before", required=True, type=Path)
    parser.add_argument("--clang", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--repeats", default=1024, type=int)
    parser.add_argument("--rounds", default=5, type=int)
    parser.add_argument("--cpu", default=6, type=int)
    options = parser.parse_args()
    assert options.rounds >= 3 and options.repeats > 0
    options.out.mkdir(parents=True, exist_ok=True)

    driver = load_counter_driver()
    executables = {
        "g++-16": (options.gcc_before.resolve(), options.gcc.resolve()),
        "clang++-21": (options.clang_before.resolve(), options.clang.resolve()),
    }
    workloads = [(compiler, width, shape) for compiler in executables for width in ("32", "128")
                 for shape in ("finite", "boundary")]
    measurements = {workload: [] for workload in workloads}
    reference_hashes = {}
    rng = random.Random(1511422)
    with tempfile.TemporaryDirectory() as scratch, (options.out / "paired.csv").open("w", newline="") as raw:
        writer = csv.writer(raw)
        writer.writerow(("compiler", "source_bits", "workload", "round", "implementation", "operations",
                         "nanoseconds", "cycles", "instructions", "hash", "smt_sibling_busy_percent"))
        for trial in range(1, options.rounds + 1):
            rng.shuffle(workloads)
            for workload in workloads:
                compiler, width, shape = workload
                old, current = executables[compiler]
                providers = [
                    ("generic", old, "fast"),
                    ("specialized", current, "fast"),
                    ("apfloat", current, "llvm"),
                    ("native", current, "native"),
                ]
                rng.shuffle(providers)
                pair = {}
                with driver.LOCK.open("a") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    for name, binary, implementation in providers:
                        observation = driver.measure(binary, shape, implementation, width, options.repeats,
                                                     options.cpu, Path(scratch) / "events.csv")
                        operations, _, _, _, checksum, _ = observation
                        reference_hash = reference_hashes.setdefault((width, shape, operations), checksum)
                        assert checksum == reference_hash, (compiler, width, shape, name, checksum, reference_hash)
                        pair[name] = observation
                        writer.writerow((*workload, trial, name, *observation))
                measurements[workload].append(pair)
            raw.flush()
            print(f"Verified round {trial}/{options.rounds}", flush=True)

    with (options.out / "summary.csv").open("w", newline="") as summary:
        writer = csv.writer(summary)
        writer.writerow(("compiler", "source_bits", "workload", "implementation", "median_cycles_per_value",
                         "median_instructions_per_value"))
        for workload, trials in sorted(measurements.items()):
            for name in ("generic", "specialized", "apfloat", "native"):
                runs = [trial[name] for trial in trials]
                cycles = statistics.median(run[2] / run[0] for run in runs)
                instructions = statistics.median(run[3] / run[0] for run in runs)
                writer.writerow((*workload, name, f"{cycles:.3f}", f"{instructions:.3f}"))


if __name__ == "__main__":
    main()
