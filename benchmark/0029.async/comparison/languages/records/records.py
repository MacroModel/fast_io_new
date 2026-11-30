"""Format and parse complete ASCII records in asyncio executor tasks with buffered files."""
import asyncio
import os
from pathlib import Path
import sys
import time


def lane(mode, directory, index, count):
    if mode == "print":
        with (directory / f"out-{index}").open("wb", buffering=131072) as sink:
            for i in range(count):
                sink.write(b"123 %d 456\n" % (100000 + i % 900000))
    else:
        records = 0
        with (directory / f"in-{index}").open("rb", buffering=131072) as source:
            for line in source:
                a, b, c = map(int, line.split())
                if (a, b, c) != (123, 100000 + records % 900000, 456):
                    raise ValueError(line)
                records += 1
        if records != count:
            raise ValueError(records)


async def main(mode, directory, lanes, count, repeats):
    async def batch():
        if not os.environ.get("FAST_IO_BENCH_PHASES"):
            await asyncio.gather(*(asyncio.to_thread(lane, mode, directory, i, count) for i in range(lanes)))
            return
        issuer, process, start = time.thread_time_ns(), time.process_time_ns(), time.perf_counter_ns()
        jobs = [asyncio.create_task(asyncio.to_thread(lane, mode, directory, i, count)) for i in range(lanes)]
        returned = time.perf_counter_ns()
        await asyncio.gather(*jobs)
        end = time.perf_counter_ns()
        print("phase", returned-start, end-start, time.thread_time_ns()-issuer, time.process_time_ns()-process, sep=",")
    await batch()
    start = time.perf_counter()
    for _ in range(repeats):
        await batch()
    print(time.perf_counter() - start)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], Path(sys.argv[2]), *map(int, sys.argv[3:])))
