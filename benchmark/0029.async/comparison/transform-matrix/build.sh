#!/usr/bin/env bash
# Build the same entry points under each exception ABI and compile the Go oracle independently.
set -euo pipefail
m=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(git -C "$m" rev-parse --show-toplevel)
cd "$root"
work=${1:?pass a work directory for binaries and test-only keys}
mkdir -p "$work"
umask 077
export TMPDIR="$work" GOCACHE="$work/go-cache"
if [[ ! -s $work/key.pem ]]; then
    openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$work/key.pem" 2>"$work/keygen.log"
fi
hc=.tmp/async/build/herb-clang/bin/clang++
runtime=.tmp/async/build/herb-runtime/libherbceptions.a
flags=(-std=c++26 -O3 -g1 -march=native -Iinclude -I.tmp/async/third_party/llvm_herbceptions/libherbceptions/include -pthread)
for abi in std hc dual; do
    case $abi in
        std) eh=(-fexceptions); lib=();;
        hc) eh=(-fno-exceptions -fherbceptions); lib=("$runtime");;
        dual) eh=(-fexceptions -fherbceptions); lib=("$runtime");;
    esac
    "$hc" "${flags[@]}" "${eh[@]}" "$m/matrix.cc" "${lib[@]}" -lcrypto -o "$work/$abi" >"$work/build-$abi.log" 2>&1
done
CGO_ENABLED=1 go build -o "$work/go" "$m/oracle.go"
cc -O2 -shared -fPIC "$m/meter.c" -o "$work/meter.so"
ln -sfn "$m/oracle.py" "$work/python"
