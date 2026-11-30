# Reproducing the Linux I/O benchmarks

The Linux report gives the workloads, measured time intervals, CPU budgets and quartiles. The library itself has no dependency on the comparison runtimes. Build the drivers in a private executable and fixture directory. All scripts that truncate files use their documented fixture names. [Results and methods](../../documents/performance.md)

For a pinned upstream performance comparison, the shared workloads cover segmented decimal conversion, string construction, and one- or eight-lane asynchronous scanning. [Upstream comparison fixtures](comparison/upstream-main/README.md)

## Public calls and numerical conversions

Run the following commands from the project root with C++20 and a native Linux compiler. The optional reference build uses fast_float 8.3.3 and Dragonbox 1.1.3. Set `FAST_FLOAT` and `DRAGONBOX` to their respective source checkouts. [fast_float](https://github.com/fastfloat/fast_float/releases/tag/v8.3.3) · [Dragonbox](https://github.com/jk-jeon/dragonbox/releases/tag/1.1.3)

```bash
bin=$(mktemp -d)
fixtures=$(mktemp -d)
p=benchmark/0029.async/comparison
flags=(-std=c++20 -O3 -g -march=native -fno-omit-frame-pointer -pthread -Iinclude -I"$p")
clang++ "${flags[@]}" "$p/acceptance/portable_operations.cc" -o "$bin/operations"
"$bin/operations" "$fixtures" 7 65536 1048576 16 all
clang++ "${flags[@]}" "$p/resident.cc" -o "$bin/resident"
"$bin/resident" print view await 524288
"$bin/resident" scan buffer get 524288
clang++ "${flags[@]}" "$p/numeric.cc" -o "$bin/numeric"
"$bin/numeric" signed-zero 11 32 16410
clang++ "${flags[@]}" -DFAST_IO_BENCH_NUMERIC_REFERENCES -I"$FAST_FLOAT/include" \
  -I"$DRAGONBOX/include" "$p/numeric.cc" "$DRAGONBOX/source/dragonbox_to_chars.cpp" -o "$bin/numeric-ref"
"$bin/numeric-ref" binary64 11 32 16410
```

`resident` accepts `print|scan`, `view|buffer`, `sync|get|await` and a record count. Its buffered device wraps the same in-process array. It checks every record after timing. Optional counter windows in these drivers take acknowledged perf control descriptors through `FAST_IO_BENCH_CONTROL`. [Counter window implementation](comparison/counter_window.h)

## Files, records and streams

The file harness verifies exact EOF, length and SHA-256. The record harness checks every output byte and its scanners validate the three fields. One issuer drives the default C++ recording path. `FAST_IO_BENCH_PER_LANE_ISSUER=1` gives each lane its own issuing thread. Pin all contestants to the same CPU set for a comparison. The examples below use P-core numbers from the report. Set them to physical cores from your machine.

```bash
clang++ "${flags[@]}" "$p/languages/copy.cc" -o "$bin/copy"
clang++ "${flags[@]}" "$p/languages/records/records.cc" -o "$bin/records"
go build -o "$bin/go-copy" "$p/languages/copy.go"
go build -o "$bin/go-records" "$p/languages/records/records.go"
python3 "$p/languages/run.py" "$fixtures" "$bin/copy.csv" \
  "fast_io=$bin/copy" "Go=env FAST_IO_BENCH_COPY_DESTINATION=read-write-existing $bin/go-copy" --gib 1 --rounds 7 --cpu 0,2,4,6,8,10,12,14
python3 "$p/languages/records/run.py" "$fixtures" "$bin/records.csv" \
  "one issuer=$bin/records" "issuer per lane=env FAST_IO_BENCH_PER_LANE_ISSUER=1 $bin/records" \
  "Go=$bin/go-records" --rounds 7 --cpu 0,2,4,6,8,10,12,14
clang++ "${flags[@]}" "$p/streams/echo.cc" -o "$bin/server"
clang++ "${flags[@]}" "$p/streams/peer.cc" -o "$bin/peer"
cc -O2 "$p/without.c" -o "$bin/without"
python3 "$p/streams/benchmark.py" "$bin/peer" "$bin/streams.csv" \
  "ring=$bin/server" "epoll=$bin/without ring $bin/server" --rounds 7 --issuer 4 --driver 6
```

The other language drivers use the same positional interface. Build Rust with `cargo build --release --locked --features byte-records` in its project directory and MoonBit with `moon build --target native --release` in its package. Node and Python take the appropriate source file directly. The Java drivers use virtual threads. [Language fixtures](comparison/languages) · [Echo servers](comparison/streams) · [Capability fallback modes](comparison/without.c)

For a first open-through-EOF copy, create `in-0` through `in-7`, each containing 8 MiB, in a private directory on ext4. Set `FAST_IO_BENCH_FIRST_COPY=1` and `FAST_IO_BENCH_COPY_DESTINATION=read-write-existing`. Run `copy_counters.py` twice with `--mib 8 --rounds 21 --drain-fixtures`, once with `--lanes 1` and once with `--lanes 8`. The driver creates empty destinations before launching each process, verifies every file and drains writeback after timing. [Fresh-process counter driver](comparison/copy_counters.py)

Stock trcrsired/fast_io uses its upstream API and Herbceptions-enabled compiler. Build with `-std=c++26 -fherbceptions`, the upstream include directory and the matching Herbceptions headers and runtime. The raw library comparator links liburing 2.14 and libuv 1.53.0. The socket comparator links libuv alone. [Upstream driver](comparison/upstream.cc) · [Library driver](comparison/reference.cc) · [Pinned upstream source](https://github.com/trcrsired/fast_io/tree/1660dc48b2b949d6b35558fa0b7e86fac44b43fc) · [Compiler](https://github.com/trcrsired/llvm-project/tree/herbceptions-wincall)

## Profiling and figures

Build with the same optimization and debug options used for throughput. Issue each collection separately, preserve the exact executable, and use the process filter on the exported report. When another process is the peer, pin it to a different core. CPU-wide counted cycles and sampled VTune clockticks have different scopes.

```bash
vt=/opt/intel/oneapi/vtune/2026.4/bin64/vtune
"$vt" -collect hotspots -knob sampling-mode=hw -result-dir "$bin/hot" -- "$bin/resident" print view await 8388608
"$vt" -collect uarch-exploration -result-dir "$bin/uarch" -- "$bin/resident" print view await 8388608
"$vt" -collect-with runsa -knob event-mode=os -knob enable-driverless-collection=true \
  -knob event-config=CPU_CLK_UNHALTED.THREAD:sa=80003,INST_RETIRED.ANY:sa=80003 \
  -result-dir "$bin/os" -- "$bin/resident" print view await 8388608
"$vt" -report hw-events -r "$bin/os" -group-by address -format csv
llvm-objdump --demangle --source --line-numbers --disassemble "$bin/resident" > "$bin/resident.asm"
python3 benchmark/0029.async/figures.py "$RESULTS_JSON" "$bin/figures"
```

For kernel source attribution, match the running kernel GNU build ID to the unstripped vmlinux and use the recorded boot's relocation. Set `RESULTS_JSON` to the summary generated by your local runs. Store the timing data, VTune databases, executables and test files in your scratch directory.
