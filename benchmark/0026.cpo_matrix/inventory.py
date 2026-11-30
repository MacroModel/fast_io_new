#!/usr/bin/env python3
"""Index lexical concept declarations, strategy predicates, and customization call spellings.

Usage: python3 inventory.py OUTPUT [--root CHECKOUT]
All conditional-compilation branches are retained. A spelling in a fixture provides a place
to inspect. Only an executed oracle or a checked static assertion establishes a contract.
"""
import argparse
import bisect
import csv
import re
from collections import defaultdict
from pathlib import Path


SUFFIXES = {".h", ".hh", ".hpp", ".cc", ".cpp", ".cxx", ".inc", ".inl", ".ixx"}
IGNORED = re.compile(
    r"""//[^\n]*|/\*.*?\*/|(?:u8|[LuU])?R"([^\s()\\"]{0,16})\(.*?\)\1"|"""
    r'''"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\\n]){1,8}'(?!\w)''', re.DOTALL)
WORD = re.compile(r"\b[A-Za-z_]\w*\b")
CONCEPT = re.compile(r"\bconcept\s+([A-Za-z_]\w*)\s*=")
CALL = re.compile(r"\b([A-Za-z_]\w*)\s*(?:<[^;<>{}()]{1,160}>)?\s*\(")
PREFIXES = ("print_", "scan_", "to_", "inplace_to_", "concat_", "strlike_", "ibuffer_",
            "obuffer_", "iobuffer_", "io_stream_", "input_stream_", "output_stream_",
            "transmit_", "transcode_", "deco_", "decofilter_", "async_", "single_pass_",
            "scatter_", "status_", "lc_", "format_", "fmt_")
PREDICATE = re.compile(r"^(?:has_|can_|uses_|is_)[a-z]\w*$")


def sources(folder):
    return sorted(p for p in folder.rglob("*") if p.suffix in SUFFIXES and p.is_file())


def read_code(path):
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    return IGNORED.sub(lambda match: " " + "\n" * match[0].count("\n"), text)


def constraint_body(code, begin):
    """Find the terminator outside a requires-body, lambda, or nested argument expression."""
    depth = 0
    for match in re.finditer(r"[(){}\[\];]", code[begin:]):
        token = match[0]
        if token == ";" and depth == 0:
            return code[begin:begin + match.start()]
        if token in "({[":
            depth += 1
        elif token in ")}]":
            depth -= 1
    raise ValueError(f"unterminated concept declaration at offset {begin}")


def write_rows(path, header, rows):
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    root = args.root.resolve()
    args.output.mkdir(parents=True, exist_ok=True)
    fixtures = defaultdict(set)
    benchmarks = defaultdict(set)
    for name, index in (("tests", fixtures), ("benchmark", benchmarks)):
        for path in sources(root / name):
            for word in set(WORD.findall(read_code(path))):
                index[word].add(str(path.relative_to(root)))

    declarations = []
    constraints = {}
    locations = defaultdict(set)
    kinds = defaultdict(set)
    for path in sources(root / "include"):
        code = read_code(path)
        header = str(path.relative_to(root))
        lines = [m.start() for m in re.finditer("\n", code)]
        for match in CONCEPT.finditer(code):
            name = match[1]
            key = (name, header, 1 + bisect.bisect_left(lines, match.start()))
            declarations.append(key)
            constraints[key] = set(WORD.findall(constraint_body(code, match.end())))
            kinds[name].add("concept")
        for word in set(WORD.findall(code)):
            locations[word].add(header)
            if PREDICATE.match(word):
                kinds[word].add("predicate spelling")
            elif word.endswith("_define"):
                kinds[word].add("define spelling")
        for name in set(CALL.findall(code)):
            if name.startswith(PREFIXES):
                kinds[name].add("operation call spelling")

    def joined(paths):
        return " ".join(sorted(paths))

    write_rows(args.output / "concepts.csv",
               ("concept", "header", "line", "other_headers_naming", "tests_naming", "benchmarks_naming"),
               ((name, header, line, joined(locations[name] - {header}), joined(fixtures[name]),
                 joined(benchmarks[name])) for name, header, line in sorted(declarations)))
    declared_names = {name for name, _, _ in declarations}
    write_rows(args.output / "constraint-references.csv",
               ("concept", "header", "line", "other_concept_spellings_in_constraint",
                "other_strategy_spellings_in_constraint"),
               ((*key, joined(constraints[key] & declared_names - {key[0]}),
                 joined(constraints[key] & kinds.keys() - declared_names))
                for key in sorted(declarations)))
    write_rows(args.output / "strategy-spellings.csv",
               ("spelling", "lexical_kind", "headers_naming", "tests_naming", "benchmarks_naming"),
               ((name, joined(kinds[name]), joined(locations[name]), joined(fixtures[name]),
                 joined(benchmarks[name])) for name in sorted(kinds)))
    print(f"{len(declarations)} concept declarations and {len(kinds)} distinct strategy spellings")


if __name__ == "__main__":
    main()
