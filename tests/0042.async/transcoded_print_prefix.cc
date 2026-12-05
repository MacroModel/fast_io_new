/** @file @brief Checks the visibility of ordered print prefixes through two stateful newline converters. */
#include <fast_io.h>
#include <fast_io_format/format.h>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>

namespace fixture
{
namespace ax = ::fast_io::async;

/** @brief Keeps all checks active when the test is built with optimization. */
void check(bool value) noexcept
{
	if (!value)
	{
		::std::abort();
	}
}

struct wire
{
	char bytes[2u * 8232u];
	::std::size_t used{};
	bool permits_prefixes{};
	unsigned sync_calls{}, async_calls{};
};
struct wire_ref
{
	using output_char_type = char;
	wire *out;
};
constexpr wire_ref output_stream_ref_define(wire &out) noexcept
{
	return {&out};
}
constexpr bool async_output_accepts_prefixes_define(wire_ref r) noexcept
{
	return r.out->permits_prefixes;
}

/** @brief Constrains physical writes to a short prefix in both device protocols. */
inline ::std::size_t append(wire &out, char const *p, ::std::size_t size) noexcept
{
	if (size > 113u)
	{
		size = 113u;
	}
	check(size <= sizeof(out.bytes) - out.used);
	::std::memcpy(out.bytes + out.used, p, size);
	out.used += size;
	return size;
}
char const *write_some_overflow_define(wire_ref r, char const *p, char const *end)
{
	++r.out->sync_calls;
	return p + append(*r.out, p, static_cast<::std::size_t>(end - p));
}
struct receipt
{
	ax::byte_completion result;
	bool await_ready() const noexcept
	{
		return true;
	}
	bool await_suspend(::std::coroutine_handle<>) const noexcept
	{
		return false;
	}
	auto await_resume() const noexcept
	{
		return result;
	}
};
receipt async_write_some_define(wire_ref r, ::std::byte const *p, ::std::size_t n) noexcept
{
	++r.out->async_calls;
	return {{append(*r.out, reinterpret_cast<char const *>(p), n), {}}};
}

struct bounded_buffers : ::fast_io::basic_otranscoder_traits<char, char>
{
	static constexpr ::std::size_t public_buffer_size{127}, transform_buffer_size{61};
};
/** @brief Uses small odd windows so one operation crosses both codec and short-write boundaries. */
template <typename Engine, typename Child>
auto encode(Child &&child)
{
	auto stored{::fast_io::details::make_otranscoder_handle_storage(static_cast<Child &&>(child))};
	return ::fast_io::basic_otranscoder<char, decltype(stored), Engine, bounded_buffers>{::std::move(stored), Engine{}};
}

enum class stage : unsigned
{
	spell
};
struct suffix
{
	char byte;
};
constexpr suffix async_print_capture_define(::fast_io::io_reserve_type_t<char, suffix>, suffix v) noexcept
{
	return v;
}
constexpr auto async_print_cursor_type(::fast_io::io_reserve_type_t<char, suffix>) noexcept
{
	return ::fast_io::io_type<unsigned>;
}
constexpr auto async_print_points_define(::fast_io::io_reserve_type_t<char, suffix>) noexcept
{
	return ax::ordered_start_points<stage, 1, ax::point_kind::argument>{};
}
constexpr ::std::true_type async_print_prefixes_define(::fast_io::io_reserve_type_t<char, suffix>) noexcept
{
	return {};
}

/** @brief Publishes entry before the final character is produced. */
ax::value_print_step<char *> async_print_step_define(::fast_io::io_reserve_type_t<char, suffix>, unsigned &step,
													 suffix const &value, char *p, char *) noexcept
{
	if (!step++)
	{
		return {p, false, ax::value_checkpoint::start(stage::spell)};
	}
	*p++ = value.byte;
	return {p, true, {}};
}

/** @brief Independently contracts pairs and expands newlines, including an unmatched final CR. */
::std::string reference(::std::string input)
{
	::std::string result;
	result.reserve(2u * input.size());
	for (::std::size_t i{}; i != input.size(); ++i)
	{
		if (input[i] == '\r' && i + 1u != input.size() && input[i + 1u] == '\n')
		{
			++i;
		}
		if (input[i] == '\n')
		{
			result.push_back('\r');
		}
		result.push_back(input[i]);
	}
	return result;
}

/** @brief Parks the operation before the final field can supply its byte. */
template <typename Job>
ax::task<void> at_suffix(Job &job)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	constexpr auto point{ax::argument_subpoint<1, 0>};
	auto status{co_await job.template when_started<point>()};
	check(status.state(point) == ax::point_state::started && !status.done());
}

/** @brief Crosses converter ownership, file selection, runtime splitting and fmt lowering with one byte oracle. */
template <bool MarkWire>
void exercise(wire &out, ::std::string_view input, char last, bool format)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto inner = [&] {
		using engine = ::fast_io::trsc::lf_to_crlf;
		if constexpr (MarkWire)
		{
			return encode<engine>(::fast_io::mnp::async(out));
		}
		else
		{
			return encode<engine>(out);
		}
	}();
	auto outer{encode<::fast_io::trsc::crlf_to_lf>(::fast_io::mnp::async(::std::move(inner)))};
	auto inspect = [&](auto job)
#if defined(__HERBCEPTIONS__)
					   throws
#endif
	{
		at_suffix(job).get();
		constexpr auto window{(sizeof(::std::size_t) <= 2 ? 128u : 4096u)};
		check((out.used != 0u) == (out.permits_prefixes && input.size() >= window));
		job.get();
		::std::string full{input};
		full.push_back(last);
		check((::std::string_view{out.bytes, out.used} == reference(::std::move(full))));
		check(MarkWire ? (out.async_calls && !out.sync_calls) : (out.sync_calls && !out.async_calls));
	};
	if (format)
	{
		inspect(::fast_io::fmt::print<"{}{}">(::fast_io::mnp::async(::std::move(outer)), input, ::fast_io::mnp::async(suffix{last})));
	}
	else
	{
		inspect(::fast_io::io::print(::fast_io::mnp::async(::std::move(outer)), input, ::fast_io::mnp::async(suffix{last})));
	}
}
} // namespace fixture

int main(int argc, char **argv)
{
	unsigned long count{argc > 1 ? ::std::strtoul(argv[1], nullptr, 10) : 128ul};
	auto seed{argc > 2 ? static_cast<::std::uint32_t>(::std::strtoul(argv[2], nullptr, 10)) : 8491u};
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		char text[8231];
		for (::std::size_t i{}; i != sizeof(text); ++i)
		{
			text[i] = i % 19u == 0 ? '\n' : i % 31u == 0 ? '\r'
														 : static_cast<char>(i & 255u);
		}
		text[4095] = text[8191] = '\r';
		text[4096] = text[8192] = '\n';
		auto run = [&](::std::size_t n, unsigned bits)
#if defined(__HERBCEPTIONS__)
					   throws
#endif
		{
			fixture::wire out;
			out.permits_prefixes = (bits & 1u) != 0;
			auto last{(bits & 2u) ? '\n' : '\r'};
			if (bits & 4u)
				fixture::exercise<true>(out, {text, n}, last, bits & 8u);
			else
				fixture::exercise<false>(out, {text, n}, last, bits & 8u);
		};
		for (auto n : {0u, 4095u, 4096u, 4097u, 8191u, 8192u, 8193u})
		{
			for (unsigned bits{}; bits != 16u; ++bits)
			{
				run(n, bits);
			}
		}
		while (count--)
		{
			seed = seed * 1664525u + 1013904223u;
			run(seed % (sizeof(text) + 1u), seed >> 24u);
		}
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		return 1;
	}
#endif
}
