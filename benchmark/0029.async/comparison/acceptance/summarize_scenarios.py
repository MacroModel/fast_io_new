"""Join four ITT-gated Linux measurements to sampled instructions, source lines and kernel symbols."""

import argparse
import collections
import json
from pathlib import Path
import re

from sampled_print_blocks import sampled_model
from summarize_kernel_print import kernel_summary, microarchitecture, read


def source_line(value):
    """Publish stable paths for the project, the system libraries and the distribution kernel."""
    for marker in ("/fast_io_new/", "/linux-source-", "/usr/src/", "/usr/include/"):
        if marker in value:
            return value.split(marker, 1)[1]
    kernel_path = re.search(r"/linux-[0-9][^/]*/(.+)", value)
    if kernel_path:
        return kernel_path[1]
    return value.rsplit("/", 1)[-1]


def sampled_kernel_instructions(folder, scenario, rows):
    """Join the sampled instructions to their DWARF locations and omit linked and runtime addresses."""
    by_pc = {int(row["linked_pc"], 16): row for row in rows}
    entries = []
    for block in (folder / f"{scenario}-kernel.instructions.txt").read_text().split("Sampled cycles ")[1:]:
        first = re.search(r"^\s*([0-9a-f]+):\s+([^\n]+)", block, re.MULTILINE)
        if first is None:
            continue
        row = by_pc[int(first[1], 16)]
        instruction = " ".join(first[2].split("#", 1)[0].split())
        instruction = re.sub(r"(?:0x)?f{4}[0-9a-f]{12}", "<kernel address>", instruction)
        entries.append(dict(function=row["function"], source=source_line(row["file_line"]),
                            instruction=instruction, estimated_cycles=int(row["cycles"])))
    return entries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profiles", type=Path)
    parser.add_argument("symbols", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    results = {}
    for scenario in ("print-view", "print-stack", "scan-file", "transmit-eight"):
        name = "copy" if scenario == "transmit-eight" else "issuer"
        hot = read(args.profiles / f"{scenario}-hotspots.hotspots.csv")
        _, locations, assembly, model = sampled_model(args.profiles / name,
            args.profiles / f"{scenario}-hotspots.address.csv", "raptorlake")
        frames = locations.splitlines()
        kernel = args.symbols / f"{scenario}-kernel.resolved.tsv"
        mapped = read(kernel, "\t")
        lines = collections.Counter()
        for row in mapped:
            lines[row["function"], source_line(row["file_line"])] += int(row["cycles"])
        summary = kernel_summary(kernel) if mapped else {
            "resolved_cycles": 0, "resolved_instructions": 0, "top_functions": []}
        summary["top_source_lines"] = [
            dict(function=func, source=line, estimated_cycles=value)
            for (func, line), value in lines.most_common(8)]
        summary["sampled_instructions"] = sampled_kernel_instructions(args.symbols, scenario, mapped)
        results[scenario] = dict(
            short_window_warning={kind: "execution time is too short" in
                                  (args.profiles / f"{scenario}-{kind}.log").read_text().lower()
                                  for kind in ("hotspots", "microarch", "kernel")},
            hotspots=[dict(function=r["Function"], source=source_line(r["Source File"]),
                           module=r["Module"], sampled_cpu_seconds=float(r["CPU Time"])) for r in hot[:10]],
            microarchitecture=microarchitecture(args.profiles / f"{scenario}-microarch.summary.csv"),
            kernel=summary,
            user_block=dict(frames=[dict(function=f, source=source_line(s)) for f,s in zip(frames[::2],frames[1::2])],
                            assembly=assembly.strip().splitlines(), llvm_mca_cpu="raptorlake",
                            throughput_cycles=float(re.search(r"Block RThroughput:\s*([\d.]+)", model)[1])))
    args.output.write_text(json.dumps(dict(
        host="Intel Core i9-14900HX, Linux 6.17.0-29-generic, Intel VTune 2026.4",
        scope="The three analyses use separate runs. Kernel event counts are sample estimates. The LLVM model describes one executable basic block.",
        results=results), indent=1) + "\n")


if __name__ == "__main__":
    main()
