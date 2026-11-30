#include "matrix.h"

#include <csignal>
#include <cstdlib>
#include <sys/wait.h>
#include <unistd.h>

using namespace cast_matrix;

namespace
{
void exit_on_trap(int code)
{
	std::_Exit(128 + code);
}

int rejected_conversion(cast_function convert, words input)
{
	auto const child{::fork()};
	if (child < 0)
	{
		return -1;
	}
	if (child == 0)
	{
		auto const result{convert(input)};
		std::_Exit(result.low || result.high ? 1 : 0);
	}
	int status{};
	if (::waitpid(child, &status, 0) != child)
	{
		return -1;
	}
	return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}

} // namespace

int main(int argc, char **argv)
{
	static_assert(CHAR_BIT == 8);
	std::signal(SIGABRT, exit_on_trap);
	std::signal(SIGFPE, exit_on_trap);
	std::signal(SIGILL, exit_on_trap);
	std::signal(SIGTRAP, exit_on_trap);
	if (argc == 2 && std::strcmp(argv[1], "inventory") == 0)
	{
		inventory(supported_types{});
		return 0;
	}
	unsigned source{}, destination{};
	unsigned long long low{}, high{};
	bool const check_termination{argc == 2 && std::strcmp(argv[1], "terminate") == 0};
	std::setvbuf(stdout, nullptr, _IOLBF, 0);
	while (std::scanf("%u%u%llx%llx", &source, &destination, &low, &high) == 4)
	{
		if (dispatch.size() <= source || dispatch.size() <= destination ||
			dispatch[source][destination] == nullptr)
		{
			return 2;
		}
		auto const operation{dispatch[source][destination]};
		if (check_termination)
		{
			std::printf("%d\n", rejected_conversion(operation, {low, high}));
		}
		else
		{
			auto const result{operation({low, high})};
			std::printf("%016llx %016llx\n", static_cast<unsigned long long>(result.low),
						static_cast<unsigned long long>(result.high));
		}
	}
	return std::feof(stdin) ? 0 : 3;
}
