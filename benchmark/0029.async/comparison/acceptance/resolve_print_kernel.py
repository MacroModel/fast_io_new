"""Resolve private VTune address exports against the current boot's matching Linux x86-64 debug image."""
import argparse
import csv
import re
import struct
import subprocess
from pathlib import Path


def build_id(notes):
    offset = 0
    while offset + 12 <= len(notes):
        namesz, size, kind = struct.unpack_from("<III", notes, offset)
        offset += 12
        name = notes[offset:offset+namesz].rstrip(b"\0")
        offset += (namesz+3) & ~3
        data = notes[offset:offset+size]
        offset += (size+3) & ~3
        if name == b"GNU" and kind == 3:
            return data.hex()
    raise ValueError("running kernel lacks a GNU build ID")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("profiles", "vmlinux", "system_map", "boot_stext", "private_output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    identity = build_id(Path("/sys/kernel/notes").read_bytes())
    image = subprocess.check_output(["readelf", "-n", args.vmlinux], text=True)
    if not re.search(r"Build ID:\s*" + identity + r"\b", image):
        parser.error("kernel and vmlinux build IDs differ")
    limits = {}
    for line in args.system_map.read_text().splitlines():
        parts = line.split()
        if len(parts) == 3 and parts[2] in ("_stext", "_etext"):
            limits[parts[2]] = int(parts[0], 16)
    base = int(args.boot_stext.read_text().strip(), 16)
    if base < 1 << 63 or limits["_stext"] >= limits["_etext"]:
        parser.error("invalid kernel text interval")
    args.private_output.mkdir(parents=True, exist_ok=True)
    for file in sorted(args.profiles.glob("*-kernel.address.csv")):
        tag = file.name.removesuffix(".address.csv")
        with file.open() as src:
            matched = []
            for row in csv.DictReader(src):
                address = row["Code Location"]
                if not re.fullmatch(r"0x[0-9a-fA-F]+", address):
                    continue
                pc = int(address, 16) - base + limits["_stext"]
                if limits["_stext"] <= pc < limits["_etext"]:
                    matched.append((pc, int(row["Hardware Event Count:CPU_CLK_UNHALTED.THREAD"]),
                                    int(row["Hardware Event Count:INST_RETIRED.ANY"])))
        if not matched:
            raise ValueError(f"{tag} has no matching kernel samples")
        addresses = "".join(f"{pc:x}\n" for pc, _, _ in matched)
        locations = subprocess.run(["addr2line", "-f", "-e", args.vmlinux], input=addresses,
                                   text=True, capture_output=True, check=True).stdout.splitlines()
        if len(locations) != 2 * len(matched):
            raise ValueError(f"incomplete source mapping for {tag}")
        with (args.private_output / (tag + ".resolved.tsv")).open("w", newline="") as out:
            writer = csv.writer(out, delimiter="\t")
            writer.writerow(("linked_pc", "cycles", "instructions", "function", "file_line"))
            for i, (pc, cycles, instructions) in enumerate(matched):
                writer.writerow((hex(pc), cycles, instructions, *locations[2*i:2*i+2]))
        with (args.private_output / (tag + ".instructions.txt")).open("w") as out:
            for pc, cycles, _ in sorted(matched, key=lambda x: -x[1])[:18]:
                print(f"Sampled cycles {cycles}", file=out, flush=True)
                subprocess.run(["llvm-objdump", "-d", "-l", "--no-show-raw-insn", f"--start-address={pc}",
                                f"--stop-address={pc+24}", args.vmlinux], stdout=out, check=True)


if __name__ == "__main__":
    main()
