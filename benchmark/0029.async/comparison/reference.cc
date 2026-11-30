/** @file @brief Independent liburing and libuv reference executables for the
 * shared EOF-copy workload. */
#include "workload.h"
#include <liburing.h>
#include <uv.h>

namespace async_benchmark
{
/** @brief Keeps the reference request and private pipe alive until all completions are drained. */
struct reference_lane : lane
{
	using lane::lane;
	uv_fs_t uv_request{};
	uv_buf_t uv_buffer{};
	int pipe_fds[2]{-1, -1};
	unsigned splice_chunk{};
	/** @brief Closes the optional pipe after verification. */
	~reference_lane()
	{
		if (pipe_fds[0] >= 0)
		{
			::close(pipe_fds[0]);
			::close(pipe_fds[1]);
		}
	}
	/** @brief Moves a lane during initial construction, before requests and pipes have been registered. */
	reference_lane(reference_lane &&other) noexcept
		: lane(static_cast<lane &&>(other))
	{}
};

/** @brief Submits one current-position operation to the reference liburing
 * queue. */
void prepare(::io_uring &ring, reference_lane &item)
{
	auto *sqe{::io_uring_get_sqe(&ring)};
	check(sqe != nullptr);
	if (item.pipe_fds[0] >= 0)
	{
		if (item.writing)
		{
			::io_uring_prep_splice(
				sqe, item.pipe_fds[0], -1, item.output.fd, -1,
				static_cast<unsigned>(item.available - item.offset), 0);
		}
		else
		{
			::io_uring_prep_splice(sqe, item.input.fd, -1, item.pipe_fds[1], -1,
								   item.splice_chunk, 0);
		}
		::io_uring_sqe_set_data(sqe, &item);
		return;
	}
	if (item.writing)
	{
		::io_uring_prep_write(sqe, item.output.fd, item.buffer.data() + item.offset,
							  static_cast<unsigned>(item.available - item.offset),
							  static_cast<unsigned long long>(-1));
	}
	else
	{
		::io_uring_prep_read(sqe, item.input.fd, item.buffer.data(),
							 static_cast<unsigned>(block_size),
							 static_cast<unsigned long long>(-1));
	}
	::io_uring_sqe_set_data(sqe, &item);
}

/** @brief Batches all ready CQEs before submitting the next round of liburing
 * operations. */
void copy_uring(::io_uring &ring, ::std::vector<reference_lane> &lanes)
{
	for (auto &item : lanes)
	{
		prepare(ring, item);
	}
	auto remaining{lanes.size()};
	while (remaining != 0)
	{
		int submitted;
		do
		{
			submitted = ::io_uring_submit_and_wait(&ring, 1);
		} while (submitted == -EINTR);
		check(submitted >= 0);
		unsigned head;
		::io_uring_cqe *entry;
		unsigned done{};
		io_uring_for_each_cqe(&ring, head, entry)
		{
			auto &item{
				*static_cast<reference_lane *>(::io_uring_cqe_get_data(entry))};
			if (item.complete(entry->res))
			{
				prepare(ring, item);
			}
			else
			{
				--remaining;
			}
			++done;
		}
		::io_uring_cq_advance(&ring, done);
	}
}

/** @brief Submits the next libuv read or write on the same descriptor and byte
 * range. */
void submit_uv(::uv_loop_t *loop, reference_lane &item);

/** @brief Advances a completed libuv lane and immediately enqueues its
 * successor. */
void completed_uv(::uv_fs_t *request)
{
	auto *loop{request->loop};
	auto &item{*static_cast<reference_lane *>(request->data)};
	auto const count{request->result};
	::uv_fs_req_cleanup(request);
	if (item.complete(count))
	{
		submit_uv(loop, item);
	}
}

/** @brief Keeps libuv request and buffer descriptors alive until their
 * completion callback. */
void submit_uv(::uv_loop_t *loop, reference_lane &item)
{
	item.uv_request.data = &item;
	if (item.writing)
	{
		item.uv_buffer =
			::uv_buf_init(item.buffer.data() + item.offset,
						  static_cast<unsigned>(item.available - item.offset));
		check(::uv_fs_write(loop, &item.uv_request, item.output.fd, &item.uv_buffer,
							1u, -1, completed_uv) == 0);
	}
	else
	{
		item.uv_buffer =
			::uv_buf_init(item.buffer.data(), static_cast<unsigned>(block_size));
		check(::uv_fs_read(loop, &item.uv_request, item.input.fd, &item.uv_buffer,
						   1u, -1, completed_uv) == 0);
	}
}

} // namespace async_benchmark

/** @brief Selects one external scheduler and runs its independently verified workload. */
int main(int argc, char **argv)
{
	using namespace async_benchmark;
	return main_impl(
		argc, argv,
		[]<unsigned N>(char const *engine, char const *directory,
					   ::std::size_t bytes, unsigned repetitions) {
			bool const splice{::std::strcmp(engine, "liburing-splice") == 0 ||
							  ::std::strcmp(engine, "liburing-splice-128k") == 0};
			bool const uring{splice || ::std::strcmp(engine, "liburing") == 0};
			bool const uv{::std::strcmp(engine, "libuv") == 0};
			check(uring || uv);
			::io_uring ring{};
			::uv_loop_t loop{};
			if (uring)
			{
				int initialized{-EINVAL};
#if defined(IORING_SETUP_NO_SQARRAY)
				initialized = ::io_uring_queue_init(
					64, &ring, IORING_SETUP_SINGLE_ISSUER | IORING_SETUP_NO_SQARRAY);
#endif
				check(initialized == 0 || (initialized == -EINVAL &&
										   ::io_uring_queue_init(64, &ring, 0) == 0));
			}
			if (uv)
			{
				check(::uv_loop_init(&loop) == 0);
#if UV_VERSION_HEX >= 0x013100
				// Enable libuv's own Linux SQPOLL backend where the installed library
				// supports it.
				int const configured{
					::uv_loop_configure(&loop, UV_LOOP_USE_IO_URING_SQPOLL)};
				check(configured == 0 || configured == UV_ENOSYS);
#endif
			}

			measure<reference_lane>(
				engine, directory, bytes, N, repetitions, [&](auto &lanes) {
					if (uring)
					{
						if (splice)
							for (auto &item : lanes)
								if (item.pipe_fds[0] < 0)
								{
									check(::pipe2(item.pipe_fds, O_CLOEXEC) == 0);
									item.splice_chunk =
										::std::strcmp(engine, "liburing-splice-128k") == 0
											? static_cast<unsigned>(block_size)
											: 1048576u;
									(void)::fcntl(item.pipe_fds[1], F_SETPIPE_SZ,
												  static_cast<int>(item.splice_chunk));
								}
						copy_uring(ring, lanes);
					}
					else
					{
						for (auto &item : lanes)
						{
							submit_uv(&loop, item);
						}
						check(::uv_run(&loop, UV_RUN_DEFAULT) == 0);
					}
				});
			if (uring)
			{
				::io_uring_queue_exit(&ring);
			}
			if (uv)
			{
				check(::uv_loop_close(&loop) == 0);
			}
		});
}
