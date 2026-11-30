/** @file @brief Verifies which complete-input proofs survive normalization and materialization by to. */
#include <fast_io.h>
#include "../scan_outcome.h"

namespace fixture
{
struct target
{
	unsigned value{};
	::std::size_t *trace{};
};

struct scanner
{
	target *result;
};

/// @brief Normalizes the target once while retaining the test's optional route trace.
constexpr scanner scan_alias_define(::fast_io::io_alias_t, target &result) noexcept
{
	return {&result};
}

/// @brief Shares the library's actual unsigned-decimal grammar between the two test routes.
constexpr auto scan_contiguous_define(::fast_io::io_reserve_type_t<char, scanner>,
	char const *first, char const *last, scanner proxy) noexcept
{
	auto integer{::fast_io::io_scan_forward<char>(::fast_io::io_scan_alias(proxy.result->value))};
	return scan_contiguous_define(::fast_io::io_reserve_type<char, decltype(integer)>, first, last, integer);
}

/// @brief Records only the selected type-level proof and delegates all parse effects to the reference scanner.
template <::std::size_t Maximum>
constexpr auto to_scan_bounded_define(::fast_io::io_reserve_type_t<char, scanner> tag,
	::std::integral_constant<::std::size_t, Maximum>, char const *first, char const *last, scanner proxy) noexcept
{
	if (proxy.result->trace)
	{
		*proxy.result->trace = Maximum;
	}
	return scan_contiguous_define(tag, first, last, proxy);
}

struct field
{
	char const *data;
	::std::size_t size;
};

/// @brief Returns a single dynamic-length descriptor into the caller's storage.
constexpr ::fast_io::basic_io_scatter_t<char> print_scatter_define(::fast_io::io_reserve_type_t<char, field>, field f) noexcept
{
	return {f.data, f.size};
}

/// @brief Supplies the type bound for this particular scatter representation.
consteval ::std::size_t to_scatter_max_size(::fast_io::io_reserve_type_t<char, field>) noexcept { return 3; }

struct digit
{
	unsigned value;
};

/// @brief A reserve-only source always emits one decimal unit in this fixture.
consteval ::std::size_t print_reserve_size(::fast_io::io_reserve_type_t<char, digit>) noexcept { return 1; }
constexpr char *print_reserve_define(::fast_io::io_reserve_type_t<char, digit>, char *out, digit d) noexcept
{
	*out = static_cast<char>('0' + d.value % 10u);
	return out + 1;
}

using unsigned_target = ::fast_io::details::inplace_to_normalized_target_t<char, unsigned>;
static_assert(::fast_io::bounded_to_scannable<char, unsigned_target, 3>);
static_assert(!::fast_io::bounded_to_scannable<char, unsigned_target, SIZE_MAX>);
static_assert(::fast_io::bounded_to_scatter_source<char, field>);
static_assert(!::fast_io::bounded_to_scatter_source<char, ::fast_io::basic_io_scatter_t<char>>);
static_assert(::fast_io::details::to_spelling_maximum<1, 2>() == 3);
static_assert(::fast_io::details::to_spelling_maximum<0, SIZE_MAX>() == SIZE_MAX);
static_assert(::fast_io::details::to_spelling_maximum<SIZE_MAX - 1u, 2>() == SIZE_MAX);

/// @brief Checks literal, reserve and scatter proofs and the ordinary dynamic fallback at the public entry points.
constexpr bool routes() FAST_IO_TEST_THROWS
{
	::std::size_t bound{SIZE_MAX};
	target result{0, &bound};
	::fast_io::inplace_to(result, "123");
	if (result.value != 123 || bound != 3) return false;
	::fast_io::inplace_to(result, "1", digit{9});
	if (result.value != 19 || bound != 2) return false;
	::fast_io::inplace_to(result, field{"5", 1});
	if (result.value != 5 || bound != 3) return false;
	::fast_io::inplace_to(result, ::fast_io::mnp::bounded_cstr_scatter_t<char, 5>{"42", 2});
	if (result.value != 42 || bound != 5) return false;
	bound = SIZE_MAX;
	::fast_io::inplace_to(result, ::fast_io::basic_io_scatter_t<char>{"73", 2});
	return result.value == 73 && bound == SIZE_MAX && ::fast_io::to<target>(digit{7}).value == 7;
}
static_assert(routes());
} // namespace fixture

int main()
{
#if defined(__HERBCEPTIONS__)
	try { return !fixture::routes(); }
	catch throws (::std::error) { return 1; }
#else
	return !fixture::routes();
#endif
}
