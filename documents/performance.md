# Native Linux I/O measurements

The November 23 measurements cover current marked and ordinary operations, checked three-field records, first-copy ext4 transfer, observed conversion, UTF decoration and AES-GCM values. The historical measurements below retain their original interface and timing boundaries. [November 23 results](benchmarks/linux-native-20261123/README.md)

On Linux x86-64, buffered kernel-only `co_await print` delivered **185.4 million records/s** (5.394 ns/record). The frozen single-stage implementation delivered **175.1 million records/s** (5.710 ns/record). Across 31 paired runs the median time change was −5.65%, with a distribution-free interval of −7.68% to −2.66%. A raw descriptor took 583.887 ns/record against 580.924 ns/record. Its paired time increased by 0.25% (+0.05% to +0.62%). The intervals invert a two-sided sign test on within-pair ratios. With 31 pairs their nominal coverage is 97.06%.

## What the print benchmark measures

Each call writes 15 bytes, including a changing six-digit decimal field and a newline. The driver opens a named ext4 file, enables the timing window for the calls and final buffer flush, closes the file, then verifies every byte and checks EOF. Completion includes delivery to the Linux page cache. The measurement excludes disk durability. The raw case uses 1,048,576 calls per run. The buffered case uses 4,194,304. One issuing thread runs on a pinned performance core. A separate pass samples return and completion latency so clock reads do not affect throughput. The benchmark measures physical cycles charged to the issuer using a thread-local hardware event. Kernel worker time and CPU time on other threads are outside that count.

The two measured revisions used a single-stage file marker and an experimental kernel-only policy, respectively. In that experiment a buffered write that fit entirely in the available put area committed at issue and left the lower transport point `unused`. Today's interface selects the device at its position in `print`. A raw file exposes the start of its system operation, and a buffered device can also describe its buffer. The table reports the two historical revisions. [Current selection syntax](async.md) · [Benchmark source](../benchmark/0029.async/comparison/issuer.cc) · [File-state regression](../tests/0042.async/phase_status.cc)

| Device | Consumption | Old ns/record | New ns/record | Old issuer cycles/record | New issuer cycles/record |
|---|---|---:|---:|---:|---:|
| Raw descriptor | Synchronous | 226.691 | 227.814 | 1,247.879 | 1,251.004 |
| Raw descriptor | `get()` | 587.224 | 590.724 | 3,217.904 | 3,233.234 |
| Raw descriptor | `co_await` | 580.924 | 583.887 | 3,196.719 | 3,202.159 |
| Buffered file | Synchronous | 3.629 | 3.645 | 19.852 | 19.881 |
| Buffered file | `get()` | 5.026 | 4.758 | 27.775 | 26.228 |
| Buffered file | `co_await` | 5.710 | 5.394 | 17.888 | 29.559 |

For buffered `co_await`, issuer CPU time rose from 3.328 to 5.390 ns/record while median voluntary context switches fell from 52 to zero per 4,194,304 records. The buffer commits a record with available space on the issuer. A full buffer runs the required overflow to its return barrier and retains the result for the join. On a hit, the median sampled return/completion was 12/23 ns. At rollover it was 17,784/17,806 ns (old 11/19,411 ns). The raw descriptor returned in 22 ns and completed in 603 ns at the sampled median. The synchronous wall-time intervals for both devices include zero change. [Synchronous assembly fixture](../benchmark/0029.async/comparison/acceptance/compare_sync_assembly.py)

The native files were measured on Linux 6.17.0-29-generic, on an Intel Core i9-14900HX with Clang 23 development build `4c4c1db7`. VTune 2026.4's P-core figures for buffered output changed from 47.9% to 50.8% retiring, 9.5% to 6.9% front-end bound, 7.7% to 6.1% bad speculation and 34.9% to 36.2% back-end bound. The sampled integer spelling block multiplies by `0x68db9`, shifts the product and loads a digit pair. The Raptor Lake llvm-mca model gives 4.0 cycles per block in both binaries. Kernel cycle samples concentrate in `clear_page_erms` and `copy_user_generic`. Raw files also sampled ext4 inode checksumming in `crc32c_arch`. Hardware-event estimates and llvm-mca throughput describe different windows from the issuer's counted cycles per record. [Integer spelling](../include/fast_io_core_impl/integers/jeaiii_method.h)

For built-in decimal fields and const code-unit arrays, a compile-time bound lets the raw writer spell a short record in its own storage. Once the operation owns the complete spelling, it can write those bytes independently of the original arguments. A borrowed resource follows its provider's lifetime contract through the final join. The ordinary formatter handles the other field types and larger bounds. Across an additional 61 interleaved trials of this staging change, the median paired raw `co_await` time fell 0.60% and issuer cycles fell 0.52%. The time interval for `get()` spanned zero. [Capture and borrow lifetimes](async.md) · [Native staging path](../include/fast_io_freestanding_impl/async/operations.h) · [Ownership and character-domain checks](../tests/0042.async/bounded_native_print.cc)

## Workload coverage

The comparison drivers cover print, scan, transmit, synchronous conversion, numeric formats, character widths, nested transcoders, files and sockets. Numerical conversion, Unicode, character widths and the backend-specific microbenchmarks retain their earlier Linux measurements. The upstream scan adapter uses three single-field waits for a three-field record. Under pipe backpressure the upstream echo adapter returned `EAGAIN`; the network figure includes its successful socket measurements. [Comparison drivers](../benchmark/0029.async/comparison)

With one lane pinned to one P-core, fast_io printed 94.56 million three-field records/s and scanned 132.27 million/s. Go 1.26.8 printed 62.70 million/s with `AvailableBuffer` and 55.39 million/s with a reusable temporary slice. The first Go implementation appends the literals and decimal field directly into the writer's free space. The Tokio byte parser scanned 65.77 million records/s. Each implementation opened and closed its file inside the timed workload. [Go fixture](../benchmark/0029.async/comparison/languages/records/records.go) · [Go buffer implementation](https://go.dev/src/bufio/bufio.go) · [Rust fixture](../benchmark/0029.async/comparison/languages/rust/src/bin/records.rs)

For an existing ext4 inode with an 8 MiB payload and reused descriptors, the final single-lane median was 16.24 GiB/s for fast_io, 15.02 for liburing splice, 8.75 for liburing read/write, 6.40 for upstream fast_io and 5.98 for libuv. At eight lanes the respective rates were 6.01, 5.33, 4.06, 2.61 and 3.85 GiB/s. The independent comparison programs link the external libraries. The Linux fast_io backend issues its own system calls. [External providers](../benchmark/0029.async/comparison/reference.cc) · [Native Linux backend](../include/fast_io_hosted/async/uring.h)

### First copy into an empty ext4 file

Each fresh process opened a named source and an existing empty destination, copied to EOF and closed both descriptors. All implementations opened the destination read/write. File creation, target truncation, content verification and writeback between trials ran outside the counters. The one-lane batch moved 8 MiB. The eight-lane batch moved 64 MiB. The counters sum actual cycles on the selected P-cores during the window and can include other activity on those cores. Go uses `io.Copy` between `*os.File` values. Its Linux implementation tries a filesystem range copy. [Fixture](../benchmark/0029.async/comparison/copy_counters.py) · [Go Linux implementation](https://go.dev/src/os/zero_copy_linux.go)

| Exception configuration | One lane, GiB/s | One lane, cycles/byte | Eight lanes, GiB/s | Eight lanes, cycles/byte |
|---|---:|---:|---:|---:|
| Standard C++ | 4.688 | 0.981 | 11.331 | 1.386 |
| HC only | 4.587 | 0.980 | 11.367 | 1.162 |
| Standard C++ and HC | 4.735 | 0.976 | 11.200 | 1.335 |
| Both disabled | 4.700 | 0.971 | 11.180 | 1.308 |
| Go | 4.520 | 1.017 | 13.852 | 1.253 |

The standard C++ and Go batches used 8.23 and 8.53 million counted cycles at one lane, and 93.01 and 84.11 million at eight. Relative to Go, the median within-round change in C++ wall time was −5.11% with one lane (97.06% interval −9.40% to −0.51%) and +5.43% with eight (−3.35% to +16.05%). In the same campaign the old single-stage build reached 11.35 GiB/s at eight lanes. In the earlier 31-round campaign the adjacent multilevel build reached 17.44 and Go reached 17.57. The final aggregate retains both campaigns separately. An independent 31-round strategy comparison measured 17.10 GiB/s for the existing pipe path, 16.39 for a parallel empty-file range-copy candidate and 16.32 for Go. The release retains the pipe path. The eight-lane first-copy lead remains unproven.

### Compiler footprint and compatibility

The experiment built synchronous and asynchronous native `transmit` with GCC 11 through 17 and Clang 17 through 24. GCC 17 is the November 19 experimental build `af380319`. Clang 23 is trunk at `4c4c1db7`. Clang 24 is the Herbceptions fork at `21801429`. The four exception configurations use the same Clang 24 compiler. Each of the 18 configurations built both trees three times per operation, giving 216 compile-and-link runs. All 632 nonempty text sections in the separate synchronous value/operation controls had identical disassembly and relocations. [Assembly fixture](../benchmark/0029.async/comparison/acceptance/sync_value_codegen.cc)

The immediate multilevel reference is Git object `925520f58106ab419c9e00e59a0ba2628c058d8b`. Keeping the built-in policy assertions in the concept regression test avoids checking five character domains at every synchronous header import. The public policy constraint still validates each binding. Peak RSS fell in 17 of 18 synchronous configurations relative to that reference. Clang 23 fell from 322,900 to 306,236 KiB. The synchronous stripped ELF stayed the same size in all 18. Against the single-stage baseline, synchronous peak RSS was 1,124 to 20,088 KiB higher. [Concept regression](../tests/0042.async/phase_status.cc)

Decoding short transfer receipts on demand reduced asynchronous transmit's text section in all 18 configurations by 160 to 720 bytes relative to the immediate reference. Five stripped ELFs became smaller and 13 retained their size. Clang 23 fell from 37,832 to 37,032 bytes, compared with 34,984 for single-stage async. Relative to single-stage, ten stripped ELFs were larger and eight were equal. Asynchronous peak RSS fell relative to the immediate reference in 16 configurations. Compile-and-link wall time improved in six asynchronous configurations relative to that reference and increased in twelve. These data leave the across-version compile-time, RSS and ELF goals open.

Each of the Linux 2.6.18/glibc 2.3.6 and Linux 2.6.32/glibc 2.13 guests passed 8,192 cases. The native async suite exercises standard exceptions, HC alone, both enabled and both disabled. OpenSSL interoperability has separate coverage. A rejected authentication tag in the synchronous AEAD adapter terminates the pure-HC process. Its error helper uses the standard C++ throw channel when available. [Guest probe](../benchmark/0029.async/comparison/linux_guest.cc) · [AEAD error delivery](../include/fast_io_crypto/secure/protocol/openssl_common.h)

The 20 native async tests produced 212 passing test/configuration combinations including the forced Linux fallbacks, GCC, Clang, ASan/UBSan and the four exception configurations. Both compilers also built the freestanding probe with exceptions disabled. In two separate 900-second runs, the short native record test checked 686 million randomized cases across five character types, and the transfer test checked 291 million copies with independently varied input and output positions. Each transfer compared every advertised point before consumption and after moving the consumed operation, then read back the destination range. The OpenSSL integration suite passed all four CTest cases. [Native print regression](../tests/0042.async/bounded_native_print.cc) · [Transfer regression](../tests/0042.async/regular_files.cc)

The separate endpoint matrix crosses POSIX descriptors, C streams and C++ filebufs in both directions. Each of its nine ordered pairs runs at four sizes and with four element-transfer policies. The synchronous build also tests the byte interface. This yields 180 cells, 1,260 timing windows and 17,010 byte-verified copies. Each observation includes open, logical EOF and close. [Endpoint fixture](../benchmark/0029.async/comparison/acceptance/sync_transmit.cc)

### Issue, completion and peer progress

With all applicable points asynchronous, a memory-view print took 4.73 ns/record and charged 24.46 hardware cycles to the issuer, compared with 4.97 ns and 25.70 cycles for single-stage async. The synchronous control took 3.15 ns. Buffered file scan took 14.95 ns and 69.10 issuer cycles, compared with 14.35 ns and 66.57 cycles previously. Each run processed 1,048,576 verified records. A device's free space and the availability of a complete input field decide when the ordinary in-memory operation can finish without submitting an OS request. [Issuer benchmark](../benchmark/0029.async/comparison/issuer.cc)

For a 4,578,893-byte JSON document and a runnable peer on the same issuer, a shared immutable snapshot returned in 1.9 µs, completed in 7.04 ms and allowed a median per-run maximum peer gap of 1.27 ms. Direct Boost.JSON completed in 3.68 ms and occupied the issuer through that interval. Deep-copying the mutable source at issue took 9.28 ms to return and 20.63 ms to finish. The observed producer reached its first internal checkpoint after 9.2 µs. The graph and the ownership choice account for different costs. [Boost.JSON and async value fixture](../benchmark/0029.async/comparison/json_context.cc)

## Reproducing the print comparison

Use the frozen single-stage headers at Git object `d1a14db25a41fb9600eddc2b7e963adb5de37dd4`, the same compiler and standard library for both binaries, a scratch directory on ext4, and a writable result directory. The profile script builds with `-O3 -g -march=native -fno-omit-frame-pointer`. Its three VTune collections use hardware Hotspots, Microarchitecture Exploration, and OS-mode cycle and retired-instruction events. The ITT window surrounds the operations and final flush in each pass. Keep kernel relocation information and unaggregated addresses local. [Profile script](../benchmark/0029.async/comparison/acceptance/profile_kernel_print.sh) · [Paired timing script](../benchmark/0029.async/comparison/acceptance/kernel_print_pairs.py)

```sh
bash benchmark/0029.async/comparison/acceptance/profile_kernel_print.sh \
  "$BASELINE/include" "$RESULTS" "$EXT4_FIXTURE" "$CPU"
python3 benchmark/0029.async/comparison/acceptance/kernel_print_pairs.py \
  "$RESULTS/old-wall" "$RESULTS/new-wall" "$EXT4_FIXTURE" "$PAIRS" --cpu "$CPU"
python3 benchmark/0029.async/comparison/acceptance/sampled_print_blocks.py "$RESULTS"
python3 benchmark/0029.async/comparison/acceptance/resolve_print_kernel.py \
  "$RESULTS" "$VMLINUX" "$SYSTEM_MAP" "$BOOT_STEXT" "$PRIVATE_SYMBOLS"
python3 benchmark/0029.async/comparison/acceptance/summarize_kernel_print.py \
  "$PAIRS" "$RESULTS" "$PRIVATE_SYMBOLS" "$SUMMARY"
```
