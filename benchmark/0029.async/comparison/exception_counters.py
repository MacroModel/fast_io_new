"""Collect checked exception throughput and hardware cycles per call under each supported exception ABI."""

import argparse
import csv
import random
from pathlib import Path

from copy_counters import sample


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("engines", nargs="+", help="std=program, pure=program, both=program, or off=program")
    parser.add_argument("--cpu", default="14")
    parser.add_argument("--rounds", type=int, default=7)
    args = parser.parse_args()
    events = args.output.with_name(args.output.stem + "-events")
    events.mkdir(exist_ok=True)
    candidates = [s.split("=", 1) for s in args.engines]
    rng = random.Random(18421)
    with args.output.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(
            [
                "round",
                "abi",
                "case",
                "calls",
                "ns_per_call",
                "Mcalls_per_s",
                "cycles",
                "instructions",
                "cycles_per_call",
                "instructions_per_call",
            ]
        )
        for run in range(1, args.rounds + 1):
            for mode in ("ok", "fail", "nested-ok", "mixed64", "throw", "carry", "legacy"):
                group = list(candidates)
                rng.shuffle(group)
                for abi, exe in group:
                    # A provider may prefix the ABI with its revision, e.g. frozen-off.
                    kind = abi.rsplit("-", 1)[-1]
                    if kind == "pure" and mode == "legacy":
                        continue
                    if kind == "off" and mode not in ("ok", "nested-ok", "carry"):
                        continue
                    # Keep each timed window long enough for the two acknowledged control commands.
                    n = (
                        60000000
                        if mode == "carry"
                        else (
                            240000
                            if mode == "legacy" or (mode in ("throw", "fail") and kind == "std")
                            else 4000000
                        )
                    )
                    stdout, cycles, insns = sample(
                        [exe, mode, str(n)], args.cpu, events / f"{run}-{abi}-{mode}.csv", first_copy=False
                    )
                    observed, count, ns = stdout.split(",")
                    if observed != mode or int(count) != n:
                        raise RuntimeError(stdout)
                    ns = float(ns)
                    writer.writerow([run, abi, mode, n, ns, 1000 / ns, cycles, insns, cycles / n, insns / n])
                    stream.flush()


if __name__ == "__main__":
    main()
