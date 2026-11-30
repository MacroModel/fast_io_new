/** @file @brief Proves that unmarked public calls never instantiate an endpoint's asynchronous description. */
#include <fast_io.h>
#include <fast_io_format/format.h>
#include <cstdlib>
#include <string_view>

namespace fixture
{
/** @brief Stores the output bytes and counts exactly those calls made by synchronous customizations. */
struct device
{
	char bytes[16]{};
	unsigned size{}, scans{}, copies{};
};

/** @brief The ordinary synchronous protocols accept a non-owning observer in either file position. */
struct observer
{
	using input_char_type = char;
	using output_char_type = char;
	device *owner;
};

constexpr observer io_stream_ref_define(device &d) noexcept { return {&d}; }

/** @brief A synchronous consumer never asks this deliberately uninstantiable provider for a graph. */
template <typename T> requires ::std::same_as<T, observer>
constexpr auto async_output_levels_define(fast_io::io_type_t<T>)
{
	static_assert(sizeof(T) == 0, "synchronous output instantiated an async file description");
}

/** @brief The input side independently rejects any asynchronous capability query during a synchronous call. */
template <typename T> requires ::std::same_as<T, observer>
constexpr auto async_input_levels_define(fast_io::io_type_t<T>)
{
	static_assert(sizeof(T) == 0, "synchronous input instantiated an async file description");
}

/** @brief Records the exact encoded characters seen by the original write protocol. */
void write_all_overflow_define(observer out, char const *first, char const *last) noexcept
{
	for (; first != last; ++first)
	{
		if (out.owner->size == sizeof(out.owner->bytes)) std::abort();
		out.owner->bytes[out.owner->size++] = *first;
	}
}

struct value { int n{}; };
struct proxy { value *target; };
constexpr proxy scan_alias_define(fast_io::io_alias_t, value &n) noexcept { return {&n}; }

/** @brief Gives the original whole-group scanner a distinguishable result. */
bool status_scan_define(observer in, proxy &v) noexcept
{
	++in.owner->scans;
	v.target->n = 37;
	return true;
}

/** @brief Verifies that the public input-first transfer reaches the previous output-first EOF customization. */
fast_io::transmit_result status_transmit_until_eof_define(observer out, observer in) noexcept
{
	++out.owner->copies;
	return {in.owner->size};
}
}

/** @brief Exercises the ordinary entry points under every supported exception mode. */
int exercise()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	fixture::device in{}, out{};
	fast_io::io::print(in, "x=", 42);
	fast_io::fmt::print<"[{}]">(in, 7);
	fixture::value value{};
	fast_io::io::scan(in, value);
	if (value.n != 37 || in.scans != 1) return 1;
	auto copied = fast_io::io::transmit(in, out);
	if (copied.transmitted != 7 || out.copies != 1 || in.copies != 0) return 1;
	if (std::string_view{in.bytes, in.size} != "x=42[7]") return 1;
	return fast_io::to<unsigned>(std::string_view{"42"}) == 42u ? 0 : 1;
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try { return exercise(); }
	catch throws(std::error) { return 1; }
#else
	return exercise();
#endif
}
