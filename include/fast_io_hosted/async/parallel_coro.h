#pragma once

/*
 * ============================================================================
 * COROUTINE TASK SCHEDULING (`fast_io::parallel`) & QUADRANT (1, 1) ASYNC × PARALLEL `fast_io::io`
 * ============================================================================
 *
 * Orthogonality of Execution Dimensions:
 *   - `mnp::async(x)` governs caller non-occupation (returns coroutine/awaitable without blocking the
 *     `SINGLE_ISSUER` I/O ring or caller coroutine).
 *   - `mnp::parallel*(x)` governs multi-threaded work-stealing / static / affinity / NUMA partitioning.
 *   - When BOTH `mnp::async` and `mnp::parallel*` intents are present (`has_async_intent && has_parallel_intent`),
 *     `fast_io::io` dispatches here (`Quadrant (1, 1)`), offloading multi-threaded execution via
 *     the issuer work queue and coupling seamlessly with `io_uring` / `IoRing` / `IOCP` / `kqueue`!
 */

namespace fast_io::details::scheduler_impl
{

inline void resume_coroutine_task_leaf(void *raw_addr, ::std::size_t) noexcept
{
	::std::coroutine_handle<>::from_address(raw_addr).resume();
}

template <::fast_io::parallel::work_stealing_scheduler S>
struct schedule_on_awaiter
{
	S *sched{};
	::std::size_t target_node{static_cast<::std::size_t>(-1)};

	constexpr bool await_ready() const noexcept
	{
		return sched == nullptr || ::fast_io::operations::scheduler_is_single_threaded(*sched);
	}

	void await_suspend(::std::coroutine_handle<> handle) noexcept
	{
		if (target_node == static_cast<::std::size_t>(-1))
		{
			::fast_io::operations::schedule_task(*sched, resume_coroutine_task_leaf, handle.address());
		}
		else
		{
			::fast_io::operations::schedule_task_on_node(*sched, target_node, resume_coroutine_task_leaf, handle.address());
		}
	}

	constexpr void await_resume() const noexcept
	{
	}
};

} // namespace fast_io::details::scheduler_impl

namespace fast_io::async::details
{

template <typename ComputeFn>
struct issuer_safe_parallel_awaiter : work_request
{
	ComputeFn compute;
	bool skip_suspend{};

	explicit issuer_safe_parallel_awaiter(ComputeFn &&fn, bool run_inline_immediately = false) noexcept
		: compute(::std::move(fn)), skip_suspend(run_inline_immediately)
	{
		this->execute = [](work_request &req) noexcept {
			static_cast<issuer_safe_parallel_awaiter &>(req).compute();
		};
	}

	constexpr bool await_ready() const noexcept
	{
		return skip_suspend;
	}

	bool await_suspend(::std::coroutine_handle<> handle) noexcept
	{
#if defined(FAST_IO_ASYNC_POSIX) || defined(FAST_IO_ASYNC_NT) || defined(FAST_IO_ASYNC_WIN9X)
		enable_platform();
#endif
		this->continuation = handle;
		if (current_loop != nullptr &&
			current_loop->standalone_root != handle &&
			current_loop->submit_work != nullptr)
		{
			if (current_loop->submit_work(current_loop->context, *this))
			{
				return true;
			}
		}
		compute();
		return false;
	}

	void await_resume() noexcept
	{
		if (skip_suspend)
		{
			compute();
		}
	}
};

// Dispatch one callable through the active issuer. The parallel I/O driver chooses
// when to execute inline and the callable chooses the scheduler for its shards.
template <typename ComputeFn>
[[nodiscard]] inline auto submit_compute(ComputeFn &&fn, bool run_inline) noexcept
{
	return issuer_safe_parallel_awaiter<::std::remove_cvref_t<ComputeFn>>{::std::forward<ComputeFn>(fn), run_inline};
}
} // namespace fast_io::async::details

namespace fast_io::parallel
{

/**
 * @brief Transfers execution of the current C++20 coroutine onto a `work_stealing_scheduler` Chase-Lev deque.
 */
template <work_stealing_scheduler S>
[[nodiscard]] inline constexpr ::fast_io::details::scheduler_impl::schedule_on_awaiter<S> schedule_on(S &sched) noexcept
{
	return {__builtin_addressof(sched), static_cast<::std::size_t>(-1)};
}

[[nodiscard]] inline ::fast_io::details::scheduler_impl::schedule_on_awaiter<work_stealing_pool>
schedule_on() noexcept
{
	return schedule_on(global_scheduler());
}

/**
 * @brief Transfers execution of the current C++20 coroutine onto a worker bound to `numa_node`.
 */
template <work_stealing_scheduler S>
[[nodiscard]] inline constexpr ::fast_io::details::scheduler_impl::schedule_on_awaiter<S>
schedule_on_node(S &sched, ::std::size_t numa_node) noexcept
{
	return {__builtin_addressof(sched), numa_node};
}

/**
 * @brief Bulk-resumes `count` suspended `std::coroutine_handle<>` continuations across `sched`!
 */
template <work_stealing_scheduler S>
inline void schedule_coroutines_batch(S &sched, ::std::coroutine_handle<> const *handles, ::std::size_t count) noexcept
{
	if (count == 0u)
	{
		return;
	}
	static constexpr ::std::size_t stack_batch{512u};
	void *addrs[stack_batch];
	for (::std::size_t base{}; base < count; base += stack_batch)
	{
		::std::size_t const chunk{(count - base < stack_batch) ? (count - base) : stack_batch};
		for (::std::size_t i{}; i != chunk; ++i)
		{
			addrs[i] = handles[base + i].address();
		}
		::fast_io::operations::schedule_coroutine_batch(
			sched, ::fast_io::details::scheduler_impl::resume_coroutine_task_leaf, addrs, chunk);
	}
}

} // namespace fast_io::parallel

namespace fast_io
{

namespace details::parallel_async_io_kernels
{

template <typename Ret, ::fast_io::parallel::scheduler S, typename Fn>
inline ::fast_io::async::task<Ret>
run_offloaded_parallel(S sched, Fn fn, bool force_inline = false) FAST_IO_ASYNC_THROWS
{
	bool const inline_fast{force_inline || ::fast_io::operations::scheduler_is_single_threaded(sched)};
	if (inline_fast)
	{
		if constexpr (::std::is_void_v<Ret>)
		{
			fn();
			co_return;
		}
		else
		{
			co_return fn();
		}
	}
	::fast_io::details::parallel_error_latch err_latch{};
	if constexpr (::std::is_void_v<Ret>)
	{
		co_await ::fast_io::async::details::submit_compute(
			[&]() noexcept {
				err_latch.invoke_guarded([&]() FAST_IO_HERBCEPTIONS_THROWS { fn(); });
			},
			false);
		err_latch.rethrow_if_failed();
		co_return;
	}
	else
	{
		Ret result{};
		co_await ::fast_io::async::details::submit_compute(
			[&]() noexcept {
				err_latch.invoke_guarded([&]() FAST_IO_HERBCEPTIONS_THROWS { result = fn(); });
			},
			false);
		err_latch.rethrow_if_failed();
		co_return result;
	}
}

template <typename T>
[[nodiscard]] inline constexpr auto capture_endpoint(T &&v) noexcept(
	noexcept(::fast_io::async::details::make_capture(static_cast<T &&>(v))))
{
	return ::fast_io::async::details::make_capture(static_cast<T &&>(v));
}

template <typename T>
[[nodiscard]] inline constexpr decltype(auto) uncapture_endpoint(T &v) noexcept
{
	return v.forward();
}

template <typename T>
[[nodiscard]] inline constexpr decltype(auto) uncapture_lvalue(T &v) noexcept
{
	return v.get();
}

template <typename RawDev, typename S>
[[nodiscard]] inline constexpr auto make_parallel_hint_ref(S &sched, ::fast_io::parallel::io_options const &opts,
														   RawDev &dev) noexcept
{
	return ::fast_io::manipulators::basic_parallel_hint<S *, RawDev &>{__builtin_addressof(sched), dev, opts};
}

// =========================================================================
// Issue-Time Print Argument Freezing & Producer Capture (with Descriptor Passthrough)
// =========================================================================

template <::std::integral Char>
struct frozen_print_arg
{
	::fast_io::async::details::print_record<Char> record{};
};

template <::std::integral Char, typename Capture>
struct captured_async_producer_arg
{
	Capture capture;
	::fast_io::async::details::print_record<Char> scratch{};
};

template <typename SchedBind, typename Inner>
struct preserved_parallel_print_arg
{
	[[no_unique_address]] SchedBind sched_bind{};
	Inner inner;
	::fast_io::parallel::io_options options{};
};

template <typename... Caps>
struct preserved_pack_print_arg
{
	static inline constexpr ::std::size_t size{sizeof...(Caps)};
	::fast_io::containers::tuple<Caps...> items;
};

template <typename Cap1, typename Cap2>
struct preserved_cond_print_arg
{
	bool pred{};
	Cap1 t1;
	Cap2 t2;
};

template <typename T>
consteval bool is_direct_parallel_print_payload() noexcept
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (::fast_io::details::is_parallel_descriptor_v<clean_t> ||
				  ::fast_io::region_sequence_source<clean_t> ||
				  ::fast_io::details::parallel_io_kernels::is_raw_bytes_span_v<clean_t> ||
				  ::fast_io::contiguous_input_region<clean_t>)
	{
		return true;
	}
#ifndef FAST_IO_DISABLE_CODECVT
	else if constexpr (::fast_io::details::parallel_io_kernels::is_code_cvt_manip_v<clean_t>)
	{
		return true;
	}
#endif
	else
	{
		return false;
	}
}

template <::std::integral DefaultChar, typename T>
[[nodiscard]] inline auto capture_coro_print_arg(T &&arg) FAST_IO_ASYNC_THROWS
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		auto captured_inner{capture_coro_print_arg<DefaultChar>(static_cast<T &&>(arg).get())};
		using sched_bind_t = typename clean_t::scheduler_binding_type;
		using inner_cap_t = decltype(captured_inner);
		return preserved_parallel_print_arg<sched_bind_t, inner_cap_t>{
			arg.sched_bind, ::std::move(captured_inner), arg.options};
	}
	else if constexpr (::fast_io::async::annotated_operand<clean_t>)
	{
		using val_t = ::fast_io::async::details::unannotated_t<T>;
		if constexpr (::fast_io::async::async_print_producer<DefaultChar, val_t>)
		{
			auto cap{async_print_capture_define(
				::fast_io::io_reserve_type<DefaultChar, ::std::remove_cvref_t<val_t>>,
				::fast_io::async::details::value_operand(static_cast<T &&>(arg)))};
			using cap_t = decltype(cap);
			return captured_async_producer_arg<DefaultChar, cap_t>{::std::move(cap), {}};
		}
		else
		{
			return capture_coro_print_arg<DefaultChar>(
				::fast_io::async::details::value_operand(static_cast<T &&>(arg)));
		}
	}
	else if constexpr (is_direct_parallel_print_payload<clean_t>())
	{
		return capture_endpoint(static_cast<T &&>(arg));
	}
	else if constexpr (::fast_io::details::parallel_io_kernels::is_pack_t_v<clean_t> &&
					   (::fast_io::details::contains_parallel_intent<clean_t>() ||
						::fast_io::async::details::contains_annotation<clean_t>()))
	{
		return [&]<::std::size_t... I>(::std::index_sequence<I...>) FAST_IO_ASYNC_THROWS {
			return preserved_pack_print_arg<decltype(capture_coro_print_arg<DefaultChar>(
				::fast_io::containers::get<I>(static_cast<T &&>(arg).storage)))...>{
				{capture_coro_print_arg<DefaultChar>(
					::fast_io::containers::get<I>(static_cast<T &&>(arg).storage))...}};
		}(::std::make_index_sequence<clean_t::size>{});
	}
	else if constexpr (::fast_io::details::parallel_io_kernels::is_condition_t_v<clean_t> &&
					   (::fast_io::details::contains_parallel_intent<clean_t>() ||
						::fast_io::async::details::contains_annotation<clean_t>()))
	{
		auto c1{capture_coro_print_arg<DefaultChar>(static_cast<T &&>(arg).t1)};
		auto c2{capture_coro_print_arg<DefaultChar>(static_cast<T &&>(arg).t2)};
		return preserved_cond_print_arg<decltype(c1), decltype(c2)>{arg.pred, ::std::move(c1), ::std::move(c2)};
	}
	else
	{
		frozen_print_arg<DefaultChar> out{};
		::fast_io::async::details::freeze_print_record<DefaultChar>(out.record, static_cast<T &&>(arg));
		return out;
	}
}

template <::std::integral DefaultChar, typename Cap>
[[nodiscard]] inline decltype(auto) uncapture_coro_print_arg(Cap &cap) FAST_IO_HERBCEPTIONS_THROWS
{
	using clean_cap = ::std::remove_cvref_t<Cap>;
	if constexpr (::std::same_as<clean_cap, frozen_print_arg<DefaultChar>>)
	{
		return ::fast_io::containers::basic_string_view<DefaultChar>{
			cap.record.begin(), static_cast<::std::size_t>(cap.record.end() - cap.record.begin())};
	}
	else if constexpr (requires { cap.capture; cap.scratch; })
	{
		using cap_obj_t = ::std::remove_cvref_t<decltype(cap.capture)>;
		::fast_io::async::details::print_cursor_type<DefaultChar, cap_obj_t> cursor{};
		typename ::fast_io::async::details::print_record<DefaultChar>::base tmp_buf;
		for (;;)
		{
			DefaultChar chunk[256];
			auto step{async_print_step_define(
				::fast_io::io_reserve_type<DefaultChar, cap_obj_t>, cursor, cap.capture, chunk, chunk + 256u)};
			if (step.iter != chunk)
			{
				auto ref{::fast_io::operations::output_stream_ref(tmp_buf)};
				::fast_io::operations::decay::write_all_decay(ref, chunk, step.iter);
			}
			if (step.done)
			{
				break;
			}
		}
		cap.scratch.adopt(tmp_buf);
		return ::fast_io::containers::basic_string_view<DefaultChar>{
			cap.scratch.begin(), static_cast<::std::size_t>(cap.scratch.end() - cap.scratch.begin())};
	}
	else if constexpr (requires { cap.sched_bind; cap.inner; cap.options; })
	{
		decltype(auto) inner_val{uncapture_coro_print_arg<DefaultChar>(cap.inner)};
		using sched_bind_t = ::std::remove_cvref_t<decltype(cap.sched_bind)>;
		using val_t = decltype(inner_val);
		return ::fast_io::manipulators::basic_parallel_hint<sched_bind_t, val_t>{
			cap.sched_bind, static_cast<val_t>(inner_val), cap.options};
	}
	else if constexpr (requires { cap.items; })
	{
		return [&]<::std::size_t... I>(::std::index_sequence<I...>) FAST_IO_HERBCEPTIONS_THROWS {
			return ::fast_io::manipulators::pack(
				uncapture_coro_print_arg<DefaultChar>(::fast_io::containers::get<I>(cap.items))...);
		}(::std::make_index_sequence<clean_cap::size>{});
	}
	else if constexpr (requires { cap.pred; cap.t1; cap.t2; })
	{
		decltype(auto) u1{uncapture_coro_print_arg<DefaultChar>(cap.t1)};
		decltype(auto) u2{uncapture_coro_print_arg<DefaultChar>(cap.t2)};
		return ::fast_io::manipulators::cond(
			cap.pred, static_cast<decltype(u1)>(u1), static_cast<decltype(u2)>(u2));
	}
	else
	{
		return uncapture_endpoint(cap);
	}
}

// =========================================================================
// Issue-Time Scan Target Binding & Consumer Support
// =========================================================================

template <::std::integral Char, typename Binding>
struct captured_async_consumer_arg
{
	Binding binding;
};

template <typename SchedBind, typename Inner>
struct preserved_parallel_scan_arg
{
	[[no_unique_address]] SchedBind sched_bind{};
	Inner inner;
	::fast_io::parallel::io_options options{};
};

template <::std::integral DefaultChar, typename Cap>
consteval bool is_captured_async_consumer_v() noexcept
{
	using clean_cap = ::std::remove_cvref_t<Cap>;
	if constexpr (requires { typename clean_cap::binding_tag; })
	{
		return true;
	}
	else if constexpr (requires(clean_cap &c) { c.inner; c.sched_bind; c.options; })
	{
		return is_captured_async_consumer_v<DefaultChar, decltype(::std::declval<clean_cap &>().inner)>();
	}
	else
	{
		return false;
	}
}

template <::std::integral DefaultChar, typename Binding>
struct tagged_captured_async_consumer_arg : captured_async_consumer_arg<DefaultChar, Binding>
{
	using binding_tag = void;
	using char_type = DefaultChar;
};

template <::std::integral DefaultChar, typename T>
[[nodiscard]] inline auto capture_coro_scan_arg(T &&arg) FAST_IO_ASYNC_THROWS
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		auto captured_inner{capture_coro_scan_arg<DefaultChar>(static_cast<T &&>(arg).get())};
		using sched_bind_t = typename clean_t::scheduler_binding_type;
		using inner_cap_t = decltype(captured_inner);
		return preserved_parallel_scan_arg<sched_bind_t, inner_cap_t>{
			arg.sched_bind, ::std::move(captured_inner), arg.options};
	}
	else if constexpr (::fast_io::async::annotated_operand<clean_t>)
	{
		using val_t = ::fast_io::async::details::unannotated_t<T>;
		if constexpr (::fast_io::async::async_scan_consumer<DefaultChar, val_t>)
		{
			auto binding{async_scan_bind_define(
				::fast_io::io_reserve_type<DefaultChar, ::std::remove_cvref_t<val_t>>,
				::fast_io::async::details::value_operand(static_cast<T &&>(arg)))};
			using bind_t = decltype(binding);
			return tagged_captured_async_consumer_arg<DefaultChar, bind_t>{{::std::move(binding)}};
		}
		else
		{
			return capture_coro_scan_arg<DefaultChar>(
				::fast_io::async::details::value_operand(static_cast<T &&>(arg)));
		}
	}
	else
	{
		return capture_endpoint(static_cast<T &&>(arg));
	}
}

template <typename Cap>
[[nodiscard]] inline decltype(auto) uncapture_coro_scan_arg(Cap &cap) noexcept
{
	if constexpr (requires { cap.sched_bind; cap.inner; cap.options; })
	{
		decltype(auto) inner_val{uncapture_coro_scan_arg(cap.inner)};
		using sched_bind_t = ::std::remove_cvref_t<decltype(cap.sched_bind)>;
		using val_t = decltype(inner_val);
		return ::fast_io::manipulators::basic_parallel_hint<sched_bind_t, val_t>{
			cap.sched_bind, static_cast<val_t>(inner_val), cap.options};
	}
	else
	{
		return uncapture_endpoint(cap);
	}
}

template <::fast_io::details::transmit_endpoint_model EndpointM, ::std::integral DefaultChar,
		  typename RawIn, typename ConsumerCap>
inline void consume_bound_async_scan_item(RawIn &in, ::std::size_t &cur_off,
										  ConsumerCap &cap) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (requires { cap.inner; cap.sched_bind; cap.options; })
	{
		consume_bound_async_scan_item<EndpointM, DefaultChar>(in, cur_off, cap.inner);
	}
	else
	{
		using model_t = ::fast_io::details::transmit_endpoint_model;
		using bind_t = ::std::remove_cvref_t<decltype(cap.binding)>;
		::fast_io::async::details::scan_cursor_type<DefaultChar, bind_t> state{};
		if constexpr (EndpointM == model_t::stream)
		{
			decltype(auto) inref{::fast_io::operations::input_stream_ref(in)};
			using inref_t = ::std::remove_cvref_t<decltype(inref)>;
			if constexpr (requires(inref_t &r) {
							  ibuffer_curr(r);
							  ibuffer_end(r);
							  ibuffer_underflow(r);
							  ibuffer_set_curr(r, ibuffer_curr(r));
						  })
			{
				for (;;)
				{
					auto *first{ibuffer_curr(inref)};
					auto *last{ibuffer_end(inref)};
					bool eof{false};
					if (first == last)
					{
						eof = !ibuffer_underflow(inref);
						first = ibuffer_curr(inref);
						last = ibuffer_end(inref);
					}
					if constexpr (sizeof(*first) == sizeof(DefaultChar))
					{
						auto const *cf{reinterpret_cast<DefaultChar const *>(first)};
						auto const *cl{reinterpret_cast<DefaultChar const *>(last)};
						auto res{::fast_io::async::details::advance_bound_scan<DefaultChar>(
							state, cap.binding, cf, cl, eof)};
						::std::size_t const used_units{static_cast<::std::size_t>(res.iter - cf)};
						ibuffer_set_curr(inref, first + used_units);
						if (res.code == ::fast_io::parse_code::ok)
						{
							async_scan_commit_define(
								::fast_io::io_reserve_type<DefaultChar, bind_t>, state, cap.binding);
							return;
						}
						if (res.code != ::fast_io::parse_code::partial)
						{
							::fast_io::details::raise_scan_error(res.code);
						}
						if (eof)
						{
							::fast_io::details::raise_scan_error(::fast_io::parse_code::end_of_file);
						}
					}
					else
					{
						::fast_io::details::raise_region_invalid();
					}
				}
			}
			else
			{
				constexpr ::std::size_t cap_chars{4096u / sizeof(DefaultChar) ? (4096u / sizeof(DefaultChar)) : 1u};
				DefaultChar buf[cap_chars];
				::std::size_t fill_n{};
				bool eof{false};
				for (;;)
				{
					if (!eof && fill_n < cap_chars)
					{
						::std::byte unit_buf[sizeof(DefaultChar)]{};
						::std::byte *const got_end{::fast_io::operations::decay::read_some_bytes_decay(
							inref, unit_buf, unit_buf + sizeof(DefaultChar))};
						if (static_cast<::std::size_t>(got_end - unit_buf) == sizeof(DefaultChar))
						{
							__builtin_memcpy(buf + fill_n, unit_buf, sizeof(DefaultChar));
							++fill_n;
						}
						else if (got_end == unit_buf)
						{
							eof = true;
						}
						else
						{
							::fast_io::details::raise_scan_error(::fast_io::parse_code::invalid);
						}
					}
					auto res{::fast_io::async::details::advance_bound_scan<DefaultChar>(
						state, cap.binding, buf, buf + fill_n, eof)};
					::std::size_t const used{static_cast<::std::size_t>(res.iter - buf)};
					if (used != 0u)
					{
						::std::size_t const rem{fill_n - used};
						if (rem != 0u)
						{
							__builtin_memmove(buf, buf + used, rem * sizeof(DefaultChar));
						}
						fill_n = rem;
					}
					if (res.code == ::fast_io::parse_code::ok)
					{
						async_scan_commit_define(
							::fast_io::io_reserve_type<DefaultChar, bind_t>, state, cap.binding);
						return;
					}
					if (res.code != ::fast_io::parse_code::partial)
					{
						::fast_io::details::raise_scan_error(res.code);
					}
					if (eof || fill_n == cap_chars)
					{
						::fast_io::details::raise_scan_error(
							eof ? ::fast_io::parse_code::end_of_file : ::fast_io::parse_code::invalid);
					}
				}
			}
		}
		else
		{
			constexpr ::std::size_t win_bytes{4096u};
			::std::byte buf[win_bytes];
			::std::size_t buf_curr{};
			::std::size_t buf_end{};
			::std::size_t next_fetch_off{cur_off};
			::std::size_t rsize{};
			if constexpr (EndpointM == model_t::region)
			{
				rsize = region_size_define(in);
				if (cur_off > rsize) [[unlikely]]
				{
					::fast_io::details::raise_region_overflow();
				}
			}
			bool eof{false};
			auto refill = [&]() FAST_IO_HERBCEPTIONS_THROWS -> bool {
				if (buf_curr < buf_end)
				{
					return true;
				}
				if (eof)
				{
					return false;
				}
				buf_curr = 0u;
				buf_end = 0u;
				::std::size_t want{win_bytes};
				if constexpr (EndpointM == model_t::region)
				{
					::std::size_t const avail{next_fetch_off < rsize ? (rsize - next_fetch_off) : 0u};
					if (avail == 0u)
					{
						eof = true;
						return false;
					}
					if (want > avail)
					{
						want = avail;
					}
					::std::byte *const end_p{::fast_io::operations::rread_some_bytes(in, next_fetch_off, buf, buf + want)};
					::std::size_t const got{static_cast<::std::size_t>(end_p - buf)};
					next_fetch_off += got;
					buf_end = got;
					eof = (got == 0u);
					return !eof;
				}
				else
				{
					::std::byte *const end_p{::fast_io::operations::pread_some_bytes(
						in, static_cast<::fast_io::intfpos_t>(next_fetch_off), buf, buf + want)};
					::std::size_t const got{static_cast<::std::size_t>(end_p - buf)};
					next_fetch_off += got;
					buf_end = got;
					eof = (got == 0u);
					return !eof;
				}
			};
			for (;;)
			{
				if (!eof && buf_curr == buf_end)
				{
					(void)refill();
				}
				::std::size_t const avail_bytes{buf_end - buf_curr};
				::std::size_t const avail_units{avail_bytes / sizeof(DefaultChar)};
				auto const *const first{reinterpret_cast<DefaultChar const *>(buf + buf_curr)};
				auto const *const last{first + avail_units};
				auto res{::fast_io::async::details::advance_bound_scan<DefaultChar>(
					state, cap.binding, first, last, eof && avail_units == 0u)};
				::std::size_t const used_b{static_cast<::std::size_t>(res.iter - first) * sizeof(DefaultChar)};
				buf_curr += used_b;
				cur_off += used_b;
				if (res.code == ::fast_io::parse_code::ok)
				{
					async_scan_commit_define(
						::fast_io::io_reserve_type<DefaultChar, bind_t>, state, cap.binding);
					return;
				}
				if (res.code == ::fast_io::parse_code::partial && !(eof && avail_units == 0u))
				{
					::std::size_t const rem{buf_end - buf_curr};
					if (rem != 0u && buf_curr != 0u)
					{
						__builtin_memmove(buf, buf + buf_curr, rem);
					}
					buf_curr = 0u;
					buf_end = rem;
					if (rem < win_bytes && !eof)
					{
						::std::size_t want{win_bytes - rem};
						if constexpr (EndpointM == model_t::region)
						{
							::std::size_t const avail{next_fetch_off < rsize ? (rsize - next_fetch_off) : 0u};
							if (want > avail)
							{
								want = avail;
							}
							if (want == 0u)
							{
								eof = true;
								continue;
							}
							::std::byte *const end_p{::fast_io::operations::rread_some_bytes(
								in, next_fetch_off, buf + rem, buf + rem + want)};
							::std::size_t const got{static_cast<::std::size_t>(end_p - (buf + rem))};
							next_fetch_off += got;
							buf_end = rem + got;
							if (got == 0u)
							{
								eof = true;
							}
						}
						else
						{
							::std::byte *const end_p{::fast_io::operations::pread_some_bytes(
								in, static_cast<::fast_io::intfpos_t>(next_fetch_off),
								buf + rem, buf + rem + want)};
							::std::size_t const got{static_cast<::std::size_t>(end_p - (buf + rem))};
							next_fetch_off += got;
							buf_end = rem + got;
							if (got == 0u)
							{
								eof = true;
							}
						}
					}
					continue;
				}
				::fast_io::details::raise_scan_error(
					res.code == ::fast_io::parse_code::partial ? ::fast_io::parse_code::invalid : res.code);
			}
		}
	}
}

template <::fast_io::details::transmit_endpoint_model EndpointM, ::std::integral DefaultChar,
		  ::fast_io::parallel::scheduler S, typename RawIn, typename CapArg>
inline ::std::size_t dispatch_single_coro_scan_item(
	S &sched, RawIn &in, ::std::size_t cur_off, CapArg &cap,
	::fast_io::parallel::io_options const &opts) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (is_captured_async_consumer_v<DefaultChar, CapArg>())
	{
		::std::size_t next_off{cur_off};
		consume_bound_async_scan_item<EndpointM, DefaultChar>(in, next_off, cap);
		return next_off;
	}
	else
	{
		return ::fast_io::details::parallel_io_kernels::dispatch_single_parallel_scan_item<EndpointM, DefaultChar>(
			sched, in, cur_off, uncapture_coro_scan_arg(cap), opts);
	}
}

template <::fast_io::details::transmit_endpoint_model EndpointM>
consteval auto scan_return_type_tag() noexcept
{
	using model_t = ::fast_io::details::transmit_endpoint_model;
	if constexpr (EndpointM == model_t::region)
	{
		return ::fast_io::io_type_t<::std::size_t>{};
	}
	else if constexpr (EndpointM == model_t::positioned)
	{
		return ::fast_io::io_type_t<::fast_io::intfpos_t>{};
	}
	else
	{
		return ::fast_io::io_type_t<void>{};
	}
}

template <bool Line, ::std::integral DefaultChar, ::fast_io::details::transmit_endpoint_model EndpointM,
		  ::fast_io::parallel::scheduler S, typename CapOut, typename... CapArgs>
inline auto launch_coro_print(
	S sched, bool force_inline, ::std::size_t start_offset, ::fast_io::parallel::io_options opts,
	CapOut cap_out, CapArgs... cap_args) FAST_IO_ASYNC_THROWS
{
	using model_t = ::fast_io::details::transmit_endpoint_model;
	using ret_t = ::std::conditional_t<
		EndpointM == model_t::region, ::std::size_t,
		::std::conditional_t<EndpointM == model_t::positioned, ::fast_io::intfpos_t, void>>;
	return run_offloaded_parallel<ret_t>(
		sched,
		[sched, start_offset, opts, cap_out = ::std::move(cap_out),
		 ... cap_args = ::std::move(cap_args)]() mutable FAST_IO_HERBCEPTIONS_THROWS {
			return ::fast_io::details::parallel_io_kernels::execute_parallel_print<
				Line, DefaultChar, EndpointM>(
				sched, uncapture_endpoint(cap_out), start_offset, opts,
				uncapture_coro_print_arg<DefaultChar>(cap_args)...);
		},
		force_inline);
}

template <::fast_io::details::transmit_endpoint_model EndpointM, ::std::integral DefaultChar,
		  ::fast_io::parallel::scheduler S, typename CapIn, typename... CapArgs>
inline auto launch_coro_scan(
	S sched, bool force_inline, ::std::size_t start_offset, ::fast_io::parallel::io_options opts,
	CapIn cap_in, CapArgs... cap_args) FAST_IO_ASYNC_THROWS
{
	using model_t = ::fast_io::details::transmit_endpoint_model;
	using ret_t = typename decltype(scan_return_type_tag<EndpointM>())::type;
	constexpr bool has_consumers{(is_captured_async_consumer_v<DefaultChar, CapArgs>() || ...)};
	return run_offloaded_parallel<ret_t>(
		sched,
		[sched, start_offset, opts, cap_in = ::std::move(cap_in),
		 ... cap_args = ::std::move(cap_args)]() mutable FAST_IO_HERBCEPTIONS_THROWS {
			if constexpr (!has_consumers)
			{
				return ::fast_io::details::parallel_io_kernels::execute_parallel_scan<EndpointM, DefaultChar>(
					sched, uncapture_endpoint(cap_in), start_offset, opts,
					uncapture_coro_scan_arg(cap_args)...);
			}
			else
			{
				auto &raw_in{uncapture_lvalue(cap_in)};
				::std::size_t cur{start_offset};
				if constexpr (EndpointM == model_t::region)
				{
					if (cur > ::fast_io::details::parallel_io_kernels::region_any_byte_size(raw_in)) [[unlikely]]
					{
						::fast_io::details::raise_region_overflow();
					}
					((cur = dispatch_single_coro_scan_item<model_t::region, DefaultChar>(
						  sched, raw_in, cur, cap_args, opts)),
					 ...);
					return cur;
				}
				else if constexpr (EndpointM == model_t::positioned)
				{
					if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(cur))) [[unlikely]]
					{
						::fast_io::details::raise_region_invalid();
					}
					((cur = dispatch_single_coro_scan_item<model_t::positioned, DefaultChar>(
						  sched, raw_in, cur, cap_args, opts)),
					 ...);
					return static_cast<::fast_io::intfpos_t>(cur);
				}
				else
				{
					((cur = dispatch_single_coro_scan_item<model_t::stream, DefaultChar>(
						  sched, raw_in, cur, cap_args, opts)),
					 ...);
				}
			}
		},
		force_inline);
}

template <::fast_io::parallel::scheduler S, typename CapIn, typename CapOut>
inline ::fast_io::async::task<::std::uintmax_t> launch_coro_transmit(
	S sched, ::fast_io::parallel::io_options opts, CapIn cap_in, CapOut cap_out) FAST_IO_ASYNC_THROWS
{
	return run_offloaded_parallel<::std::uintmax_t>(
		sched,
		[sched, opts, cap_in = ::std::move(cap_in),
		 cap_out = ::std::move(cap_out)]() mutable FAST_IO_HERBCEPTIONS_THROWS -> ::std::uintmax_t {
			return ::fast_io::details::parallel_io_kernels::transmit_parallel(
				sched, uncapture_endpoint(cap_in), uncapture_endpoint(cap_out), opts);
		});
}

template <::fast_io::details::transmit_completion_mode Mode,
		  ::fast_io::details::transmit_endpoint_model InM,
		  ::fast_io::details::transmit_endpoint_model OutM,
		  ::fast_io::parallel::scheduler S, typename CapIn, typename CapOut>
inline ::fast_io::async::task<::fast_io::transmit_result> launch_coro_transmit_9way(
	S sched, ::fast_io::parallel::io_options opts,
	CapIn cap_in, ::std::uint_least64_t in_off,
	CapOut cap_out, ::std::uint_least64_t out_off,
	::std::uint_least64_t requested) FAST_IO_ASYNC_THROWS
{
	return run_offloaded_parallel<::fast_io::transmit_result>(
		sched,
		[sched, opts, cap_in = ::std::move(cap_in), in_off,
		 cap_out = ::std::move(cap_out), out_off,
		 requested]() mutable FAST_IO_HERBCEPTIONS_THROWS -> ::fast_io::transmit_result {
			return ::fast_io::details::parallel_io_kernels::transmit_parallel_9way<Mode, InM, OutM>(
				sched, uncapture_endpoint(cap_in), in_off,
				uncapture_endpoint(cap_out), out_off, requested, opts);
		});
}

template <typename Ret, typename Ep, typename Fn>
[[nodiscard]] inline ::fast_io::async::task<Ret>
offload_single_endpoint(Ep &&ep, Fn fn) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(ep)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Ep>(ep))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<Ret>>([&]() FAST_IO_ASYNC_THROWS {
		return run_offloaded_parallel<Ret>(
			exec,
			[cap = capture_endpoint(static_cast<decltype(raw)>(raw)),
			 fn = ::std::move(fn)]() mutable FAST_IO_HERBCEPTIONS_THROWS -> Ret {
				return fn(uncapture_lvalue(cap));
			});
	});
}

template <typename Ep, typename Fn>
[[nodiscard]] inline ::fast_io::async::task<void>
offload_single_endpoint_hinted(Ep &&ep, Fn fn) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(ep)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(ep)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Ep>(ep))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return run_offloaded_parallel<void>(
			exec,
			[exec, opts, cap = capture_endpoint(static_cast<decltype(raw)>(raw)),
			 fn = ::std::move(fn)]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				fn(make_parallel_hint_ref(exec, opts, uncapture_lvalue(cap)));
			});
	});
}

template <typename Ptr, typename Cont>
[[nodiscard]] inline ::fast_io::async::task<void>
offload_checked_ptr_count_all(Ptr *ptr, ::std::size_t count, Cont &&cont) FAST_IO_HERBCEPTIONS_THROWS
{
	if (count != 0u && ptr == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(ptr, count)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return cont(ptr, ptr + count);
}

template <::fast_io::details::transmit_completion_mode Mode,
		  ::fast_io::details::transmit_endpoint_model InM,
		  ::fast_io::details::transmit_endpoint_model OutM,
		  typename InEp, typename OutEp>
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
offload_transmit_9way(InEp &&in_ep, ::std::uint_least64_t in_off,
					  OutEp &&out_ep, ::std::uint_least64_t out_off,
					  ::std::uint_least64_t requested) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_ep, out_ep)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_ep, out_ep)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InEp>(in_ep))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutEp>(out_ep))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return launch_coro_transmit_9way<Mode, InM, OutM>(
			exec, opts,
			capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), in_off,
			capture_endpoint(static_cast<decltype(raw_out)>(raw_out)), out_off,
			requested);
	});
}

} // namespace details::parallel_async_io_kernels

/*
 * ============================================================================
 * UNIFIED `fast_io::operations` & `fast_io::io` QUADRANT (1, 1): ASYNC × PARALLEL I/O OVERLOADS
 * ============================================================================
 */
namespace operations
{

// ---- Positioned (`P`) Primitives Quadrant (1, 1) ----

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::byte *>
pread_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte *first,
				 ::std::byte *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::byte *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::byte *>(
			exec,
			[exec, cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				(void)exec;
				return ::fast_io::operations::pread_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
pread_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, dst, bytes]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pread_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, dst, bytes);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pread_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte *first,
				::std::byte *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::pread_all_bytes(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pread_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	auto *p{static_cast<::std::byte *>(dst)};
	if (bytes != 0u && p == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(p, bytes)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::pread_all_bytes(::std::forward<Dev>(dev), offset, p, p + bytes);
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<Elem *>
pread_some(Dev &&dev, ::fast_io::intfpos_t offset, Elem *first, Elem *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<Elem *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<Elem *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pread_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
pread_some(Dev &&dev, ::fast_io::intfpos_t offset, Elem *dst, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, dst, count]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pread_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, dst, count);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
pread_some(Dev &&dev, ::fast_io::intfpos_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::pread_some_bytes(::std::forward<Dev>(dev), offset, dst, bytes);
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pread_all(Dev &&dev, ::fast_io::intfpos_t offset, Elem *first, Elem *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::pread_all(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pread_all(Dev &&dev, ::fast_io::intfpos_t offset, Elem *dst, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	if (count != 0u && dst == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(dst, count)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::pread_all(::std::forward<Dev>(dev), offset, dst, dst + count);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pread_all(Dev &&dev, ::fast_io::intfpos_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::pread_all_bytes(::std::forward<Dev>(dev), offset, dst, bytes);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::byte const *>
pwrite_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte const *first,
				  ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::byte const *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::byte const *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pwrite_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
pwrite_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void const *src,
				  ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, src, bytes]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pwrite_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, src, bytes);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pwrite_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte const *first,
				 ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::pwrite_all_bytes(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pwrite_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void const *src,
				 ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	auto const *p{static_cast<::std::byte const *>(src)};
	if (bytes != 0u && p == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(p, bytes)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::pwrite_all_bytes(::std::forward<Dev>(dev), offset, p, p + bytes);
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<Elem const *>
pwrite_some(Dev &&dev, ::fast_io::intfpos_t offset, Elem const *first, Elem const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<Elem const *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<Elem const *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pwrite_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
pwrite_some(Dev &&dev, ::fast_io::intfpos_t offset, Elem const *src, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, src, count]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::pwrite_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, src, count);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
pwrite_some(Dev &&dev, ::fast_io::intfpos_t offset, void const *src, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::pwrite_some_bytes(::std::forward<Dev>(dev), offset, src, bytes);
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pwrite_all(Dev &&dev, ::fast_io::intfpos_t offset, Elem const *first, Elem const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::pwrite_all(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pwrite_all(Dev &&dev, ::fast_io::intfpos_t offset, Elem const *src, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	if (count != 0u && src == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(src, count)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::pwrite_all(::std::forward<Dev>(dev), offset, src, src + count);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
pwrite_all(Dev &&dev, ::fast_io::intfpos_t offset, void const *src, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::pwrite_all_bytes(::std::forward<Dev>(dev), offset, src, bytes);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::io_scatter_status_t>
scatter_pread_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::io_scatter_status_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::fast_io::io_scatter_status_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::scatter_pread_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
scatter_pread_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::scatter_pread_all_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::io_scatter_status_t>
scatter_pwrite_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						  ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::io_scatter_status_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::fast_io::io_scatter_status_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::scatter_pwrite_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<void>
scatter_pwrite_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dev)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dev>(dev))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::scatter_pwrite_all_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

} // namespace operations

inline namespace io
{

template <::std::integral DefaultChar = char, typename Dst, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dst, Args...> &&
			 ::fast_io::details::has_parallel_intent<Dst, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_positioned_output_target<Dst>())
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pprint(Dst &&dst, ::fast_io::intfpos_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(dst, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_dst{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::intfpos_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (!::fast_io::details::positioned_offset_valid(offset)) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<
			false, DefaultChar, ::fast_io::details::transmit_endpoint_model::positioned>(
			exec, can_inline, static_cast<::std::size_t>(offset), opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_dst)>(raw_dst)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_print_arg<DefaultChar>(
				::std::forward<Args>(args))...);
	});
}

template <::std::integral DefaultChar = char, typename Dst, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dst, Args...> &&
			 ::fast_io::details::has_parallel_intent<Dst, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_positioned_output_target<Dst>())
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pprintln(Dst &&dst, ::fast_io::intfpos_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(dst, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_dst{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::intfpos_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (!::fast_io::details::positioned_offset_valid(offset)) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<
			true, DefaultChar, ::fast_io::details::transmit_endpoint_model::positioned>(
			exec, can_inline, static_cast<::std::size_t>(offset), opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_dst)>(raw_dst)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_print_arg<DefaultChar>(
				::std::forward<Args>(args))...);
	});
}

template <::std::integral DefaultChar = char, typename Src, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Src, Args...> &&
			 ::fast_io::details::has_parallel_intent<Src, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_positioned_input_target<Src>())
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pscan(Src &&src, ::fast_io::intfpos_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(src, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(src, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(src, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_src{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::intfpos_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (!::fast_io::details::positioned_offset_valid(offset)) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_scan<
			::fast_io::details::transmit_endpoint_model::positioned, DefaultChar>(
			exec, can_inline, static_cast<::std::size_t>(offset), opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_src)>(raw_src)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_scan_arg<DefaultChar>(
				::std::forward<Args>(args))...);
	});
}

} // namespace io

namespace operations
{

template <typename Dst>
	requires(::fast_io::async::details::has_async_intent<Dst> &&
			 ::fast_io::details::has_parallel_intent<Dst> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Dst>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pfill(Dst &&dst, ::fast_io::intfpos_t offset, ::std::size_t byte_count,
	  ::std::byte value = ::std::byte{}) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::intfpos_t>>([&]() FAST_IO_ASYNC_THROWS {
		(void)::fast_io::details::positioned_offset_add(offset, byte_count);
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::fast_io::intfpos_t>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, byte_count, value]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::details::parallel_io_kernels::positioned_fill(
					exec, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap),
					offset, byte_count, value, opts);
			});
	});
}

template <typename InDev, typename OutDev, typename Engine>
	requires(::fast_io::async::details::has_async_intent<InDev, OutDev> &&
			 ::fast_io::details::has_parallel_intent<InDev, OutDev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InDev>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutDev>> &&
			 ::fast_io::bounded_transcoder<::std::remove_cvref_t<Engine>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::positioned_transcode_result>
ptranscode(InDev &&in, ::fast_io::intfpos_t in_offset, ::std::size_t in_bytes,
		   OutDev &&out, ::fast_io::intfpos_t out_offset, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in, out)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in, out)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InDev>(in))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutDev>(out))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::positioned_transcode_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<
			::fast_io::positioned_transcode_result>(
			exec,
			[exec, opts,
			 ci = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw_in)>(raw_in)),
			 co = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw_out)>(raw_out)),
			 eng = ::fast_io::freestanding::forward<Engine>(engine),
			 in_offset, in_bytes, out_offset]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::ptranscode(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(ci)),
					in_offset, in_bytes,
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(co),
					out_offset, ::std::move(eng));
			});
	});
}

// ---- Bounded Region (`R`) Quadrant (1, 1) ----

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::byte *>
rread_some_bytes(Reg &&reg, ::std::size_t offset, ::std::byte *first,
				 ::std::byte *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::byte *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::byte *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rread_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rread_some_bytes(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, dst, bytes]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rread_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, dst, bytes);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rread_all_bytes(Reg &&reg, ::std::size_t offset, ::std::byte *first,
				::std::byte *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::rread_all_bytes(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rread_all_bytes(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	auto *p{static_cast<::std::byte *>(dst)};
	if (bytes != 0u && p == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(p, bytes)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::rread_all_bytes(::std::forward<Reg>(reg), offset, p, p + bytes);
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<Elem *>
rread_some(Reg &&reg, ::std::size_t offset, Elem *first, Elem *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<Elem *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<Elem *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rread_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rread_some(Reg &&reg, ::std::size_t offset, Elem *dst, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, dst, count]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rread_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, dst, count);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rread_some(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::rread_some_bytes(::std::forward<Reg>(reg), offset, dst, bytes);
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rread_all(Reg &&reg, ::std::size_t offset, Elem *first, Elem *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::rread_all(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rread_all(Reg &&reg, ::std::size_t offset, Elem *dst, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	if (count != 0u && dst == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(dst, count)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::rread_all(::std::forward<Reg>(reg), offset, dst, dst + count);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rread_all(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::rread_all_bytes(::std::forward<Reg>(reg), offset, dst, bytes);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::byte const *>
rwrite_some_bytes(Reg &&reg, ::std::size_t offset, ::std::byte const *first,
				  ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::byte const *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::byte const *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rwrite_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rwrite_some_bytes(Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, src, bytes]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rwrite_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, src, bytes);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rwrite_all_bytes(Reg &&reg, ::std::size_t offset, ::std::byte const *first,
				 ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::rwrite_all_bytes(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rwrite_all_bytes(Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	auto const *p{static_cast<::std::byte const *>(src)};
	if (bytes != 0u && p == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(p, bytes)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::rwrite_all_bytes(::std::forward<Reg>(reg), offset, p, p + bytes);
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<Elem const *>
rwrite_some(Reg &&reg, ::std::size_t offset, Elem const *first, Elem const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<Elem const *>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<Elem const *>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rwrite_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, first, last);
			});
	});
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rwrite_some(Reg &&reg, ::std::size_t offset, Elem const *src, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, src, count]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rwrite_some(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, src, count);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rwrite_some(Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::rwrite_some_bytes(::std::forward<Reg>(reg), offset, src, bytes);
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rwrite_all(Reg &&reg, ::std::size_t offset, Elem const *first, Elem const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, first, last]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::rwrite_all(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)),
					offset, first, last);
			});
	});
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rwrite_all(Reg &&reg, ::std::size_t offset, Elem const *src, ::std::size_t count) FAST_IO_HERBCEPTIONS_THROWS
{
	if (count != 0u && src == nullptr) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_invalid();
		});
	}
	if (!::fast_io::details::region_pointer_add_valid(src, count)) [[unlikely]]
	{
		return ::fast_io::async::details::task_materialize_access::call_throwing<::fast_io::async::task<void>>([]() FAST_IO_ASYNC_THROWS {
			::fast_io::details::raise_region_overflow();
		});
	}
	return ::fast_io::operations::rwrite_all(::std::forward<Reg>(reg), offset, src, src + count);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
rwrite_all(Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::operations::rwrite_all_bytes(::std::forward<Reg>(reg), offset, src, bytes);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::io_scatter_status_t>
scatter_rread_some_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::io_scatter_status_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::fast_io::io_scatter_status_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::scatter_rread_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
scatter_rread_all_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::scatter_rread_all_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::io_scatter_status_t>
scatter_rwrite_some_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						  ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::io_scatter_status_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::fast_io::io_scatter_status_t>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::scatter_rwrite_some_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<void>
scatter_rwrite_all_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<void>(
			exec,
			[cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, scatters, n]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				::fast_io::operations::scatter_rwrite_all_bytes(
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap), offset, scatters, n);
			});
	});
}

} // namespace operations

inline namespace io
{

template <::std::integral DefaultChar = char, typename Reg, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Reg, Args...> &&
			 ::fast_io::details::has_parallel_intent<Reg, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_region_output_target<Reg>())
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rprint(Reg &&reg, ::std::size_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(reg, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_reg{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (offset > ::fast_io::details::parallel_io_kernels::region_any_byte_size(raw_reg)) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<
			false, DefaultChar, ::fast_io::details::transmit_endpoint_model::region>(
			exec, can_inline, offset, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_reg)>(raw_reg)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_print_arg<DefaultChar>(
				::std::forward<Args>(args))...);
	});
}

template <::std::integral DefaultChar = char, typename Reg, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Reg, Args...> &&
			 ::fast_io::details::has_parallel_intent<Reg, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_region_output_target<Reg>())
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rprintln(Reg &&reg, ::std::size_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(reg, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_reg{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (offset > ::fast_io::details::parallel_io_kernels::region_any_byte_size(raw_reg)) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<
			true, DefaultChar, ::fast_io::details::transmit_endpoint_model::region>(
			exec, can_inline, offset, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_reg)>(raw_reg)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_print_arg<DefaultChar>(
				::std::forward<Args>(args))...);
	});
}

template <::std::integral DefaultChar = char, typename Reg, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Reg, Args...> &&
			 ::fast_io::details::has_parallel_intent<Reg, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_region_input_target<Reg>())
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rscan(Reg &&reg, ::std::size_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(reg, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_reg{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (offset > ::fast_io::details::parallel_io_kernels::region_any_byte_size(raw_reg)) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_scan<
			::fast_io::details::transmit_endpoint_model::region, DefaultChar>(
			exec, can_inline, offset, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_reg)>(raw_reg)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_scan_arg<DefaultChar>(
				::std::forward<Args>(args))...);
	});
}

} // namespace io

namespace operations
{

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<Reg>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rfill(Reg &&reg, ::std::size_t offset, ::std::size_t byte_count,
	  ::std::byte value = ::std::byte{}) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(reg)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Reg>(reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::size_t>>([&]() FAST_IO_ASYNC_THROWS {
		if (!::fast_io::details::region_range_valid(region_size_define(raw), offset, byte_count)) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<::std::size_t>(
			exec,
			[exec, opts,
			 cap = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw)>(raw)),
			 offset, byte_count, value]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				auto &r{::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(cap)};
				::std::size_t const end_off{::fast_io::details::parallel_io_kernels::region_fill(
					exec, r, offset, byte_count, value, opts)};
				::fast_io::details::parallel_io_kernels::commit_region_if_capable(r, end_off);
				return end_off;
			});
	});
}

template <typename InReg, typename OutReg, typename Engine>
	requires(::fast_io::async::details::has_async_intent<InReg, OutReg> &&
			 ::fast_io::details::has_parallel_intent<InReg, OutReg> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InReg>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutReg>> &&
			 ::fast_io::bounded_transcoder<::std::remove_cvref_t<Engine>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::region_transcode_result>
rtranscode(InReg &&in_reg, ::std::size_t in_off, ::std::size_t in_bytes,
		   OutReg &&out_reg, ::std::size_t out_off, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_reg, out_reg)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_reg, out_reg)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InReg>(in_reg))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutReg>(out_reg))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::region_transcode_result>>([&]() FAST_IO_ASYNC_THROWS {
		::std::size_t const in_size{region_size_define(raw_in)};
		::std::size_t const out_size{region_size_define(raw_out)};
		if (!::fast_io::details::region_range_valid(in_size, in_off, in_bytes)) [[unlikely]]
		{
			if (in_off > in_size)
			{
				::fast_io::details::raise_region_overflow();
			}
			::fast_io::details::raise_region_eof();
		}
		if (out_off > out_size) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		return ::fast_io::details::parallel_async_io_kernels::run_offloaded_parallel<
			::fast_io::region_transcode_result>(
			exec,
			[exec, opts,
			 ci = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw_in)>(raw_in)),
			 co = ::fast_io::details::parallel_async_io_kernels::capture_endpoint(
				 static_cast<decltype(raw_out)>(raw_out)),
			 eng = ::fast_io::freestanding::forward<Engine>(engine),
			 in_off, in_bytes, out_off]() mutable FAST_IO_HERBCEPTIONS_THROWS {
				return ::fast_io::operations::rtranscode(
					::fast_io::details::parallel_async_io_kernels::make_parallel_hint_ref(
						exec, opts, ::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(ci)),
					in_off, in_bytes,
					::fast_io::details::parallel_async_io_kernels::uncapture_lvalue(co),
					out_off, ::std::move(eng));
			});
	});
}

} // namespace operations

inline namespace io
{

// ---- Stream (`S`) Quadrant (1, 1) ----

template <typename O, typename... Args>
	requires(::fast_io::async::details::has_async_intent<O, Args...> &&
			 ::fast_io::details::has_parallel_intent<O, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_stream_output_endpoint<O>())
inline ::fast_io::async::task<void> print(O &&out, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	using out_ch = ::fast_io::details::parallel_io_kernels::parallel_stream_output_char_t<O>;
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(out, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(out, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(out, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<
			false, out_ch, ::fast_io::details::transmit_endpoint_model::stream>(
			exec, can_inline, 0u, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_print_arg<out_ch>(
				::std::forward<Args>(args))...);
	});
}

template <typename O, typename... Args>
	requires(::fast_io::async::details::has_async_intent<O, Args...> &&
			 ::fast_io::details::has_parallel_intent<O, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_stream_output_endpoint<O>())
inline ::fast_io::async::task<void> println(O &&out, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	using out_ch = ::fast_io::details::parallel_io_kernels::parallel_stream_output_char_t<O>;
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(out, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(out, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(out, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<
			true, out_ch, ::fast_io::details::transmit_endpoint_model::stream>(
			exec, can_inline, 0u, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_print_arg<out_ch>(
				::std::forward<Args>(args))...);
	});
}

template <typename I, typename... Args>
	requires(::fast_io::async::details::has_async_intent<I, Args...> &&
			 ::fast_io::details::has_parallel_intent<I, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_stream_input_endpoint<I>())
inline ::fast_io::async::task<void> scan(I &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	using in_ch = ::fast_io::details::parallel_io_kernels::parallel_stream_input_char_t<I>;
	decltype(auto) base_sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(in, args...)};
	decltype(auto) any_sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in, args...)};
	bool const can_inline{::fast_io::operations::scheduler_is_single_threaded(any_sched)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in, args...)};
	auto exec{::fast_io::parallel::make_executor_ref(base_sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<I>(in))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<void>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_scan<
			::fast_io::details::transmit_endpoint_model::stream, in_ch>(
			exec, can_inline, 0u, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			::fast_io::details::parallel_async_io_kernels::capture_coro_scan_arg<in_ch>(
				::std::forward<Args>(args))...);
	});
}

template <typename I, typename O>
	requires(::fast_io::async::details::has_async_intent<I, O> &&
			 ::fast_io::details::has_parallel_intent<I, O> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_stream_input_endpoint<I>() &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_stream_output_endpoint<O>())
inline ::fast_io::async::task<::std::uintmax_t> transmit(I &&in, O &&out) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in, out)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in, out)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<I>(in))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::std::uintmax_t>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)));
	});
}

template <typename InS, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InS, OutS> &&
			 ::fast_io::details::has_parallel_intent<InS, OutS> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
transmit_some(InS &&in_s, OutS &&out_s, ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)), 0u,
			bytes);
	});
}

template <typename InS, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InS, OutS> &&
			 ::fast_io::details::has_parallel_intent<InS, OutS> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
transmit_all(InS &&in_s, OutS &&out_s, ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)), 0u,
			bytes);
	});
}

// ---- Cross-Model 9-Way Transmit Quadrant (1, 1) ----

// 2. S -> P
template <typename InS, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InS, OutP> &&
			 ::fast_io::details::has_parallel_intent<InS, OutP> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
sptransmit(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), 0u);
	});
}

template <typename InS, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InS, OutP> &&
			 ::fast_io::details::has_parallel_intent<InS, OutP> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
sptransmit_some(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset,
				::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), bytes);
	});
}

template <typename InS, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InS, OutP> &&
			 ::fast_io::details::has_parallel_intent<InS, OutP> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
sptransmit_all(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset,
			   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), bytes);
	});
}

// 3. S -> R
template <typename InS, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InS, OutR> &&
			 ::fast_io::details::has_parallel_intent<InS, OutR> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
srtransmit(InS &&in_s, OutR &&out_r, ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, 0u);
	});
}

template <typename InS, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InS, OutR> &&
			 ::fast_io::details::has_parallel_intent<InS, OutR> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
srtransmit_some(InS &&in_s, OutR &&out_r, ::std::size_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, bytes);
	});
}

template <typename InS, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InS, OutR> &&
			 ::fast_io::details::has_parallel_intent<InS, OutR> &&
			 ::fast_io::stream_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InS>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
srtransmit_all(InS &&in_s, OutR &&out_r, ::std::size_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_s, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_s, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InS>(in_s))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::stream,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)), 0u,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, bytes);
	});
}

// 4. P -> S
template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> &&
			 ::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			0u, 0u);
	});
}

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> &&
			 ::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit(InP &&in_p, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::pstransmit(::std::forward<InP>(in_p), 0, ::std::forward<OutS>(out_s));
}

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> &&
			 ::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s,
				::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			0u, bytes);
	});
}

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> &&
			 ::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s,
			   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			0u, bytes);
	});
}

// 5. P -> P
template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> &&
			 ::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit(InP &&in_p, ::fast_io::intfpos_t in_offset, OutP &&out_p,
		   ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), 0u);
	});
}

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> &&
			 ::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit(InP &&in_p, OutP &&out_p) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::pptransmit(::std::forward<InP>(in_p), 0, ::std::forward<OutP>(out_p), 0);
}

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> &&
			 ::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
				::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), bytes);
	});
}

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> &&
			 ::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
			   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), bytes);
	});
}

// 6. P -> R
template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> &&
			 ::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit(InP &&in_p, ::fast_io::intfpos_t in_offset, OutR &&out_r,
		   ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, 0u);
	});
}

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> &&
			 ::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit(InP &&in_p, OutR &&out_r) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::prtransmit(::std::forward<InP>(in_p), 0, ::std::forward<OutR>(out_r), 0u);
}

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> &&
			 ::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutR &&out_r, ::std::size_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, bytes);
	});
}

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> &&
			 ::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutR &&out_r, ::std::size_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_p, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_p, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InP>(in_p))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::positioned,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			static_cast<::std::uint_least64_t>(in_offset),
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, bytes);
	});
}

// 7. R -> S
template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> &&
			 ::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit(InR &&in_r, ::std::size_t in_offset, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			0u, 0u);
	});
}

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> &&
			 ::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit(InR &&in_r, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::rstransmit(::std::forward<InR>(in_r), 0u, ::std::forward<OutS>(out_s));
}

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> &&
			 ::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit_some(InR &&in_r, ::std::size_t in_offset, OutS &&out_s,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			0u, bytes);
	});
}

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> &&
			 ::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit_all(InR &&in_r, ::std::size_t in_offset, OutS &&out_s,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_s)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_s)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutS>(out_s))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::stream>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			0u, bytes);
	});
}

// 8. R -> P
template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> &&
			 ::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit(InR &&in_r, ::std::size_t in_offset, OutP &&out_p,
		   ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), 0u);
	});
}

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> &&
			 ::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit(InR &&in_r, OutP &&out_p) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::rptransmit(::std::forward<InR>(in_r), 0u, ::std::forward<OutP>(out_p), 0);
}

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> &&
			 ::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit_some(InR &&in_r, ::std::size_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), bytes);
	});
}

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> &&
			 ::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit_all(InR &&in_r, ::std::size_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_p)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_p)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutP>(out_p))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::positioned>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			static_cast<::std::uint_least64_t>(out_offset), bytes);
	});
}

// 9. R -> R
template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit(InR &&in_r, ::std::size_t in_offset, OutR &&out_r,
		   ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, 0u);
	});
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit(InR &&in_r, OutR &&out_r) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::rrtransmit(::std::forward<InR>(in_r), 0u, ::std::forward<OutR>(out_r), 0u);
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit(InR &&in_r, OutR &&out_r, ::std::size_t out_offset) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::rrtransmit(::std::forward<InR>(in_r), 0u, ::std::forward<OutR>(out_r), out_offset);
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit_some(InR &&in_r, ::std::size_t in_offset, OutR &&out_r, ::std::size_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, bytes);
	});
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit_some(InR &&in_r, OutR &&out_r, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::rrtransmit_some(::std::forward<InR>(in_r), 0u, ::std::forward<OutR>(out_r), 0u, bytes);
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit_all(InR &&in_r, ::std::size_t in_offset, OutR &&out_r, ::std::size_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in_r, out_r)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in_r, out_r)};
	auto exec{::fast_io::parallel::make_executor_ref(sched)};
	decltype(auto) raw_in{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<InR>(in_r))};
	decltype(auto) raw_out{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<OutR>(out_r))};
	return ::fast_io::async::details::task_materialize_access::call<::fast_io::async::task<::fast_io::transmit_result>>([&]() FAST_IO_ASYNC_THROWS {
		return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_9way<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::region>(
			exec, opts,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_in)>(raw_in)),
			in_offset,
			::fast_io::details::parallel_async_io_kernels::capture_endpoint(static_cast<decltype(raw_out)>(raw_out)),
			out_offset, bytes);
	});
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> &&
			 ::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::details::parallel_io_kernels::stripped_parallel_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rrtransmit_all(InR &&in_r, OutR &&out_r, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::io::rrtransmit_all(::std::forward<InR>(in_r), 0u, ::std::forward<OutR>(out_r), 0u, bytes);
}

} // namespace io

} // namespace fast_io
