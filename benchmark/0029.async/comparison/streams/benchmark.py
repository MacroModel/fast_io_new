"""Measure independently verified round trips over local TCP, Unix streams and pairs of pipes."""
import argparse
import csv
import os
from pathlib import Path
import random
import shlex
import socket
import subprocess
import sys


def make_pair(kind):
    """Return the read and write descriptors for the server and the identical client."""
    if kind == "pipe":
        request_read, request_write = os.pipe()
        response_read, response_write = os.pipe()
        return (request_read, response_write), (response_read, request_write)
    if kind == "unix":
        server, client = socket.socketpair()
    else:
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            client = socket.create_connection(listener.getsockname())
            server, _ = listener.accept()
        for conn in (server, client):
            conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    peer, accepted = client.detach(), server.detach()
    return (accepted, accepted), (peer, peer)


def execute(server, peer, kind, count, size, repeats, issuer, driver):
    """Verify every exchange and keep file descriptor, process and timeout ownership local."""
    endpoints = [make_pair(kind) for _ in range(count)]
    accepted, participants = [tuple(fd for pair in group for fd in pair) for group in zip(*endpoints)]
    for fd in set(accepted):
        os.set_blocking(fd, False)
    control = tuple(map(int, os.environ["FAST_IO_BENCH_CONTROL"].split(","))) if "FAST_IO_BENCH_CONTROL" in os.environ else ()
    processes = []
    try:
        try:
            # The native and Go helpers count the 16 untimed warmup messages too.
            expected = (repeats + 16) * size
            echo = subprocess.Popen(
                ["taskset", "-c", issuer, *shlex.split(server), kind, str(expected), *map(str, accepted)],
                pass_fds=tuple(set(accepted)), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            )
            processes.append(echo)
            client = subprocess.Popen(
                ["taskset", "-c", driver, str(peer), str(size), str(repeats), *map(str, participants)],
                pass_fds=tuple(set(participants) | set(control)), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            )
            processes.append(client)
        finally:
            for fd in set(accepted) | set(participants):
                os.close(fd)
        result, problem = client.communicate(timeout=50)
        _, detail = echo.communicate(timeout=15)
        if client.returncode or echo.returncode:
            raise RuntimeError(f"peer={client.returncode} server={echo.returncode} {problem.strip()} {detail.strip()}")
        elapsed, p50, p95, p99 = map(float, result.strip().split(","))
        if elapsed <= 0 or p50 <= 0:
            raise ValueError(result)
        return elapsed, p50, p95, p99
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
            process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("peer", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("commands", nargs="+", help="engine=command prefix")
    parser.add_argument("--issuer", default="14")
    parser.add_argument("--driver", default="12")
    parser.add_argument("--rounds", default=7, type=int)
    parser.add_argument("--lanes", type=int, nargs="+", default=[1, 8])
    parser.add_argument("--transports", nargs="+", choices=["tcp", "unix", "pipe"], default=["tcp", "unix", "pipe"])
    parser.add_argument("--sizes", nargs="+", type=int, default=[64, 4096, 65536])
    parser.add_argument("--iterations", type=int)
    parser.add_argument("--allow-failure", action="append", default=[], metavar="ENGINE:TRANSPORT",
                        help="record an unsupported engine/transport on stderr and continue")
    args = parser.parse_args()
    rng = random.Random(168571)
    programs = [tuple(value.split("=", 1)) for value in args.commands]
    with args.output.open("w", newline="") as stream:
        out = csv.writer(stream)
        out.writerow(("round", "engine", "transport", "lanes", "payload_bytes", "iterations", "seconds",
                      "round_trips_per_second", "GiB_per_second_bidirectional", "p50_ns", "p95_ns", "p99_ns"))
        for turn in range(1, args.rounds + 1):
            for kind in args.transports:
                for count in args.lanes:
                    for size in args.sizes:
                        repeats = args.iterations or (8192 if size <= 4096 else 512)
                        order = programs.copy()
                        rng.shuffle(order)
                        for label, command in order:
                            try:
                                elapsed, p50, p95, p99 = execute(command, args.peer, kind, count, size, repeats,
                                                                   args.issuer, args.driver)
                            except (RuntimeError, subprocess.SubprocessError) as failure:
                                print(f"{turn} {label} {kind} {count} {size}: {failure}", file=sys.stderr, flush=True)
                                if f"{label}:{kind}" not in args.allow_failure:
                                    raise
                                continue
                            transfers = count * repeats
                            out.writerow((turn, label, kind, count, size, repeats, elapsed, transfers / elapsed,
                                          2 * size * transfers / (elapsed * 2**30), p50, p95, p99))
                            stream.flush()


if __name__ == "__main__":
    main()
