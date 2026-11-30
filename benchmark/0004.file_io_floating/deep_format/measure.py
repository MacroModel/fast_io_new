"""Compare public formatting entry points with setup and verification outside the PMU window."""

import argparse
import csv
import fcntl
import importlib.util
from pathlib import Path
import random
import statistics
import subprocess
import tempfile


STYLES = ("{}", "{:a}", "{:.24a}", "{:e}", "{:.24e}", "{:f}", "{:.24f}", "{:g}", "{:.24g}")
PROVIDERS = ("fast", "deep", "zmij")


def check_outputs(cases, binaries, path):
    mismatches = {}
    with path.open("w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["compiler", "width", "format", "inputs", "fast_vs_deep", "fast_vs_stdchars",
                         "deep_vs_stdchars", "zmij_vs_stdchars", "fast_roundtrip_failures",
                         "deep_roundtrip_failures", "zmij_roundtrip_failures"])
        for compiler, width, style in cases:
            command = [binaries / compiler, str(width), str(style), "check", "1"]
            run = subprocess.run(command, capture_output=True, text=True, check=True)
            counts = list(map(int, run.stdout.strip().split(",")))
            mismatches[compiler, width, style] = counts[1]
            roundtrip = counts[5:] if style in (0, 1, 2) else ("", "", "")
            writer.writerow([compiler, width, STYLES[style], *counts[:5], *roundtrip])
            # Shortest and hexadecimal have several legal spellings. Rounded
            # decimal fields have a unique spelling under the selected grammar.
            errors = counts[5:] if style in (0, 1, 2) else counts[2:5]
            if any(errors):
                raise ValueError((compiler, width, STYLES[style], counts))
    return mismatches


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binaries", type=Path, required=True)
    parser.add_argument("--baseline", type=Path, help="directory with frozen previous fast_io binaries")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--cpu", type=int, default=6)
    args = parser.parse_args()
    provider_names = (*PROVIDERS, "previous") if args.baseline else PROVIDERS
    args.out.mkdir(parents=True, exist_ok=True)
    spec = importlib.util.spec_from_file_location(
        "pmu", Path(__file__).resolve().parents[1] / "ofp8_comparison/measure.py"
    )
    driver = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(driver)
    rng = random.Random(983123)
    cases = [(compiler, width, style) for compiler in ("g++-15", "clang++-21")
             for width in (32, 64, 80) for style in range(len(STYLES))]
    results = {}
    mismatches = check_outputs(cases, args.binaries, args.out / "outputs.csv")
    with tempfile.TemporaryDirectory() as scratch, (args.out / "rounds.csv").open("w", newline="") as raw:
        writer = csv.writer(raw)
        writer.writerow(["compiler", "width", "format", "round", "provider", "conversions", "ns",
                         "cycles", "instructions", "checksum", "sibling_busy_percent"])
        for trial in range(1, args.rounds + 1):
            rng.shuffle(cases)
            for compiler, width, style in cases:
                repeats = 4 if width == 80 else 32
                providers = list(provider_names)
                rng.shuffle(providers)
                hashes = {}
                with driver.LOCK.open("a") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    for provider in providers:
                        directory = args.baseline if provider == "previous" else args.binaries
                        backend = "fast" if provider == "previous" else provider
                        metrics = driver.measure((directory / compiler).resolve(), str(style), backend,
                                                 str(width), repeats, args.cpu, Path(scratch) / "events")
                        writer.writerow([compiler, width, STYLES[style], trial, provider, *metrics])
                        results.setdefault((compiler, width, style, provider), []).append(metrics[2] / metrics[0])
                        hashes[provider] = metrics[4]
                if not mismatches[compiler, width, style] and hashes["fast"] != hashes["deep"]:
                    raise ValueError((compiler, width, style, hashes))
                if args.baseline and hashes["previous"] != hashes["fast"]:
                    raise ValueError((compiler, width, style, hashes))
                raw.flush()
            print(f"Finished round {trial}", flush=True)
    with (args.out / "summary.csv").open("w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["compiler", "width", "format", "different_fields",
                         *(name + "_cycles" for name in provider_names)])
        for compiler, width, style in sorted(cases):
            costs = [statistics.median(results[compiler, width, style, provider]) for provider in provider_names]
            writer.writerow([compiler, width, STYLES[style], mismatches[compiler, width, style],
                             *(round(cost, 2) for cost in costs)])


if __name__ == "__main__":
    main()
