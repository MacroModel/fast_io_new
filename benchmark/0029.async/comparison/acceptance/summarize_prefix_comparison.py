"""Publish per-record and per-byte statistics for the checked Linux pipe and TLS runs."""

import argparse
from collections import defaultdict
import csv
import json
from pathlib import Path
from statistics import median, quantiles


def rows(paths):
    for path in paths:
        with path.open() as stream:
            yield from csv.DictReader(stream)


def distribution(values):
    q1, _, q3 = quantiles(values, n=4, method="inclusive")
    return dict(median=round(median(values), 5), q1=round(q1, 5), q3=round(q3, 5))


def reduce_groups(groups, rounds):
    result = []
    for (engine, size), samples in sorted(groups.items()):
        if samples.keys() != rounds:
            raise ValueError(f"Incomplete rounds for {engine}, {size}: {samples.keys()}")
        result.append(dict(engine=engine, size=size, rounds=len(samples), **{
            name: distribution([sample[name] for sample in samples.values()])
            for name in next(iter(samples.values()))
        }))
    return result


def group_pipe(path):
    groups = defaultdict(dict)
    for row in rows([path]):
        group = groups[row["impl"], int(row["pipe_bytes"])]
        index = int(row["round"])
        n, elapsed, cpu, issue, samples, cycles, instructions = (
            int(row[key]) for key in ("records", "wall_ns", "issuer_cpu_ns", "issue_sum_ns",
                                      "issue_samples", "cpu_cycles", "instructions")
        )
        if index in group or min(n, elapsed, cpu, issue, samples, cycles, instructions) <= 0:
            raise ValueError(f"Invalid or duplicate pipe window: {row}")
        group[index] = dict(gib_s=n * 6144e9 / 2**30 / elapsed, ns_record=elapsed / n,
                            issuer_ns_record=cpu / n, issue_ns=issue / samples,
                            cycles_record=cycles / n, instructions_record=instructions / n)
    return reduce_groups(groups, set(range(1, 10)))


def group_tls(paths):
    groups = defaultdict(dict)
    for row in rows(paths):
        size, total, elapsed, cpu, cycles, index = (
            int(row[key]) for key in ("record_bytes", "bytes", "elapsed_ns", "issuer_ns", "cycles", "round")
        )
        group = groups[row["engine"], size]
        if index in group or min(total, elapsed, cycles, cpu) <= 0 or total % size:
            raise ValueError(f"Invalid or duplicate TLS window: {row}")
        n = total // size
        group[index] = dict(gib_s=total * 1e9 / 2**30 / elapsed, ns_record=elapsed / n,
                            issuer_ns_record=cpu / n, cycles_byte=cycles / total,
                            return_p50_ns=int(row["return_p50_ns"]), return_p99_ns=int(row["return_p99_ns"]))
    return reduce_groups(groups, set(range(9)))


def compiler_cost(directory):
    result = []
    for path in sorted(directory.glob("*.csv")):
        groups = defaultdict(list)
        for row in rows([path]):
            groups[row["fixture"], row["tree"]].append(row)
        for (fixture, tree), samples in groups.items():
            ok = all(s["result"] == "0" for s in samples)
            entry = dict(compiler=path.stem, version=path.with_suffix(".version").read_text().strip(),
                         fixture=fixture, tree=tree, builds=len(samples), passed=ok)
            if ok:
                if sorted(int(s["round"]) for s in samples) != [1, 2, 3]:
                    raise ValueError(f"Incomplete compiler windows in {path}")
                for metric in ("wall_s", "rss_KiB", "elf_bytes", "text_bytes"):
                    entry[metric] = median(float(s[metric]) for s in samples)
            result.append(entry)
    return result


def draw(data, output):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    # Render selectable text and deterministic identifiers in the published vector figure.
    matplotlib.rcParams.update({"svg.fonttype": "none", "svg.hashsalt": "fast_io-ordered-print", "font.size": 9})
    fig, axes = plt.subplots(1, 2, figsize=(11.2, 4.4), layout="constrained")
    panels = [
        (data["pipe"], [("current", "fast_io · io_uring"), ("old", "Previous · io_uring"),
                        ("epoll", "fast_io · epoll"), ("old_epoll", "Previous · epoll"),
                        ("go", "Go"), ("uv", "libuv")], "Ordered pipe write", "pipe capacity"),
        (data["tls_after"], [(name, label) for name, label in [
            ("fast_io sync", "fast_io · synchronous"), ("fast_io TLS marked", "TLS marked"),
            ("fast_io socket marked", "Socket marked"), ("fast_io TLS and socket marked", "TLS and socket marked"),
            ("OpenSSL SSL_write_ex", "OpenSSL SSL_write_ex")]], "Authenticated TLS 1.3 write", "application record"),
    ]
    for ax, (samples, labels, title, size_unit) in zip(axes, panels):
        lookup = {(r["engine"], r["size"]): r["gib_s"] for r in samples}
        for size, offset, color in ((4096, -.18, "#426786"), (65536, .18, "#a5bdca")):
            ds = [lookup[name, size] for name, _ in labels]
            values = [x["median"] for x in ds]
            ax.barh([i + offset for i in range(len(labels))], values, height=.32, color=color,
                    label=f"{size // 1024} KiB {size_unit}",
                    xerr=[[x["median"] - x["q1"] for x in ds], [x["q3"] - x["median"] for x in ds]],
                    error_kw={"elinewidth": 1, "capsize": 2, "ecolor": "#263642"})
        ax.set_yticks(range(len(labels)), [label for _, label in labels])
        ax.invert_yaxis()
        ax.set_xlabel("Logical throughput (GiB/s)")
        ax.set_title(title, loc="left")
        ax.spines[["right", "top"]].set_visible(False)
        ax.legend(loc="upper center", bbox_to_anchor=(.5, -.15), frameon=False)
    fig.savefig(output, metadata={"Date": None, "Description": "Native Linux. Median and interquartile range of nine rounds."})
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pipe", type=Path, required=True)
    parser.add_argument("--tls-before", type=Path, nargs="+", required=True)
    parser.add_argument("--tls-after", type=Path, nargs="+", required=True)
    parser.add_argument("--compilers", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("--figure", type=Path, required=True)
    args = parser.parse_args()
    data = dict(pipe=group_pipe(args.pipe), tls_before=group_tls(args.tls_before),
                tls_after=group_tls(args.tls_after), compiler=compiler_cost(args.compilers))
    draw(data, args.figure)
    args.summary.write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    main()
