#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>
#include <type_traits>
#include <vector>

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>
#include <fast_io_unit/encoding.h>
#include <fast_io_format/format.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TX_TEST_THROWS throws
#else
#define FAST_IO_TX_TEST_THROWS
#endif

namespace
{

inline void check_true(bool cond, char const *msg) noexcept
{
	if (!cond) [[unlikely]]
	{
		::fast_io::io::perr("TEST FAILURE: ", ::fast_io::mnp::os_c_str(msg), "\n");
		::std::abort();
	}
}

// ============================================================================
// 1. Static Dual-Namespace & Commutativity Algebra Checks
// ============================================================================

namespace io_pollution_probe_ns
{
using namespace ::fast_io::io;

template <typename Dev, typename Ptr>
concept io_has_leaked_tx_primitives =
	requires(Ptr p, ::std::size_t n) { crc32c(p, n); } ||
	requires(Ptr p, ::std::size_t n) { persist_memory(p, n); } ||
	requires(Dev &d) { sync_data(d); } ||
	requires(Dev &d, ::fast_io::intfpos_t off, Ptr p) { atomic_pwrite_all_bytes(d, off, p, p); };
} // namespace io_pollution_probe_ns

static_assert(!io_pollution_probe_ns::io_has_leaked_tx_primitives<::fast_io::posix_file, ::std::byte const *>,
			  "Low-level transactional primitives must live in fast_io::operations::tx, never polluting fast_io::io!");

static_assert(::fast_io::tx::rollbackable_output_device<::fast_io::obuffer_view>);
static_assert(::fast_io::tx::rollbackable_output_device<::fast_io::tx::write_batch>);
static_assert(::fast_io::tx::persistent_memory_region<::fast_io::oregion_view>);
static_assert(::fast_io::tx::persistent_memory_region<::fast_io::byte_oregion_view>);
static_assert(::fast_io::tx::persistent_memory_region<::fast_io::ioregion_view>);
static_assert(::fast_io::tx::durable_sync_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::tx::range_durable_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::tx::atomic_positioned_output_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::tx::vectored_atomic_positioned_output_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<::fast_io::posix_io_observer>);

// Verify exact C++ type-level commutativity of `mnp::tx::*`, `mnp::async`, and `mnp::parallel`!
static_assert(::std::same_as<
			  decltype(::fast_io::mnp::tx::dsync(::fast_io::mnp::async(::std::declval<::fast_io::posix_file &>()))),
			  decltype(::fast_io::mnp::async(::fast_io::mnp::tx::dsync(::std::declval<::fast_io::posix_file &>())))>);

static_assert(::std::same_as<
			  decltype(::fast_io::mnp::tx::atomic_record(::fast_io::mnp::parallel(
				  ::std::declval<::fast_io::parallel::work_stealing_pool &>(),
				  ::std::declval<::fast_io::oregion_view &>()))),
			  decltype(::fast_io::mnp::parallel(
				  ::std::declval<::fast_io::parallel::work_stealing_pool &>(),
				  ::fast_io::mnp::tx::atomic_record(::std::declval<::fast_io::oregion_view &>())))>);

static_assert(::std::same_as<
			  decltype(::fast_io::mnp::tx::atomic_record(
				  ::fast_io::mnp::tx::persist(::std::declval<::fast_io::oregion_view &>()))),
			  decltype(::fast_io::mnp::tx::persist(
				  ::fast_io::mnp::tx::atomic_record(::std::declval<::fast_io::oregion_view &>())))>);

// ============================================================================
// 2. Consteval Compile-Time Verification (`crc32c`, `write_batch`, `atomic_record`)
// ============================================================================

consteval bool verify_consteval_transactional() FAST_IO_TX_TEST_THROWS
{
	::std::byte vec[9]{
		::std::byte{'1'}, ::std::byte{'2'}, ::std::byte{'3'},
		::std::byte{'4'}, ::std::byte{'5'}, ::std::byte{'6'},
		::std::byte{'7'}, ::std::byte{'8'}, ::std::byte{'9'}};
	::std::uint_least32_t const c{::fast_io::operations::tx::crc32c(vec, 9u)};
	if (c != 0xE3069283u)
	{
		return false;
	}
	auto const masked{::fast_io::operations::tx::mask_crc32c(c)};
	if (::fast_io::operations::tx::unmask_crc32c(masked) != c)
	{
		return false;
	}

	::fast_io::tx::write_batch wb{};
	wb.put("k1", "v1");
	auto const sp{wb.savepoint()};
	wb.erase("k_temp");
	if (wb.record_count() != 2u)
	{
		return false;
	}
	wb.rollback_to(sp);
	if (wb.record_count() != 1u)
	{
		return false;
	}
	(void)wb.seal();

	char reg_storage[32]{};
	::fast_io::oregion_view reg{reg_storage, 32u};
	::std::size_t const off{::fast_io::fmt::rprint<"TX={}">(
		::fast_io::mnp::tx::atomic_record(reg), ::fast_io::mnp::beg(0u), 2026)};
	if (off != 7u || reg_storage[0] != 'T' || reg_storage[6] != '6')
	{
		return false;
	}

	char obuf_storage[16]{};
	::fast_io::obuffer_view obv{obuf_storage, obuf_storage + 16};
	::fast_io::fmt::print<"OK:{}">(::fast_io::mnp::tx::atomic_record(obv), 99);
	if (obv.size() != 5u || obuf_storage[3] != '9')
	{
		return false;
	}
	return true;
}

static_assert(verify_consteval_transactional());

// ============================================================================
// 3. Fallible Dynamic `context_printable` Type (Emits Prefix Step 0, Fails Step 1!)
// ============================================================================

struct fallible_two_step_record
{
	bool should_fail{};
};

struct fallible_two_step_state
{
	unsigned step{};

	inline ::fast_io::context_print_result<char *> print_context_define(
		fallible_two_step_record rec, char *first, char *last) FAST_IO_TX_TEST_THROWS
	{
		if (static_cast<::std::size_t>(last - first) < 8u)
		{
			return {first, false};
		}
		if (step == 0u)
		{
			// Deliberately emit a 6-byte prefix BEFORE failing on step 1!
			::std::memcpy(first, "DIRTY:", 6u);
			step = 1u;
			return {first + 6u, false};
		}
		if (rec.should_fail)
		{
			::fast_io::details::raise_region_invalid();
		}
		::std::memcpy(first, "COMMIT", 6u);
		step = 2u;
		return {first + 6u, true};
	}
};

template <::std::integral ch_type>
	requires(::std::same_as<ch_type, char>)
inline constexpr ::fast_io::io_type_t<fallible_two_step_state>
	print_context_type(::fast_io::io_reserve_type_t<ch_type, fallible_two_step_record>) noexcept
{
	return {};
}

// ============================================================================
// 4. Runtime Tests
// ============================================================================

void test_isa_crc32c_and_persist() FAST_IO_TX_TEST_THROWS
{
	// Reference software Castagnoli CRC32C check across all tail alignments:
	auto sw_crc32c = [](::std::byte const *p, ::std::size_t n) noexcept -> ::std::uint_least32_t {
		::std::uint_least32_t crc{~0u};
		for (::std::size_t i{}; i != n; ++i)
		{
			crc ^= ::std::to_integer<::std::uint_least32_t>(p[i]);
			for (unsigned bit{}; bit != 8u; ++bit)
			{
				crc = (crc >> 1u) ^ ((crc & 1u) != 0u ? 0x82F63B78u : 0u);
			}
		}
		return ~crc;
	};

	::std::vector<::std::byte> pattern(4096u);
	for (::std::size_t i{}; i != pattern.size(); ++i)
	{
		pattern[i] = static_cast<::std::byte>((i * 131u + 17u) & 0xFFu);
	}
	constexpr ::std::size_t sizes[]{
		0u, 1u, 3u, 7u, 8u, 9u, 15u, 16u, 31u, 32u, 33u, 63u, 64u,
		191u, 192u, 193u, 255u, 384u, 767u, 768u, 769u, 1024u, 1536u, 2305u, 4096u};
	for (::std::size_t sz : sizes)
	{
		auto const hw{::fast_io::tx::operations::crc32c(pattern.data(), sz)};
		auto const sw{sw_crc32c(pattern.data(), sz)};
		check_true(hw == sw, "Hardware CRC32C mismatch against reference Castagnoli polynomial");
	}

	auto const isa_kind{::fast_io::operations::tx::active_persist_isa()};
#if defined(__x86_64__) || defined(_M_X64)
	check_true(isa_kind == ::fast_io::tx::persist_isa_kind::x86_clwb ||
				   isa_kind == ::fast_io::tx::persist_isa_kind::x86_clflushopt ||
				   isa_kind == ::fast_io::tx::persist_isa_kind::x86_clflush,
			   "x86_64 active_persist_isa must detect CLWB/CLFLUSHOPT/CLFLUSH");
#endif
	(void)isa_kind;

	alignas(64)::std::byte pmem_arena[256];
	::std::memset(pmem_arena, 0x5A, sizeof(pmem_arena));
	::fast_io::operations::tx::flush_cachelines_nofence(pmem_arena, sizeof(pmem_arena));
	::fast_io::operations::tx::memory_persist_fence();
	::fast_io::operations::tx::persist_memory(pmem_arena, sizeof(pmem_arena));

	::fast_io::byte_oregion_view breg{pmem_arena, sizeof(pmem_arena)};
	::fast_io::operations::tx::persist_region(breg, ::fast_io::mnp::beg(64u), 128u);
	auto const end_p{::fast_io::fmt::rprint<"PMEM_REC={}">(
		::fast_io::mnp::tx::atomic_record(::fast_io::mnp::tx::persist(breg)), ::fast_io::mnp::beg(0u), 777u)};
	check_true(end_p == 12u, "PMEM atomic_record + persist rprint length mismatch");
	check_true(::std::memcmp(pmem_arena, "PMEM_REC=777", 12u) == 0, "PMEM content mismatch");
}

void test_layer1_atomic_record_all_or_nothing(char const *dir_path) FAST_IO_TX_TEST_THROWS
{
	// 1. Contiguous Region (`oregion_view`): Zero-Copy Bounded Path + 1-Byte Overflow Zero-Mutation
	{
		char arena[16];
		::std::memset(arena, '#', sizeof(arena));
		::fast_io::oregion_view reg{arena, sizeof(arena)};

		// Exact 16-byte fit succeeds:
		::std::size_t const ok_off{::fast_io::fmt::rprint<"0123456789ABCDEF">(
			::fast_io::mnp::tx::atomic_record(reg), ::fast_io::mnp::beg(0u))};
		check_true(ok_off == 16u && ::std::memcmp(arena, "0123456789ABCDEF", 16u) == 0,
				   "Exact-fit atomic_record rprint failed");

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		::std::memset(arena, '#', sizeof(arena));
		bool caught_ovf{};
		try
		{
			// 17 bytes into 16-byte region: MUST NOT dirty a single '#' byte!
			(void)::fast_io::fmt::rprint<"0123456789ABCDEF_">(
				::fast_io::mnp::tx::atomic_record(reg), ::fast_io::mnp::beg(0u));
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			caught_ovf = true;
		}
#else
		catch (...)
		{
			caught_ovf = true;
		}
#endif
		check_true(caught_ovf, "17B atomic_record into 16B region must throw");
		for (char ch : arena)
		{
			check_true(ch == '#', "atomic_record zero-copy path dirtied target region on overflow!");
		}

		// Mid-record failure in dynamic `context_printable`:
		bool caught_mid{};
		try
		{
			(void)::fast_io::io::rprint(
				::fast_io::mnp::tx::atomic_record(reg), ::fast_io::mnp::beg(4u), fallible_two_step_record{true});
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			caught_mid = true;
		}
#else
		catch (...)
		{
			caught_mid = true;
		}
#endif
		check_true(caught_mid, "fallible_two_step_record must throw");
		for (char ch : arena)
		{
			check_true(ch == '#', "atomic_record staging path dirtied target region on mid-record throw!");
		}
#endif
		::std::size_t const dyn_ok{::fast_io::io::rprint(
			::fast_io::mnp::tx::atomic_record(reg), ::fast_io::mnp::beg(2u), fallible_two_step_record{false})};
		check_true(dyn_ok == 14u && ::std::memcmp(arena + 2, "DIRTY:COMMIT", 12u) == 0,
				   "fallible_two_step_record success path mismatch");
	}

	// 2. Stream `obuffer_view` (both rvalue and named lvalue `mnp::tx::atomic_record`!) + `rollback_guard`
	{
		char buf[24]{};
		::fast_io::obuffer_view obv{buf, buf + sizeof(buf)};
		::fast_io::io::print(obv, "HDR|");
		check_true(obv.size() == 4u, "obuffer_view initial prefix mismatch");

		{
			::fast_io::tx::rollback_guard guard{obv};
			::fast_io::io::print(obv, "UNCOMMITTED");
			check_true(obv.size() == 15u, "obuffer_view uncommitted write size");
			// `guard` goes out of scope without `.commit()` -> rolls back to 4!
		}
		check_true(obv.size() == 4u, "tx::rollback_guard failed to roll back obuffer_view cursor");

		// Named lvalue `tx_obv` MUST commit on success!
		auto tx_obv{::fast_io::mnp::tx::atomic_record(obv)};
		::fast_io::fmt::print<"SEQ={}|">(tx_obv, 42);
		check_true(obv.size() == 11u && ::std::string_view{obv.begin(), obv.curr_ptr} == "HDR|SEQ=42|",
				   "Named lvalue mnp::tx::atomic_record(obuffer_view) failed to commit!");

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		// Overflow on `obuffer_view` under `atomic_record` MUST roll cursor back to 11!
		bool caught_obv{};
		try
		{
			::fast_io::io::print(tx_obv, "THIS_STRING_EXCEEDS_REMAINING_13_BYTES");
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			caught_obv = true;
		}
#else
		catch (...)
		{
			caught_obv = true;
		}
#endif
		check_true(caught_obv && obv.size() == 11u,
				   "mnp::tx::atomic_record(obuffer_view) failed to roll back cursor on overflow!");
#endif
	}

	// 3. 2-Stage Transcoder (`base64_encode` + `aes_ctr<16>`) + `atomic_record`
	{
		alignas(16)::std::byte cipher_buf[32];
		::std::memset(cipher_buf, 0xEE, sizeof(cipher_buf));
		::fast_io::byte_ioregion_view ioreg{cipher_buf, sizeof(cipher_buf)};
		constexpr ::std::byte key[16]{
			::std::byte{1}, ::std::byte{2}, ::std::byte{3}, ::std::byte{4},
			::std::byte{5}, ::std::byte{6}, ::std::byte{7}, ::std::byte{8},
			::std::byte{9}, ::std::byte{10}, ::std::byte{11}, ::std::byte{12},
			::std::byte{13}, ::std::byte{14}, ::std::byte{15}, ::std::byte{16}};
		constexpr ::std::byte iv[16]{
			::std::byte{8}, ::std::byte{7}, ::std::byte{6}, ::std::byte{5},
			::std::byte{4}, ::std::byte{3}, ::std::byte{2}, ::std::byte{1},
			::std::byte{0}, ::std::byte{0}, ::std::byte{0}, ::std::byte{0},
			::std::byte{0}, ::std::byte{0}, ::std::byte{0}, ::std::byte{1}};

		auto enc_chain{::fast_io::make_otranscoder<char>(
			::fast_io::make_otranscoder<char>(ioreg, ::fast_io::transcoders::base64_encode{}),
			::fast_io::transcoders::aes_ctr<16>{key, iv})};

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		bool caught_tc{};
		try
		{
			// 30 raw bytes -> 40 base64 bytes > 32B region!
			(void)::fast_io::fmt::rprint<"012345678901234567890123456789">(
				::fast_io::mnp::tx::atomic_record(enc_chain), ::fast_io::mnp::beg(0u));
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			caught_tc = true;
		}
#else
		catch (...)
		{
			caught_tc = true;
		}
#endif
		check_true(caught_tc, "2-stage transcoder atomic_record overflow must throw");
		for (auto b : cipher_buf)
		{
			check_true(b == ::std::byte{0xEE}, "2-stage transcoder atomic_record dirtied region on overflow!");
		}
#endif

		::std::size_t const enc_end{::fast_io::fmt::rprint<"WAL:{}:OK">(
			::fast_io::mnp::tx::atomic_record(enc_chain), ::fast_io::mnp::beg(0u), 123)};
		check_true(enc_end == 16u, "2-stage transcoder atomic_record valid write length mismatch");
	}

	// 4. File Region (`file_oregion`) + Positioned `posix_file` `atomic_record`
	{
		::std::string path{dir_path};
		path += "/tx_l1_file_region.bin";
		::fast_io::posix_file pf{path, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
										   ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		::std::byte init_bytes[32];
		::std::memset(init_bytes, 0x40, sizeof(init_bytes));
		::fast_io::operations::pwrite_all_bytes(pf, ::fast_io::mnp::beg(0), init_bytes, init_bytes + sizeof(init_bytes));

		auto freg{::fast_io::operations::establish_file_region(pf, ::fast_io::mnp::beg(8u), 16u)};
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		bool caught_freg{};
		try
		{
			(void)::fast_io::fmt::rprint<"TOO_LONG_FOR_16B_FILE_REGION">(
				::fast_io::mnp::tx::atomic_record(freg), ::fast_io::mnp::beg(0u));
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			caught_freg = true;
		}
#else
		catch (...)
		{
			caught_freg = true;
		}
#endif
		check_true(caught_freg, "file_oregion atomic_record overflow must throw");
		::std::byte check_buf[32]{};
		::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(0), check_buf, check_buf + sizeof(check_buf));
		for (auto b : check_buf)
		{
			check_true(b == ::std::byte{0x40}, "file_oregion atomic_record wrote partial prefix to file on overflow!");
		}
#endif
		auto const fend{::fast_io::fmt::rprint<"FREG_OK!">(::fast_io::mnp::tx::atomic_record(freg), ::fast_io::mnp::beg(0u))};
		check_true(fend == 8u, "file_oregion atomic_record write size mismatch");
	}
}

void test_layer2_torn_safe_and_limits(char const *dir_path) FAST_IO_TX_TEST_THROWS
{
	::fast_io::tx::atomic_write_granularity const mock_lim{4096u, 65536u, 16384u, 4096u, 16u, true};
	check_true(mock_lim.supports_range(0, 4096u), "4KiB @ 0 must be valid untorn range");
	check_true(mock_lim.supports_range(8192, 8192u), "8KiB @ 8KiB must be valid untorn range");
	check_true(!mock_lim.supports_range(4096, 8192u), "8KiB @ 4KiB violates natural alignment");
	check_true(!mock_lim.supports_range(0, 6144u), "6KiB violates power-of-two requirement");
	check_true(!mock_lim.supports_range(0, 2048u), "2KiB < min_bytes must be rejected");

	// Contiguous Region `torn_safe`: enforces power-of-two size & natural offset alignment!
	alignas(64)::std::byte page[256];
	::std::memset(page, 0x11, sizeof(page));
	::fast_io::byte_oregion_view reg{page, sizeof(page)};

	alignas(64)::std::byte block64[64];
	::std::memset(block64, 0x7B, sizeof(block64));
	::fast_io::operations::tx::atomic_rwrite_all_bytes(
		reg, ::fast_io::mnp::beg(64u), block64, sizeof(block64), ::fast_io::tx::durability_mode::pmem_persist);
	check_true(::std::memcmp(page + 64u, block64, 64u) == 0, "Aligned 64B atomic_rwrite_all_bytes failed");

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	bool caught_unaligned{};
	try
	{
		// 64B @ offset 32 violates natural 64B alignment -> must fail without modifying page[32..64)!
		::fast_io::operations::tx::atomic_rwrite_all_bytes(reg, ::fast_io::mnp::beg(32u), block64, sizeof(block64));
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		caught_unaligned = true;
	}
#else
	catch (...)
	{
		caught_unaligned = true;
	}
#endif
	check_true(caught_unaligned && page[32] == ::std::byte{0x11},
			   "Unaligned atomic_rwrite_all_bytes must reject without mutating target");
#endif

	// Query real OS `atomic_write_limits` on tmpdir file:
	::std::string path{dir_path};
	path += "/tx_l2_limits.bin";
	::fast_io::posix_file pf{path, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
									   ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
	auto const os_lim{::fast_io::operations::tx::atomic_write_limits(pf)};
	check_true(os_lim.alignment != 0u, "atomic_write_limits alignment must be non-zero");
	if (!os_lim.hardware_guaranteed)
	{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		bool rejected{};
		try
		{
			::fast_io::operations::tx::atomic_pwrite_all_bytes(pf, ::fast_io::mnp::beg(0), block64, sizeof(block64));
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			rejected = true;
		}
#else
		catch (...)
		{
			rejected = true;
		}
#endif
		check_true(rejected, "Unsupported RWF_ATOMIC must fail deterministically instead of silently tearing!");
#endif
	}
}

void test_layer3_and_layer4_wal_batch_sync_async_parallel(char const *dir_path) FAST_IO_TX_TEST_THROWS
{
	::std::string wal_path{dir_path};
	wal_path += "/tx_l4_wal.log";
	::fast_io::posix_file pf{wal_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
										   ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};

	// 1. Build `tx::write_batch`, test savepoint + atomic_record rollback inside batch, seal & commit!
	::fast_io::tx::write_batch wb{};
	wb.put("user:1001", "Alice");
	wb.put("user:1002", "Bob");
	wb.erase("user:0999");
	check_true(wb.record_count() == 3u, "write_batch record_count mismatch");

	auto const sp_before_fmt{wb.savepoint()};
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	bool batch_rb_caught{};
	try
	{
		::fast_io::io::print(::fast_io::mnp::tx::atomic_record(wb), "META:", fallible_two_step_record{true});
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		batch_rb_caught = true;
	}
#else
	catch (...)
	{
		batch_rb_caught = true;
	}
#endif
	check_true(batch_rb_caught, "Failed print into mnp::tx::atomic_record(write_batch) must throw");
	check_true(wb.savepoint().byte_offset == sp_before_fmt.byte_offset &&
				   wb.record_count() == sp_before_fmt.record_count,
			   "mnp::tx::atomic_record(write_batch) failed to roll back partial record!");
#else
	(void)sp_before_fmt;
#endif

	::fast_io::fmt::print<"|META_TS={}">(::fast_io::mnp::tx::atomic_record(wb), 987654321ULL);
	wb.add_record();
	check_true(wb.record_count() == 4u, "write_batch record_count after meta append");

	// Synchronous `pcommit_batch` with fused `durability_mode::data_only` (`pwritev2 RWF_DSYNC`!):
	::fast_io::intfpos_t const next_off{::fast_io::operations::tx::pcommit_batch(
		wb, pf, ::fast_io::mnp::beg(0), ::fast_io::tx::durability_mode::data_only)};
	check_true(static_cast<::std::size_t>(next_off) == wb.frame_size(), "pcommit_batch next_off mismatch");

	// Read back from disk and verify hardware CRC32C frame + single-bit corruption detection!
	::std::vector<::std::byte> disk_frame(wb.frame_size());
	::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(0), disk_frame.data(), disk_frame.size());
	check_true(::fast_io::operations::tx::verify_batch_frame(disk_frame.data(), disk_frame.size()),
			   "Committed WAL frame failed CRC32C verification!");

	// Flip 1 bit in payload -> MUST fail CRC32C!
	disk_frame.back() ^= ::std::byte{0x01};
	check_true(!::fast_io::operations::tx::verify_batch_frame(disk_frame.data(), disk_frame.size()),
			   "Corrupted WAL payload passed CRC32C verification!");
	disk_frame.back() ^= ::std::byte{0x01};

	// Flip 1 bit in header record_count (byte 8) -> MUST ALSO fail CRC32C!
	disk_frame[8] ^= ::std::byte{0x01};
	check_true(!::fast_io::operations::tx::verify_batch_frame(disk_frame.data(), disk_frame.size()),
			   "Corrupted WAL record_count passed CRC32C verification!");

	// 2. Async `io_uring` `QD=16` Group-Commit `pcommit_batch` + Commuting `mnp::tx::dsync` + `IORING_OP_FSYNC`!
	constexpr ::std::size_t qd{16u};
	::fast_io::tx::write_batch batches[qd];
	::fast_io::intfpos_t offsets[qd]{};
	::fast_io::intfpos_t cur_off{next_off};
	for (::std::size_t i{}; i != qd; ++i)
	{
		batches[i].put("shard_k", "shard_val_payload");
		::fast_io::fmt::print<"#SHARD={}">(batches[i], i);
		batches[i].add_record();
		(void)batches[i].seal();
		offsets[i] = cur_off;
		cur_off += static_cast<::fast_io::intfpos_t>(batches[i].frame_size());
	}

	using async_batch_op_t = decltype(::fast_io::operations::tx::pcommit_batch(
		batches[0], ::fast_io::mnp::async(pf), ::fast_io::mnp::beg(offsets[0]), ::fast_io::tx::durability_mode::data_only));
	::std::vector<async_batch_op_t> commit_ops;
	commit_ops.reserve(qd);
	for (::std::size_t i{}; i != qd; ++i)
	{
		commit_ops.push_back(::fast_io::operations::tx::pcommit_batch(
			batches[i], ::fast_io::mnp::async(pf), ::fast_io::mnp::beg(offsets[i]), ::fast_io::tx::durability_mode::data_only));
	}
	::fast_io::async::wait_all_range(commit_ops.data(), commit_ops.data() + commit_ops.size());

	for (::std::size_t i{}; i != qd; ++i)
	{
		::std::vector<::std::byte> verify_buf(batches[i].frame_size());
		::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(offsets[i]), verify_buf.data(), verify_buf.size());
		check_true(::fast_io::operations::tx::verify_batch_frame(verify_buf.data(), verify_buf.size()),
				   "Async QD=16 io_uring pcommit_batch frame verification failed!");
	}

	// Test Vectored Group-Commit `pcommit_batches` (Sync `pwritev2` & Async `io_uring` `IORING_OP_WRITEV`)!
	auto const grp_sync_end{::fast_io::operations::tx::pcommit_batches(
		batches, batches + qd, pf, ::fast_io::mnp::beg(cur_off), ::fast_io::tx::durability_mode::data_only)};
	auto const grp_async_end{::fast_io::operations::tx::pcommit_batches(
								 batches, batches + qd, ::fast_io::mnp::async(pf), ::fast_io::mnp::beg(grp_sync_end),
								 ::fast_io::tx::durability_mode::data_only)
								 .get()};
	{
		::fast_io::intfpos_t chk_pos{grp_sync_end};
		for (::std::size_t i{}; i != qd; ++i)
		{
			::std::vector<::std::byte> verify_buf(batches[i].frame_size());
			::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(chk_pos), verify_buf.data(), verify_buf.size());
			check_true(::fast_io::operations::tx::verify_batch_frame(verify_buf.data(), verify_buf.size()),
					   "Async IORING_OP_WRITEV pcommit_batches group-commit frame verification failed!");
			chk_pos += static_cast<::fast_io::intfpos_t>(batches[i].frame_size());
		}
		check_true(chk_pos == grp_async_end, "pcommit_batches returned offset mismatch");
	}
	cur_off = grp_async_end;

	// Test BOTH decorator orders (`mnp::async(mnp::tx::dsync(pf))` AND `mnp::tx::dsync(mnp::async(pf))`)
	// plus `IORING_OP_FSYNC` (`sync_data`) and `IORING_OP_SYNC_FILE_RANGE` (`sync_range`)!
	auto const p1{::fast_io::fmt::pprint<"A_ORDER\n">(
					  ::fast_io::mnp::async(::fast_io::mnp::tx::dsync(pf)), ::fast_io::mnp::beg(cur_off))
					  .get()};
	auto const p2{::fast_io::fmt::pprint<"B_ORDER\n">(
					  ::fast_io::mnp::tx::dsync(::fast_io::mnp::async(pf)), ::fast_io::mnp::beg(p1))
					  .get()};
	check_true(p2 == cur_off + 16, "Commuting async+dsync pprint offset mismatch");

	::fast_io::async::wait_all(
		::fast_io::operations::tx::sync_range(
			::fast_io::mnp::async(pf), ::fast_io::mnp::beg(cur_off), 16u, ::fast_io::tx::durability_mode::data_only),
		::fast_io::operations::tx::sync_data(::fast_io::mnp::async(pf)),
		::fast_io::operations::tx::sync_all(::fast_io::mnp::async(pf)));

	// 3. Parallel & Async×Parallel Commuting `mnp::tx` (`Quadrants (0, 1)` & `(1, 1)`)!
	::fast_io::parallel::work_stealing_pool pool{4u};
	::std::vector<int> items{10, 20, 30, 40, 50, 60, 70, 80};
	char par_arena[64]{};
	::fast_io::oregion_view par_reg{par_arena, sizeof(par_arena)};

	auto const par_end{::fast_io::io::rprint(
		::fast_io::mnp::tx::atomic_record(::fast_io::mnp::parallel(pool, par_reg)),
		::fast_io::mnp::beg(0u),
		::fast_io::mnp::parallel_range(items, 16u, [](auto &sink, int v) FAST_IO_TX_TEST_THROWS {
			::fast_io::fmt::print<"{},">(sink, v);
		}))};
	check_true(par_end == 24u && ::std::string_view{par_arena, 24u} == "10,20,30,40,50,60,70,80,",
			   "Parallel + mnp::tx::atomic_record rprint mismatch!");

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	::std::memset(par_arena, '!', sizeof(par_arena));
	::fast_io::oregion_view tiny_par_reg{par_arena, 16u};
	bool par_ovf{};
	try
	{
		(void)::fast_io::io::rprint(
			::fast_io::mnp::parallel(pool, ::fast_io::mnp::tx::atomic_record(tiny_par_reg)),
			::fast_io::mnp::beg(0u),
			::fast_io::mnp::parallel_range(items, 16u, [](auto &sink, int v) FAST_IO_TX_TEST_THROWS {
				::fast_io::fmt::print<"{},">(sink, v);
			}));
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		par_ovf = true;
	}
#else
	catch (...)
	{
		par_ovf = true;
	}
#endif
	check_true(par_ovf, "Parallel + atomic_record overflow must throw");
	for (::std::size_t i{}; i != 16u; ++i)
	{
		check_true(par_arena[i] == '!', "Parallel + atomic_record dirtied region on overflow!");
	}
#endif

	// Quadrant (1, 1): `mnp::tx::dsync(mnp::parallel(pool, mnp::async(pf)))`
	auto const q11_end{::fast_io::io::pprint(
						   ::fast_io::mnp::tx::dsync(::fast_io::mnp::parallel(pool, ::fast_io::mnp::async(pf))),
						   ::fast_io::mnp::beg(p2),
						   ::fast_io::mnp::parallel_range(items, 16u, [](auto &sink, int v) FAST_IO_TX_TEST_THROWS {
							   ::fast_io::fmt::print<"[{}]">(sink, v);
						   }))
						   .get()};
	check_true(q11_end == p2 + 32, "Quadrant (1, 1) tx::dsync + parallel + async pprint offset mismatch");
}

} // namespace

int main()
{
	char const *env_tmp{::std::getenv("TMPDIR")};
	char const *base_dir{(env_tmp != nullptr && env_tmp[0] != '\0') ? env_tmp : "."};

#if defined(__HERBCEPTIONS__)
	try
	{
		test_isa_crc32c_and_persist();
		test_layer1_atomic_record_all_or_nothing(base_dir);
		test_layer2_torn_safe_and_limits(base_dir);
		test_layer3_and_layer4_wal_batch_sync_async_parallel(base_dir);
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	test_isa_crc32c_and_persist();
	test_layer1_atomic_record_all_or_nothing(base_dir);
	test_layer2_torn_safe_and_limits(base_dir);
	test_layer3_and_layer4_wal_batch_sync_async_parallel(base_dir);
#endif

	::fast_io::io::print("transactional_storage_full_matrix: ALL TESTS PASSED\n");
	return 0;
}
