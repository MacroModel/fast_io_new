/** @file @brief Uses libuv stream read, immediate write and completion callbacks on the shared echo workload. */
#include <uv.h>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace
{
/** @brief Retains one output range until the corresponding write has completed. */
struct lane
{
	uv_tcp_t tcp{};
	uv_pipe_t source_pipe{}, destination_pipe{};
	uv_stream_t *input{}, *output{};
	uv_write_t pending{};
	std::array<char, 65536> buffer;
	std::size_t count{}, expected{};
};

void incoming(uv_stream_t *handle, ssize_t n, uv_buf_t const *buffer);

/** @brief Returns the reusable per-lane receive buffer to the libuv runtime. */
void allocate(uv_handle_t *handle, std::size_t, uv_buf_t *buffer)
{
	auto &state{*static_cast<lane *>(handle->data)};
	*buffer = uv_buf_init(state.buffer.data(), state.buffer.size());
}

/** @brief Closes the inherited handles once EOF has confirmed the byte count. */
void done(lane &state)
{
	if (state.count != state.expected) std::abort();
	uv_close(reinterpret_cast<uv_handle_t *>(state.input), nullptr);
	if (state.input != state.output)
	{
		uv_close(reinterpret_cast<uv_handle_t *>(state.output), nullptr);
	}
}

/** @brief Restarts reading after the buffer is free for the next incoming block. */
void delivered(uv_write_t *request, int status)
{
	if (status != 0) std::abort();
	auto &state{*static_cast<lane *>(request->data)};
	if (uv_read_start(state.input, allocate, incoming) != 0) std::abort();
}

/** @brief Tries the synchronous write hint before buffering any unsent suffix in a libuv request. */
void incoming(uv_stream_t *handle, ssize_t n, uv_buf_t const *buffer)
{
	auto &state{*static_cast<lane *>(handle->data)};
	if (n < 0)
	{
		if (n != UV_EOF) std::abort();
		done(state);
		return;
	}
	if (n == 0) return;
	auto amount{static_cast<unsigned>(n)};
	state.count += amount;
	auto range{uv_buf_init(buffer->base, amount)};
	auto sent{uv_try_write(state.output, &range, 1)};
	if (sent == n) return;
	if (sent < 0 && sent != UV_EAGAIN) std::abort();
	if (sent > 0)
	{
		range.base += sent;
		range.len -= static_cast<unsigned>(sent);
	}
	if (uv_read_stop(handle) != 0 ||
		uv_write(&state.pending, state.output, &range, 1, delivered) != 0) std::abort();
}

/** @brief Attaches an inherited stream without counting listen, accept, or descriptor creation. */
void attach(uv_loop_t &loop, lane &state, char const *kind, int input, int output, std::size_t expected)
{
	state.expected = expected;
	if (std::strcmp(kind, "tcp") == 0)
	{
		if (input != output || uv_tcp_init(&loop, &state.tcp) != 0 || uv_tcp_open(&state.tcp, input) != 0) std::abort();
		state.input = state.output = reinterpret_cast<uv_stream_t *>(&state.tcp);
	}
	else
	{
		if (uv_pipe_init(&loop, &state.source_pipe, false) != 0 || uv_pipe_open(&state.source_pipe, input) != 0) std::abort();
		state.input = state.output = reinterpret_cast<uv_stream_t *>(&state.source_pipe);
		if (input != output)
		{
			if (uv_pipe_init(&loop, &state.destination_pipe, false) != 0 ||
				uv_pipe_open(&state.destination_pipe, output) != 0) std::abort();
			state.output = reinterpret_cast<uv_stream_t *>(&state.destination_pipe);
		}
	}
	state.input->data = &state;
	state.pending.data = &state;
	if (uv_read_start(state.input, allocate, incoming) != 0) std::abort();
}
}

/** @brief Drives all the asynchronous endpoints through one libuv loop. */
int main(int argc, char **argv)
{
	if (argc != 5 && argc != 19) return 2;
	std::array<lane, 8> lanes;
	auto expected{static_cast<std::size_t>(std::strtoull(argv[2], nullptr, 10))};
	uv_loop_t loop;
	if (uv_loop_init(&loop) != 0) return 1;
	for (int i{3}; i < argc; i += 2)
	{
		attach(loop, lanes[(i - 3) / 2], argv[1], std::atoi(argv[i]), std::atoi(argv[i + 1]), expected);
	}
	uv_run(&loop, UV_RUN_DEFAULT);
	return uv_loop_close(&loop) == 0 ? 0 : 1;
}
