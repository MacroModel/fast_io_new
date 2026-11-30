"""Exercise randomly sized byte-checked echo sessions for a fixed wall interval."""
from itertools import cycle
from pathlib import Path
import argparse
import random
import time

from benchmark import execute

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("bin", type=Path)
p.add_argument("--issuer", required=True)
p.add_argument("--driver", required=True)
p.add_argument("--seconds", type=int, default=900)
p.add_argument("--seed", type=int, default=615398)
p.add_argument("--backend", choices=["native", "compat"], required=True)
args = p.parse_args()
rng = random.Random(args.seed)
binaries = args.bin.resolve()
server = str(binaries / "net-final")
if args.backend == "native":
    engines = cycle([("", "tcp"), ("", "unix"), ("", "pipe")])
else:
    engines = cycle([(mode, kind) for kind in ["tcp", "unix", "pipe"]
                     for mode in ["ring", "epoll-wait", "legacy", "select"]])
epochs = verified = octets = 0
start = time.monotonic()
print(f"seed={args.seed}, duration={args.seconds}, backend={args.backend}, issuer={args.issuer}, peer={args.driver}", flush=True)
while time.monotonic() - start < args.seconds:
    mode, kind = next(engines)
    count = rng.choice([1, 8])
    length = rng.choice([rng.randint(16, 1200), rng.randint(1201, 8192), rng.randint(8193, 131072)])
    repetitions = rng.randint(512, 2048)
    command = f"{binaries / 'without-final'} {mode} {server}" if mode else server
    execute(command, binaries / "net-peer", kind, count, length, repetitions, args.issuer, args.driver)
    epochs += 1
    verified += repetitions * count
    octets += repetitions * count * length
    if epochs % 50 == 0:
        print(f"epochs={epochs}, verified_round_trips={verified}, checked_bytes={octets}", flush=True)
if verified < 1_000_000:
    raise RuntimeError("less than one million completely checked round trips")
print(f"PASS elapsed_seconds={time.monotonic() - start:.3f}, epochs={epochs}, verified_round_trips={verified}, checked_bytes={octets}", flush=True)
