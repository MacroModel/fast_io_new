/** @file @brief Checks synchronous error delivery through nested input transcoders. */
#include <array>
#include <cstdlib>
#include <string_view>
#include <type_traits>
#include <utility>

#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_unit/encoding.h>

#include "../scan_outcome.h"
#if defined(__linux__) && !defined(__HERBCEPTIONS__)
#include "../posix_termination.h"
#endif

namespace
{
namespace fio = ::fast_io;
using encoding = fio::encoding_scheme;
using policy = fio::transcoders::utf_error_policy;
using utf8_to_utf16 = fio::transcoders::utf_wire<char, char16_t, encoding::utf, encoding::utf_le>;
using utf16_to_utf8 = fio::transcoders::utf_wire<char16_t, char, encoding::utf_le, encoding::utf, policy::replace>;

void require(bool condition) noexcept
{
	if (!condition)
	{
		::std::abort();
	}
}

/** @brief Detects recursive acquisition or a lock leaked across an error. */
struct checking_mutex
{
	bool held{};
	unsigned locks{}, unlocks{};

	bool try_lock() noexcept
	{
		if (held)
		{
			return false;
		}
		held = true;
		++locks;
		return true;
	}

	void lock() noexcept
	{
		require(try_lock());
	}

	void unlock() noexcept
	{
		require(held);
		held = false;
		++unlocks;
	}

	void require_released() const noexcept
	{
		require(!held && locks != 0u && locks == unlocks);
	}
};

template <typename T>
using lockable = fio::basic_general_io_lockable_nonmovable<T, checking_mutex>;

template <typename Operation>
void require_invalid(Operation operation)
{
#if defined(__HERBCEPTIONS__)
	try { operation(); }
	catch throws (::std::error error)
	{
		require(error.is_code_of<::std::parse_errc>() && error == ::std::parse_errc::invalid);
		return;
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try { operation(); }
	catch (fio::error error)
	{
		require(error == fio::parse_code::invalid);
		return;
	}
#else
	static_cast<void>(operation);
#endif
	require(false);
}

/** @brief Uses both child cursor bindings and holds the input mutex across the public operation. */
template <bool Typed, typename Operation>
void with_nested_input(::std::string_view text, Operation operation) FAST_IO_TEST_THROWS
{
	fio::ibuffer_view source{text};
	using Unit = ::std::conditional_t<Typed, char16_t, char>;
	auto inner{fio::make_itranscoder<Unit>(source, utf8_to_utf16{})};
	lockable<decltype(inner)> locked_inner{::std::move(inner)};
	// The outer replacement engine still has to propagate its child's strict failure.
	auto decoded{fio::make_itranscoder<char>(locked_inner, utf16_to_utf8{})};
	lockable<decltype(decoded)> input{::std::move(decoded)};
	operation(input, locked_inner.handle);
	input.mutex.require_released();
	locked_inner.mutex.require_released();
}

constexpr ::std::string_view first_line{"A\xe2\x82\xac\xf0\x9f\x98\x80"};
constexpr ::std::string_view suffix{"B\xc2\xa2Z"};
constexpr ::std::string_view valid{"A\xe2\x82\xac\xf0\x9f\x98\x80\nB\xc2\xa2Z"};
constexpr ::std::string_view invalid{"X\xff"};
constexpr ::std::string_view truncated{"A\xf0\x9f\x98"};

template <bool Typed>
void check_valid() FAST_IO_TEST_THROWS
{
	with_nested_input<Typed>(valid, [](auto &input, auto &inner) FAST_IO_TEST_THROWS {
		fio::string line;
		fio::io::scan(input, fio::mnp::line_get(line));
		require(::std::string_view(line.data(), line.size()) == first_line);
		::std::array<char, 16> buffer{};
		lockable<fio::obuffer_view> output{buffer};
		auto result{fio::io::transmit(input, output)};
		require(result.transmitted == suffix.size());
		require(::std::string_view(output.handle.data(), output.handle.size()) == suffix);
		require(input.handle.state == fio::itranscoder_state::finished);
		require(inner.state == fio::itranscoder_state::finished);
		output.mutex.require_released();
	});
}

template <bool Typed>
void check_rejection(::std::string_view bytes) FAST_IO_TEST_THROWS
{
	with_nested_input<Typed>(bytes, [](auto &input, auto &inner) {
		fio::string line;
		require_invalid([&]() FAST_IO_TEST_THROWS { fio::io::scan(input, fio::mnp::line_get(line)); });
		require(input.handle.state == fio::itranscoder_state::failed);
		require(inner.state == fio::itranscoder_state::failed);
	});
	with_nested_input<Typed>(bytes, [&](auto &input, auto &inner) {
		::std::array<char, 16> buffer{};
		lockable<fio::obuffer_view> output{buffer};
		require_invalid([&]() FAST_IO_TEST_THROWS { (void)fio::io::transmit(input, output); });
		require(input.handle.state == fio::itranscoder_state::failed);
		require(inner.state == fio::itranscoder_state::failed);
		// A failed processing step has no public output. An earlier successful step may publish its prefix.
		auto const prefix{bytes == truncated ? ::std::string_view{"A"} : ::std::string_view{}};
		require(::std::string_view(output.handle.data(), output.handle.size()) == prefix);
		output.mutex.require_released();
	});
}

#if defined(__HERBCEPTIONS__)
void check_direct_error(::std::string_view bytes)
{
	fio::ibuffer_view source{bytes};
	auto input{fio::make_itranscoder(source, utf8_to_utf16{})};
	auto observer{fio::operations::input_stream_ref(input)};
	if (bytes == truncated)
	{
		try
		{
			require(ibuffer_underflow_checked_define(observer, 0u));
			ibuffer_set_curr(observer, ibuffer_end(observer));
		}
		catch throws (::std::error) { require(false); }
	}
	require_invalid([&]() throws { (void)ibuffer_underflow_checked_define(observer, 0u); });
	require(input.state == fio::itranscoder_state::failed);
}
#endif
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		check_valid<false>();
		check_valid<true>();
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		for (auto bytes : {invalid, truncated})
		{
			check_rejection<false>(bytes);
			check_rejection<true>(bytes);
#if defined(__HERBCEPTIONS__)
			check_direct_error(bytes);
#endif
		}
#elif defined(__linux__)
		using fio::mnp::line_get;
		using namespace ::fast_io_test;
		require(terminated_as_configured(child_status([] {
			with_nested_input<false>(invalid, [](auto &input, auto &) {
				fio::string line;
				fio::io::scan(input, line_get(line));
			});
		})));
		require(terminated_as_configured(child_status([] {
			with_nested_input<true>(truncated, [](auto &input, auto &) {
				::std::array<char, 16> buffer{};
				fio::obuffer_view output{buffer};
				(void)fio::io::transmit(input, output);
			});
		})));
#endif
#if defined(__HERBCEPTIONS__)
	}
	catch throws (::std::error) { return 1; }
#endif
}
