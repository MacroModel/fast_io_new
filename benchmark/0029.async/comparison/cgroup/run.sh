#!/usr/bin/env bash
# Run one native build, test or measurement in the dedicated fast_io memory domain.
set -euo pipefail

fail() { echo "fast_io cgroup: $*" >&2; exit 125; }
(($#)) || fail 'a command is required'
root=/sys/fs/cgroup
unit=fastio8.slice
workers=fastio8-work.slice
job=fastio8-job.scope
high=12
limit=14
current=$(sed -n 's/^0:://p' /proc/self/cgroup)
if [[ $1 == --profile || ${current##*/} == fastio8-profile.scope ]]; then
    if [[ $1 == --profile ]]; then shift; fi
    job=fastio8-profile.scope
    high=10
    limit=12
fi
(($#)) || fail 'a command is required'
parent=$(systemctl --user show "$unit" --property=ControlGroup --value)
[[ $parent == /*/fastio8.slice && -f $root$parent/memory.max ]] || fail 'the configured fastio8.slice must be active'
base=$root$parent
gib=$((1024 ** 3))
[[ $(<"$base/memory.max") == $((16*gib)) && $(<"$base/memory.high") == $((14*gib)) &&
   $(<"$base/memory.swap.max") == 0 && $(<"$base/memory.oom.group") == 0 ]] || fail 'unexpected parent limits'
pool=$base/$workers
[[ -f $pool/memory.max && $(<"$pool/memory.max") == $((14*gib)) &&
   $(<"$pool/memory.high") == $((12*gib)) && $(<"$pool/memory.swap.max") == 0 &&
   $(<"$pool/memory.oom.group") == 0 ]] || fail 'unexpected aggregate worker limits'

check_worker() {
    [[ $current == "$parent/$workers/$job" ]] || fail 'payload was not placed in the fast_io work scope'
    local leaf=$root$current
    [[ $(<"$leaf/memory.max") == $((limit*gib)) && $(<"$leaf/memory.high") == $((high*gib)) &&
       $(<"$leaf/memory.swap.max") == 0 && $(<"$leaf/memory.oom.group") == 1 ]] || fail 'unexpected worker limits'
}

if [[ $current == "$parent/$workers/$job" ]]; then
    # Recursive invocations inherit the same job. Taking its lock again would deadlock.
    check_worker
    if [[ $1 == --enrolled ]]; then shift; fi
    (($#)) || fail 'a command is required'
    exec "$@"
fi
[[ ${1-} != --enrolled ]] || fail 'systemd did not enroll the process'
[[ $current != "$parent/$workers/fastio8-job.scope" ]] || fail 'request the profile budget at the outermost invocation'

# A shared lock outside the two job scopes serializes independent callers. The kernel
# charges every compiler subprocess and page-cache allocation to the same hierarchy.
runtime=${XDG_RUNTIME_DIR:?user runtime directory required}
exec 9>"$runtime/fastio8-job.lock"
flock -x 9
# Reserve 8 GiB for other host work even if the new worker reaches its hard limit.
available=$(awk '$1 == "MemAvailable:" {print $2}' /proc/meminfo)
[[ $available =~ ^[0-9]+$ ]] && (( available >= (limit+8) * 1024 * 1024 )) || fail 'insufficient host memory headroom'
# The persistent worker slice also bounds cache charged to retired job scopes.
# The user manager and the parent survive a worker OOM.
script=$(realpath -- "${BASH_SOURCE[0]}")
# Keep the lock in this waiting shell. Descendants can close arbitrary file descriptors.
status=0
systemd-run --user --scope --quiet --collect --unit="$job" --slice="$workers" \
    -p MemoryHigh="${high}G" -p MemoryMax="${limit}G" -p MemorySwapMax=0 -p OOMPolicy=kill \
    -- "$script" --enrolled "$@" 9>&- || status=$?
exit "$status"
