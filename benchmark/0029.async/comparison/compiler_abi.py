"""Build two revisions of the same Herbceptions Clang and measure three explicit exception configurations."""
import argparse
import csv
from pathlib import Path
import subprocess

MODES = {
    "std": (["-fexceptions"], False, True),
    "pure": (["-fno-exceptions", "-fherbceptions"], True, False),
    "both": (["-fexceptions", "-fherbceptions"], True, True),
}
COUNTS = {"ok": 1500000, "fail": 120000, "throw": 100000, "nested-ok": 1200000,
          "mixed64": 800000, "legacy": 75000, "carry": 12000000}


def compile_all(args, root):
    """Check feature macros for each binary and save compile costs, IR and assembly under the same flags."""
    builds = [("old", args.old), ("new", args.new)]
    with (root / "builds.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow("compiler abi cxx_exceptions herbceptions seconds peak_rss_KiB text_bytes".split())
        for revision, compiler in builds:
            for abi, (flags, hc, legacy) in MODES.items():
                cmd = [str(compiler), "-resource-dir", str(args.resource), "-std=c++26", *flags,
                       "-O3", "-g1", "-march=native", "-fno-omit-frame-pointer", "-pthread",
                       "-I" + str(args.headers), "-I" + str(args.runtime_headers)]
                macros = subprocess.check_output([*cmd, "-dM", "-E", "-x", "c++", "/dev/null"], text=True)
                names = {line.split()[1] for line in macros.splitlines() if line.startswith("#define ")}
                if ("__HERBCEPTIONS__" in names, "__cpp_exceptions" in names) != (hc, legacy):
                    raise RuntimeError(f"unexpected ABI macros for {revision} {abi}")
                exe = root / f"{revision[0]}b-{abi}"
                src = Path(__file__).with_name("exceptions.cc").resolve()
                cost = exe.with_suffix(".cost")
                subprocess.run(["/usr/bin/time", "-f", "%e %M", "-o", str(cost), *cmd, str(src),
                                *([str(args.runtime)] if hc else []), "-o", str(exe)], check=True)
                for ext, flags in [(".s", ["-S"]), (".ll", ["-emit-llvm", "-S"])]:
                    subprocess.run([*cmd, *flags, str(src), "-o", str(exe.with_suffix(ext))], check=True)
                size = subprocess.check_output(["size", str(exe)], text=True).splitlines()[-1].split()[0]
                w.writerow([revision, abi, int(legacy), int(hc), *cost.read_text().strip().split(), size])
                f.flush()


def run_all(args, root):
    """Alternate compiler order within every paired round and rotate the exception configurations."""
    with (root / "timings.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow("round compiler abi workload iterations ns_per_call".split())
        for r in range(args.rounds):
            for k, (workload, count) in enumerate(COUNTS.items()):
                abis = list(MODES)
                n = (r + k) % len(abis)
                for abi in abis[n:] + abis[:n]:
                    if workload == "legacy" and abi == "pure":
                        continue
                    for revision in (("old", "new") if (r + k) % 2 == 0 else ("new", "old")):
                        binary = root / f"{revision[0]}b-{abi}"
                        text = subprocess.check_output(["taskset", "-c", str(args.cpu), str(binary), workload,
                                                        str(count)], text=True).strip().split(",")
                        if text[:2] != [workload, str(count)] or float(text[2]) <= 0:
                            raise RuntimeError(f"bad observation from {binary}: {text!r}")
                        w.writerow([r + 1, revision, abi, *text])
                f.flush()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["build", "run", "both"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("--old", type=Path)
    parser.add_argument("--new", type=Path)
    parser.add_argument("--resource", type=Path)
    parser.add_argument("--runtime", type=Path)
    parser.add_argument("--runtime-headers", type=Path)
    parser.add_argument("--headers", type=Path, default=Path("include"))
    parser.add_argument("--cpu", type=int, default=14)
    parser.add_argument("--rounds", type=int, default=15)
    args = parser.parse_args()
    root = args.directory.resolve()
    root.mkdir(parents=True, exist_ok=True)
    if args.phase != "run":
        if not all((args.old, args.new, args.resource, args.runtime, args.runtime_headers)):
            parser.error("building needs both compilers, their shared resource directory and the HC runtime")
        compile_all(args, root)
    if args.phase != "build":
        run_all(args, root)


if __name__ == "__main__":
    main()
