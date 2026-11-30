"""Measure verified coroutine errors or composed transcoder throughput in three exception configurations."""
import argparse
import csv
from pathlib import Path
import random
import subprocess


def main():
    """Shuffle the ABI and workload together on each round to balance run order on one logical CPU."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary_dir", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--cpu", type=int, default=8)
    parser.add_argument("--rounds", type=int, default=7)
    parser.add_argument("--calls", type=int, default=250000)
    parser.add_argument("--stacked", type=Path, metavar="DIRECTORY",
                        help="copy 256 MiB through four EOL stages on the chosen filesystem")
    args = parser.parse_args()
    rng = random.Random(1193)
    if args.stacked:
        binary, modes = "stack", ("sync", "input", "output", "both")
        columns = ("lanes", "bytes_per_lane", "repetitions", "seconds", "GiB_per_second")
        arguments = (str(args.stacked.resolve()), "8", "1", "32")
    else:
        binary, modes = "exc", ("ok", "fail", "throw")
        columns = ("runs", "ns_per_call")
        arguments = (str(args.calls),)
    with args.output.open("w", newline="", buffering=1) as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("round", "abi", "mode", *columns))
        for turn in range(args.rounds):
            cases = [(abi, mode) for abi in ("std", "hc", "hc-only") for mode in modes]
            rng.shuffle(cases)
            for abi, mode in cases:
                program = (args.binary_dir / f"{binary}-{abi}").resolve()
                command = ["taskset", "-c", str(args.cpu), str(program), mode, *arguments]
                result = subprocess.check_output(command, text=True)
                fields = next(csv.reader([result.strip()]))
                if len(fields) != len(columns) + 1 or fields[0] != mode:
                    raise ValueError(f"Unexpected benchmark output {result!r}")
                writer.writerow((turn, abi, *fields))


if __name__ == "__main__":
    main()
