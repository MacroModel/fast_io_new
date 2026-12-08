#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_HERBCEPTIONS_THROWS throws
#else
#define FAST_IO_HERBCEPTIONS_THROWS
#endif

namespace
{

void check(bool ok, char const *msg)
{
	if (!ok)
	{
		::fast_io::io::perrln("ORTHO_PARTICIPANT_FAIL: ", ::fast_io::mnp::os_c_str(msg));
		::fast_io::fast_terminate();
	}
}

struct chunked_producer
{
	::std::string payload;
	::std::size_t chunk_sz{7u};
};

struct producer_cursor
{
	::std::size_t idx{};
	bool suffix_done{};
};

[[maybe_unused]] inline constexpr ::std::size_t
	print_reserve_size(::fast_io::io_reserve_type_t<char, chunked_producer>) noexcept
{
	return 1u;
}

[[maybe_unused]] inline char *print_reserve_define(::fast_io::io_reserve_type_t<char, chunked_producer>, char *p,
												   chunked_producer const &) noexcept
{
	*p = 'S';
	return p + 1;
}

inline chunked_producer async_print_capture_define(::fast_io::io_reserve_type_t<char, chunked_producer>,
												   chunked_producer v)
{
	return v;
}

[[maybe_unused]] inline constexpr auto
	async_print_cursor_type(::fast_io::io_reserve_type_t<char, chunked_producer>) noexcept
{
	return ::fast_io::io_type<producer_cursor>;
}

inline ::fast_io::async::value_print_step<char *>
async_print_step_define(::fast_io::io_reserve_type_t<char, chunked_producer>, producer_cursor &cur,
						chunked_producer const &cap, char *first, char *last) noexcept
{
	if (cur.idx < cap.payload.size())
	{
		::std::size_t const rem{cap.payload.size() - cur.idx};
		::std::size_t const avail{static_cast<::std::size_t>(last - first)};
		::std::size_t n{rem < cap.chunk_sz ? rem : cap.chunk_sz};
		if (avail < n)
		{
			n = avail;
		}
		for (::std::size_t i{}; i != n; ++i)
		{
			first[i] = cap.payload[cur.idx + i];
		}
		cur.idx += n;
		return {first + n, false};
	}
	if (!cur.suffix_done && first != last)
	{
		*first++ = '!';
		cur.suffix_done = true;
		return {first, true};
	}
	return {first, cur.suffix_done};
}

static_assert(::fast_io::async::async_print_producer<char, chunked_producer>);

struct delimited_consumer
{
	::std::string *out{};
	char stop{';'};
};

struct consumer_state
{
	::std::string acc;
};

inline delimited_consumer async_scan_bind_define(::fast_io::io_reserve_type_t<char, delimited_consumer>,
												 delimited_consumer t) noexcept
{
	return t;
}

[[maybe_unused]] inline constexpr auto
	async_scan_cursor_type(::fast_io::io_reserve_type_t<char, delimited_consumer>) noexcept
{
	return ::fast_io::io_type<consumer_state>;
}

inline ::fast_io::parse_result<char const *>
async_scan_step_define(::fast_io::io_reserve_type_t<char, delimited_consumer>, consumer_state &st,
					   delimited_consumer const &b, char const *first, char const *last)
{
	for (char const *it{first}; it != last; ++it)
	{
		if (*it == b.stop)
		{
			return {it + 1, ::fast_io::parse_code::ok};
		}
		st.acc.push_back(*it);
	}
	return {last, ::fast_io::parse_code::partial};
}

inline ::fast_io::parse_code
async_scan_eof_define(::fast_io::io_reserve_type_t<char, delimited_consumer>, consumer_state &st,
					  delimited_consumer const &) noexcept
{
	return st.acc.empty() ? ::fast_io::parse_code::end_of_file : ::fast_io::parse_code::ok;
}

inline void async_scan_commit_define(::fast_io::io_reserve_type_t<char, delimited_consumer>, consumer_state &st,
									 delimited_consumer const &b) noexcept
{
	*b.out = ::std::move(st.acc);
}

static_assert(::fast_io::async::async_scan_consumer<char, delimited_consumer>);

/* 1. 4 Quadrants x {S, P, R, cross-model transmit} + Participant Placement */
void test_four_quadrants_and_participant_placement(::fast_io::parallel::work_stealing_pool &pool) FAST_IO_HERBCEPTIONS_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;

	::std::string const big(96u * 1024u, 'M');
	::fast_io::cache_aligned_numa_buffer r_src(big.size());
	::fast_io::operations::rwrite_all_bytes(r_src, mnp::beg(0u), big.data(), big.size());

	/* R->R 4 quadrants */
	for (int q{}; q != 4; ++q)
	{
		::fast_io::cache_aligned_numa_buffer dst(big.size());
		if (q == 0)
		{
			check(io::rrtransmit(r_src, mnp::beg(0u), dst, mnp::beg(0u)).transmitted == big.size(), "Q00_rr");
		}
		else if (q == 1)
		{
			check(io::rrtransmit(r_src, mnp::beg(0u), mnp::parallel(pool, dst), mnp::beg(0u)).transmitted == big.size(), "Q01_rr");
		}
		else if (q == 2)
		{
			check(io::rrtransmit(mnp::async(r_src), mnp::beg(0u), dst, mnp::beg(0u)).get().transmitted == big.size(), "Q10_rr");
		}
		else
		{
			check(io::rrtransmit(mnp::async(r_src), mnp::beg(0u), mnp::parallel(pool, dst), mnp::beg(0u)).get().transmitted == big.size(),
				  "Q11_split_participant_rr");
		}
		check(::std::memcmp(dst.data(), big.data(), big.size()) == 0, "rr_4quad_data");
	}

	/* P & Cross-model P->R, R->S across Quadrants (1,0) & (1,1) with placement on input/output independently */
	::fast_io::native_file pf{::fast_io::io_temp};
	::fast_io::operations::pwrite_all_bytes(mnp::async(mnp::parallel(pool, pf)), mnp::beg(16), big.data(), big.size()).get();
	::fast_io::cache_aligned_numa_buffer r_out(big.size());
	check(io::prtransmit(pf, mnp::beg(16), mnp::async(mnp::parallel(pool, r_out)), mnp::beg(0u)).get().transmitted == big.size(),
		  "Q11_pr_output_nested");
	check(::std::memcmp(r_out.data(), big.data(), big.size()) == 0, "Q11_pr_data");

	::std::string s_dst(big.size(), '\0');
	::fast_io::obuffer_view ob{s_dst.data(), s_dst.data() + s_dst.size()};
	check(io::rstransmit(mnp::parallel(pool, mnp::async(r_out)), mnp::beg(0u), ob).get().transmitted == big.size(),
		  "Q11_rs_input_nested");
	check(s_dst == big, "Q11_rs_data");

	/* Independent placement on Transcoder (`utf_wire` / `lf_to_crlf` / `base64_encode`) vs Device vs Value */
	::std::string lines_in;
	for (unsigned i{}; i != 5000u; ++i)
	{
		lines_in += "LINE\n";
	}
	::std::string ser_crlf(lines_in.size() * 2u, '\0');
	::fast_io::obuffer_view ob_ser{ser_crlf.data(), ser_crlf.data() + ser_crlf.size()};
	{
		auto ot{::fast_io::make_otranscoder(ob_ser, ::fast_io::transcoders::lf_to_crlf{})};
		io::print(ot, mnp::as_bytes(lines_in.data(), lines_in.size()));
		ot.finish();
	}

	::std::string q11_t_out(lines_in.size() * 2u, '\0');
	::fast_io::obuffer_view ob_t{q11_t_out.data(), q11_t_out.data() + q11_t_out.size()};
	{
		/* mnp::parallel on transcoder, mnp::async on inner device */
		auto ot{::fast_io::make_otranscoder(mnp::async(ob_t), ::fast_io::transcoders::lf_to_crlf{})};
		io::print(mnp::parallel(pool, ot), mnp::as_bytes(lines_in.data(), lines_in.size())).get();
		ot.finish();
	}
	check(ob_t.size() == ob_ser.size() &&
			  ::std::memcmp(q11_t_out.data(), ser_crlf.data(), ob_ser.size()) == 0,
		  "transcoder_split_async_parallel_placement");
}

/* 2. Issue-Time `mnp::strvw` Freezing Before `co_await` Across S, P, R in Q(1,0) & Q(1,1) */
void test_issue_time_freezing(::fast_io::parallel::work_stealing_pool &pool) FAST_IO_HERBCEPTIONS_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;

	/* Q(1, 0) & Q(1, 1) Stream `print` with `mnp::strvw` mutation */
	{
		char s_buf1[32]{};
		char s_buf2[32]{};
		::fast_io::obuffer_view ob1{s_buf1, s_buf1 + sizeof(s_buf1)};
		::fast_io::obuffer_view ob2{s_buf2, s_buf2 + sizeof(s_buf2)};
		::std::string mutable_src{"FROZEN_STREAM_OK"};
		auto t10{io::print(mnp::async(ob1), mnp::strvw(mutable_src))};
		auto t11{io::print(mnp::async(mnp::parallel(pool, ob2)), mnp::strvw(mutable_src))};
		mutable_src.assign(mutable_src.size(), 'X');
		t10.get();
		t11.get();
		check(::std::string_view(s_buf1, ob1.size()) == "FROZEN_STREAM_OK", "Q10_strvw_freeze_S");
		check(::std::string_view(s_buf2, ob2.size()) == "FROZEN_STREAM_OK", "Q11_strvw_freeze_S");
	}

	/* Q(1, 0) & Q(1, 1) Positioned `pprint` with `mnp::strvw` mutation */
	{
		::fast_io::native_file pf1{::fast_io::io_temp};
		::fast_io::native_file pf2{::fast_io::io_temp};
		::std::string mutable_src{"FROZEN_POS_42"};
		auto t10{io::pprint(mnp::async(pf1), mnp::beg(5), mnp::strvw(mutable_src))};
		auto t11{io::pprint(mnp::async(pf2), mnp::beg(5), mnp::parallel(pool, mnp::strvw(mutable_src)))};
		mutable_src.assign(mutable_src.size(), 'Y');
		check(t10.get() == 18 && t11.get() == 18, "freeze_P_end_offset");
		char rb1[13]{}, rb2[13]{};
		::fast_io::operations::pread_all_bytes(pf1, mnp::beg(5), rb1, sizeof(rb1));
		::fast_io::operations::pread_all_bytes(pf2, mnp::beg(5), rb2, sizeof(rb2));
		check(::std::string_view(rb1, 13u) == "FROZEN_POS_42", "Q10_strvw_freeze_P");
		check(::std::string_view(rb2, 13u) == "FROZEN_POS_42", "Q11_strvw_freeze_P");
	}

	/* Q(1, 0) & Q(1, 1) Region `rprint` with `mnp::strvw` mutation */
	{
		::std::array<char, 64> b1{}, b2{};
		::fast_io::ioregion_view r1{b1.data(), b1.size()};
		::fast_io::ioregion_view r2{b2.data(), b2.size()};
		::std::string mutable_src{"FROZEN_REGION_99"};
		auto t10{io::rprint(mnp::async(r1), mnp::beg(2u), mnp::strvw(mutable_src))};
		auto t11{io::rprint(mnp::parallel(pool, mnp::async(r2)), mnp::beg(2u), mnp::strvw(mutable_src))};
		mutable_src.assign(mutable_src.size(), 'Z');
		check(t10.get() == 18u && t11.get() == 18u, "freeze_R_end_offset");
		check(::std::string_view(b1.data() + 2u, 16u) == "FROZEN_REGION_99", "Q10_strvw_freeze_R");
		check(::std::string_view(b2.data() + 2u, 16u) == "FROZEN_REGION_99", "Q11_strvw_freeze_R");
	}
}

/* 3. `async_print_producer` & `async_scan_consumer` across S, P, R in Q(1,0) & Q(1,1) */
void test_async_producer_and_consumer(::fast_io::parallel::work_stealing_pool &pool) FAST_IO_HERBCEPTIONS_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;

	::std::string const expected{"HDR_VAL123!_END"};

	/* Producer across S, P, R in both Q(1,0) and Q(1,1) */
	{
		chunked_producer prod{"VAL123", 3u};

		char s10[32]{}, s11[32]{};
		::fast_io::obuffer_view ob10{s10, s10 + sizeof(s10)};
		::fast_io::obuffer_view ob11{s11, s11 + sizeof(s11)};
		auto t_s10{io::print(ob10, "HDR_", mnp::async(prod), "_END")};
		auto t_s11{io::print(mnp::parallel(pool, ob11), "HDR_", mnp::async(prod), "_END")};
		prod.payload = "MUTATED_AFTER_ISSUE";
		t_s10.get();
		t_s11.get();
		check(::std::string_view(s10, ob10.size()) == expected, "Q10_producer_S");
		check(::std::string_view(s11, ob11.size()) == expected, "Q11_producer_S");
	}

	{
		chunked_producer prod{"VAL123", 2u};
		::fast_io::native_file pf10{::fast_io::io_temp};
		::fast_io::native_file pf11{::fast_io::io_temp};
		auto t_p10{io::pprint(mnp::async(pf10), mnp::beg(4), "HDR_", mnp::async(prod), "_END")};
		auto t_p11{io::pprint(mnp::parallel(pool, pf11), mnp::beg(4), "HDR_", mnp::async(prod), "_END")};
		prod.payload = "MUTATED";
		check(t_p10.get() == 19 && t_p11.get() == 19, "producer_P_len");
		char rb10[15]{}, rb11[15]{};
		::fast_io::operations::pread_all_bytes(pf10, mnp::beg(4), rb10, sizeof(rb10));
		::fast_io::operations::pread_all_bytes(pf11, mnp::beg(4), rb11, sizeof(rb11));
		check(::std::string_view(rb10, 15u) == expected, "Q10_producer_P");
		check(::std::string_view(rb11, 15u) == expected, "Q11_producer_P");
	}

	{
		chunked_producer prod{"VAL123", 4u};
		::std::array<char, 32> b10{}, b11{};
		::fast_io::ioregion_view reg10{b10.data(), b10.size()};
		::fast_io::ioregion_view reg11{b11.data(), b11.size()};
		auto t_r10{io::rprint(mnp::async(reg10), mnp::beg(1u), "HDR_", mnp::async(prod), "_END")};
		auto t_r11{io::rprint(mnp::parallel(pool, reg11), mnp::beg(1u), "HDR_", mnp::async(prod), "_END")};
		prod.payload = "MUTATED";
		check(t_r10.get() == 16u && t_r11.get() == 16u, "producer_R_len");
		check(::std::string_view(b10.data() + 1u, 15u) == expected, "Q10_producer_R");
		check(::std::string_view(b11.data() + 1u, 15u) == expected, "Q11_producer_R");
	}

	/* Consumer across S, P, R in both Q(1,0) and Q(1,1) */
	char const input_tok[]{"hello_ortho;99"};
	constexpr ::std::size_t input_len{sizeof(input_tok) - 1u};

	{
		::fast_io::ibuffer_view ib10{input_tok, input_tok + input_len};
		::fast_io::ibuffer_view ib11{input_tok, input_tok + input_len};
		::std::string out10, out11;
		int n10{}, n11{};
		io::scan(ib10, mnp::async(delimited_consumer{&out10, ';'}), n10).get();
		io::scan(mnp::parallel(pool, ib11), mnp::async(delimited_consumer{&out11, ';'}), n11).get();
		check(out10 == "hello_ortho" && n10 == 99, "Q10_consumer_S");
		check(out11 == "hello_ortho" && n11 == 99, "Q11_consumer_S");
	}

	{
		::fast_io::native_file pf{::fast_io::io_temp};
		::fast_io::operations::pwrite_all_bytes(pf, mnp::beg(10), input_tok, input_len);
		::std::string out10, out11;
		int n10{}, n11{};
		auto e10{io::pscan(mnp::async(pf), mnp::beg(10), mnp::async(delimited_consumer{&out10, ';'}), n10).get()};
		auto e11{io::pscan(mnp::parallel(pool, pf), mnp::beg(10), mnp::async(delimited_consumer{&out11, ';'}), n11).get()};
		check(out10 == "hello_ortho" && n10 == 99 && e10 == 24, "Q10_consumer_P");
		check(out11 == "hello_ortho" && n11 == 99 && e11 == 24, "Q11_consumer_P");
	}

	{
		::fast_io::iregion_view ireg{input_tok, input_len};
		::std::string out10, out11;
		int n10{}, n11{};
		auto e10{io::rscan(mnp::async(ireg), mnp::beg(0u), mnp::async(delimited_consumer{&out10, ';'}), n10).get()};
		auto e11{io::rscan(mnp::parallel(pool, ireg), mnp::beg(0u), mnp::async(delimited_consumer{&out11, ';'}), n11).get()};
		check(out10 == "hello_ortho" && n10 == 99 && e10 == 14u, "Q10_consumer_R");
		check(out11 == "hello_ortho" && n11 == 99 && e11 == 14u, "Q11_consumer_R");
	}
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		::fast_io::parallel::work_stealing_pool pool{4u};
		test_four_quadrants_and_participant_placement(pool);
		test_issue_time_freezing(pool);
		test_async_producer_and_consumer(pool);
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		return 99;
	}
#endif
	return 0;
}
