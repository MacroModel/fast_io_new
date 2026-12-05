#include <fast_io.h>
#include "workload.h"

namespace async_benchmark
{

/** @brief Starts all fast_io transfers on one issuing thread, then consumes their verified byte counts. */
template <bool MarkInput, bool MarkOutput, ::std::size_t... I>
void copy_fast_io(::std::vector<lane> &lanes, ::std::index_sequence<I...>)
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		if constexpr (MarkInput || MarkOutput)
		{
			auto endpoint = []<bool Mark>(int fd) {
				if constexpr (Mark)
				{
					return ::fast_io::mnp::async(::fast_io::posix_io_observer{fd});
				}
				else
				{
					return ::fast_io::posix_io_observer{fd};
				}
			};
			::std::array jobs{::fast_io::io::transmit(endpoint.template operator()<MarkInput>(lanes[I].input.fd),
													  endpoint.template operator()<MarkOutput>(lanes[I].output.fd))...};
			::fast_io::async::details::run(jobs[I]...);
			((lanes[I].total = jobs[I].get().transmitted), ...);
		}
		else
		{
			// The synchronous control runs each independent lane on the same issuer.
			((lanes[I].total = ::fast_io::io::transmit(::fast_io::posix_io_observer{lanes[I].input.fd},
													   ::fast_io::posix_io_observer{lanes[I].output.fd})
								   .transmitted),
			 ...);
		}

#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error error)
	{
		::std::fprintf(stderr, "fast_io transfer failed (%zu)\n", error.code());
		::std::abort();
	}
#endif
}

} // namespace async_benchmark

/** @brief Runs a verified single-issuer transfer workload. */
int main(int argc, char **argv)
{
	using namespace async_benchmark;
	return main_impl(argc, argv, []<unsigned N>(char const *engine, char const *directory, ::std::size_t bytes, unsigned repetitions) {
		auto dispatch = [&]<bool Input, bool Output> {
			measure<lane>(engine, directory, bytes, N, repetitions, [](auto &lanes) {
				copy_fast_io<Input, Output>(lanes, ::std::make_index_sequence<N>{});
			});
		};
		if (::std::strcmp(engine, "input") == 0)
		{
			dispatch.template operator()<true, false>();
		}
		else if (::std::strcmp(engine, "output") == 0)
		{
			dispatch.template operator()<false, true>();
		}
		else if (::std::strcmp(engine, "sync") == 0)
		{
			dispatch.template operator()<false, false>();
		}
		else
		{
			check(::std::strcmp(engine, "both") == 0 || ::std::strcmp(engine, "fast_io") == 0);
			dispatch.template operator()<true, true>();
		}
	});
}
