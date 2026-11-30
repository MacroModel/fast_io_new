#!/usr/bin/python3
"""Check and measure every ordered pair of valid finite plans using independent Python and Go oracles."""
import argparse
import base64
import csv
import hashlib
import itertools
import os
import random
import subprocess
import sys
import time
from functools import lru_cache
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

KEY = bytes(range(32))
IV = bytes.fromhex('456789ab0000000000000000fffffffc')
OAEP = padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
BASE = ['-'] + [''.join(k) for n in range(1, 5) for k in itertools.permutations('ABUR', n)
                if 'U' not in k or k.index('U') == 0 or k[k.index('U') - 1] == 'B']
PLANS = BASE + ['AA', 'BB', 'RR', 'ABA', 'ABBA', 'BUBU']
FIELDS = ['series', 'round', 'runtime', 'op', 'marks', 'source', 'dest', 'records', 'repeats',
          'logical_bytes', 'wire_bytes', 'elapsed_ns', 'actual_cycles', 'MiB_s', 'cycles_byte', 'Mrecords_s',
          'wire_sha256', 'valid']
METER_FIELDS = ['ns', 'cycles', 'valid', 'logical', 'wire']


@lru_cache(maxsize=32)
def plaintext(count):
    return ''.join(f'AABBB|CCCC|D::123 456 {100000 + i % 900000} 汉🙂\n' for i in range(count)).encode()


def one(kind, data, reverse, key):
    """Use independent, strict wire rules including canonical padding and surrogate validation."""
    if kind == 'A':
        obj = Cipher(algorithms.AES(KEY), modes.CTR(IV)).encryptor()
        return obj.update(data) + obj.finalize()
    if kind == 'B':
        if not reverse:
            return base64.b64encode(data)
        value = base64.b64decode(data, validate=True)
        if base64.b64encode(value) != data:
            raise ValueError('noncanonical Base64')
        return value
    if kind == 'U':
        source, dest = ('utf-16le', 'utf-8') if reverse else ('utf-8', 'utf-16le')
        return data.decode(source).encode(dest)
    width = 256 if reverse else 190
    if reverse and len(data) % width:
        raise ValueError('partial RSA frame')
    return b''.join(key.decrypt(data[i:i+width], OAEP) if reverse else key.public_key().encrypt(data[i:i+width], OAEP)
                    for i in range(0, len(data), width))


def chain(plan, data, reverse, key):
    if plan != '-':
        for k in (plan[::-1] if reverse else plan):
            data = one(k, data, reverse, key)
    return data


def cases(series):
    if series == 'exhaustive':
        for p in PLANS:
            for op in ('print', 'fmt'):
                for mark in (0, 2):
                    yield op, mark, '-', p, 4, 1
            for mark in (0, 1):
                yield 'scan', mark, p, '-', 4, 1
            for q in PLANS:
                for mark in range(4):
                    yield 'transmit', mark, p, q, 4, 1
        for op in ('to', 'fmt-to'):
            yield op, 0, '-', '-', 4, 1
    elif series == 'bulk':
        for plan in ('-', 'A', 'B', 'U', 'AB', 'UA', 'UAB', 'R', 'UABR'):
            rsa = 'R' in plan
            for op, marks in [('print', (0, 2)), ('fmt', (0, 2)), ('scan', (0, 1)), ('transmit', range(4))]:
                for mark in marks:
                    src = plan if op in ('scan', 'transmit') else '-'
                    dest = plan if op != 'scan' else '-'
                    yield op, mark, src, dest, (32 if rsa else 4096), (2 if rsa else 8)
        for op in ('to', 'fmt-to'):
            yield op, 0, '-', '-', 8192, 16
    elif series == 'smoke':
        for p in ('-', 'A', 'B', 'U', 'R', 'UABR', 'RBUA', 'ABBA', 'BUBU'):
            for op, marks in [('print', (0, 2)), ('fmt', (0, 2)), ('scan', (0, 1)), ('transmit', range(4))]:
                for mark in marks:
                    yield op, mark, p if op in ('scan', 'transmit') else '-', p if op != 'scan' else '-', 5, 1


class Worker:
    """Maintain one process per ABI or language while excluding command and fixture traffic from the PMU."""
    def __init__(self, path, key, cpu):
        self.p = subprocess.Popen(['taskset', '-c', str(cpu), path, key], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  text=True, env={**os.environ, 'MATRIX_CPU': str(cpu), 'GOMAXPROCS': '1'})
    def sample(self, op, mark, src, dst, count, reps, fixture, result):
        self.p.stdin.write(f'{op} {mark} {src} {dst} {count} {reps} {fixture} {result}\n')
        self.p.stdin.flush()
        line = self.p.stdout.readline().split()
        if len(line) != 5:
            raise RuntimeError(f'worker exit {self.p.poll()} on {op} {mark} {src} {dst} {count}')
        return dict(zip(METER_FIELDS, map(int, line)))
    def close(self):
        self.p.stdin.close()
        if self.p.wait() != 0:
            raise RuntimeError('worker did not exit successfully')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('work', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--series', choices=('exhaustive', 'bulk', 'smoke'), default='exhaustive')
    parser.add_argument('--rounds', type=int, default=1)
    parser.add_argument('--runtimes', default='std,hc,dual,go,python')
    parser.add_argument('--cpu', type=int, default=14)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    key_path = args.work/'key.pem'
    key = serialization.load_pem_private_key(key_path.read_bytes(), None)
    workers = {name: Worker(args.work/name, key_path, args.cpu) for name in args.runtimes.split(',')}
    @lru_cache(maxsize=None)
    def fixture(plan, n):
        path = args.work/f'fixture-{plan}-{n}.bin'
        path.write_bytes(chain(plan, plaintext(n), False, key))
        return path
    @lru_cache(maxsize=None)
    def expected_wire(plan, n):
        return chain(plan, plaintext(n), False, key)
    rng = random.Random(0xFA5710)
    result = args.work/'round-output'
    target = args.output/f'{args.series}.csv'
    rows = 0
    with target.open('w') as stream:
        writer = csv.DictWriter(stream, FIELDS)
        writer.writeheader()
        for round_id in range(args.rounds):
            batch = list(cases(args.series))
            rng.shuffle(batch)
            for op, mark, src, dst, n, reps in batch:
                names = list(workers)
                rng.shuffle(names)
                for name in names:
                    metric = workers[name].sample(op, mark, src, dst, n, reps, fixture(src, n), result)
                    physical = result.read_bytes()
                    payload = plaintext(n)
                    ok = metric['valid'] and len(physical) == metric['wire']
                    if op == 'transmit':
                        ok = ok and metric['logical'] == len(payload)
                    if op in ('print', 'fmt', 'transmit'):
                        if 'R' in dst:
                            ok = ok and chain(dst, physical, True, key) == payload
                        else:
                            ok = ok and physical == expected_wire(dst, n)
                    else:
                        ok = ok and not physical
                    if not ok:
                        raise ValueError((name, op, mark, src, dst, n, metric, physical[:60]))
                    logical = 0 if op in ('to', 'fmt-to') else len(payload)
                    volume = logical * reps
                    writer.writerow(dict(zip(FIELDS, [args.series, round_id, name, op, mark, src, dst, n, reps,
                        logical, len(physical), metric['ns'], metric['cycles'],
                        f"{volume * 1e9 / metric['ns'] / 2**20:.6f}" if volume else '',
                        f"{metric['cycles'] / volume:.6f}" if volume else '', f"{n * reps * 1000 / metric['ns']:.6f}",
                        hashlib.sha256(physical).hexdigest(), 1])))
                    rows += 1
                    if rows % 2048 == 0:
                        stream.flush()
                        print(args.series, rows, flush=True)
    for worker in workers.values():
        worker.close()
    print(args.series, rows, 'verified', flush=True)


if __name__ == '__main__':
    main()
