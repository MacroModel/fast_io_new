"""Model straight-line code at VTune cycle samples in the two matched print executables."""
import argparse
import bisect
import csv
import re
import subprocess
from pathlib import Path


def disassemble(executable):
    output = subprocess.check_output(["llvm-objdump", "-d", "--no-show-raw-insn",
                                      "--x86-asm-syntax=att", executable], text=True)
    instructions = []
    boundaries = set()
    for line in output.splitlines():
        if re.match(r"^[0-9a-f]+ <.*>:$", line):
            boundaries.add(len(instructions))
        match = re.match(r"^\s*([0-9a-f]+):\s+([^#]+)", line)
        if match:
            instructions.append((int(match[1], 16), match[2].strip()))
    addresses = [pc for pc, _ in instructions]
    # A taken jump can enter the middle of a straight-line listing.
    for i, (_, insn) in enumerate(instructions):
        if re.match(r"(j\w+|retq?|callq?|syscall|int\b|loop\w*)\b", insn):
            boundaries.update((i, i + 1))
            target = re.match(r"j\w+\s+(?:0x)?([0-9a-f]+)\b", insn)
            if target:
                boundaries.add(bisect.bisect_left(addresses, int(target[1], 16)))
    return addresses, instructions, sorted(boundaries | {0, len(instructions)})


def sampled_model(executable, addresses_csv, cpu):
    """Locate a sampled straight-line block in the measured ELF and run llvm-mca on its exact instructions."""
    addresses, instructions, bounds = disassemble(executable)
    with addresses_csv.open() as stream:
        events = sorted((row for row in csv.DictReader(stream) if row["Module"] == executable.name),
                        key=lambda row: int(row["Hardware Event Count:CPU_CLK_UNHALTED.THREAD"]), reverse=True)
    for event in events:
        pc = int(event["Code Location"], 16)
        i = bisect.bisect_right(addresses, pc) - 1
        if i < 0 or pc > addresses[-1]:
            continue
        block = bisect.bisect_right(bounds, i) - 1
        body = [insn for _, insn in instructions[bounds[block]:bounds[block+1]]
                if not re.match(r"(nop\w*|endbr64)\b", insn)]
        if len(body) < 3:
            continue
        listing = "\n".join(body) + "\n"
        mca = subprocess.run(["llvm-mca", "-mcpu=" + cpu, "-iterations=100"], input=listing,
                             text=True, capture_output=True)
        if mca.returncode:
            continue
        location = subprocess.check_output(["addr2line", "-Cfie", executable, hex(pc)], text=True)
        return pc, location, listing, mca.stdout
    raise RuntimeError(f"No modelled block in {addresses_csv}")


def sampled_block(executable, addresses_csv, cpu):
    pc, location, listing, model = sampled_model(executable, addresses_csv, cpu)
    return f"Sampled executable offset {pc:#x}\n{location}\n{listing}\n{model}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profiles", type=Path)
    parser.add_argument("--cpu", default="raptorlake")
    args = parser.parse_args()
    for tree in ("old", "new"):
        for device in ("raw", "file"):
            path = args.profiles / f"{tree}-{device}-hotspots.address.csv"
            report = sampled_block(args.profiles / (tree + "-pmu"), path, args.cpu)
            (args.profiles / f"{tree}-{device}.mca.txt").write_text(report)


if __name__ == "__main__":
    main()
