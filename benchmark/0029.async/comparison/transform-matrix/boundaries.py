#!/usr/bin/python3
"""Exercise exact block edges, terminal errors, independently randomized frames and unaligned Unicode."""
import argparse
import csv
import hashlib
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from run import Worker, chain

NAMES = ('std', 'hc', 'dual', 'go', 'python')
BAD = [
    ('B-tail', 'B', '-', b'QQ='), ('B-alphabet', 'B', '-', b'AA*='), ('B-padding', 'B', '-', b'AB=='),
    ('B-internal', 'B', '-', b'QQ==AAAA'), ('B-whitespace', 'B', '-', b'QQ==\n'),
    ('U-byte', 'U', '-', b'\x61'), ('U-high', 'U', '-', bytes.fromhex('00d8')),
    ('U-low', 'U', '-', bytes.fromhex('00dc')), ('R-tail', 'R', '-', bytes(255)),
    ('R-padding', 'R', '-', bytes(256)), ('R-second', 'R', '-', None),
    ('B-inner-R', 'BR', '-', None), ('U-inner-ABR', 'UABR', '-', None),
    ('U-output', '-', 'U', b'\xc0\x80'), ('U-output-truncated', '-', 'UABR', b'\xf0\x9f\x99'),
    ('U-output-surrogate', '-', 'UB', b'\xed\xa0\x80'),
    ('U-between', 'B', 'U', b'/w=='), ('R-to-U', 'R', 'UA', None)
]


def payload(n):
    unit = 'A汉🙂'.encode()
    return unit * (n//len(unit)) + b'X' * (n % len(unit))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('work', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    key = serialization.load_pem_private_key((args.work/'key.pem').read_bytes(), None)
    workers = {k: Worker(args.work/k, args.work/'key.pem', 14) for k in NAMES}
    fixture, result = args.work/'edge-fixture', args.work/'edge-result'
    with (args.out/'boundaries.csv').open('w') as f:
        wr = csv.writer(f)
        wr.writerow(['case','bytes','src','dst','runtime','marks','repeats','elapsed_ns','actual_cycles','emitted','valid'])
        for n in (0,1,2,3,4,7,15,16,17,63,64,65,189,190,191,255,256,257,4095,4096,4097,131071,131072,131073):
            text = payload(n)
            for plan in ('-', 'A', 'B', 'U', 'UAB', 'R', 'UABR'):
                if n > 4097 and 'R' in plan:
                    continue
                encrypted = chain(plan,text,False,key)
                fixture.write_bytes(encrypted)
                for name,worker in workers.items():
                    for mark in range(4):
                        met = worker.sample('transmit', mark, plan, plan, 0, 1, fixture, result)
                        encoded = result.read_bytes()
                        if (not met['valid'] or met['logical'] != n or len(encoded) != met['wire'] or
                                chain(plan,encoded,True,key) != text or ('R' not in plan and encrypted != encoded)):
                            raise ValueError((name,n,plan,mark,met))
                        wr.writerow(['boundary',n,plan,plan,name,mark,1,met['ns'],met['cycles'],len(encoded),1])
        for label,src,dst,bad in BAD:
            if label == 'R-second':
                bad = chain('R', b'valid prefix',False,key)+bytes(256)
            elif label == 'B-inner-R':
                bad = chain('R', b'AB==',False,key)
            elif label == 'U-inner-ABR':
                bad = chain('ABR', b'\x00\xd8',False,key)
            elif label == 'R-to-U':
                bad = chain('R', b'\xff',False,key)
            try:
                chain(dst,chain(src,bad,True,key),False,key)
            except ValueError:
                pass
            else:
                raise ValueError(('oracle accepted', label))
            fixture.write_bytes(bad)
            reps = 16 if ('R' in src+dst) else 64
            for name,worker in workers.items():
                for mark in range(4):
                    met = worker.sample('reject', mark, src, dst, 0, reps, fixture, result)
                    if not met['valid']:
                        raise ValueError((label,name,mark,met))
                    wr.writerow([label,len(bad),src,dst,name,mark,reps,met['ns'],met['cycles'],met['wire'],1])
    for worker in workers.values():
        worker.close()


if __name__ == '__main__':
    main()
