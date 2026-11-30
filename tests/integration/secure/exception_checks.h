/** @file @brief Checks the exception or process-termination contract of synchronous TLS test operations. */
#pragma once

#include "../../scan_outcome.h"
#include <cstdlib>
#include <optional>
#include "../../posix_termination.h"

namespace fast_io_test
{
/** @brief Returns the precise fast_io error delivered by a synchronous blocking operation. */
template <typename F>
std::optional<fast_io::error> blocking_error(F &&operation)
{
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try { operation(); }
	catch (fast_io::error error) { return error; }
#else
	operation();
#endif
	return {};
}

/** @brief Exercises a blocking failure in the parent when it is catchable and in a child when it is fatal. */
template <typename F>
void blocking_case(bool fatal_without_cxx, F &&operation) FAST_IO_TEST_THROWS
{
#if !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
	if (fatal_without_cxx)
	{
		if (!terminated_as_configured(child_status(operation))) std::_Exit(1);
		return;
	}
#else
	(void)fatal_without_cxx;
#endif
	operation();
}
}
