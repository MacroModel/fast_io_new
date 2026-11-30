"""Compile both header trees and compare every instruction and relocation in the synchronous control fixture."""
import argparse
import csv
import hashlib
from pathlib import Path
import re
import shlex
import subprocess
import tempfile


def sections(obj, objdump):
    text = subprocess.check_output([objdump,"-h",obj],text=True)
    result = {}
    for name in re.findall(r"^\s*\d+\s+(\.text[^\s]*)\s+",text,re.M):
        listing = subprocess.check_output([objdump,"-drw","-j",name,obj],text=True)
        # The object filename and display headings vary. Keep both disassembly and relocation records.
        instructions = "\n".join(line.strip() for line in listing.splitlines() if re.match(r"^\s*[0-9a-f]+:",line))
        if instructions:
            result[name] = hashlib.sha256(instructions.encode()).hexdigest()
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline",type=Path)
    parser.add_argument("current",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--compiler",action="append",required=True,help="label=compiler and optional driver flags")
    parser.add_argument("--objdump",default="objdump")
    parser.add_argument("--arch",default="native")
    args=parser.parse_args()
    source=Path(__file__).with_name("sync_value_codegen.cc")
    success=True
    with tempfile.TemporaryDirectory() as tmp, args.output.open("w",newline="") as stream:
        report=csv.writer(stream)
        report.writerow(("compiler","symbol","same_instructions_and_relocations","baseline_sha256","current_sha256"))
        for entry in args.compiler:
            label, command=entry.split("=",1)
            hashes=[]
            for i,include in enumerate((args.baseline,args.current)):
                obj=Path(tmp)/f"{i}.o"
                subprocess.run([*shlex.split(command),"-std=c++20","-O3","-g0","-march="+args.arch,
                                "-ffunction-sections","-fno-omit-frame-pointer","-I"+str(include),
                                "-c",source,"-o",obj],check=True)
                hashes.append(sections(obj,args.objdump))
            for symbol in sorted(hashes[0].keys() | hashes[1].keys()):
                before,after=(version.get(symbol,"") for version in hashes)
                report.writerow((label,symbol,int(before==after),before,after))
                success &= before==after
            stream.flush()
    return 0 if success else 1


if __name__=="__main__":
    raise SystemExit(main())
