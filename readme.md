# fast_io

fast_io is a header-only C++20 library for formatting, scanning, conversion and stream transfer. Devices expose capabilities through concepts. The same call can write into a memory range, fill a buffer or submit native I/O. The library includes a freestanding coroutine interface and hosted platform backends. [License](license.txt) · [API and examples](documents/async.md)

The optional OpenSSL 3 providers wrap connected duplex streams in TLS 1.3 and files or framed streams in authenticated AES-GCM records. The protocol engine also exposes its wire waits to an event loop. [Secure stream concepts and examples (中文)](documents/secure-protocols-zh.txt)

## Illustrations
### Output to `cstdout`
```cpp
#include <fast_io.h>

int main()
{
	::fast_io::io::print("Hello, fast_io world!\n");
	::fast_io::io::print(::fast_io::c_stdout(), "Equivalent to the function above\n");
}
```
### Output to `native stdout` (Unbuffered)
* on non-windows systems (fd): (int)1
* on win32 (handle): GetStdHandle(STD_OUTPUT_HANDLE)
* on nt (handle): RtlGetCurrentPeb()->ProcessParameters->StandardOutput
```cpp
#include <fast_io.h>

int main()
{
	::fast_io::io::print(::fast_io::out(), "Hello, fast_io world!\n");
}
```
### Memory-Mapped File
* Platforms that do not support memory mapping native_file_loader will read files into allocated space instead
```cpp
#include <fast_io.h>

int main()
{
	::fast_io::native_file_loader file_data{"text.txt"};
	// file_data satisfies ::std::ranges::contiguous_range
}
```
### Scan from `cstdin`
```cpp
#include <fast_io.h>

int main()
{
	int i;
	::fast_io::io::scan(i);
	// Equivalent to the function above
	::fast_io::io::scan(::fast_io::c_stdin(), i);
}
```
### Additional Samples

For up-to-date examples, refer to the [`examples/`](examples/) directories.

Outdated examples are retained [here](https://bitbucket.org/ejsvifq_mabmip/fast_io_deprecated)
though they might no longer be functional.

The i18n repository houses the i18n source files.

[https://bitbucket.org/ejsvifq_mabmip/fast_io_i18n](https://bitbucket.org/ejsvifq_mabmip/fast_io_i18n)

## F.A.Q.
### What does "fast" mean in fast_io?

Performance depends on the operands, device capabilities and workload. The native Linux report gives measured wall time, CPU cycles and competing implementations for each workload. [Linux measurements](documents/performance.md)

### What are the supported platforms, compilers...?

For a comprehensive list of supported elements and platform-specific usage instructions, consult [support.md](support.md).

### Have further questions?
You can ask questions on the [fast_io discord server](https://discord.gg/wYfh8kk)
or the QQ group: `801441303`.

## Documentation
Refer to either https://ewindy.gitee.io/fast_io_rst/index.html or https://gitee.com/qabeowjbtkwb/fast_io/wikis.

### Public headers

| Include | Use |
| --- | --- |
| `<fast_io.h>` and `<fast_io_device.h>` | Standard I/O, adapters, and native devices. |
| `<fast_io_crypto.h>` | Hash contexts and digest manipulators, AES and AES-CTR, and supplied-key AES-GCM manipulators. |
| `<fast_io_hosted_crypto.h>` | Hosted crypto, including native hash providers, Ed25519 and X25519, authenticated streams, and HPKE. |
| `<fast_io_crypto/secure/tls.h>` and `<fast_io_crypto/secure/tls_psk.h>` | Opt-in TLS providers. The certificate-based provider links OpenSSL. The external-PSK provider uses fast_io primitives. |
| `<fast_io_format/format.h>` | Compile-time format strings and their print and concat facades. |
| `<fast_io_unit/encoding.h>` | UTF and legacy wire encodings plus Base64. The narrower `utf.h` and `base64.h` in the same directory are available separately. |
| `<fast_io_unit/binary.h>`, `<fast_io_unit/decimal.h>`, and `<fast_io_unit/fp8.h>` | Optional floating-point interchange features. |
| `<fast_io_unit/protocol.h>` and `<fast_io_unit/protocol_async.h>` | Custom duplex byte protocols and their asynchronous transport driver. |

The RFC 8188 stream writer draws a fresh salt from the platform random source. HPKE sender setup uses that source to generate an ephemeral X25519 key. The stream decoder and established HPKE contexts process the supplied ciphertext or plaintext locally.

The certificate TLS client verifies the server's chain and DNS or IP identity during the handshake, using the selected CA file or OpenSSL's default verification paths. Supplying a client CA file to the server also requires a verified client certificate. An explicit handshake or the first nonempty application read or write can drive verification.

## Features
- Utilizing system calls directly, bypassing intermediary layers for enhanced efficiency.
- Embraces Unicode (UTF-8, UTF-16, UTF-32) with codecvt for GB18030 and UTF-EBCDIC (as these aren't properly addressed by libcs).
- Implements RAII for C `FILE*`, POSIX `fd`, and win32/NT `HANDLE`.
- Facilitates interoperation with `<cstdio>` and `<iostream>`.
- Minimizes misuse potential, unlike `std::endl`.
- Employs static I/O manipulators in lieu of format strings.
- Offers optional locale support.
- Implements stateless I/O manipulation.
- Maintains consistent error handling, favoring `exceptions` as the sole error reporting mechanism (excluding `std::error_code`, `std::system_error`, and redundant bounds checking).
- Accommodates freestanding mode.
- Incorporates Address Sanitizer code for memory safety.
- Provides support for Dynamic Instrumentation.
- Supports POSIX iconv for transcoding.
- Provides binary serialization for trivially copyable types and standard containers.
- Integrates seamlessly with C++ containers (e.g., `std::vector<fast_io::obuf_file>` is valid).
- Supplies basic/Lua/Python/etc. formatting (print, scan), omitting C and C++ due to security concerns.
- Native Handle Interface
- Exposes APIs for the internal implementation of `FILE*` and C++ streams.
- Abstains from using traits_type and EOF.
- Encompasses Dynamic Type Support
- Facilitates Multi-Process functionality
- Supports memory mapping
- Features debugging I/O (with optional GUI)
- Employs a round-trip floating-point algorithm
- Supports hash algorithms: intrinsic SHA-1, intrinsic HMAC-SHA1, intrinsic SHA-256, intrinsic HMAC-SHA256, SHA-512, HMAC-SHA512, as well as non-crypto hash algorithms like Jenkins Hash.
- Provides zlib compression/decompression
- Offers Filesystem capabilities
- OpenSSL BIO, Qt QFile, MFC CFile support

## I/O, asynchronous completion and parallel execution

| Namespace | Use | Example |
| --- | --- | --- |
| `fast_io::io` | Read, write, format, scan or transfer data. | `io::write_at(file, offset, data, size)` |
| `fast_io::mnp` | Mark the operand or field the operation should handle specially. Markers can be combined. | `mnp::async(mnp::parallel(pool, arena))` |
| `fast_io::async` | Invoke a callable, observe an asynchronous operation or join tasks. | `async::task<T>`, `async::invoke(fn)`, `async::wait_all(read1, read2)` |
| `fast_io::parallel` | Partition CPU work across threads and manage pools, schedulers and task groups. | `parallel::parallel_reduce(pool, range, initial, map, combine)` |

The sum of `[0, 100000)` fits in a 64-bit integer. The example passes a `parallel::blocked_range<std::size_t>` to the pool and returns that integer directly. The file example issues two reads at independent offsets and joins their completion. The memory example uses the same `io::write_at` in four execution modes. [Thread-pool sum](examples/0045.parallel/reduce.cc) · [Batched file reads](examples/0044.async/positioned_file.cc) · [Await sorting and write its result](examples/0044.async/sort_and_write.cc) · [Four ways to write at an offset](examples/0045.parallel/positioned_io.cc)

## Asynchronous I/O and transcoders

Mark an asynchronous provider where it appears in the call. A duplex device takes its direction from that position. A marked operation returns an awaitable. `to<T>(async(value))` converts a value with an asynchronous formatting provider. `inplace_to` can also mark its destination, and `concat_std` can mark individual fields. Ordinary calls retain their synchronous return types. Unsupported markers and invalid local indices are compile-time errors. [Operand selection and examples](documents/async.md)

```cpp
#include <fast_io.h>

void copy(char const *from, char const *to)
{
    ::fast_io::posix_file source{::fast_io::mnp::os_c_str(from), ::fast_io::open_mode::in};
    ::fast_io::posix_file sink{::fast_io::mnp::os_c_str(to), ::fast_io::open_mode::out};
    using ::fast_io::mnp::async;
    ::fast_io::io::transmit(async(source), async(sink)).get();
}
```

Either endpoint can carry its own marker. On Linux, a compatible raw file pair can transfer bytes inside the kernel. A stream transcoder transforms the bytes crossing its endpoint, including bytes from successive fields. A value manipulator such as `mnp::leb128_put` or `mnp::aes128_gcm_encode` supplies the representation of one field. Structural manipulators such as `mnp::cond` and `mnp::pack` tell the operation which fields to emit and in what order. [Operation and lifetime contracts](documents/async.md) · [Dispatch and correctness](documents/async-strategy.md) · [Authenticated fields and stream records](documents/secure-protocols-zh.txt)

## Benchmarks

On an Intel Core i9-14900HX, one buffered file stream processed 47.77 million three-integer records/s with marked `print` and 45.55 million with marked `scan`. The same run measured Go at 31.60 and 6.20 million, and Rust/Tokio at 19.74 and 28.54 million. The previous fast_io snapshot reached 48.48 and 45.29 million. The linked report includes submission latency, issuer CPU time, completion time and eight-stream measurements. [Linux results and measurement boundaries](documents/benchmarks/linux-native-20261123/README.md)

A returning conversion with an observed coroutine suspension took 116.16 core cycles and 21.90 ns in fast_io. A pinned Rust future took 119.33 cycles and 21.86 ns. A fresh-process 8 MiB ext4 copy reached 5.510 GiB/s in fast_io async and 5.366 GiB/s in Go on one lane. The eight-lane ordering changed between two independent windows. [Conversion, file transfer and transcoder measurements](documents/benchmarks/linux-native-20261123/README.md)

## Credits

The creation and development of this project were made possible thanks to the valuable contributions of various open-source projects. The following projects contributed algorithms, design references or platform knowledge.

|Project          | Url
|-----------------|-----------------------------------------
|Grisu-Exact      |https://github.com/jk-jeon/Grisu-Exact
|Ryu              |https://github.com/ulfjack/ryu
|SHA-Intrinsics   |https://github.com/noloader/SHA-Intrinsics
|SHA1             |https://github.com/vog/sha1
|UTF-utils        |https://github.com/BobSteagall/utf_utils
|jenkins-hash-java|https://github.com/vkandy/jenkins-hash-java
|md5              |https://github.com/JieweiWei/md5
|ReactOS          |https://github.com/reactos/reactos
|dirent_h         |https://github.com/win32ports/dirent_h
|GNU C library    |https://www.gnu.org/software/libc/
|GNU Newlib       |https://sourceware.org/newlib/
|Dragonbox        |https://github.com/jk-jeon/dragonbox
|JEAIII           |https://github.com/jeaiii/itoa
|Crypto++         |https://github.com/weidai11/cryptopp
|MyItoA           |https://gitee.com/xjkp2283572185/MyStd
