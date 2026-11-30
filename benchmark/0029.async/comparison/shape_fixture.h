#pragma once
#include <fast_io.h>

namespace async_shape_fixture
{
/** @brief Describes the information available at planning time for one range emitter. */
enum class shape
{
	static_exact,
	dynamic_exact,
	static_max,
	dynamic_max
};

/** @brief Stores a test width in the generator domain [1, 4], shared by the planner and independent oracle. */
template <shape S>
struct field
{
	unsigned width;
	/** @brief Returns the record's actual field width; only the first field has an invariant width. */
	constexpr unsigned size() const noexcept
	{
		return S == shape::static_exact ? 2u : width;
	}
};

/** @brief Publishes the type-only exact length or static upper bound. */
template <std::integral Char, shape S>
	requires(S == shape::static_exact || S == shape::static_max)
constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<Char, field<S>>) noexcept
{
	return S == shape::static_exact ? 2u : 4u;
}

/** @brief Publishes the value-dependent length or upper bound. */
template <std::integral Char, shape S>
	requires(S == shape::dynamic_exact || S == shape::dynamic_max)
constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<Char, field<S>>, field<S> f) noexcept
{
	return f.size() + (S == shape::dynamic_max ? 2u : 0u);
}

/** @brief Fills the logical range with a character unique to this shape. */
template <std::integral Char, shape S>
constexpr Char *print_reserve_define(fast_io::io_reserve_type_t<Char, field<S>>, Char *out, field<S> f) noexcept
{
	for (unsigned i{}; i != f.size(); ++i)
	{
		*out++ = static_cast<Char>('A' + static_cast<int>(S));
	}
	return out;
}

/** @brief Enables the exact-size protocol only for the two exact fields. */
template <std::integral Char, shape S>
	requires(S == shape::static_exact || S == shape::dynamic_exact)
constexpr std::size_t print_reserve_precise_size(fast_io::io_reserve_type_t<Char, field<S>>, field<S> f) noexcept
{
	return f.size();
}

/** @brief Provides the invariant two-unit size at type level. */
template <std::integral Char>
constexpr std::size_t print_reserve_static_precise_size(fast_io::io_reserve_type_t<Char, field<shape::static_exact>>) noexcept
{
	return 2u;
}

/** @brief Emits the exact count selected by the planner. */
template <std::integral Char, shape S>
	requires(S == shape::static_exact || S == shape::dynamic_exact)
constexpr Char *print_reserve_precise_define(fast_io::io_reserve_type_t<Char, field<S>> t, Char *out, std::size_t, field<S> f) noexcept
{
	return print_reserve_define(t, out, f);
}

/** @brief Keeps the scatter source alive for the complete coroutine. */
struct separator
{};
template <std::integral Char>
inline constexpr Char punctuation[2]{static_cast<Char>(':'), static_cast<Char>(':')};

/** @brief Exposes a typed scatter range in the middle of the record. */
template <std::integral Char>
constexpr fast_io::basic_io_scatter_t<Char> print_scatter_define(fast_io::io_reserve_type_t<Char, separator>, separator) noexcept
{
	return {punctuation<Char>, 2u};
}

/** @brief Certifies that materializing this immutable range value at issue preserves its complete output. */
template <std::integral Char, shape S>
constexpr auto async_print_reuse_define(fast_io::io_reserve_type_t<Char, field<S>>) noexcept
{
	return fast_io::async::materialize_at_issue;
}

/** @brief Certifies that materializing the immutable static scatter preserves the separator output. */
template <std::integral Char>
constexpr auto async_print_reuse_define(fast_io::io_reserve_type_t<Char, separator>) noexcept
{
	return fast_io::async::materialize_at_issue;
}
} // namespace async_shape_fixture
