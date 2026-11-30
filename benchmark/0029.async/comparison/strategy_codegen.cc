/** @file @brief Exposes representative public calls for isolated frontend, RSS, text-size and disassembly measurements. */
#include <fast_io_format.h>
#include "shape_fixture.h"

#if defined(__HERBCEPTIONS__)
#define FAST_IO_PROBE_THROWS throws
#else
#define FAST_IO_PROBE_THROWS
#endif

/** @brief Preserves a dynamic length and an independent immutable scatter across a marked output call.
 * @pre The fixture supplies a width between one and four code units. */
extern "C" void pair_print(fast_io::obuffer_view &out, unsigned width, unsigned n) FAST_IO_PROBE_THROWS
{
	using namespace async_shape_fixture;
	fast_io::io::print(::fast_io::async::async(out), field<shape::dynamic_max>{width}, separator{}, n).get();
}

/** @brief Keeps the syntax-owned and runtime operands in one structural-format record. */
extern "C" void format_pair(fast_io::obuffer_view &out, unsigned n) FAST_IO_PROBE_THROWS
{
	fast_io::fmt::print<"x={}!">(::fast_io::async::async(out), n).get();
}

/** @brief Takes three independent decimal targets and uses the public exception delivery path. */
extern "C" void tuple_scan(fast_io::ibuffer_view &in, unsigned &a, unsigned &b, unsigned &c) FAST_IO_PROBE_THROWS
{
	fast_io::io::scan(::fast_io::async::async(in), a, b, c).get();
}

/** @brief Exercises equal-width resident transfer and exposes its committed count. */
extern "C" std::uintmax_t view_copy(fast_io::ibuffer_view &in, fast_io::obuffer_view &out) FAST_IO_PROBE_THROWS
{
	return fast_io::io::transmit(::fast_io::async::async(in), ::fast_io::async::async(out)).get().transmitted;
}

#undef FAST_IO_PROBE_THROWS
