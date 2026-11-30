/** @file
 * @brief Exercises the unmodified trcrsired/fast_io Linux coroutine API on the common file-copy workload.
 * @details Build with the upstream include path alone and a Herbceptions-enabled compiler.
 */
#include <fast_io_freestanding.h>
#include <fast_io_dsal/impl/misc/push_warnings.h>
#include <fast_io_dsal/impl/misc/push_macros.h>
#include <fast_io_hosted/api_encoding_converter/impl.h>
#include <fast_io_hosted/mmap.h>
#include <fast_io_hosted/mmap/impl.h>
#include <ctime>
#include <fast_io_unit/timespec.h>
#include <fast_io_hosted/posix_status.h>
#include <fast_io_dsal/impl/common.h>
#include <fast_io_dsal/impl/tuple.h>
#include <fast_io_dsal/impl/string_view.h>
#include <fast_io_dsal/impl/cstring_view.h>
#include <fast_io_dsal/impl/string.h>
#include <fast_io_dsal/impl/vector.h>
#include <fast_io_hosted/platforms/native_base.h>
#include <fast_io_dsal/impl/misc/pop_macros.h>
#include <fast_io_dsal/impl/misc/pop_warnings.h>
#include <array>
#include "workload.h"

namespace async_benchmark
{
/** @brief Copies one lane to EOF using the upstream destination-first transmit operation. */
::fast_io::io_async_task<> copy_lane(::fast_io::linux_io_uring_observer ring, lane &item) throws
{
	co_await ::fast_io::operations::async_transmit_all_bytes(ring, {}, ::fast_io::posix_io_observer{item.output.fd},
															 {}, ::fast_io::posix_io_observer{item.input.fd}, {}, {});
	// The upstream all-bytes operation returns void. Read the confirmed output position for the shared validator.
	auto const end{::lseek(item.output.fd, 0, SEEK_CUR)};
	check(end >= 0);
	item.total = static_cast<::std::size_t>(end);
}

/** @brief Starts all upstream coroutines before driving the scheduler and consumes every completion error. */
template <::std::size_t... I>
void copy_upstream(::fast_io::linux_io_uring_observer ring, ::std::vector<lane> &lanes, ::std::index_sequence<I...>) throws
{
	::std::array jobs{copy_lane(ring, lanes[I])...};
	(jobs[I].resume(), ...);
	while (!(jobs[I].done() && ...))
	{
		::fast_io::io_async_wait(ring);
	}
	(jobs[I].rethrow_if_error(), ...);
}
} // namespace async_benchmark

/** @brief Reuses the upstream ring across warmup and all measured passes, as in the upstream scheduler model. */
int main(int argc, char **argv)
{
	using namespace async_benchmark;
	return main_impl(argc, argv, []<unsigned N>(char const *engine, char const *directory, ::std::size_t bytes, unsigned repetitions) {
		check(::std::strcmp(engine, "upstream") == 0 || ::std::strcmp(engine, "upstream-sqpoll") == 0);
		try
		{
			::fast_io::linux_io_uring ring{::std::strcmp(engine, "upstream-sqpoll") == 0 ? ::fast_io::linux_io_uring{::fast_io::io_async} : ::fast_io::linux_io_uring{::fast_io::native_interface, 64, 0}};
			::fast_io::linux_io_uring_observer const observer{ring.native_handle()};
			measure<lane>(engine, directory, bytes, N, repetitions, [&](auto &lanes) {
				try
				{
					copy_upstream(observer, lanes, ::std::make_index_sequence<N>{});
				}
				catch throws(::std::error error)
				{
					::std::fprintf(stderr, "upstream transmit failed (%zu)\n", error.code());
					::std::abort();
				}
			});
		}
		catch throws(::std::error error)
		{
			::std::fprintf(stderr, "upstream io_uring setup failed (%zu)\n", error.code());
			::std::abort();
		}
	});
}
