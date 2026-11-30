"""Copy independent regular files with the Linux kernel offload in asyncio's executor."""
import asyncio
import os
import sys
import time


def lane(directory, i):
    with open(f"{directory}/in-{i}", "rb", buffering=0) as source, open(
        f"{directory}/out-{i}", "r+b", buffering=0
    ) as sink:
        while os.copy_file_range(source.fileno(), sink.fileno(), 0x7FFFF000):
            pass


async def main(directory, lanes, iterations):
    async def batch():
        await asyncio.gather(*(asyncio.to_thread(lane, directory, i) for i in range(lanes)))

    await batch()
    start = time.perf_counter()
    for _ in range(iterations):
        await batch()
    print(time.perf_counter() - start)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], int(sys.argv[2]), int(sys.argv[3])))
