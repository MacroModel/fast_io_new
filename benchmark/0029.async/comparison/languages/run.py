"""Run language implementations on the same named hot files and verify complete output independently."""
import argparse
import csv
from contextlib import ExitStack
import hashlib
import os
from pathlib import Path
import random
import shlex
import subprocess
import tempfile


def digest(path):
    with path.open("rb") as f:
        result = hashlib.sha256()
        for block in iter(lambda: f.read(1048576), b""):
            result.update(block)
        return result.digest()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("directory", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("commands", nargs="+", help="label=command including any interpreter options")
    p.add_argument("--output-directory", type=Path, help="Place destination storage on an independent filesystem")
    p.add_argument("--lanes", type=int, nargs="+", default=[1, 8])
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--mib", type=int, default=8)
    p.add_argument("--gib", type=int, default=2)
    p.add_argument("--cpu", default="8")
    args = p.parse_args()
    implementations = [s.split("=", 1) for s in args.commands]
    randomizer = random.Random(391797)
    with ExitStack() as resources, args.output.open("w", newline="") as f:
        work = resources.enter_context(tempfile.TemporaryDirectory(dir=args.directory))
        path = Path(work)
        output_path = path
        if args.output_directory is not None:
            output_path = Path(resources.enter_context(tempfile.TemporaryDirectory(dir=args.output_directory))).resolve()
        sources, outputs = [], []
        for i in range(max(args.lanes)):
            source, sink = path / f"in-{i}", path / f"out-{i}"
            if output_path != path:
                # Every driver opens the same pathname and follows the same link to the independent sink mount.
                sink.symlink_to(output_path / sink.name)
            with source.open("wb") as src:
                for _ in range(args.mib):
                    src.write(randomizer.randbytes(1048576))
            sources.append(digest(source))
            outputs.append(sink)
        writer = csv.writer(f)
        writer.writerow(["round", "engine", "lanes", "bytes_per_lane", "repetitions", "seconds", "GiB_per_second"])
        for r in range(args.rounds):
            for lanes in args.lanes:
                repeats = max(1, 1024 * args.gib // (args.mib * lanes))
                for engine, cmd in implementations[r % len(implementations):] + implementations[:r % len(implementations)]:
                    for out in outputs[:lanes]:
                        out.write_bytes(b"")
                    line = subprocess.check_output(["taskset", "-c", args.cpu, *shlex.split(cmd),
                                                    work, str(lanes), str(repeats)], text=True, timeout=300,
                                                   env={**os.environ, "UV_THREADPOOL_SIZE": "8"})
                    seconds = float(line.strip().splitlines()[-1])
                    for i, out in enumerate(outputs[:lanes]):
                        if out.stat().st_size != args.mib * 1048576 or digest(out) != sources[i]:
                            raise RuntimeError(f"{engine}: lane {i} differs from its input")
                    amount = args.mib * lanes * repeats / 1024
                    writer.writerow([r + 1, engine, lanes, args.mib * 1048576, repeats, seconds, amount / seconds])
                    f.flush()


if __name__ == "__main__":
    main()
