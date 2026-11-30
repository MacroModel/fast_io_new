/** @file @brief Checks process termination in a fresh single-threaded POSIX test child. */
#pragma once

#include <fast_io.h>
#include <cstdlib>
#include <initializer_list>
#if !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
#include <cerrno>
#include <csignal>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace fast_io_test
{
#if !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
/** @brief Runs a test operation in a child and encodes its termination signal in the exit status.
 * @details Install the handlers before starting peer threads. A synchronous trap from fast_terminate
 * then has the same observable cause on platforms with different native trap signals. Assertions and
 * unexpected HC errors exit with code one. The handler uses only the async-signal-safe _exit call.
 */
template <typename F>
int child_status(F &&operation)
{
	auto pid = ::fork();
	if (pid == -1) std::abort();
	if (pid == 0)
	{
		struct sigaction handler{};
		handler.sa_handler = [](int signal) { ::_exit(128 + signal); };
		if (::sigemptyset(&handler.sa_mask) != 0) std::_Exit(1);
		for (int signal : {SIGILL, SIGTRAP, SIGABRT})
		{
			if (::sigaction(signal, &handler, nullptr) != 0) std::_Exit(1);
		}
#if defined(__HERBCEPTIONS__)
		try { operation(); }
		catch throws(std::error) { std::_Exit(1); }
#else
		operation();
#endif
		std::_Exit(0);
	}
	int status{};
	pid_t result;
	do { result = ::waitpid(pid, &status, 0); } while (result == -1 && errno == EINTR);
	if (result != pid) std::abort();
	return status;
}

/** @brief Identifies the termination signal produced by fast_terminate on this compiler and ISA. */
inline bool terminated_as_configured(int status)
{
	static int const reference = child_status([] { fast_io::fast_terminate(); });
	if (WIFSIGNALED(reference)) return WIFSIGNALED(status) && WTERMSIG(reference) == WTERMSIG(status);
	return WIFEXITED(reference) && WEXITSTATUS(reference) >= 128 && status == reference;
}
#endif
}
