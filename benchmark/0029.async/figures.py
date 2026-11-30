"""Render the public Linux time figures from final quartiles using Matplotlib."""
from pathlib import Path
import argparse
import json
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Patch

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("summary", type=Path)
parser.add_argument("directory", type=Path)
parser.add_argument("--preview-directory", type=Path, help="also render review copies as PNG")
parser.add_argument("--kernel-print", type=Path, help="include paired kernel-only and single-stage print results")
args = parser.parse_args()
data = json.loads(args.summary.read_text())
args.directory.mkdir(parents=True, exist_ok=True)
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 9.3, "axes.spines.top": False,
    "axes.spines.right": False, "axes.spines.left": False, "axes.labelcolor": "#273648",
    "xtick.color": "#41536a", "ytick.color": "#243549", "svg.fonttype": "none", "svg.hashsalt": "fast_io_linux"})
colors = ["#156b81", "#ac4938", "#484866", "#397444"]
marks = ["o", "s", "D", "^"]


def lookup(group, **fields):
    """Return an observed interval with an exact experimental key."""
    matches = [r["time"] for r in data[group] if all(r[k] == v for k, v in fields.items())]
    if len(matches) != 1:
        raise ValueError((group, fields, len(matches)))
    return matches[0]


def panel(ax, labels, series, xlabel, title, log=False):
    """Draw grouped medians and interquartile ranges on an explicit time axis."""
    y = np.arange(len(labels))
    height = .76 / len(series)
    offsets = (np.arange(len(series)) - (len(series)-1)/2) * height
    for j, (_, observations) in enumerate(series):
        values=np.asarray(observations)
        ax.barh(y+offsets[j],values[:,1],height=height*.90,color=colors[j],
                xerr=np.vstack((values[:,1]-values[:,0],values[:,2]-values[:,1])),
                error_kw={"ecolor":"#202a35","elinewidth":.85,"capsize":1.7,"capthick":.85})
    ax.set_yticks(y, labels)
    ax.tick_params(axis="y", length=0)
    ax.invert_yaxis()
    ax.set_title(title, loc="left", y=1.13, fontsize=11, fontweight="semibold", pad=4)
    ax.set_xlabel(xlabel.replace(", log scale", ""))
    ax.grid(axis="x", color="#d8dfe5", alpha=.85, linewidth=.65)
    ax.set_axisbelow(True)
    ax.set_xlim(left=0)
    handles=[Patch(facecolor=colors[i], edgecolor="none") for i in range(len(series))]
    ax.legend(handles, [s[0] for s in series], frameon=False, loc="lower left", bbox_to_anchor=(0,1.0),
              ncol=min(4,len(series)), fontsize=8, handletextpad=.2, columnspacing=.8, borderaxespad=0)


def save(fig, name, note):
    """Embed the host and statistical definition in every standalone figure."""
    fig.text(.013, .012, "Linux 6.17 · Intel Core i9-14900HX · 20 Nov 2026  |  "+note, fontsize=8, color="#41536a")
    fig.savefig(args.directory / ("linux-"+name+".svg"), bbox_inches="tight",
                metadata={"Date": "2026-11-20", "Creator": "fast_io Linux benchmark"})
    if args.preview_directory:
        args.preview_directory.mkdir(parents=True, exist_ok=True)
        fig.savefig(args.preview_directory / ("linux-"+name+".png"), dpi=100, bbox_inches="tight")
    plt.close(fig)


engines = ["fast_io coroutine","fast_io independent issuers","previous single stage","Go bufio","Go bufio AvailableBuffer","Rust Tokio byte parser","Java virtual threads","Node fs/promises","MoonBit core async","Python asyncio"]
labels = ["fast_io · one issuer","fast_io · issuer per lane","fast_io · single-stage","Go · bufio","Go · AvailableBuffer¹","Rust · Tokio / byte parser","Java · virtual threads","Node · fs/promises","MoonBit · core async","Python · asyncio"]
fig, axes=plt.subplots(1,2,figsize=(11.8,4.8))
for ax, op in zip(axes,["print","scan"]):
    panel(ax,labels,[(n+" lane"+("s" if n=="8" else ""),[lookup("records",engine=e,lanes=n,operation=op) for e in engines]) for n in ("1","8")],
          "Elapsed time per 160,000 records (ms, log scale)",op.capitalize()+" three-field records",True)
fig.subplots_adjust(left=.17,right=.98,bottom=.18,top=.79,wspace=.7)
save(fig,"records","Eight P-cores available. Median and IQR of seven runs. ¹AvailableBuffer changes print only. Both Go scan rows use bufio.Scanner.")

fig, axes=plt.subplots(1,2,figsize=(11.6,4.1))
for ax,group,es,labs,title in [(axes[0],"copy",["fast_io both","Go io.Copy","Rust tokio-uring","Java virtual threads","Node fs/promises","MoonBit core async","Python asyncio"],
        ["fast_io · both marked","Go · io.Copy","Rust · tokio-uring","Java · virtual threads","Node · fs/promises","MoonBit · core async","Python · asyncio"],"Named ext4 files, open through close"),
        (axes[1],"libraries",["fast_io","upstream","upstream-sqpoll","liburing","liburing-splice","libuv"],
         ["fast_io · both marked","trcrsired · ring","trcrsired · SQPOLL","liburing · read/write","liburing · splice","libuv · filesystem"],"Reused ext4 file descriptors")]:
    extra={"filesystem":"ext4"} if group=="libraries" else {}
    panel(ax,labs,[(n+" lane"+("s" if n=="8" else ""),[lookup(group,engine=e,lanes=n,**extra) for e in es]) for n in ("1","8")],
          "Elapsed time per 8 MiB of aggregate data (ms)",title)
fig.subplots_adjust(left=.16,right=.98,bottom=.18,top=.79,wspace=.7)
save(fig,"copy","Page-cache workloads, seven runs. Inverse aggregate rate at eight lanes. Fresh-process results are tabulated separately.")

fig, axes=plt.subplots(2,2,figsize=(11.6,8))
for ax,op in zip(axes[0],["print","scan"]):
    devs=["view","buffer","locked-c","unlocked-c","stack"]
    def args_for(device, mark):
        return {"operation":op,"provider":"fast_io","input":("record" if op=="print" else device),
                "output":(device if op=="print" else "record"),"mark":str((2 if op=="print" else 1) if mark else 0)}
    panel(ax,["Memory view","Buffered file","Locked C FILE","Unlocked C FILE","Two transcoders"],
          [(name,[lookup("devices",**args_for(d,m)) for d in devs]) for name,m in [("Sync",0),("Async",1)]],
          "Elapsed time per 65,536 records (ms, log scale)",op.capitalize()+" through a device",True)
to=[("to","fast_io"),("fmt-to","fast_io"),("to","from_chars")]
panel(axes[1,0],["fast_io::to","fast_io::fmt::to","std::from_chars"],[("Synchronous",
    [lookup("devices",operation=o,provider=e,input="decimal",output="unsigned",mark="0") for o,e in to])],
    "Elapsed time per 65,536 values (ms)","Convert six decimal digits to unsigned")
pairs=[("raw","raw"),("buffer","buffer"),("view","view"),("stack","stack")]
panel(axes[1,1],["Raw file pair","Buffered file pair","Memory views","Two stages on each side"],
      [(label,[lookup("devices",operation="transmit",provider="fast_io",input=a,output=b,mark=str(i)) for a,b in pairs])
       for i,label in enumerate(["Sync","Input","Output","Both"])],
      "Elapsed time per 1 MiB of logical data (ms, log scale)","Transmit to EOF",True)
fig.subplots_adjust(left=.16,right=.98,bottom=.096,top=.89,hspace=.95,wspace=.72)
save(fig,"operations","Reported amounts use logical payload. Delimiter transforms expand physical size. Seven repeated, byte-checked runs.")

fig, axes=plt.subplots(2,2,figsize=(11.8,7.0))
for ax,op,corpora,title in [(axes[0,0],"format",["positive","signed-zero","int64"],"Integer formatting (itoa)"),
    (axes[0,1],"parse",["positive","signed-zero","int64"],"Integer parsing (atoi)"),
    (axes[1,0],"format",["fraction","binary64"],"Binary64 formatting (ftoa)"),
    (axes[1,1],"parse",["fraction","binary64"],"Binary64 parsing (atof)")]:
    es=["sync","async","std"]
    if corpora[0]=="fraction":es.append("dragonbox" if op=="format" else "fast_float")
    names={"sync":"fast_io sync","async":"fast_io async","std":"std::charconv","dragonbox":"Dragonbox","fast_float":"fast_float"}
    labs={"positive":"Positive ≤6 digits","signed-zero":"Mixed signs and zero","int64":"Full-width int64","fraction":"Exact sixteenths","binary64":"Finite bit patterns"}
    panel(ax,[labs[c] for c in corpora],[(names[e],[lookup("numeric",corpus=c,operation=op,engine=e) for c in corpora]) for e in es],
          "Elapsed time per value (ns)",title)
fig.subplots_adjust(left=.15,right=.98,bottom=.10,top=.89,wspace=.58,hspace=.98)
save(fig,"numeric","Resident fields. Eleven seeds, 16,384 values per seed. Every formatted result round-trips to the original bits.")

fig, axes=plt.subplots(1,3,figsize=(12.0,3.9))
for ax,t,title in zip(axes,["tcp","unix","pipe"],["TCP loopback","Unix stream","Two pipes"]):
    es=["fast_io","fast_io epoll","Go io.Copy","Rust Tokio","libuv 1.53"]
    labs=["fast_io · ring","fast_io · epoll","Go · io.Copy","Rust · Tokio","libuv"]
    if t!="pipe" and all(any(r["engine"]=="upstream" and r["transport"]==t and r["lanes"]==n and r["payload_bytes"]=="64" for r in data['network']) for n in ["1","8"]):
        es+=["upstream"];labs+=["trcrsired · ring"]
    panel(ax,labs,[(n+" lane"+("s" if n=="8" else ""),[lookup("network",engine=e,lanes=n,transport=t,payload_bytes="64") for e in es]) for n in ("1","8")],
          "ms per 1,000 round trips",title)
fig.subplots_adjust(left=.095,right=.99,bottom=.20,top=.79,wspace=.7)
save(fig,"streams","64-byte request and reply. Issuer and byte-checking peer use separate P-cores. Median and IQR of seven runs.")

def measured(group, metric, **fields):
    """Read quartiles for one measured quantity at the indicated workload and unit."""
    cell, = (row for row in data[group] if all(row[k] == v for k,v in fields.items()))
    return cell[metric]

fig, axes = plt.subplots(1, 2, figsize=(11.5, 4.2))
first_engines = ["Go", "new-std", "new-pure", "new-both", "new-off", "old-std"]
first_labels = ["Go · io.Copy", "fast_io · standard", "fast_io · HC", "fast_io · both", "fast_io · neither", "Single-stage · standard"]
for ax, metric, axis, title in [(axes[0], "ms", "Elapsed time per batch (ms)", "Open through close"),
                               (axes[1], "cycles_per_byte", "Counted CPU cycles per payload byte", "Aggregate P-core work")]:
    panel(ax, first_labels, [(n+" lane"+("s" if n=="8" else ""),
          [measured("first_copy", metric, engine=e, lanes=n) for e in first_engines]) for n in ("1", "8")], axis, title)
fig.subplots_adjust(left=.17, right=.98, bottom=.20, top=.78, wspace=.7)
save(fig, "first-copy", "Fresh process and empty ext4 target per sample. Each lane copies 8 MiB. Median and IQR of 31 runs. Output checked after timing.")

if "endpoint_pairs" in data:
    fig, axes = plt.subplots(1, 2, figsize=(12, 5.2))
    pairs = [(i, o) for i in ("posix", "c", "filebuf") for o in ("posix", "c", "filebuf")]
    for ax, size, factor, units in [(axes[0], "31", 1e3, "µs"), (axes[1], "8388608", 1e6, "ms")]:
        panel(ax, [i+" → "+o for i,o in pairs],
              [(label, [[v/factor for v in measured("endpoint_pairs", "ns_per_copy", input=i, output=o,
                 source_bytes=size, provider=f"mark-{m}", mode="0")] for i,o in pairs])
               for m,label in enumerate(("Sync", "Input", "Output", "Both"))],
              f"Elapsed time per open, copy and close ({units})", "31-byte files" if size=="31" else "8 MiB files")
    fig.subplots_adjust(left=.14, right=.98, bottom=.17, top=.82, wspace=.58)
    save(fig, "endpoints", "Linux ext4. All nine ordered pairs. Median and IQR of seven runs. Each run checked 24 small or three large outputs.")

fig, axes = plt.subplots(1, 2, figsize=(11.7, 4.4))
kinds = [("Single-stage", "before"), ("File ingress", "release")]
modes = [("Print", "print", "view"), ("Scan", "scan", "view"),
         ("Print", "print", "file"), ("Scan", "scan", "file")]
panel(axes[0], [label+" · "+("memory view" if dev=="view" else "buffered ext4") for label,op,dev in modes],
      [(name, [measured("issuer", "issuer_cycles", version=v, operation=op, device=dev, mode="await")
               for label,op,dev in modes]) for name,v in kinds],
      "Issuer hardware cycles per record", "Issuer cost of a completed await")
engines = [("Boost.JSON direct", "boost"), ("Shared snapshot", "shared"),
           ("Move snapshot", "move"), ("Copy snapshot", "copy")]
panel(axes[1], [label for label,engine in engines],
      [(name, [[q/1e6 for q in measured("json_value", "completion_ns", version=v, engine=engine, layout="peer")]
               for label,engine in engines]) for name,v in kinds],
      "Time through delivery of the full record (ms)", "4.37 MiB JSON and a runnable peer")
fig.subplots_adjust(left=.18, right=.98, bottom=.20, top=.76, wspace=.76)
save(fig, "file-points", "Bars are medians with interquartile ranges. Left: 19 windows of 1,048,576 records. Right: 15 independent runs.")

if args.kernel_print:
    pairs = json.loads(args.kernel_print.read_text())["work"]
    cells = {(entry["device"], entry["mode"]): entry for entry in pairs}
    fig, axes = plt.subplots(2, 2, figsize=(10.5, 5.8))
    for row, (metric, units) in enumerate((("wall_ns", "Elapsed time per record (ns)"),
                                           ("issuer_cycles", "Issuer cycles per record"))):
        for col, (device, title) in enumerate((("file", "Buffered ext4 file"), ("raw", "Raw ext4 descriptor"))):
            series = [(label, [cells[device, mode][tree][metric] for mode in ("sync", "get", "await")])
                      for label, tree in (("Single-stage", "old"), ("Kernel-only", "new"))]
            panel(axes[row, col], ["Synchronous", "get()", "co_await"], series, units, title)
    fig.subplots_adjust(left=.10, right=.98, bottom=.13, top=.88, hspace=.62, wspace=.32)
    save(fig, "kernel-print", "31 paired runs on one P-core. Bars show medians and interquartile ranges. Each checked record contains 15 bytes.")
