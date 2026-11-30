#include <cstddef>

#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include "../scan_outcome.h"

namespace
{

struct target_size_fragment
{
	::fast_io::string const *source{};
};

inline constexpr ::std::size_t print_reserve_size(
	::fast_io::io_reserve_type_t<char, target_size_fragment>,
	target_size_fragment fragment) noexcept
{
	return fragment.source->size();
}

inline constexpr ::std::size_t print_reserve_static_stack_size(
	::fast_io::io_reserve_type_t<char, target_size_fragment>) noexcept
{
	return 64u;
}

inline constexpr char *print_reserve_define(
	::fast_io::io_reserve_type_t<char, target_size_fragment>, char *out,
	target_size_fragment fragment) noexcept
{
	for (::std::size_t index{}; index != fragment.source->size(); ++index)
		*out++ = 'x';
	return out;
}

inline constexpr ::std::true_type print_fragment_c_space_free(
	::fast_io::io_reserve_type_t<char, target_size_fragment>) noexcept
{
	return {};
}

struct throwing_fragment
{
};

inline constexpr ::std::size_t print_reserve_size(
	::fast_io::io_reserve_type_t<char, throwing_fragment>) noexcept
{
	return 1u;
}

inline char *print_reserve_define(
	::fast_io::io_reserve_type_t<char, throwing_fragment>, char *out,
	throwing_fragment)
{
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	(void)out;
	throw 42;
#else
	*out = 'x';
	return out + 1;
#endif
}

inline constexpr ::std::true_type print_fragment_c_space_free(
	::fast_io::io_reserve_type_t<char, throwing_fragment>) noexcept
{
	return {};
}

struct empty_fragment
{
};

inline constexpr ::std::size_t print_reserve_size(
	::fast_io::io_reserve_type_t<char, empty_fragment>, empty_fragment) noexcept
{
	return 0u;
}

inline constexpr ::std::size_t print_reserve_static_stack_size(
	::fast_io::io_reserve_type_t<char, empty_fragment>) noexcept
{
	return 1u;
}

inline constexpr char *print_reserve_define(
	::fast_io::io_reserve_type_t<char, empty_fragment>, char *out,
	empty_fragment) noexcept
{
	return out;
}

inline constexpr ::std::true_type print_fragment_c_space_free(
	::fast_io::io_reserve_type_t<char, empty_fragment>) noexcept
{
	return {};
}

struct user_character
{
	inline constexpr operator char() const noexcept
	{
		return 'x';
	}
};

using user_character_view = ::fast_io::manipulators::chvw_t<user_character>;

static_assert(!::fast_io::details::to_c_space_free_source_shape_v<
			  char, target_size_fragment>);
static_assert(!::fast_io::details::to_c_space_free_source_shape_v<
			  char, throwing_fragment>);
static_assert(!::fast_io::details::to_c_space_free_source_shape_v<
			  char, empty_fragment>);
static_assert(!::fast_io::details::to_c_space_free_source_shape_v<
			  char, user_character_view>);

int run() FAST_IO_TEST_THROWS
{
	::fast_io::string target{"abc"};
	::fast_io::inplace_to(target, target_size_fragment{__builtin_addressof(target)});
	if (target != "xxx")
		return 1;

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	target = "old";
	try
	{
		::fast_io::inplace_to(target, throwing_fragment{});
		return 2;
	}
	catch (int value)
	{
		if (value != 42 || target != "old")
			return 3;
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error)
	{
		auto boxed{::std::exception_cast_std_error<int const *>(error)};
		if (!boxed || *boxed != 42 || target != "old")
			return 6;
	}
#endif
#endif

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	target = "old";
	try
	{
		::fast_io::inplace_to(target, empty_fragment{});
		return 4;
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error)
	{
		if (target != "old" || error != ::std::parse_errc::end_of_file)
			return 5;
	}
#else
	catch (::fast_io::error error)
	{
		if (target != "old" || error != ::fast_io::parse_code::end_of_file)
			return 5;
	}
#endif
#endif
	return 0;
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try { return run(); }
	catch throws (::std::error) { return 7; }
#else
	return run();
#endif
}
