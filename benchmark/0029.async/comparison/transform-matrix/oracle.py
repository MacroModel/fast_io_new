#!/usr/bin/python3
"""Implement the same wire transforms with asyncio, cryptography and Python's strict standard codecs."""
import asyncio
import ctypes as ct
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from run import chain


def print_records(count, formatter):
    if formatter:
        return ''.join('{}{}|{}|{}{}{} {} {} {}\n'.format('AA', 'BBB', 'CCCC', 'D', '::', 123, 456,
            100000 + i % 900000, '汉🙂') for i in range(count)).encode()
    return b''.join(b'AABBB|CCCC|D::123 456 ' + str(100000 + i % 900000).encode() +
                    ' 汉🙂\n'.encode() for i in range(count))


def scan_records(data, count):
    lines = data.splitlines(keepends=True)
    if len(lines) != count:
        return False
    for i, line in enumerate(lines):
        a = line[:2]
        b, c, rest = line[2:].split(b'|')
        d = rest[:3]
        x, y, z, tail = rest[3:].split(b' ')
        if (a, b, c, d, int(x), int(y), int(z), tail) != (
                b'AA', b'BBB', b'CCCC', b'D::', 123, 456, 100000 + i % 900000, '汉🙂\n'.encode()):
            return False
    return True


async def operation(op, mark, src, dst, n, physical, key):
    async def invoke(bit, fn):
        return await asyncio.to_thread(fn) if mark & bit else fn()
    if op in ('print', 'fmt'):
        return await invoke(2, lambda: chain(dst, print_records(n, op == 'fmt'), False, key)), True, 0
    if op in ('scan', 'transmit', 'reject'):
        data = await invoke(1, lambda: chain(src, physical, True, key))
        if op == 'scan':
            return b'', scan_records(data, n), 0
        def emit():
            return chain(dst, data, False, key) if dst != '-' else memoryview(data).tobytes()
        return await invoke(2, emit), True, len(data)
    valid = True
    for i in range(n):
        number = 1000 + i % 1000
        text = '{}{}{}'.format(1, 23, number) if op == 'fmt-to' else '123' + str(number)
        valid &= int(text) == 1231000 + i % 1000
    return b'', valid, 0


class MatrixMeasurement(ct.Structure):
    """Matches the benchmark meter's per-row C measurement state."""
    _fields_ = [('ns', ct.c_uint64), ('enabled', ct.c_uint64), ('running', ct.c_uint64)]


async def main():
    key_path = Path(sys.argv[1])
    key = serialization.load_pem_private_key(key_path.read_bytes(), None)
    meter = ct.CDLL(str(key_path.parent / 'meter.so'))
    meter.transform_meter_begin.argtypes = [ct.c_int]
    meter.transform_meter_begin.restype = MatrixMeasurement
    meter.transform_meter_end.argtypes = [ct.c_int, ct.POINTER(MatrixMeasurement)]
    meter.transform_meter_end.restype = ct.c_uint64
    fd = meter.transform_meter_open()
    for line in sys.stdin:
        op, mark, src, dst, n, repetitions, fixture, result = line.split()
        mark, n = int(mark), int(n)
        physical = Path(fixture).read_bytes()
        valid = True
        wire, logical = b'', 0
        measurement = meter.transform_meter_begin(fd)
        for _ in range(int(repetitions)):
            try:
                wire, ok, logical = await operation(op, mark, src, dst, n, physical, key)
                valid &= ok and op != 'reject'
            except (ValueError, UnicodeError):
                valid &= op == 'reject'
        cycles = meter.transform_meter_end(fd, ct.byref(measurement))
        Path(result).write_bytes(wire)
        print(measurement.ns, cycles, int(valid), logical, len(wire), flush=True)
    os.close(fd)


if __name__ == '__main__':
    asyncio.run(main())
