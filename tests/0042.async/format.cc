#include <string>
#include <fast_io_format/format.h>

#if defined(__linux__)
#include <unistd.h>
#endif

namespace
{
/** @brief Describes four different guarantees about the same bounded emitter. */
enum class sizing
{
	static_exact,
	dynamic_exact,
	static_maximum,
	dynamic_maximum
};

template <sizing S>
struct leaf
{
	char value;
	unsigned count;
	/** @brief Returns the logical output length within the static five-unit bound. */
	constexpr unsigned length() const noexcept
	{
		if constexpr (S == sizing::static_exact)
		{
			return 2;
		}
		else
		{
			return count > 5 ? 5 : count;
		}
	}
};

/** @brief Publishes a type-only bound that is exact for the fixed-size leaf. */
template <sizing S>
	requires(S == sizing::static_exact || S == sizing::static_maximum)
constexpr ::std::size_t print_reserve_size(::fast_io::io_reserve_type_t<char, leaf<S>>) noexcept
{
	return S == sizing::static_exact ? 2u : 5u;
}

/** @brief Publishes a value-dependent bound with optional slack. */
template <sizing S>
	requires(S == sizing::dynamic_exact || S == sizing::dynamic_maximum)
constexpr ::std::size_t print_reserve_size(::fast_io::io_reserve_type_t<char, leaf<S>>, leaf<S> v) noexcept
{
	return v.length() + (S == sizing::dynamic_maximum ? 2u : 0u);
}

/** @brief Emits the logical range without writing into the slack in a maximum-size reservation. */
template <sizing S>
constexpr char *print_reserve_define(::fast_io::io_reserve_type_t<char, leaf<S>>, char *out, leaf<S> v) noexcept
{
	for (unsigned i{}; i != v.length(); ++i)
	{
		*out++ = v.value;
	}
	return out;
}

/** @brief Exposes exact length when it is available for an individual value. */
template <sizing S>
	requires(S == sizing::static_exact || S == sizing::dynamic_exact)
constexpr ::std::size_t print_reserve_precise_size(::fast_io::io_reserve_type_t<char, leaf<S>>, leaf<S> v) noexcept
{
	return v.length();
}

/** @brief Exposes the invariant two-unit exact length at the type level. */
constexpr ::std::size_t print_reserve_static_precise_size(::fast_io::io_reserve_type_t<char, leaf<sizing::static_exact>>) noexcept
{
	return 2;
}

/** @brief Emits an exact reservation using its provider's ordinary output semantics. */
template <sizing S>
	requires(S == sizing::static_exact || S == sizing::dynamic_exact)
constexpr char *print_reserve_precise_define(::fast_io::io_reserve_type_t<char, leaf<S>> tag, char *out, ::std::size_t, leaf<S> v) noexcept
{
	return print_reserve_define(tag, out, v);
}

/** @brief Provides an independently stored scatter operand in the middle of the same print record. */
struct separator
{};
/** @brief Returns a static scatter range whose storage spans the asynchronous write. */
constexpr ::fast_io::basic_io_scatter_t<char> print_scatter_define(::fast_io::io_reserve_type_t<char, separator>, separator) noexcept
{
	return {"::", 2};
}

/** @brief The output is destination-independent and the issued record copies all generated characters. */
template <sizing S>
constexpr auto async_print_reuse_define(::fast_io::io_reserve_type_t<char, leaf<S>>) noexcept
{
	return ::fast_io::async::materialize_at_issue;
}
/** @brief The output is destination-independent and the issued record copies all generated characters. */
[[maybe_unused]] constexpr auto async_print_reuse_define(::fast_io::io_reserve_type_t<char, separator>) noexcept
{
	return ::fast_io::async::materialize_at_issue;
}
static_assert(::fast_io::static_precise_reserve_printable<char, leaf<sizing::static_exact>>);
static_assert(::fast_io::precise_reserve_printable<char, leaf<sizing::dynamic_exact>>);
static_assert(::fast_io::reserve_printable<char, leaf<sizing::static_maximum>>);
static_assert(::fast_io::dynamic_reserve_printable<char, leaf<sizing::dynamic_maximum>>);
static_assert(::fast_io::scatter_printable<char, separator>);

/** @brief Exercises the same mixed plan on a semantic sink and a native byte-completion sink. */
template <typename Sink>
void print_bounds(Sink &sink, unsigned n)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::fast_io::io::print(::fast_io::mnp::async(sink), leaf<sizing::static_exact>{'a', 0}, leaf<sizing::dynamic_exact>{'b', n + 1},
						 separator{}, leaf<sizing::static_maximum>{'c', n}, leaf<sizing::dynamic_maximum>{'d', n + 2})
		.get();
}
/** @brief Returns a named staged record through the caller's result slot before any bytes are issued. */
template <typename Device>
[[gnu::noinline]] auto staged_format(Device &out, ::std::string_view text)
{
	return ::fast_io::fmt::print<"{}{}">(::fast_io::mnp::async(out), separator{}, text);
}

/** @brief Forces the first put-area refill and relocates both inline and heap-backed format records. */
bool moved_record()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	for (::std::size_t size : {0u, 1u, 61u, 62u, 63u, 64u, 65u, 511u})
	{
		::std::string wire, data(size, 'x');
		::fast_io::ostring_ref_std sink{&wire};
		auto chain{::fast_io::make_otranscoder(sink, ::fast_io::transcoders::lf_to_crlf{})};
		auto first{staged_format(chain, data)};
		auto second{::std::move(first)};
		data.assign(size, 'y');
		second.get();
		chain.finish();
		if (wire != "::" + ::std::string(size, 'x'))
		{
			return false;
		}
	}
	return true;
}

} // namespace


/** @brief Checks consteval grammar lowering, runtime operands and lifetime of rvalue format arguments. */
int main(int argc, char **)
{

	::std::string text;
	::fast_io::ostring_ref_std sink{&text};
	auto job{::fast_io::fmt::print<"{}={:04}">(::fast_io::mnp::async(sink), ::std::string("answer"), argc + 41)};
	job.get();
	if (text != "answer=0042")
	{
		return 1;
	}
	::std::u16string wide;
	::fast_io::u16ostring_ref_std wide_sink{&wide};
	::fast_io::fmt::u16printf<u"%d">(::fast_io::mnp::async(wide_sink), 123).get();
	if (wide != u"123")
	{
		return 2;
	}
	if (!moved_record())
	{
		return 6;
	}
	text.clear();
	print_bounds(sink, static_cast<unsigned>(argc));
	if (text != "aabb::cddd")
	{
		return 3;
	}
#if defined(__linux__)
	int fds[2];
	if (::pipe(fds) != 0)
	{
		return 4;
	}
	::fast_io::posix_file input{fds[0]}, output{fds[1]};
	print_bounds(output, static_cast<unsigned>(argc));
	output.close();
	char record[10]{};
	auto const read{::fast_io::operations::read_some(input, record, record + sizeof(record))};
	if (read != record + sizeof(record) || ::std::string_view(record, sizeof(record)) != text)
	{
		return 5;
	}
#endif
	return 0;
}
