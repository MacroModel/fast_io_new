# Native I/O acceptance

## Transfer contract

The element and byte interfaces each look for an exact whole-transfer customization after resolving stream references and locks. The byte interface permits any character types on raw POSIX observers. The element interface uses the kernel copy specialization for one-byte elements. Larger elements remain subject to their normal alignment, partial-unit and EOF rules.

The native Linux strategy admits separate regular files with a positive source size. Size selects a strategy. Actual read or kernel completion establishes EOF. An empty destination and a substantial source on an ext-family filesystem can use a private pipe. The first successful move into the pipe advances the input by the number of bytes moved. Every successful drain advances the destination and the public count by its reported completion. At every boundary the pipe contains exactly the source prefix consumed minus the destination prefix committed. After a rejected drain, the implementation writes the pending suffix before it reads the source again. An empty pipe can be reused, and a nonempty one is discarded on an unrecoverable write error.

An ordinary file pair can use `copy_file_range`, `sendfile` and eventually read/write at the current positions. An actual zero-byte read checks a zero result from the range copy. Failed capability probes and `ENOSYS` select the next available method. The file strategy can use the same kernel loop on a synchronous caller and on a coroutine worker.

Transcoders retain their stream protocols. A codec may make the same external bytes after multiple stages, yet each stage may consume a different number of bytes, report a failure, or produce a terminal sequence. Kernel offload requires an exact customization that preserves all those observations. The four-stage workload exercises two input expansions and two output contractions. The benchmark checks the complete output hash after the transcoders finish. File buffering, append mode and terminal state remain separate inputs to the dispatch.

## Windows release families

The native version query groups NT 5.x and NT 6.0 as NT5, Windows 7 through Windows 8.1 as NT7, and Windows 10 and later as NT10. The last group also needs an export check for each optional I/O ring entry point. The PE loader imports the stable ntdll entry points. These resolve the optional functions once at runtime. Raw wrappers return `STATUS_NOT_IMPLEMENTED` when their entry point is missing. [Microsoft's public I/O ring creation requirements](https://learn.microsoft.com/en-us/windows/win32/api/ioringapi/nf-ioringapi-createioring)

The original stream cursor belongs to the native file handle. Native NT I/O rings take explicit offsets and can reject a current-position sentinel. The generic sequential coroutine continues to use NT completion semantics, with an operation event on potentially asynchronous handles. A synchronous handle's open mode permits omission of that event. The Windows 9x wait adapter is selected separately at compilation.

## AES assumptions

The x86 key expansion applies AESENCLAST to four copies of the same column and a zero round key. ShiftRows leaves this arrangement unchanged. Each output column therefore holds SubWord of that input word. The portable SubWord computes the AES S-box with a fixed Boolean circuit and public bit positions. The inverse routine composes inverse affine transforms with the same circuit. Both paths select every memory address and control-flow transition independently of the key bytes. Timing of a particular compiler and microarchitecture remains a separate measurement. [FIPS 197](https://csrc.nist.gov/pubs/fips/197/final) [Boyar and Peralta](https://eprint.iacr.org/2009/191.pdf)

CTR confidentiality requires a fresh, nonoverlapping sequence of counter blocks for each key. The wide path accepts a complete vector group only where the low 64 bits can advance without crossing a carry. The portable tail handles partial blocks and arbitrary carries, including in-place operation. Authentication must come from the surrounding protocol. [NIST SP 800-38A](https://csrc.nist.gov/pubs/sp/800/38/a/final)

## Workloads and verification

- `portable_operations.cc` runs the four public entry points from named-file fixtures and in-memory views. It covers `print` and `fmt::print`, buffered and transcoded `scan`, all four `transmit` mark placements and synchronous decimal `to`. The native Linux fixture emits 105 cells per round. The independent checks compare formatted bytes, exact EOF, all scanned values and the entire transfer result. Each transfer row records its repetition count and the physical byte totals at each endpoint. The published time chart uses 1 MiB of logical payload per copy. Other operations count records or conversions.
- `sync_transmit.cc` runs every ordered desktop file-wrapper pair available in the build and checks complete content. The default build rotates pre-read, prefix, append and byte-interface flags with mode 16. Separate builds with `FAST_IO_ACCEPTANCE_ASYNC_MARKS` set to 1, 2 or 3 mark the input, output or both. These builds rotate the same cursor and append flags through the public element operation. `sync_matrix.py` interleaves providers on fixed-size fixtures. Pass `--element-only NAME` for each asynchronous provider to measure its element API alongside both synchronous entry points.
- `sync_copy.cc` supplies the raw, userspace and four-stage copy engines to `../copy_counters.py`. `FAST_IO_BENCH_EXISTING_EMPTY_OUTPUT` opens the already-cleared destination for read/write. The default uses the ordinary truncating output open. Compare with a reference using equivalent flags. The driver can flush verified fixtures outside the counted window.
- The language drivers in `../languages` can match destination access on the same fixture. Use `FAST_IO_BENCH_COPY_DESTINATION=read-write-existing` with the default C++ build. For a write-only open or create, compile C++ with `FAST_IO_BENCH_COPY_WRITE_ONLY` and set `FAST_IO_BENCH_COPY_DESTINATION=write-only-create` for Go. The default Go driver opens an existing destination write-only. Precreate and clear targets outside timed first-copy windows.
- `windows_nt.cc` checks release classification, optional exports and native coroutine print, transmit and buffered scan. The Windows sync matrix also exercises CRT and C++ filebuf adapters.
- `crypto_kat.cc` and `nist_vectors.py` check downloadable NIST vector suites. `crypto.cc` compares seeded random hash and cipher inputs against OpenSSL, including split CTR calls and counter carry. `crypto_perf.cc` times both implementations and checks the returned bytes. [NIST CAVP](https://csrc.nist.gov/projects/cryptographic-algorithm-validation-program)

From the repository root, compile the portable fixture with the target's C++20 compiler. Pass a private writable directory. The runner removes the fixture files after the last round. `all` runs the complete matrix. `print`, `scan`, `transmit` and `to` select individual groups.

```sh
d=benchmark/0029.async/comparison/acceptance
c++ -std=c++20 -O3 -Iinclude -pthread "$d/portable_operations.cc" -o portable-operations
./portable-operations "$scratch" 7 175000 8388608 2 all > portable.csv

for mark in 0 1 2 3; do
    c++ -std=c++20 -O3 -Iinclude -pthread -DFAST_IO_ACCEPTANCE_ASYNC_MARKS="$mark" \
        "$d/sync_transmit.cc" -o "file-pairs-$mark"
done
./file-pairs-3 "$scratch" 0 1048583 0 32
```

## Linux hardware profiles

The scenario driver builds the native issuer and copy fixtures with debug information. It runs hardware Hotspots, Microarchitecture Exploration and OS-mode events in separate ITT windows. The memory-view fixture prepares writable memory before entering the window. Interrupts and scheduler work may still produce OS samples there. The copy fixture checks all eight output files after each profile.

```sh
bash "$d/profile_linux_scenarios.sh" "$RESULTS" "$EXT4_SCRATCH"
python3 "$d/resolve_print_kernel.py" "$RESULTS" "$VMLINUX" "$SYSTEM_MAP" "$BOOT_STEXT" "$PRIVATE_SYMBOLS"
python3 "$d/summarize_scenarios.py" "$RESULTS" "$PRIVATE_SYMBOLS" "$SUMMARY"
```

The resolver checks the running kernel's build ID before it maps addresses. The summary records symbol names, source lines, sampled instructions and estimated event counts. Its llvm-mca throughput is a model for a straight-line basic block of the measured user executable. Hardware cycles per operation come from the independent counter windows.
