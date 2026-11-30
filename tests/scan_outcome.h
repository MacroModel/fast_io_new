#pragma once

#include <fast_io.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace fast_io_test
{
/** @brief Runs one test operation and distinguishes clean exhaustion from every other error.
 * @details A failing field can follow a committed prefix. The caller inspects the actual targets and cursor
 * after this function returns. An unexpected error retains its domain and propagates to the test runner.
 */
template <typename Operation>
constexpr bool completed_before_eof(Operation &&operation) FAST_IO_TEST_THROWS
{
#if defined(__HERBCEPTIONS__)
	try { operation(); }
	catch throws (::std::error error)
	{
		if (error == ::std::parse_errc::end_of_file) return false;
		throw throws error;
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try { operation(); }
	catch (::fast_io::error error)
	{
		if (error == ::fast_io::parse_code::end_of_file) return false;
		throw;
	}
#else
	operation();
#endif
	return true;
}
}
