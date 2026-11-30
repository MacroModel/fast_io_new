# fast_io native benchmark memory budget

The Linux benchmark host runs fast_io under the user manager's `fastio8.slice`. Its original unit name identifies the same cgroup after the in-place increase from 8 to 16 GiB. The units start on demand for each task. Both are static units with no installation target. The kernel charges file cache, anonymous pages and descendants to this hierarchy.

| Scope | Reclaim threshold | Hard limit | Swap |
| --- | ---: | ---: | ---: |
| `fastio8.slice` | 14 GiB | 16 GiB | 0 |
| `fastio8-work.slice` | 12 GiB | 14 GiB | 0 |
| `fastio8-job.scope` | 12 GiB | 14 GiB | 0 |
| `fastio8-profile.scope` | 10 GiB | 12 GiB | 0 |

The persistent work slice also accounts for cache left behind by earlier scopes. Its maximum leaves 2 GiB of headroom in the parent. The profiling cap leaves a further 2 GiB in the work slice. Each active job uses `OOMPolicy=kill`. On a leaf OOM the kernel kills the job's processes together. The launcher keeps its lock outside the job. Builds and profiles queue on the same lock and nested calls inherit the enclosing scope.

Install the units in the user manager and run from this directory.

```sh
install -D -m 644 -t "$HOME/.config/systemd/user" fastio8.slice fastio8-work.slice
systemctl --user daemon-reload
systemctl --user start fastio8.slice fastio8-work.slice
./run.sh c++ --version
./run.sh --profile /opt/intel/oneapi/vtune/latest/bin64/vtune -version
./run.sh /usr/bin/python3 check_oom.py
systemctl --user stop fastio8-work.slice fastio8.slice
```

The launcher verifies the actual limits in cgroupfs before executing the payload. It requires 22 GiB of host `MemAvailable` for a regular job and 20 GiB for a profile. This reserves 8 GiB at admission if the new job grows to its hard limit and other host activity stays steady. Linux applies `memory.high` through reclaim and throttling. The hard limit determines the memory cgroup in which an allocation can trigger OOM. [Kernel memory controller](https://docs.kernel.org/admin-guide/cgroup-v2.html#memory)

The proof starts two disposable processes in a 32 MiB scope. The observer verifies their membership and limits before permitting the allocation. It checks both process deaths, the kernel's named OOM domain, the surviving parent inode and the local OOM counters at both enclosing levels. It uses 32 MiB for both thresholds so throttling cannot postpone the test of the hard limit. Both runs reported `CONSTRAINT_MEMCG` at the test leaf. The parent kept inode 20589 across the resize.
