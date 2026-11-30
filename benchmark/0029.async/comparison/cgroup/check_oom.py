"""Exercise a 32 MiB child of the fast_io worker slice and verify the surviving hierarchy."""

import json
import os
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import time


def events(group, name):
    """Read local or hierarchical counters from one kernel snapshot."""
    return {key: int(value) for key, value in
            (row.split() for row in (group / name).read_text().splitlines())}


def wait_for(path):
    """Bound the handshake so a failed enrollment never launches the allocation."""
    deadline = time.monotonic() + 10
    while not path.exists():
        if time.monotonic() >= deadline:
            raise RuntimeError(f"timed out waiting for {path.name}")
        time.sleep(0.01)


def victim(directory):
    """Touch a bounded anonymous mapping only after the observer verifies the hard limit."""
    import resource
    path = Path("/proc/self/cgroup").read_text().strip()
    leaf = Path("/sys/fs/cgroup") / path.removeprefix("0::/")
    if not path.endswith("/fastio8.slice/fastio8-work.slice/fastio8-oom-proof.scope") or (
            leaf / "memory.max").read_text().strip() != str(32 << 20):
        raise RuntimeError("the victim needs its dedicated 32 MiB scope")
    resource.setrlimit(resource.RLIMIT_AS, (128 << 20, 128 << 20))
    sibling = os.fork()
    if sibling == 0:
        time.sleep(30)
        os._exit(0)
    (directory / "pids").write_text(f"{os.getpid()} {sibling}")
    (directory / "ready").touch()
    wait_for(directory / "go")
    data = bytearray(48 << 20)
    for address in range(0, len(data), 4096):
        data[address] = 1
    raise RuntimeError("the bounded allocation unexpectedly completed")


def verify():
    """Use pidfds, kernel counters and cgroup inodes to distinguish child OOM from host OOM."""
    root = Path("/sys/fs/cgroup")
    where = Path("/proc/self/cgroup").read_text().strip().removeprefix("0::/")
    observer = root / where
    pool, parent = observer.parent, observer.parent.parent
    if (observer.name, pool.name, parent.name) != ("fastio8-job.scope", "fastio8-work.slice", "fastio8.slice"):
        raise RuntimeError("run the probe through cgroup/run.sh")
    before = events(parent, "memory.events.local")
    pool_before = events(pool, "memory.events.local")
    descendants = events(parent, "memory.events")
    inode = parent.stat().st_ino
    host_since = f"@{time.time():.6f}"
    name = "fastio8-oom-proof.scope"
    proof = pool / name
    with tempfile.TemporaryDirectory() as work:
        directory = Path(work)
        with subprocess.Popen([
            "systemd-run", "--user", "--scope", "--quiet", "--collect", f"--unit={name}",
            "--slice=fastio8-work.slice", "-p", "MemoryHigh=32M", "-p", "MemoryMax=32M",
            "-p", "MemorySwapMax=0", "-p", "OOMPolicy=kill", "--", sys.executable, "-I", "-S",
            str(Path(__file__).resolve()), "--victim", work,
        ]) as process:
            wait_for(directory / "ready")
            settings = {key: int((proof / key).read_text()) for key in
                        ("memory.max", "memory.high", "memory.swap.max", "memory.oom.group")}
            if tuple(settings.values()) != (32 << 20, 32 << 20, 0, 1):
                raise RuntimeError("invalid proof scope limits")
            pids = list(map(int, (directory / "pids").read_text().split()))
            if set(pids) != set(map(int, (proof / "cgroup.procs").read_text().split())):
                raise RuntimeError("unexpected process in proof scope")
            poller = select.poll()
            descriptors = [os.pidfd_open(pid) for pid in pids]
            try:
                for fd in descriptors:
                    poller.register(fd, select.POLLIN)
                (directory / "go").touch()
                status = process.wait(timeout=15)
                if status not in (-9, 137) or len(poller.poll(1000)) != len(descriptors):
                    raise RuntimeError(f"expected both proof processes to be killed, got {status}")
            finally:
                for fd in descriptors:
                    os.close(fd)
    local = events(parent, "memory.events.local")
    pool_local = events(pool, "memory.events.local")
    tree = events(parent, "memory.events")
    delta = {key: tree[key] - count for key, count in descendants.items()}
    for key in ("oom", "oom_kill", "oom_group_kill"):
        if local[key] != before[key] or pool_local[key] != pool_before[key] or delta[key] < 1:
            raise RuntimeError(f"unexpected OOM domain for {key}")
    if delta["oom_kill"] < len(pids) or inode != parent.stat().st_ino:
        raise RuntimeError("the parent changed or a victim was missing")
    subprocess.run(["systemctl", "--user", "--quiet", "is-active", parent.name, pool.name], check=True)
    logs = subprocess.check_output(["journalctl", "-k", "-b", "--since", host_since, "--no-pager",
                                    "-o", "cat", "-g", "oom-kill:constraint="], text=True).splitlines()
    if any("global_oom" in line for line in logs) or not any(
            "CONSTRAINT_MEMCG" in line and f"oom_memcg=/{proof.relative_to(root)}," in line for line in logs):
        raise RuntimeError("kernel journal did not confirm a local kill")
    print(json.dumps(dict(boot_id=Path("/proc/sys/kernel/random/boot_id").read_text().strip(),
                          parent=str(parent), parent_inode_before=inode, parent_inode_after=parent.stat().st_ino,
                          parent_local_before=before, parent_local_after=local, pool_local_before=pool_before,
                          pool_local_after=pool_local, hierarchical_delta=delta, settings=settings,
                          victim_pids=pids, returncode=status, kernel=logs), indent=2))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--victim":
        victim(Path(sys.argv[2]))
    else:
        verify()
