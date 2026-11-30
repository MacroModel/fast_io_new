"""Create a nested JSON fixture and compare exact bytes and peer latency across paired independent processes."""
import argparse
import csv
import json
from pathlib import Path
import random
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
parser.add_argument("commands", nargs="+", help="version=path-to-json_context")
parser.add_argument("--cpu", default="12")
parser.add_argument("--rounds", type=int, default=11)
parser.add_argument("--rows", type=int, default=32768)
parser.add_argument("--checkpoint-version", action="append", default=[], help="version supporting value-defined JSON checkpoints")
args = parser.parse_args()
versions = dict(s.split("=",1) for s in args.commands)
rng = random.Random(129742)
with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp, args.output.open("w",newline="") as f:
    folder = Path(tmp)
    fixture, encoded = folder/"source.json",folder/"encoded.json"
    model = {"version":2,"rows":[{"id":i,"text":'quote" slash\\ line\n\t\x01雪🌲'+str(rng.randrange(1000000000)),
             "flags":[True,False,None],"nested":{"signed":-i,"tags":["α",str(i%21)]}} for i in range(args.rows)]}
    fixture.write_text(json.dumps(model,ensure_ascii=False,separators=(",",":")),encoding="utf8")
    writer=csv.writer(f)
    writer.writerow(["round","version","engine","layout","bytes","return_ns","completion_ns","issuer_ns","process_ns","max_peer_gap_ns","peer_observations","remaining_owner_release_ns","first_checkpoint_ns"])
    for turn in range(args.rounds):
        cases=[(ver,mode,layout) for ver in versions for mode in ("boost","sync","copy","move","shared") for layout in ("solo","peer")]
        cases.extend((ver,mode,layout) for ver in args.checkpoint_version for mode in ("published","observed") for layout in ("solo","peer"))
        rng.shuffle(cases)
        for ver,mode,layout in cases:
            cmd=["taskset","-c",args.cpu,versions[ver],mode,layout,fixture]
            if turn==0: cmd.append(encoded)
            result=subprocess.check_output(cmd,text=True)
            if turn==0 and json.loads(encoded.read_bytes())!=model: raise ValueError((ver,mode,layout))
            metrics = result.strip().split(",")
            if len(metrics) == 8:
                metrics.append("")
            if len(metrics) != 9:
                raise ValueError((ver,mode,layout,result))
            writer.writerow([turn+1,ver,mode,layout,*metrics])
            f.flush()
