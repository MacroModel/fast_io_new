"""Reduce Linux timing windows to per-workload quartiles. Reject incomplete groups and unacknowledged cold copies."""
import argparse
import collections
import csv
import json
from pathlib import Path
import statistics
from itertools import product

from summarize_kernel_print import paired_change


def quartiles(items):
    """Use inclusive linear interpolation across independent measured windows."""
    return [round(value, 6) for value in statistics.quantiles(items, n=4, method="inclusive")]


def summarize(rows, dimensions, metrics, repetitions):
    """Retain every measured cell, its sample count and the three quartiles of each metric."""
    groups = collections.defaultdict(list)
    for row in rows:
        groups[tuple(row[key] for key in dimensions)].append(row)
    result = []
    for key, group in sorted(groups.items()):
        if len(group) != repetitions or ("round" in group[0] and len({r["round"] for r in group}) != repetitions):
            raise ValueError((key, len(group), repetitions))
        item = dict(zip(dimensions, key), n=len(group))
        for name, measure in metrics.items():
            values = [measure(row) for row in group]
            if all(value is not None for value in values):
                item[name] = quartiles(values)
        result.append(item)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raw", type=Path)
    parser.add_argument("summary", type=Path, help="replace measured groups in the existing published aggregate")
    parser.add_argument("--issuer", default="issuer-value-receipt")
    parser.add_argument("--adjacent", type=Path, help="earlier multilevel build and first-copy tables")
    parser.add_argument("--adjacent-revision", help="Git object containing those multilevel headers")
    args = parser.parse_args()
    if bool(args.adjacent) != bool(args.adjacent_revision):
        parser.error("--adjacent and --adjacent-revision must be supplied together")
    publication = json.loads(args.summary.read_text())
    units = publication["units"]

    def read(name):
        with (args.raw / name).open() as stream:
            return list(csv.DictReader(stream))

    def numeric(name):
        return lambda row: float(row[name]) if row.get(name) else None

    def group(name, source, keys, measures, rounds, unit):
        rows = read(source) if isinstance(source, str) else source
        if not rows:
            raise ValueError(name)
        publication[name] = summarize(rows, keys.split(), measures, rounds)
        units[name] = unit

    for name, source in (("records", "eight-p"), ("records_one_core", "one-p"), ("upstream_scan", "upstream-scan")):
        group(name, f"records-values-{source}.csv", "operation engine lanes",
              {"time": lambda r: 160000000 / float(r["records_per_second"]),
               "records_s": numeric("records_per_second")}, 7, "ms per 160,000 aggregate records; records/s")
    copy_metrics = {"time": lambda r: 7.8125 / float(r["GiB_per_second"]), "GiB_s": numeric("GiB_per_second")}
    for name, fs, runs in (("copy", "ext4", 7), ("copy_tmpfs", "tmpfs", 5)):
        group(name, f"copy-languages-values-{fs}.csv", "engine lanes", copy_metrics, runs, "ms per 8 MiB of aggregate data; GiB/s")
    group("libraries", "copy-libraries-values.csv", "filesystem engine lanes", copy_metrics, 7, "ms per 8 MiB of aggregate data; GiB/s")
    group("devices", "device-operations-values.csv", "operation provider input output mark",
          {"time": lambda r: 1000 * float(r["seconds"]) / (int(r["items"]) if r["operation"] == "transmit" else int(r["items"])/65536)},
          7, "ms per 65,536 records or conversions, or per 1 MiB of logical transmit data")
    endpoints = read("endpoints.csv")
    # Each file pair exposes four element operations and one distinct synchronous byte API.
    files = ("posix", "c", "filebuf")
    sizes = ("31", "4097", "1048576", "8388608")
    policies = [(f"mark-{i}", "0") for i in range(4)] + [("mark-0", "8")]
    expected = {(a, b, size, policy, mode, str(turn))
                for a, b, size, (policy, mode), turn in product(files, files, sizes, policies, range(7))}
    fields = "input output source_bytes provider mode round".split()
    if {tuple(row[k] for k in fields) for row in endpoints} != expected or len(endpoints) != len(expected):
        raise ValueError("incomplete or duplicate endpoint measurements")
    group("endpoint_pairs", endpoints, "input output source_bytes provider mode",
          {"ns_per_copy": lambda r: int(r["window_ns"]) / int(r["cases"]),
           "GiB_s": lambda r: int(r["copied_bytes"]) * 1e9 / ((1 << 30) * int(r["window_ns"]))},
          7, "ns per open, copy to EOF and close; GiB/s; timing excludes fixture setup and verification")
    net = read("network-values.csv")
    group("network", net, "engine transport lanes payload_bytes", {"time": lambda r: 1e6/float(r["round_trips_per_second"])}, 7, "ms per 1,000 round trips")
    group("network_p99", net, "engine transport lanes payload_bytes", {"time": lambda r: float(r["p99_ns"])/1000}, 7, "run p99 round-trip latency in microseconds")
    work = read(args.issuer + "/work.csv")
    def per_record(key):
        return lambda r: float(r[key])/int(r["records"])
    group("issuer", work, "version operation device mode",
          {key: per_record(key) for key in ("wall_ns", "issuer_ns", "process_ns", "issuer_cycles")},
          19, "ns per record; issuer_cycles are measured PMU cycles per record")
    latency = read(args.issuer + "/latency.csv")
    # Initial allocation and rolls can be absent in some windows. Preserve the observed sample counts.
    latency_cells = collections.defaultdict(list)
    for row in latency:
        latency_cells[tuple(row[k] for k in ("version","operation","device","mode","state","interval"))].append(row)
    publication["issuer_latency"] = [
        dict(zip(("version","operation","device","mode","state","interval"),key),
             n=len(rows), samples=sum(int(r["samples"]) for r in rows),
             p50_ns=quartiles([float(r["p50_ns"]) for r in rows]),
             p99_ns=quartiles([float(r["p99_ns"]) for r in rows]))
        for key, rows in sorted(latency_cells.items()) if len(rows)>=2]
    units["issuer_latency"] = "quartiles across per-run p50 and p99 in ns; samples is the actual number of timed calls"
    first_copy = read("first-confirmed-1.csv") + read("first-confirmed-8.csv")
    group("first_copy", first_copy, "lanes engine",
          {"ms": lambda r: float(r["seconds"])*1000, "GiB_s": numeric("GiB_s"), "cycles": numeric("cycles"),
           "cycles_per_byte": numeric("cycles_per_byte"), "instructions": numeric("instructions")}, 31,
          "new process and empty ext4 destination per sample; wall ms for the whole batch; hardware events summed across pinned P-cores")
    by_round = {(r["lanes"], r["engine"], int(r["round"])): r for r in first_copy}
    comparisons = []
    for lanes, abi in product(("1", "8"), ("std", "pure", "both", "off")):
        for reference in ("Go", "old-"+abi):
            pairs = [(by_round[lanes, "new-"+abi, t], by_round[lanes, reference, t]) for t in range(1, 32)]
            comparisons.append(dict(lanes=lanes, abi=abi, reference=reference, pairs=len(pairs), **{
                m: paired_change([100*(float(a[m])/float(b[m])-1) for a,b in pairs])
                for m in ("seconds", "cycles")}))
    publication["first_copy_paired"] = comparisons
    units["first_copy_paired"] = "percent change relative to the reference within each round; distribution-free interval on the median"
    group("json_value", "json-internal.csv", "version engine layout",
          {key: numeric(key) for key in ("bytes","return_ns","completion_ns","issuer_ns","process_ns",
                                         "max_peer_gap_ns","remaining_owner_release_ns","first_checkpoint_ns")}, 15,
          "nanoseconds per 4,578,893-byte JSON serialization; first_checkpoint_ns applies to observed runs")
    group("exception_delivery", "exception-delivery.csv", "abi case",
          {key: numeric(key) for key in ("ns_per_call", "Mcalls_per_s", "cycles_per_call", "instructions_per_call")},
          7, "ns, million calls/s, counted P-core cycles and instructions per checked call; ABI labels include the header revision")
    compilers=[]
    for kind in ("sync", "async"):
        for row in read("compiler-final-"+kind+".csv"):
            if row["status"]!="ok":
                raise ValueError(row)
            compilers.append(dict(row, operation=kind))
        if args.adjacent:
            with (args.adjacent / ("compiler-final-"+kind+".csv")).open() as stream:
                for row in csv.DictReader(stream):
                    if row["status"] != "ok":
                        raise ValueError(row)
                    if row["tree"] == "workspace":
                        compilers.append(dict(row, tree="adjacent", operation=kind))
    group("compile_footprint",compilers,"operation compiler abi tree",
          {key:numeric(key) for key in ("elapsed_seconds","user_seconds","system_seconds","peak_rss_kib","text_bytes","strip_elf_bytes")},3,
          "compile and link elapsed seconds, user seconds, system seconds, peak RSS KiB, stripped ELF and .text bytes")
    assembly=collections.defaultdict(list)
    for row in read("sync-value-asm.csv"):
        assembly[row["compiler"]].append(int(row["same_instructions_and_relocations"]))
    publication["sync_assembly"]=[dict(compiler=cc, sections=len(values), identical=sum(values)) for cc,values in sorted(assembly.items())]
    units["sync_assembly"]="nonempty text sections; entire normalized instruction and relocation listings compared"
    publication["single_stage_revision"] = "d1a14db25a41fb9600eddc2b7e963adb5de37dd4"
    if args.adjacent:
        publication["adjacent_multilevel_revision"] = args.adjacent_revision
        prior = []
        for lanes in (1, 8):
            with (args.adjacent / f"first-confirmed-{lanes}.csv").open() as stream:
                prior.extend(csv.DictReader(stream))
        group("adjacent_first_copy", prior, "lanes engine",
              {"ms": lambda r: float(r["seconds"])*1000, "GiB_s": numeric("GiB_s"),
               "cycles": numeric("cycles"), "cycles_per_byte": numeric("cycles_per_byte")}, 31,
              "separate 31-round campaign before compacting terminal transfer observations; same empty ext4 fixture")
    publication["coverage"] = {
        "remeasured": ["records", "records_one_core", "upstream_scan", "copy", "copy_tmpfs", "libraries",
                       "devices", "endpoint_pairs", "network", "network_p99", "issuer", "issuer_latency",
                       "first_copy", "first_copy_paired", "json_value", "compile_footprint", "sync_assembly", "exception_delivery"],
        "retained_from_earlier_linux_runs": ["numeric", "numeric_bytes", "numeric_cycles", "stream_cycles",
                                             "transmit_backends", "chartypes", "unicode"],
    }
    args.summary.write_text(json.dumps(publication, ensure_ascii=False, indent=1)+"\n")


if __name__=="__main__":
    main()
