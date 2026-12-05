/** @file @brief Checks marker admission, local selection and byte ordering through the public I/O entry points. */
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include "../scan_outcome.h"
#include <cstdlib>

namespace fixture
{
namespace ax = fast_io::async;

/** @brief Splits the first byte away from the rest of its input without changing its representation. */
template <typename From, bool Adapted>
struct copy_units
{
	using from_value_type = From;
	using to_value_type = std::byte;
	bool split{};
};

/** @brief Only the explicitly adapted engine may run its conversion steps under a local async marker. */
template <typename F, bool Input>
constexpr std::true_type async_transcode_step_define(fast_io::transcode_reserve_t<copy_units<F, true>>, std::bool_constant<Input>) noexcept
{
	return {};
}

/** @brief Deliberately produces an odd first span and then full spans exceeding the child's put area. */
template <typename F, bool A>
constexpr fast_io::basic_transcode_process_result<F, std::byte> transcode_process_define(copy_units<F, A> &state,
																						 F const *p, F const *end, std::byte *out, std::byte *limit) noexcept
{
	static_assert(sizeof(F) == 1);
	if (state.split && p != end && out != limit)
	{
		*out++ = static_cast<std::byte>(*p++);
		state.split = false;
	}
	else
	{
		while (p != end && out != limit)
		{
			*out++ = static_cast<std::byte>(*p++);
		}
	}
	return {p, out, p == end ? fast_io::transcode_step_status::need_input : fast_io::transcode_step_status::need_output};
}

/** @brief Requires space for one byte and retains no terminal output. */
template <typename F, bool A>
constexpr std::size_t transcode_min_output_size_define(fast_io::transcode_reserve_t<copy_units<F, A>>, fast_io::transcode_phase) noexcept
{
	return 1;
}

/** @brief Finishes without adding padding to the byte stream. */
template <typename F, bool A>
constexpr fast_io::basic_transcode_drain_result<std::byte> transcode_finish_define(copy_units<F, A> &, std::byte *p, std::byte *) noexcept
{
	return {p, fast_io::transcode_drain_status::complete};
}

/** @brief Uses an eight-element put area to force short and direct writes in the same operation. */
template <typename Wide>
struct small_buffer : fast_io::basic_otranscoder_traits<Wide, std::byte>
{
	static constexpr std::size_t public_buffer_size{8};
};

struct duplex
{
	fast_io::ibuffer_view input;
};
struct sync_output
{
	using output_char_type = char;
};
/** @brief Exposes the resident input direction of an otherwise synchronous duplex fixture. */
inline auto input_stream_ref_define(duplex &file) noexcept
{
	return fast_io::operations::input_stream_ref(file.input);
}
/** @brief The output projection only supplies an ordinary write. */
constexpr sync_output output_stream_ref_define(duplex &) noexcept
{
	return {};
}
/** @brief Supplies a synchronous sink for the negative output-direction checks. */
inline void write_all_overflow_define(sync_output, char const *, char const *) noexcept
{}

template <typename T, auto... P>
concept can_mark = requires(T &x) { ::fast_io::mnp::async<P...>(x); };
template <typename T>
concept can_print = requires(T &x) { fast_io::io::print(::fast_io::mnp::async(x), 1u); };
template <typename T>
concept can_scan = requires(T &x, unsigned &v) { fast_io::io::scan(::fast_io::mnp::async(x), v); };
template <typename T>
concept can_transmit_out = requires(T &x, fast_io::ibuffer_view &in) { fast_io::io::transmit(in, ::fast_io::mnp::async(x)); };
static_assert(can_mark<duplex> && can_scan<duplex> && !can_print<duplex> && !can_transmit_out<duplex>);
using sync_layer = decltype(fast_io::make_otranscoder(std::declval<fast_io::obuffer_view &>(), copy_units<char, false>{}));
using marked_layer = decltype(fast_io::make_otranscoder(std::declval<fast_io::obuffer_view &>(), copy_units<char, true>{}));
static_assert(!can_mark<sync_layer> && !can_mark<sync_layer, 0> && !can_mark<sync_layer, 1>);
static_assert(can_mark<marked_layer> && can_mark<marked_layer, 0> && !can_mark<marked_layer, 1>);

/** @brief Sends an odd byte followed by a long span through a wide public adapter backed by a byte-native engine. */
template <typename Wide, bool MarkOuter>
void verify(unsigned seed) FAST_IO_TEST_THROWS
{
	using engine = copy_units<std::byte, true>;
	char data[191], wire[sizeof data]{};
	std::size_t const size{33u + seed % (sizeof data - 32u)};
	for (std::size_t i{}; i != size; ++i)
	{
		seed = seed * 1664525u + 1013904223u;
		data[i] = static_cast<char>(seed >> 24u);
	}
	fast_io::obuffer_view output{wire, wire + sizeof wire};
	auto storage{fast_io::details::make_otranscoder_handle_storage(::fast_io::mnp::async(output))};
	fast_io::basic_otranscoder<Wide, decltype(storage), engine, small_buffer<Wide>> child{std::move(storage), engine{}};
	auto outer{fast_io::make_otranscoder(::fast_io::mnp::async(std::move(child)), copy_units<char, MarkOuter>{true})};
	if constexpr (MarkOuter)
	{
		fast_io::io::print(::fast_io::mnp::async(std::move(outer)), std::string_view{data, size}).get();
	}
	else
	{
		fast_io::io::print(std::move(outer), std::string_view{data, size}).get();
	}
	if (output.size() != size || std::string_view{wire, size} != std::string_view{data, size})
	{
		std::abort();
	}
}

/** @brief Exercises both outer selections and all wide code-unit sizes. */
void exercise(unsigned count, unsigned seed) FAST_IO_TEST_THROWS
{
	for (unsigned i{}; i != count; ++i)
	{
		seed = seed * 1664525u + 1013904223u;
		if (i & 1u)
		{
			verify<char16_t, true>(seed);
			verify<char32_t, false>(seed);
		}
		else
		{
			verify<char16_t, false>(seed);
			verify<char32_t, true>(seed);
		}
	}
}
} // namespace fixture

/** @brief Runs the public-call regression in each supported exception configuration. */
int main(int argc, char **argv)
{
	unsigned n{argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 100u};
	unsigned seed{argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 3541u};
#if defined(__HERBCEPTIONS__)
	try
	{
		fixture::exercise(n, seed);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	fixture::exercise(n, seed);
#endif
}
