# `fast_io_driver` — Glass - Isolated Drivers & `fast_io::yyjson` User Manual

All headers under `include/fast_io_driver/` follow **strict glass isolation**: they introduce zero symbols, macros, or compile-time overhead unless explicitly `#include`d.

This manual provides the complete reference and engineering guide for **`<fast_io_driver/yyjson.h>`**, a header-only C++20/23/26 `fast_io`-native rewrite and extension of `yyjson` featuring:

- Parametric numeric, character, and allocator types (`u8`–`u128`, `i8`–`i128`, arbitrary-precision `bigint`, `f8`–`f128`, `dec32`–`dec128`, `char`/`char8_t`/`char16_t`/`char32_t`/`wchar_t`) while preserving a 16-byte default `yyjson::val` flat tape;
- Native - builtin multi - ISA SIMD(`x86_64` AVX - 512BW / AVX2 / SSSE3 / SSE2, `AArch64` SME2 / SVE2 / SVE / NEON, `LoongArch64` LASX / LSX, `RV64` / `i686` SWAR, and `constexpr`);
- Full combinatorial `fast_io` **S / P / R **I / O(`print`/`scan`, `pprint`/`pscan`, `rprint`/`rscan`), `mnp::parallel` zero - compaction `writev`/`pwritev`, `mnp::async`, and `mnp::tx` transactional I / O;
- Complete `fast_io` `at(...)` / `drt(...)` / `native_file`- style hosted file APIs(`read_file`, `parallel_read_file`, `write_file`, `parallel_write_file`);
- Dual error ABI supporting deterministic Herbceptions(`- fherbceptions`, prioritized), standard C++ exceptions(`fast_io::error `), `- fno - exceptions`, and non - throwing `try_ *` APIs.

																																									-- -

																																									##Table of Contents

																																									1. [Quick Start & Headers](#1 - quick - start-- headers) 2. [Parametric Configuration & Extended Numeric Types](#2 - parametric - configuration-- extended - numeric - types) 3. [DOM Navigation, Mutation, JSON Pointer, Patch, &Transactions](#3 - dom - navigation - mutation - json - pointer - patch-- transactions) 4. [Dialects, Parsing Options, Lazy Subtrees, &On - Demand Cursors](#4 - dialects - parsing - options - lazy - subtrees-- on - demand - cursors) 5. [Manipulator Reference(`mnp::*` & `mnp::*_get`)](#5 - manipulator - reference - mnp-- mnp_get) 6. [S / P / R Combinatorial I / O & Output Strategy Guide](#6 - s-- p-- r - combinatorial - io-- output - strategy - guide) 7. [Hosted File APIs(`at`, `drt`, `io_temp`, `io_dup`, `open_mode`, `perms`)](#7 - hosted - file - apis - at - drt - io_temp - io_dup - open_mode - perms) 8. [Multi - Threaded(`mnp::parallel`), Async, &NDJSON Batch Pipelines](#8 - multi - threaded - mnpparallel - async-- ndjson - batch - pipelines) 9. [Error Handling(`- fherbceptions`, C++ Exceptions, `- fno - exceptions`)](#9 - error - handling-- fherbceptions - c - exceptions-- fno - exceptions) 10. [Compile - Time(`constexpr`) & Freestanding Usage](#10 - compile - time - constexpr --freestanding - usage)

																																										-- -

																																								  ##1. Quick Start &Headers

																																							  | Environment | Headers to Include |
	|:-- -|:-- -|
				| **Freestanding / Core **(parsing, DOM, string / buffer / region serialization, `constexpr`) | `#include<fast_io_driver / yyjson.h>` |
				| **Hosted **(files, `obuf_file`, `dir_file`, `io::print`/`scan`, `work_stealing_pool`) | `#include<fast_io.h>`<br>`#include<fast_io_device.h>`<br>`#include<fast_io_driver / yyjson.h>` |

```cpp
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_driver/yyjson.h>

				namespace yj = fast_io::yyjson;
namespace mnp = fast_io::manipulators;

int main()
{
	// 1. Parse JSON (zero-copy mmap + 68-byte zeroed SIMD sentinel on POSIX)
	yj::doc d = yj::read_file("input.json");

	// 2. Query values
	auto name = d["service"].as_string_view();
	auto port = d["port"].get<std::uint16_t>();
	auto ratio = d["ratio"].get<double>();

	// 3. Print formatted JSON to a buffered file (fast_io Stream S)
	fast_io::obuf_file out{"output.json"};
	fast_io::io::print(out, mnp::yyjson_pretty(d, /*indent_spaces=*/2, /*leading_spaces=*/0, /*newline_at_end=*/true));

	// 4. Or write atomically relative to a directory handle (fast_io at() idiom)
	fast_io::dir_file dir{"configs"};
	yj::write_file(fast_io::at(dir), "service.json", d, {.flags = yj::write_flag::pretty});
}
```

	-- -

	##2. Parametric Configuration &Extended Numeric Types

	## #Customizing `basic_config`

	All DOM types(`basic_doc<Config>`, `basic_val<Config>`, `basic_mut_doc<Config>`, `basic_mut_val<Config>`, `basic_ndjson_batch<Config>`) are parameterized on `basic_config`:

```cpp
	template <
		std::integral CharT = char,
		typename SintT = std::int_least64_t,
		typename UintT = std::uint_least64_t,
		typename RealT = double,
		typename DecT = fast_io::decimal64_bid,
		typename Allocator = fast_io::native_global_allocator>
	struct basic_config;
```

	Default aliases(`default_config = basic_config<>`) : - `yyjson::doc`, `yyjson::val`, `yyjson::mut_doc`, `yyjson::mut_val`, `yyjson::ndjson_batch`, `yyjson::bigint`, `yyjson::ondemand_value`.- Under `default_config`, `sizeof(yyjson::val) == 16` bytes(4 nodes per 64 - byte cache line in a flat position - independent DFS tape).

```cpp
																																																													// Example: UTF-8 (char8_t) document using 128-bit integers and IEEE-754 decimal128
																																																													using finance_cfg = yj::basic_config<
																																																								char8_t,
																																																								__int128_t,
																																																								__uint128_t,
																																																								double,
																																																								fast_io::decimal128_bid>;

auto fdoc = yj::read<finance_cfg>(u8R"({"amount":99999999999999999999999999.75})");
```

	## #Full Extended Numeric Domain

		Unlike C `yyjson` (which caps integers at 64 - bit), `fast_io::yyjson` transparently stores overflowed / extended numeric values in an arena `ext_num_slab` while keeping ordinary 64 - bit numbers inline :

	-**Integers ** : `std::int8_t`..`std::int64_t`, `__int128_t`, `std::uint8_t`..`std::uint64_t`, `__uint128_t`,
	and arbitrary - precision `yyjson::bigint`.- **Binary Floating - Point ** : `fast_io::float8_e4m3fn`, `fast_io::float8_e5m2`, `fast_io::float16`, `fast_io::bfloat16`, `float`, `double`, `long double` (`f80`), and `fast_io::software_float128` (`f128`).- **Decimal Floating - Point ** : `fast_io::decimal32_bid` (`dec32`), `fast_io::decimal64_bid` (`dec64`), `fast_io::decimal128_bid` (`dec128`).

```cpp
																																																																																										 auto d = yj::read(R"({"u128":340282366920938463463374607431768211455,"big":1234567890123456789012345678901234567890,"price":19.95})");

auto max128 = d["u128"].get<__uint128_t>();
auto big = d["big"].get<yj::bigint>();
auto price = d["price"].get<fast_io::decimal64_bid>();
```

	## #Zero -
	DOM Direct C++ Serialization(`mnp::yyjson_direct`)

		Encode native C++ values(scalars, `u128`/`i128`, `f8`–`f128`, `dec32`–`dec128`, `bigint`, strings, ranges, maps) directly into any `fast_io` sink without constructing a DOM :

```cpp
	std::vector<__uint128_t> ids{1, 2, (static_cast<__uint128_t>(1) << 100u)};
fast_io::obuf_file obf{"ids.json"};
fast_io::io::println(obf, mnp::yyjson_direct(ids));
```

	-- -

	##3. DOM Navigation,
	Mutation, JSON Pointer, Patch, &Transactions

								   ## #Reading &Querying Immutable Documents(`doc` / `val`)

```cpp yj::doc d = yj::read(R"({"users":[{"id":1,"name":"Alice"},{"id":2,"name":"Bob"}]})");

// Subscript lookup (throws on missing key / out-of-range / type mismatch)
auto first_name = d["users"][0]["name"].as_string_view();

// Non-throwing pointer lookup
if (auto const *v = d.root().find("users"))
{
	for (auto const &elem : v->as_array())
	{
		for (auto [key, val] : elem.as_object())
		{
			// iterate key/value pairs
		}
	}
}

// RFC 6901 JSON Pointer
auto const *alice = d.at_pointer("/users/0/name");

// Reuse the same `doc` in hot loops to keep tape & primary arena slab warm
yj::doc reusable{};
for (std::string_view payload : inputs)
{
	reusable.reset_for_reuse();
	yj::read_error_info err{};
	if (yj::try_read(payload, reusable, {}, &err) == yj::errc::ok)
	{
		// process reusable.root()
	}
}
```

	## #Mutating Documents(`mut_doc` / `mut_val`),
	Transactions, &RFC 6902 / 7386 Patch

					  Convert an immutable `doc` to a `mut_doc` (or build from scratch),
	mutate with transactional rollback safety, and optionally freeze back to an immutable `doc`:

```cpp yj::mut_doc md = d.to_mut_doc();

// Manual RAII transaction: automatically rolls back if `tx.commit()` is not reached
{
	yj::mut_doc::transaction tx{md};
	auto *users = md.root().find("users");
	auto *new_user = md.obj();
	new_user->obj_put(md.str("id"), md.num(3));
	new_user->obj_put(md.str("name"), md.str("Carol"));
	users->arr_push(new_user);
	tx.commit();
}

// Atomic RFC 6902 JSON Patch (all-or-nothing rollback on any failed op/test)
auto patch = yj::read(R"([
    {"op":"test","path":"/users/0/name","value":"Alice"},
    {"op":"replace","path":"/users/0/name","value":"Alicia"}
])");
md.apply_patch(patch.root()); // or md.try_apply_patch(patch.root())

// RFC 7386 JSON Merge Patch
auto merge = yj::read(R"({"version":2,"deprecated":null})");
md.set_root(md.merge_patch(md.root_ptr(), merge.root()));
```

	-- -

	##4. Dialects,
	Parsing Options, Lazy Subtrees, &On - Demand Cursors

												## #Supported Dialects(`yj::spec`)

											| `spec` | Behavior | | : -- -| : -- -| | `spec::rfc8259` | Strict RFC 8259 JSON(default).| | `spec::rfc7159` | RFC 7159 compatible.| | `spec::rfc4627` | Requires root value to be an object
										or array.| | `spec::jsonc` | Allows ` //` and `/* */` comments, trailing commas, and UTF-8 BOM. |
											   | `spec::json5` | Full JSON5 : comments,
	trailing commas, `'single quotes'`, unquoted keys, hex integers, `Infinity`/`NaN`, extended escapes / whitespace.| | `spec::ndjson` | Newline - delimited JSON / JSON Lines(`stop_when_done` per record).|

																						   ## #Zero - Copy &Deferred Parsing Modes

																										  1. *
																										  *In
																								   - Situ Parsing(`read_insitu`) * * : Mutates a writable buffer(`+ 64` bytes padding recommended) in place to unescape strings with zero string copies.2. * *String Borrowing(`read_flag::borrow_strings`) * * : References unescaped strings directly in immutable input(valid while the source buffer / region outlives `doc`).3. * *Raw / Deferred Numbers(`read_flag::number_as_raw`, `read_flag::bignum_as_raw`) * * : Keeps number lexemes as raw slices and parses them on demand when `val.get<T>()` is called.4. * *Lazy Subtree Parsing(`read_flag::lazy_subtree` / `read_options::lazy_depth`) * * : Validates nested containers at depth `>=
																							   lazy_depth` with SIMD bracket matching and stores them as `raw_subtree`;
materialize only the branch you need via `yj::materialize_subtree(val)`:
   ```cpp
	auto d = yj::read(json_text, {.flags = yj::read_flag::lazy_subtree, .lazy_depth = 1});
if (d["event_type"].as_string_view() == "payment")
{
	yj::doc payload = yj::materialize_subtree(d["payload"]);
	auto cents = payload["amount_cents"].get<std::int64_t>();
}
``` 5. * *Zero - Allocation On - Demand Cursor(`yj::ondemand_value`) * * : Lookup fields directly in raw JSON text without allocating any DOM nodes :
   ```cpp yj::ondemand_value root{json_text};
auto uid = root["meta"]["user_id"].get<std::uint64_t>();
   ```

---

## 5. Manipulator Reference (`mnp::*` & `mnp::*_get`)

### Output Manipulators

| Manipulator | Description |
| :--- | :--- |
| `mnp::yyjson_out(target, write_options{})` | Full control via `write_options` (`version`, `indent_spaces`, `leading_spaces`, `flags`). |
| `mnp::yyjson_pretty(target, indent=4, leading_spaces=0, newline_at_end=false)` | Pretty-print with configurable indentation, leading prefix spaces on every line, and optional trailing newline. |
| `mnp::yyjson_tabs(target, leading_spaces=0, newline_at_end=false)` | Pretty-print using `\t` indentation. |
| `mnp::yyjson_minify(target, leading_spaces=0, newline_at_end=false)` | Compact minified JSON with optional leading spaces / trailing newline. |
| `mnp::yyjson_ndjson(target)` | Minified JSON followed by `\n` (`spec::ndjson`). |
| `mnp::yyjson_ver(target, spec, extra_flags={})` | Dialect-controlled output (e.g., `spec::json5` permits `Inf`/`NaN`). |
| `mnp::yyjson_direct(cpp_value, write_options{})` | Zero-DOM direct encoding of C++ values/containers. |

Key `write_flag` bits: `pretty`, `pretty_two_spaces`, `pretty_tabs`, `newline_at_end`, `crlf_newline`, `trailing_commas`, `escape_unicode`, `escape_slashes`, `allow_inf_and_nan`, `inf_and_nan_as_null`, `allow_invalid_unicode`, `lowercase_hex`, `fp_to_float`, `write_fp_to_fixed(prec)`.

### Input (`scan` / `pscan` / `rscan` / `parse_by_scan`) Manipulators

| Manipulator | Description |
| :--- | :--- |
| `mnp::yyjson_get(doc, read_options{})` | Stream-composable JSON scan (sets `stop_when_done`). |
| `mnp::yyjson_exact_get(doc, read_options{})` | Strict full-input scan rejecting trailing non-whitespace tokens. |
| `mnp::yyjson_borrow_get(doc, read_options{})` | Zero-copy string-borrowing scan for contiguous views (`rscan`, `parse_by_scan`, `mmap`). |
| `mnp::jsonc_get(doc)` | Scan JSONC (ignores `//` & `/* */` comments, allows trailing commas & BOM). |
| `mnp::json5_get(doc)` | Scan full JSON5. |
| `mnp::ndjson_get(doc)` | Scan one NDJSON line/record. |
| `mnp::yyjson_lazy_get(doc, lazy_depth=1, borrow=false)` | Deferred subtree scan. |

---

## 6. S / P / R Combinatorial I/O & Output Strategy Guide

`fast_io::yyjson` integrates natively into all three `fast_io` I/O models:

- **S (Stream — `io::print`, `io::println`, `io::scan`)**: Growable sequential streams (`obuf_file`, `native_file`, `c_file_unlocked`, `filebuf_file`, pipes, sockets, strings).
  - *Scanner*: Automatically selects a 100%-accelerated zero-FSM contiguous parser (`scan_contiguous_define` / `scan_contiguous_padding_define`) on complete contiguous views (`parse_by_scan`, `ibuffer_view`, `native_file_loader`), and seamlessly falls back to a resumable pushdown state machine (`scan_context_define`) across arbitrary 1-byte or N-byte stream partition boundaries (`ibuf_file`, pipes, sockets).
  - *Printer*: Uses `print_put_area_preferred` + `print_define`:
    - Direct zero-`malloc` put-area emit into `obuf_file` (`<= 128 KiB`);
    - 1-pass zero-prewalk put-area streaming for `basic_val` subtrees;
    - `<= 16 KiB` stack buffer -> `<= 16 MiB` L3/TLB-warm per-thread reusable scratch (`0` minor page faults) -> `> 16 MiB` bounded `2 MiB` streaming window.
- **P (Positioned — `io::pprint`, `io::pscan`)**: Offset-addressed OS files using single-argument anchors (`mnp::beg(off)`, `mnp::dev_cur(off)`, `mnp::task_cur(off)`, `mnp::end(off)`, `fpos`) and mid-call segmented I/O without mutating the OS file offset.
- **R (Region — `io::rprint`, `io::rscan`)**: Fixed-extent, non-growing address spaces `[0, region_size)` (`basic_oregion_view`, `basic_iregion_view`, `padded_iregion_view`, `native_file_loader`, `native_region_file_writer`).
  - **Does `rprint` need the exact length or `max_bound` upfront?** A Region cannot grow, so `region_size >= exact_json_bytes` is required. However, even when `exact_bytes <= region_size < max_bound` (a **tight region**), `yyjson` uses its zero-`malloc` SSA streaming writer (`write_imut_val_to_tight_buffer_fast`) to emit 99.99% in-place and finish the final `< 192` bytes through a `2 KiB` stack stage with **zero heap allocation and zero overstore**.

### Practical Output Selection Matrix (Where to Write & Which API to Use)

| Priority / Scenario | Recommended Target & API | Why |
| :--- | :--- | :--- |
| **Multi-core large JSON / NDJSON to file (`>= 512 KiB`)** | `io::print(mnp::parallel(pool, obf), doc)` or `io::pprint(mnp::parallel(pool, nf), mnp::beg(off), doc)` | 32-slice parallel serialize + **zero-compaction 1-shot `writev`/`pwritev`** (`12–15.4 GB/s` ext4, `51.7 GB/s` `/dev/null`). |
| **Default single-threaded file output (many small docs, logs, NDJSON, or mixed text+JSON)** | `fast_io::obuf_file` + `io::print` / `io::println` | Persistent `128 KiB` user-space put-area coalesces small writes with zero `malloc` (`5.63 GB/s` on 6 KB batches vs `1.02 GB/s` unbuffered `native_file`). |
| **Single large write to an open OS file / concurrent offset writes (`pwrite`)** | `fast_io::native_file` + `io::print` / `io::pprint` | `native_file` has no persistent user-space buffer (direct syscall to OS page cache);
   matches `obuf_file` (`7.2–8.85 GB / s` ext4) on single large writes and avoids flush bookkeeping.|
		   | **One - shot whole - file save(`open + write + close`) with error atomicity ** | `yyjson::write_file(...)` / `yyjson::parallel_write_file(pool, ...)` | **Serializes before `open()`** : errors(e.g., `NaN`/`Inf`) never create
	   or truncate the file on disk;
   beats `MAP_SHARED` `native_region_file_writer` by avoiding `ext4_page_mkwrite` page faults.|
		   | **Giant JSON(`> 32 MiB` / multi - GB) with capped RAM ** | `io::print(obuf_file, doc)` or `yyjson::write_file(...)` | Automatically engages the **`2 MiB` bounded rolling window **regardless of output size.|
																										   | **Subtree export(`basic_val`) to file ** | `io::print(obuf_file, doc["sub"])` | Dedicated 1 - pass streaming writer skips the `O(N)` bound pre - walk(`4.13 GB / s` ext4).|
																										   | **Pre - allocated memory,
	   network TX buffer, shared memory, or fixed protocol slot ** | `io::rprint(oreg, mnp::beg(0), doc)` (or `mnp::parallel(pool, oreg)`) | Zero -`malloc` in - place encoding even on tight buffers(`exact_bytes <= cap < max_bound`), up to `31.8 GB / s` multi - threaded.| | **Legacy `FILE *` interop(single - threaded) * *| `fast_io::c_io_observer_unlocked
   {
	   fp
   }
   ` / `c_file_unlocked` + `io::print` | `7.25–8.81 GB / s` ext4(`~2x` faster than upstream C `yyjson_write_fp`).|

		   > **Note on `native_file` vs `obuf_file`** : `native_file` is a lightweight OS handle wrapper with **no persistent user - space buffer **(each `print` issues a syscall straight into the OS page cache).Use `obuf_file` whenever emitting multiple small JSON records
	   or mixing prefixes / newlines; use `native_file` for single large writes, concurrent `io::pprint` offset writes, or immediate visibility to other processes without flushing.

### S / P / R Examples

```cpp
   // --- S (Stream): print & resumable scan across arbitrary stream buffers ---
   {
	   fast_io::obuf_file obf{"stream.ndjson"};
	   fast_io::io::print(obf, mnp::yyjson_ndjson(doc1), mnp::yyjson_ndjson(doc2));
   }
   {
	   fast_io::ibuf_file ibf{"stream.ndjson"};
	   yj::doc r1{}, r2{};
	   fast_io::io::scan(ibf, mnp::ndjson_get(r1), mnp::ndjson_get(r2));
   }

   // --- P (Positioned): single-argument anchors & mid-call segmented offsets ---
   {
	   fast_io::native_file nf{"pack.bin", fast_io::open_mode::out | fast_io::open_mode::in | fast_io::open_mode::creat | fast_io::open_mode::trunc};
	   auto end1 = fast_io::io::pprint(nf, mnp::beg(64), doc1, mnp::task_cur(16), doc2);

	   yj::doc s1{}, s2{};
	   auto scanned = fast_io::io::pscan(nf, mnp::beg(64), s1, mnp::task_cur(16), s2);
	   (void)end1;
	   (void)scanned;
   }

   // --- R (Region): zero-malloc tight buffer encode & zero-copy padded decode ---
   {
	   std::string buf(exact_or_larger_cap, '\0');
	   fast_io::basic_oregion_view<char> oreg{buf.data(), buf.size()};
	   std::size_t written = fast_io::io::rprint(oreg, mnp::beg(0), mnp::yyjson_pretty(doc1));

	   fast_io::basic_iregion_view<char> ireg{buf.data(), written};
	   yj::doc parsed{};
	   (void)fast_io::io::rscan(ireg, mnp::beg(0), mnp::yyjson_borrow_get(parsed));
   }
```

---

## 7. Hosted File APIs (`at`, `drt`, `io_temp`, `io_dup`, `open_mode`, `perms`)

`read_file`, `parallel_read_file`, `write_file`, and `parallel_write_file` mirror **`fast_io::native_file`** and **`fast_io::native_file_loader`** construction patterns identically across POSIX, Linux, macOS, BSD, WASI, Win32, and Windows NT.

### Complete Overload Family

| Construction Style | `write_file` / `parallel_write_file(pool, ...)` | `read_file` / `parallel_read_file(pool, ...)` |
| :--- | :--- | :--- |
| **Path** (`constructible_to_os_c_str`) | `write_file(path, target, [opts], [om], [pm])` | `read_file<Cfg>(path, [opts], [om], [pm])` |
| **Directory-relative `at(...)`** (`at(dir)` / `at_fdcwd()`) | `write_file(ent, path, target, [opts], [om], [pm])` | `read_file<Cfg>(ent, path, [opts], [om], [pm])` |
| **Directory entry `drt(...)`** (`native_fs_dirent`) | `write_file(drt(entry), target, [opts], [om], [pm])` | `read_file<Cfg>(drt(entry), [opts], [om], [pm])` |
| **Open file `at(nf)`** (`native_at_entry`) | `write_file(at(nf), target, [opts])` *(non-owning)* | `read_file<Cfg>(at(nf), [opts])` *(mmap open fd)* |
| **Non-owning handle** (`native_io_observer` / lvalue `native_file`) | `write_file(obs, target, [opts])` *(does not close)* | *(use `read_file(at(obs))`)* |
| **Owned handle** (`native_file &&` / `file_factory_type &&`) | `write_file(std::move(nf), target, [opts])` *(writes & closes)* | — |
| **Duplicated handle** (`fast_io::io_dup`) | `write_file(fast_io::io_dup, obs, target, [opts])` *(dups, writes, closes dup)* | — |
| **Anonymous temp file** (`fast_io::io_temp`) | `write_file(fast_io::io_temp, target, [opts]) -> native_file` *(rewound to 0)* | *(pair with `read_file(at(tmp))`)* |
| **Windows NT kernel namespace** (`fast_io::io_kernel`) | `write_file(io_kernel, [ent], path, target, [opts], [om], [pm])` | `read_file<Cfg>(io_kernel, [ent], path, [opts], [om], [pm])` |

- Default modes: `default_write_file_open_mode = fast_io::open_mode::out` (create/truncate; follows `fast_io`'s `O_NOFOLLOW` symlink-safe default), `default_read_file_open_mode = fast_io::open_mode::in`, `default_file_perms = fast_io::perms{436}` (`0664`).
- `write_file` and `parallel_write_file` accept any writable target: `basic_doc`, `basic_val`, `basic_ndjson_batch`, `basic_mut_doc`, or `basic_mut_val` (including `char8_t`/`char16_t`/`char32_t`/`wchar_t` configs via `write_all_bytes`).
- **Serialize-Before-Open Guarantee**: For `<= 32 MiB` outputs (and all `parallel_write_file` paths), serialization completes before the OS file is opened. If serialization fails (e.g., `NaN`/`Inf` under strict RFC 8259), no new file is created and any existing file is left untouched.

### Examples of All `at` & `native_file` Patterns

```cpp
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_driver/yyjson.h>

namespace yj = fast_io::yyjson;

void file_api_examples(yj::doc const &d, fast_io::parallel::work_stealing_pool &pool)
{
	// 1. Directory-relative `at(dir)` & `at_fdcwd()` (safe against CWD races / TOCTOU)
	fast_io::dir_file dir{"data"};
	yj::write_file(fast_io::at(dir), "report.json", d, {.flags = yj::write_flag::pretty});
	auto back = yj::read_file(fast_io::at(dir), "report.json");
	(void)yj::write_file(fast_io::at_fdcwd(), "local.json", back);

	// 2. Custom `open_mode` & POSIX `perms` (shorthand without spelling `write_options{}`)
	//    a) Atomic exclusive creation (fails if file already exists)
	yj::write_file(fast_io::at(dir), "once.json", d,
				   fast_io::open_mode::out | fast_io::open_mode::creat | fast_io::open_mode::excl);

	//    b) Append NDJSON records without truncating
	yj::write_file(fast_io::at(dir), "events.ndjson", d,
				   yj::write_options{.flags = yj::write_flag::newline_at_end},
				   fast_io::open_mode::app);

	//    c) Restricted 0600 permissions for sensitive secrets
	yj::write_file(fast_io::at(dir), "secret.json", d,
				   fast_io::open_mode::out, static_cast<fast_io::perms>(0600));

	// 3. Directory traversal with `drt(entry)` (zero path string concatenation!)
	for (auto const &ent : fast_io::current(fast_io::at(dir)))
	{
		auto name = fast_io::native_filename(ent);
		if (std::string_view{name.data(), name.size()}.ends_with(".json"))
		{
			auto cur = yj::read_file(fast_io::drt(ent));
			yj::write_file(fast_io::drt(ent), cur, {.flags = yj::write_flag::pretty});
		}
	}

	// 4. Anonymous OS temporary file (`io_temp`) -> returns rewound `native_file`
	fast_io::native_file tmp = yj::write_file(fast_io::io_temp, d);
	auto from_tmp = yj::read_file(fast_io::at(tmp)); // zero-copy mmap on the open fd!

	// 5. Duplicated handle (`io_dup`), moved `native_file &&`, & non-owning observer
	fast_io::native_file nf{fast_io::at(dir), "shared.json",
							fast_io::open_mode::out | fast_io::open_mode::in | fast_io::open_mode::creat | fast_io::open_mode::trunc};
	yj::write_file(fast_io::io_dup, nf, d); // writes via dup'd fd and closes only the dup
	yj::write_file(nf, d);                  // non-owning observer write (nf stays open)
	yj::write_file(fast_io::at(nf), d);     // equivalent via native_at_entry
	yj::write_file(std::move(nf), d);       // takes ownership, writes, and closes

	// 6. Parallel multi-threaded file I/O (1-shot writev + zero-copy mmap parallel parse)
	yj::parallel_write_file(pool, fast_io::at(dir), "big.json", d, {.flags = yj::write_flag::pretty});
	auto big_back = yj::parallel_read_file(pool, fast_io::at(dir), "big.json");
}
```

---

## 8. Multi-Threaded (`mnp::parallel`), Async, & NDJSON Batch Pipelines

### Single-Document & NDJSON Parallel Parsing / Serialization

```cpp
// Tip: On hybrid P+E CPUs (e.g., 8P+16E), sizing the pool to the P-core count (e.g., 8)
// delivers the highest and most predictable real-file write throughput.
fast_io::parallel::work_stealing_pool pool{8u};

// 1. Parallel parse of large single documents or top-level arrays
fast_io::native_file_loader loader{"large.json"};
auto doc = yj::parallel_read(pool, loader);           // or yj::parallel_read_file(pool, "large.json")
auto arr = yj::parallel_parse_top_array(pool, loader);

// 2. Parallel parse & serialize of NDJSON batches (flat shared arena)
fast_io::native_file_loader nd_loader{"events.ndjson"};
yj::ndjson_batch batch = yj::parallel_parse_ndjson_batch(pool, nd_loader);

// 3. Zero-compaction parallel output across all three S / P / R models:
{
	// S: prepends any buffered obuf_file bytes into iov[0] and flushes all worker slices in 1 writev
	fast_io::obuf_file obf{"out.json"};
	fast_io::io::print(mnp::parallel(pool, obf), mnp::yyjson_pretty(doc));

	// P: flushes all worker slices at offset 0 in 1 pwritev
	fast_io::native_file nf{"out_pos.json", fast_io::open_mode::out};
	(void)fast_io::io::pprint(mnp::parallel(pool, nf), mnp::beg(0), mnp::yyjson_pretty(doc));

	// R: parallel direct emit into a contiguous output region (supports tight exact capacity)
	std::string reg_buf(exact_cap, '\0');
	fast_io::basic_oregion_view<char> oreg{reg_buf.data(), reg_buf.size()};
	(void)fast_io::io::rprint(mnp::parallel(pool, oreg), mnp::beg(0), mnp::yyjson_pretty(doc));

	// Whole-file NDJSON batch parallel write
	(void)yj::parallel_write_file(pool, "out_batch.ndjson", batch);
}
```

### Async (`mnp::async`) & Transactional (`mnp::tx`) Composition

Because `yyjson` integrates via `fast_io`'s standard formatting/scanning CPOs, it composes orthogonally with `fast_io`'s async schedulers (`mnp::async`) and transactional endpoints (`mnp::tx::atomic_record`):

```cpp
// Transactional atomic record emission
fast_io::io::print(mnp::tx::atomic_record(tx_sink), mnp::yyjson_ndjson(doc));
```

---

## 9. Error Handling (`-fherbceptions`, C++ Exceptions, `-fno-exceptions`)

`fast_io::yyjson` follows `fast_io`'s unified deterministic error priority:

1. **`__HERBCEPTIONS__` (`Clang 24 -fherbceptions`, prioritized even if `-fexceptions` is also enabled)**:
   - Throwing APIs are annotated `FAST_IO_HERBCEPTIONS_THROWS` and propagate deterministic `std::error` carrying `yyjson::errc` (`e.is_code_of<yyjson::errc>()`, `std::herbception_cast<yyjson::errc>(e)`).
   ```cpp
   try
   {
	auto d = yj::read("{invalid}");
   }
   catch throws(std::error e)
   {
	if (e == yj::errc::json_structure)
	{
		// handle deterministically with zero unwind tables
	}
   }
   ```
2. **Standard C++ Exceptions (`__cpp_exceptions` without `__HERBCEPTIONS__`)**:
   - Throws `fast_io::error{
	yj::yyjson_domain, static_cast<std::uintptr_t>(ec)}`.
3. **`-fno-exceptions` (without `-fherbceptions`)**:
   - Use non-throwing `yj::try_read(...)` (with optional `yj::read_error_info` giving exact byte offset & code), `val.find(...)`, `doc.at_pointer(...)`, and `md.try_apply_patch(...)`. Unhandled throwing overloads call `fast_io::fast_terminate()`.

---

## 10. Compile-Time (`constexpr`) & Freestanding Usage

- **`constexpr` Evaluation**: Core DOM parsing (`read`, `try_read`), querying (`operator[]`, `at_pointer`, `get<T>`), mutation (`mut_doc`, `apply_patch`), and serialization (`write_to_string`, `write_to_buffer`, `io::rprint`) are `constexpr`-capable in C++20/23/26.
- **Freestanding / Custom Allocators**: Supply a `fast_io::custom_global_allocator` (or pass an allocator directly as the 6th template parameter of `basic_config`) and `#include <fast_io_driver/yyjson.h>` with `-ffreestanding -fno-exceptions -fno-rtti` — zero OS or libc++ runtime dependencies are required for core JSON processing.
