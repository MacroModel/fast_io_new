"""Print a single checked measurement inside a profiler or gated counter window."""
from pathlib import Path
import sys

from benchmark import execute

program, peer, transport, count, size, iterations, issuer, driver = sys.argv[1:]
values = execute(program, Path(peer), transport, int(count), int(size), int(iterations), issuer, driver)
print(",".join(map(str, values)))
