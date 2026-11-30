"""Give a benchmark or profiler a bounded Linux pipe and verify all records on a separate core."""
import argparse
import fcntl
import os
from pathlib import Path
import subprocess
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reader", required=True)
    parser.add_argument("--records", type=int, default=16000)
    parser.add_argument("--capacity", type=int, default=4096)
    parser.add_argument("--cpu", type=int, default=2)
    parser.add_argument("--reader-cpu", type=int, default=4)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not command or args.records < 1:
        parser.error("supply a writer command and a positive record count")
    with tempfile.TemporaryDirectory() as tmp:
        name = Path(tmp) / "stream"
        os.mkfifo(name, 0o600)
        # Keep the FIFO open while a profiler starts its target. This descriptor never writes.
        keeper = os.open(name, os.O_RDWR | os.O_NONBLOCK)
        try:
            if fcntl.fcntl(keeper, fcntl.F_SETPIPE_SZ, args.capacity) != args.capacity:
                raise RuntimeError("unexpected pipe capacity")
            with open(name, "rb", buffering=0) as source:
                reader = subprocess.Popen(["taskset", "-c", str(args.reader_cpu), args.reader,
                                           str(source.fileno()), str(args.records)], pass_fds=(source.fileno(),))
            try:
                subprocess.run(["taskset", "-c", str(args.cpu), *command, str(name), str(args.records)], check=True)
            finally:
                os.close(keeper)
                keeper = None
                if reader.wait(timeout=30):
                    raise RuntimeError("reader rejected the delivered stream")
        finally:
            if keeper is not None:
                os.close(keeper)


if __name__ == "__main__":
    main()
