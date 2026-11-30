"""Compare marked EOF transfers, Linux compatibility backends and standalone reference libraries."""
import argparse
import csv
from pathlib import Path
import subprocess


def main():
    p = argparse.ArgumentParser()
    p.add_argument("bin", type=Path)
    p.add_argument("references", type=Path)
    p.add_argument("directory")
    p.add_argument("output", type=Path)
    p.add_argument("--cpu", default="8")
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--gib", type=int, default=2)
    p.add_argument("--versions", nargs="+", default=["old", "new", "hc", "hc-only"])
    p.add_argument("--skip-references", action="store_true")
    args = p.parse_args()
    rows = []
    for v in args.versions:
        for mode in ("sync", "input", "output", "both"):
            for backend in (["native", "legacy"] if mode == "sync" else ["native", "ring", "legacy"]):
                for n in (1, 8):
                    rows.append((v, args.bin / ("copy-" + v), mode, backend, n))
            for backend in (["native"] if mode == "sync" else ["native", "ring"]):
                rows.append(("stacked-" + v, args.bin / ("stacked-" + v), mode, backend, 1))
    references = () if args.skip_references else ("liburing", "liburing-splice", "libuv", "upstream", "upstream-sqpoll")
    for ref in references:
        for n in (1, 8):
            rows.append((ref, args.references / ("upstream" if ref.startswith("upstream") else "reference"), ref, "native", n))
    with args.output.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["round", "engine", "mark", "backend", "lanes", "bytes_per_lane", "repetitions", "seconds", "GiB_per_second"])
        for r in range(args.rounds):
            step = 19*r % len(rows)
            for engine, path, mode, backend, n in rows[step:] + rows[:step]:
                cmd = ["taskset", "-c", args.cpu]
                if backend != "native":
                    cmd += [str(args.bin / "without"), backend]
                # Stateful transcoding touches every element in userspace. A separate byte count keeps its run short.
                amount = (32 if engine.startswith("stacked") else args.gib*1024)
                repeats = max(1, amount//(8*n))
                cmd += [str(path), mode, args.directory, "8", str(n), str(repeats)]
                result = subprocess.check_output(cmd, text=True, timeout=120).strip().split(",")
                if result[0] != mode or int(result[1]) != n:
                    raise ValueError(result)
                w.writerow([r+1,engine,mode,backend,*result[1:]])
                f.flush()


if __name__ == "__main__":
    main()
