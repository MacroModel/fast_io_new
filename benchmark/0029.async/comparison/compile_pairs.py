"""Compile the same four public C++20 calls against paired header trees and inspect the resulting ELF files."""

import argparse
import concurrent.futures
import csv
import os
import re
import shutil
from pathlib import Path
import subprocess


def default_major(driver):
    """Read the unversioned driver's actual major before assigning its results to a release."""
    cxx = shutil.which(driver)
    if cxx:
        result = subprocess.run([cxx, "-dumpversion"], text=True, capture_output=True)
        if result.returncode == 0 and (match := re.match(r"(\d+)", result.stdout)):
            return int(match[1])


def available_majors(driver, prefix, minimum, roots):
    """Discover installed or extracted toolchains without an upper bound on major versions."""
    majors = set()
    for directory in os.get_exec_path():
        for path in Path(directory).glob(driver + "-[0-9]*"):
            version = path.name.removeprefix(driver + "-")
            if version.isdigit() and os.access(path, os.X_OK):
                majors.add(int(version))
    for root in roots:
        for path in root.glob(prefix + "[0-9]*"):
            version = path.name.removeprefix(prefix)
            if version.isdigit() and path.is_dir():
                majors.add(int(version))
    current = default_major(driver)
    if current is not None:
        majors.add(current)
    return sorted(n for n in majors if n >= minimum)


def compiler(family, major, packages, extra_packages=()):
    """Resolve the requested major and use matching C++ headers for older Clang frontends."""
    env = os.environ.copy()
    options = []
    driver = "g++" if family == "gcc" else "clang++"
    cxx = shutil.which(f"{driver}-{major}")
    for root in (packages, *extra_packages):
        if family == "gcc":
            builds = sorted((root / f"gcc{major}").glob("gcc-*/bin/g++"))
            if builds:
                cxx = builds[-1]
                break
        else:
            directory = root / f"llvm{major}" / "usr"
            candidate = directory / "bin" / f"clang++-{major}"
            if candidate.is_file():
                cxx = candidate
                libraries = directory / "lib"
                search = [str(libraries / "x86_64-linux-gnu"), str(libraries / f"llvm-{major}/lib")]
                if env.get("LD_LIBRARY_PATH"):
                    search.append(env["LD_LIBRARY_PATH"])
                env["LD_LIBRARY_PATH"] = os.pathsep.join(search)
                if major < 17:
                    resource = next((libraries / f"llvm-{major}/lib/clang").glob("*/include/stddef.h"))
                    options += ["-resource-dir", str(resource.parents[1])]
                break
    if cxx is None:
        if default_major(driver) != major:
            raise FileNotFoundError(f"cannot locate {driver} major {major}")
        cxx = driver
    if family == "gcc":
        return cxx, options, env
    if major <= 18:
        release = 11 if major <= 16 else 13
        headers = f"/usr/include/c++/{release}"
        options += [
            "-nostdinc++",
            "-isystem",
            headers,
            "-isystem",
            f"/usr/include/x86_64-linux-gnu/c++/{release}",
            "-isystem",
            f"{headers}/backward",
        ]
    return cxx, options, env


def sizes(obj, binary):
    """Distinguish GNU size's text category, allocated .text sections, object bytes and a stripped executable."""
    category = int(subprocess.check_output(["size", obj], text=True).splitlines()[-1].split()[0])
    symbols = subprocess.check_output(["size", "-A", obj], text=True).splitlines()
    machine = sum(int(row.split()[1]) for row in symbols if row.startswith(".text"))
    return category, machine, obj.stat().st_size, binary.stat().st_size


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old", type=Path)
    parser.add_argument("new", type=Path)
    parser.add_argument("packages", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--source", type=Path, default=Path(__file__).with_name("strategy_codegen.cc"),
                        help="probe translation unit without main, linked to the common C entry point")
    parser.add_argument("--cpus", type=int, nargs="+", default=[16, 18, 20])
    parser.add_argument("--gcc", type=int, nargs="*", help="GCC majors, default: discovered GCC 11 and later")
    parser.add_argument(
        "--clang", type=int, nargs="*", help="Clang majors, default: discovered Clang 14 and later"
    )
    parser.add_argument("--cxx", help="Explicit driver path for a single additional toolchain")
    parser.add_argument("--tag", help="Label for this additional toolchain or ABI")
    parser.add_argument("--cxxflag", action="append", default=[])
    parser.add_argument("--link-arg", action="append", default=[])
    parser.add_argument("--standard", default="c++20")
    parser.add_argument(
        "--extra-packages",
        type=Path,
        action="append",
        default=[],
        help="Additional extracted toolchain root such as llvm24/usr or gcc17/gcc-*/bin under it",
    )
    args = parser.parse_args()
    roots = (args.packages, *args.extra_packages)
    if args.gcc is None:
        args.gcc = available_majors("g++", "gcc", 11, roots)
    if args.clang is None:
        args.clang = available_majors("clang++", "llvm", 14, roots)
    if not args.gcc and not args.clang:
        parser.error("no eligible compiler drivers found")
    if (args.cxx or args.tag) and len(args.gcc) + len(args.clang) != 1:
        parser.error("a driver override requires one compiler")
    args.directory.mkdir(parents=True, exist_ok=True)
    source = args.source.resolve()
    stub = args.directory / ((args.tag or "probe") + "-main.o")
    subprocess.run(["cc", "-x", "c", "-c", "-o", stub, "-"], input=b"int main(void){return 0;}\n", check=True)

    def group(cpu, items):
        failed = set()
        for family, major in items:
            tag = args.tag or f"{family}{major}"
            cxx, common, env = (
                (args.cxx, [], os.environ.copy())
                if args.cxx
                else compiler(family, major, args.packages, args.extra_packages)
            )
            common += args.cxxflag
            with (args.directory / f"{tag}.csv").open("w", newline="") as results:
                out = csv.writer(results)
                out.writerow(
                    [
                        "compiler",
                        "headers",
                        "round",
                        "exit",
                        "seconds",
                        "max_rss_KiB",
                        "size_text_bytes",
                        "elf_text_bytes",
                        "object_bytes",
                        "executable_bytes",
                    ]
                )
                for run in range(args.rounds):
                    headers = [("old", args.old), ("new", args.new)]
                    for label, inc in (headers if run % 2 == 0 else reversed(headers)):
                        prefix = args.directory / f"{tag}-{label}"
                        obj = prefix.with_suffix(".o")
                        binary = prefix.with_suffix(".exe")
                        timing = prefix.with_suffix(".time")
                        command = [
                            "taskset",
                            "-c",
                            str(cpu),
                            "/usr/bin/time",
                            "-f",
                            "%e %M",
                            "-o",
                            timing,
                            cxx,
                            *common,
                            f"-std={args.standard}",
                            "-O3",
                            "-march=native",
                            "-fno-omit-frame-pointer",
                            "-pthread",
                            "-w",
                            f"-I{inc}",
                            "-c",
                            source,
                            "-o",
                            obj,
                        ]
                        with prefix.with_suffix(".log").open("w") as log:
                            code = subprocess.run(command, env=env, stderr=log).returncode
                            metrics = [""] * 4
                            if code == 0:
                                code = subprocess.run(
                                    [
                                        cxx,
                                        *common,
                                        "-pthread",
                                        "-Wl,--build-id=none,-s",
                                        obj,
                                        stub,
                                        *args.link_arg,
                                        "-o",
                                        binary,
                                    ],
                                    env=env,
                                    stderr=log,
                                ).returncode
                            if code == 0:
                                metrics = sizes(obj, binary)
                            else:
                                failed.add(tag)
                        seconds, rss = timing.read_text().splitlines()[-1].split()
                        out.writerow([tag, label, run + 1, code, seconds, rss, *metrics])
                        results.flush()

        return failed

    items = [("gcc", n) for n in args.gcc] + [("clang", n) for n in args.clang]
    with concurrent.futures.ThreadPoolExecutor(len(args.cpus)) as workers:
        jobs = [workers.submit(group, cpu, items[k :: len(args.cpus)]) for k, cpu in enumerate(args.cpus)]
        failed = set().union(*(job.result() for job in jobs))
    if failed:
        raise SystemExit("failed compiler observations: " + ", ".join(sorted(failed)))


if __name__ == "__main__":
    main()
