"""Compile real UTF entry points and execute the resulting target programs. Run under comparison/cgroup/run.sh."""
import argparse
import csv
import hashlib
import os
import re
import shutil
import struct
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SRC = ROOT / "tests/0011.manipulators/unicode_endian.cc"
CODEGEN = Path(__file__).with_name("unicode_codegen.cc").resolve()
INSTRUCTIONS = {
    "x86": r"\bv?pshufb\b", "sse2": r"\bpmovmskb\b", "ssse3": r"\bpshufb\b", "haswell": r"\bvpshufb\b",
    "icelake": r"\bvpcmp\w+\s+[^\n]+%k[0-7]", "icelake512": r"\bzmm[0-9]+\b",
    "skylake512": r"\bzmm[0-9]+\b", "sapphire-vbmi": r"\bvperm[ti]2b\b",
    "s390x": r"\bvperm\b", "neon": r"\btbl\b", "aarch64-be": r"\btbl\b",
    "armv7": r"\bvtbl\.8\b", "power9-be": r"\bvperm\b", "power9-le": r"\bvperm\b",
    "lsx": r"\bvshuf\.b\b", "lasx": r"\bxv(?:ld|st|and|add|sll|srl|seq|pick|permi)[\.\s]",
    "rvv128": r"\bvrgather\.vv\b", "rvv256": r"\bvrgather\.vv\b", "wasm128": r"\bi8x16\.swizzle\b",
    "sse41": r"\bpshufb\b", "sse42": r"\bpshufb\b",
}

# Each specification names the architecture and instruction set, compiler switches, emulator and emulated CPU.
TARGETS = {
    "x86": ("", ["-march=native"], "", ""),
    "sse2": ("", ["-msse2", "-mno-ssse3", "-mno-avx"], "", ""),
    "ssse3": ("", ["-mssse3", "-mno-avx"], "", ""),
    "sse41": ("x86_64-linux-musl", ["-mcpu=penryn"], "x86_64", "Penryn"),
    "sse42": ("x86_64-linux-musl", ["-mcpu=nehalem"], "x86_64", "Nehalem"),
    "haswell": ("x86_64-linux-musl", ["-mcpu=haswell"], "x86_64", "Haswell"),
    "icelake": ("x86_64-linux-musl", ["-mcpu=icelake_client"], "sde64", "icl"),
    "icelake512": ("x86_64-linux-musl", ["-mcpu=icelake_client", "-mprefer-vector-width=512"], "sde64", "icl"),
    "skylake512": ("x86_64-linux-musl", ["-mcpu=skylake_avx512", "-mprefer-vector-width=512"], "sde64", "skx"),
    "sapphire-vbmi": ("x86_64-linux-musl", ["-mcpu=sapphirerapids", "-mprefer-vector-width=512"], "sde64", "spr"),
    "s390x": ("s390x-linux-musl", ["-mcpu=z14"], "s390x", "max"),
    "neon": ("aarch64-linux-musl", [], "aarch64", "max"),
    "aarch64-be": ("aarch64_be-linux-musl", [], "aarch64_be", "max"),
    "armv7": ("arm-linux-musleabihf", ["-mcpu=cortex_a15+neon"], "arm", "cortex-a15"),
    "power9-be": ("powerpc64-linux-musl", ["-mcpu=pwr9"], "ppc64", "power9"),
    "power9-le": ("powerpc64le-linux-musl", ["-mcpu=pwr9"], "ppc64le", "power9"),
    "lsx": ("loongarch64-linux-musl", ["-mlsx", "-mno-lasx"], "loongarch64", "la464"),
    "lasx": ("loongarch64-linux-musl", ["-mlasx"], "loongarch64", "la464"),
    "rvv128": ("riscv64-linux-musl", ["-mcpu=baseline_rv64+v"], "riscv64", "rv64,v=true,vlen=128,elen=64"),
    "rvv256": ("riscv64-linux-musl", ["-mcpu=baseline_rv64+v"], "riscv64", "rv64,v=true,vlen=256,elen=64"),
    "wasm128": ("wasm32-wasi", ["-msimd128", "-fno-exceptions"], "wasmtime", ""),
}
# The same scalable binary must run at every requested emulated vector length.
# A predicated narrowing store proves that the UTF-16 path actually used SVE.
for extension, model in (("sve", "neoverse_v1"), ("sve2", "neoverse_v2")):
    for bits in (128, 256, 512):
        name = f"{extension}-{bits}"
        TARGETS[name] = ("aarch64-linux-musl", [f"-mcpu={model}"], "aarch64", f"max,sve-max-vq={bits // 128}")
        INSTRUCTIONS[name] = r"\bst1b\s+\{\s*z\d+\.h"
PDP_ENTRY = """.text
.globl start
start:
    mov $0156000, sp
    jsr pc, _fast_io_endian_probe
    mov $012345, r1
    halt
"""
MEMORY = r"""
typedef __SIZE_TYPE__ size_t;
void *memcpy(void *d, const void *s, size_t n) {
    unsigned char *a=d; const unsigned char *b=s; while (n--) *a++=*b++; return d;
}
void *memset(void *d, int c, size_t n) {
    unsigned char *a=d; while (n--) *a++=(unsigned char)c; return d;
}
void *memmove(void *d,const void *s,size_t n) {
    unsigned char *a=d; const unsigned char *b=s; if (a<=b) return memcpy(d,s,n);
    while(n) { --n; a[n]=b[n]; } return d;
}
int memcmp(const void *a,const void *b,size_t n) {
    const unsigned char *x=a,*y=b; while(n--) { if(*x!=*y) return *x-*y; ++x; ++y; } return 0;
}
void abort(void) { __asm__ volatile("mov $077777, r0\n\thalt"); __builtin_unreachable(); }
"""


def run(cmd, env, log):
    subprocess.run(list(map(str, cmd)), env=env, cwd=ROOT, stdout=log, stderr=log, check=True, timeout=600)


def absolute_record(address, data):
    """Encode a checksummed DEC absolute binary loader record, including the entry record."""
    frame = struct.pack("<HHH", 1, len(data) + 6, address) + data
    return frame + bytes([-sum(frame) % 256])


def pdp(work, toolchain, env, log, source=SRC, definitions=()):
    prefix = str(toolchain / "bin/pdp11-aout-")
    inc = toolchain / "headers-only/include"
    board = work / "allocator.h"
    # The converter itself needs no storage from this allocator. The freestanding umbrella needs the board contract.
    board.write_text((ROOT / "tests/0042.async/freestanding.cc").read_text().split("#include <fast_io_freestanding.h>")[0])
    (work/"entry.s").write_text(PDP_ENTRY)
    (work/"memory.c").write_text(MEMORY)
    inputs = ["-include", board, "-DFAST_IO_UNICODE_BARE_ENTRY", SRC]
    if source != SRC:
        # Give a freestanding test its own board allocator only when it does not already supply one.
        wrapper = work/"probe.cc"
        entry = "fast_io_async_contract" if source.name == "freestanding.cc" else "fast_io_probe_main"
        wrapper.write_text(f'#define main fast_io_probe_main\n#include "{source}"\n#undef main\n'
                           f'extern "C" int fast_io_endian_probe() {{ return {entry}(); }}\n')
        inputs = (["-include", board] if source.name != "freestanding.cc" else []) + [wrapper]
    run([prefix+"g++","-std=c++20","-Os","-ffreestanding","-fno-exceptions","-fno-rtti","-mno-split","-msoft-float",
         "-isystem",inc,"-isystem",inc/"pdp11-aout","-isystem",toolchain/"libstdc-source/libstdc++-v3/libsupc++",
         "-DFAST_IO_DISABLE_FLOATING_POINT",*definitions,"-Iinclude","-c",*inputs,
         "-o",work/"pdp.o"],env,log)
    run([prefix+"as", work/"entry.s", "-o",work/"entry.o"],env,log)
    run([prefix+"gcc","-Os","-ffreestanding","-fno-builtin","-c",work/"memory.c","-o",work/"memory.o"],env,log)
    elf = work/"pdp"
    run([prefix+"gcc","-nostdlib","-Wl,-Ttext,0x200,-e,start",work/"entry.o",work/"pdp.o",work/"memory.o","-lgcc","-o",elf],env,log)
    run([prefix+"objcopy","-O","binary",elf,work/"pdp.bin"],env,log)
    data = (work/"pdp.bin").read_bytes()
    syms = subprocess.check_output([prefix+"nm", "-n", elf], text=True)
    end = max((int(m[1], 16) for m in re.finditer(r'^([0-9a-fA-F]+)\s+[Bb]\s+', syms, re.M)), default=0)
    size = subprocess.check_output([prefix+"size", elf], text=True).splitlines()[-1].split()
    if max(end, 0x200 + sum(map(int, size[:3])), len(data) + 0x200) >= 0o156000-2048:
        raise RuntimeError("PDP-11 test image overlaps its stack")
    path = work/"pdp.lda"
    path.write_bytes(b"".join(absolute_record(0x200+i,data[i:i+512]) for i in range(0,len(data),512))+absolute_record(0x200,b""))
    ini = work/"simh.ini"
    ini.write_text(f"set cpu 11/70\nset cpu 64k\nload {path}\ngo 1000\nex r0\nex r1\nex pc\nquit\n")
    raw = subprocess.check_output([toolchain/"simh/usr/bin/pdp11",ini],text=True,timeout=90)
    log.write(raw)
    if not all(re.search(pattern,raw) for pattern in (r"R0:\s*000000",r"R1:\s*012345",r"PC:\s*001016")):
        raise RuntimeError("SIMH did not reach the success return and expected halt instruction")
    (work/"simh.txt").write_text(raw)
    return elf


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("work",type=Path)
    ap.add_argument("targets",nargs="*",default=list(TARGETS)+["pdp"])
    ap.add_argument("--zig",type=Path,default=ROOT/".tmp/async/third_party/zig/ziglang/zig")
    ap.add_argument("--sde",type=Path,default=shutil.which("sde64"))
    ap.add_argument("--pdp",type=Path,default=ROOT/".tmp/async/third_party/pdp16")
    ap.add_argument("--source",type=Path,default=SRC,help="Run another public contract test on the same real target")
    ap.add_argument("--define", action="append", default=[], help="Pass a definition to each test compiler")
    args = ap.parse_args()
    definitions = ["-D"+value for value in args.define]
    work = args.work.resolve()
    work.mkdir(exist_ok=True,parents=True)
    env = dict(os.environ,TMPDIR=str(work))
    env.setdefault("ZIG_LOCAL_CACHE_DIR",str(work/"zig-local"))
    env.setdefault("ZIG_GLOBAL_CACHE_DIR",str(work/"zig-global"))
    bad = False
    with (work/"targets.csv").open("w") as f:
        writer=csv.writer(f)
        writer.writerow(("target","triple","compiler_flags","emulator","cpu","status","sha256","assembly_matches"))
        for target in args.targets:
            triple,flags,emu,cpu=TARGETS.get(target,("pdp11-aout",["-mno-split","-msoft-float"],"simh","11/70"))
            with (work/(target+".log")).open("w") as log:
                status="pass"
                matches=0
                try:
                    if target=="pdp":
                        binary=pdp(work,args.pdp.resolve(),env,log,args.source.resolve(),definitions)
                    else:
                        binary=work/(target+(".wasm" if emu=="wasmtime" else ""))
                        cc=[args.zig,"c++","-target",triple] if triple else ["clang++"]
                        common=["-std=c++20","-O3","-g1","-static","-Iinclude",*flags,*definitions]
                        if args.source.resolve() == SRC:
                            common.append("-DFAST_IO_DISABLE_FLOATING_POINT")
                        run([*cc,*common,args.source.resolve(),"-o",binary],env,log)
                        if emu=="wasmtime": command=["wasmtime","run",binary]
                        elif emu=="sde64":
                            if not args.sde: raise RuntimeError("Intel SDE path is required for Ice Lake emulation")
                            command=[args.sde,"-"+cpu,"--",binary]
                        elif emu: command=[shutil.which("qemu-"+emu),"-cpu",cpu,binary]
                        else: command=[binary]
                        run(command,env,log)
                        if args.source.resolve() == SRC:
                            assembly=work/(target+".s")
                            run([*cc,*[f for f in common if f not in ("-g1","-static")],"-S",CODEGEN,"-o",assembly],env,log)
                            matches=len(re.findall(INSTRUCTIONS[target],assembly.read_text()))
                            if not matches: raise RuntimeError("expected SIMD instruction missing from six conversion functions")
                except (RuntimeError,subprocess.SubprocessError) as error:
                    log.write(str(error))
                    status="failed"
                    bad=True
                digest=hashlib.sha256(binary.read_bytes()).hexdigest() if status=="pass" else ""
                writer.writerow((target,triple," ".join(flags),emu,cpu,status,digest,matches))
                f.flush()
                print(target,status,flush=True)
    raise SystemExit(int(bad))


if __name__ == "__main__":
    main()
