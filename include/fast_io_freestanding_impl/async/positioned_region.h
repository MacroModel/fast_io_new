#pragma once

/**
 * @file freestanding_impl/async/positioned_region.h
 * @brief Quadrant (1, 0) Asynchronous Positioned (P), Bounded Region (R),
 *        and Unified 9-Way Transmit operations (`mnp::async`, without `mnp::parallel*`).
 *
 * Guarantees:
 *  - Zero-allocation batchable awaiters for contiguous regions, `basic_file_*region`
 *    windows, and `native_positioned_{input,output}` rings (`io_uring` / `IoRing` / `IOCP`).
 *  - Nested-safe `wait_all`: bypasses root `scheduler loop{}` batching whenever
 *    `details::current_loop != nullptr` so nested coroutine `wait_all` stays isolated.
 *  - Strict Region [0, region_size) bounds enforced before submitting SQEs or writing
 *    a single byte, even across issue-time `mnp::strvw` freezing, `async_print_producer`,
 *    `async_scan_consumer`, and stateful transcoder chains (`rprint` / `rscan` / `rtranscode`).
 *  - Herbceptions-first error delivery (`FAST_IO_ASYNC_THROWS` + `raise_region_*`).
 */

namespace fast_io::async
{

namespace details
{

enum class async_region_error_kind : unsigned char
{
	none = 0,
	overflow = 1,
	eof = 2,
	invalid = 3
};

[[noreturn]] inline void raise_async_region_error(async_region_error_kind kind) FAST_IO_ASYNC_THROWS
{
	switch (kind)
	{
	case async_region_error_kind::overflow:
		::fast_io::details::raise_region_overflow();
	case async_region_error_kind::eof:
		::fast_io::details::raise_region_eof();
	case async_region_error_kind::invalid:
	default:
		::fast_io::details::raise_region_invalid();
	}
}

template <typename T>
[[nodiscard]] inline constexpr decltype(auto) unwrap_async_operand(T &&value) noexcept
{
	if constexpr (annotated_operand<T>)
	{
		return unwrap_async_operand(value_operand(static_cast<T &&>(value)));
	}
	else
	{
		return static_cast<T &&>(value);
	}
}

template <typename T>
using unwrapped_async_t = ::std::remove_cvref_t<decltype(unwrap_async_operand(::std::declval<T>()))>;

template <typename Raw>
concept has_native_region_file_handle = requires(Raw &r) {
	r.native_observer();
	{ r.file_offset() } -> ::std::convertible_to<::std::uint_least64_t>;
	{ region_size_define(r) } -> ::std::convertible_to<::std::size_t>;
};

template <typename Awaiter>
inline auto join_positioned_region_awaiter(Awaiter &op) FAST_IO_ASYNC_THROWS -> task<decltype(op.await_resume())>
{
	co_return co_await op;
}

template <typename Fn>
struct immediate_positioned_region_awaiter
{
	Fn fn;

	static constexpr bool is_batchable_positioned_region_awaiter{true};

	constexpr void prepare_batch_scheduler() const noexcept
	{
	}

	constexpr bool start_in_batch() noexcept
	{
		return false;
	}

	constexpr bool await_ready() const noexcept
	{
		return true;
	}

	constexpr void await_suspend(::std::coroutine_handle<>) const noexcept
	{
	}

	constexpr decltype(auto) await_resume() FAST_IO_ASYNC_THROWS
	{
		return fn();
	}

	constexpr decltype(auto) get() FAST_IO_ASYNC_THROWS
	{
		return await_resume();
	}
};

template <typename Op>
[[nodiscard]] inline constexpr bool can_batch_awaiter(Op const &op) noexcept
{
	if constexpr (requires { { op.can_batch_without_coro() } noexcept -> ::std::same_as<bool>; })
	{
		return op.can_batch_without_coro();
	}
	else
	{
		return true;
	}
}

template <typename Owner, typename InnerFactory>
struct owning_positioned_region_awaiter
{
	Owner owned_ep;
	using inner_type = decltype(::std::declval<InnerFactory &>()(owned_ep));
	inner_type inner;

	static constexpr bool is_batchable_positioned_region_awaiter{true};

	constexpr owning_positioned_region_awaiter(Owner &&own, InnerFactory fn) noexcept
		: owned_ep(static_cast<Owner &&>(own)),
		  inner(fn(owned_ep))
	{
	}

	[[nodiscard]] constexpr bool can_batch_without_coro() const noexcept
	{
		return can_batch_awaiter(inner);
	}

	void prepare_batch_scheduler() const noexcept
	{
		if constexpr (requires { inner.prepare_batch_scheduler(); })
		{
			inner.prepare_batch_scheduler();
		}
	}

	bool start_in_batch() noexcept
	{
		if constexpr (requires { inner.start_in_batch(); })
		{
			return inner.start_in_batch();
		}
		else
		{
			return false;
		}
	}

	constexpr bool await_ready() noexcept(noexcept(inner.await_ready()))
	{
		return inner.await_ready();
	}

	template <typename Promise>
	auto await_suspend(::std::coroutine_handle<Promise> handle) noexcept(noexcept(inner.await_suspend(handle)))
	{
		return inner.await_suspend(handle);
	}

	decltype(auto) await_resume() FAST_IO_ASYNC_THROWS
	{
		return inner.await_resume();
	}

	decltype(auto) get() FAST_IO_ASYNC_THROWS
	{
		return join_positioned_region_awaiter(*this).get();
	}
};

template <typename FastAwaiter>
class adaptive_scatter_all_awaiter
{
	union storage_type
	{
		FastAwaiter fast;
		task<void> coro;
		explicit constexpr storage_type(FastAwaiter &&f) noexcept : fast(static_cast<FastAwaiter &&>(f))
		{
		}
		explicit storage_type(task<void> &&c) noexcept : coro(static_cast<task<void> &&>(c))
		{
		}
		~storage_type()
		{
		}
	} storage;
	bool is_coro{};

public:
	static constexpr bool is_batchable_positioned_region_awaiter{true};

	explicit constexpr adaptive_scatter_all_awaiter(FastAwaiter &&f) noexcept
		: storage(static_cast<FastAwaiter &&>(f)), is_coro(false)
	{
	}

	explicit adaptive_scatter_all_awaiter(task<void> &&c) noexcept
		: storage(static_cast<task<void> &&>(c)), is_coro(true)
	{
	}

	adaptive_scatter_all_awaiter(adaptive_scatter_all_awaiter &&other) noexcept
		: storage(other.is_coro
					  ? storage_type{static_cast<task<void> &&>(other.storage.coro)}
					  : storage_type{static_cast<FastAwaiter &&>(other.storage.fast)}),
		  is_coro(other.is_coro)
	{
	}

	adaptive_scatter_all_awaiter(adaptive_scatter_all_awaiter const &) = delete;
	adaptive_scatter_all_awaiter &operator=(adaptive_scatter_all_awaiter const &) = delete;
	adaptive_scatter_all_awaiter &operator=(adaptive_scatter_all_awaiter &&) = delete;

	~adaptive_scatter_all_awaiter()
	{
		if (is_coro)
		{
			storage.coro.~task<void>();
		}
		else
		{
			storage.fast.~FastAwaiter();
		}
	}

	[[nodiscard]] constexpr bool can_batch_without_coro() const noexcept
	{
		return !is_coro;
	}

	void prepare_batch_scheduler() const noexcept
	{
		if (!is_coro)
		{
			storage.fast.prepare_batch_scheduler();
		}
	}

	bool start_in_batch() noexcept
	{
		return !is_coro && storage.fast.start_in_batch();
	}

	bool await_ready() noexcept
	{
		return is_coro ? storage.coro.finished() : storage.fast.await_ready();
	}

	template <typename Promise>
	::std::coroutine_handle<> await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		if (is_coro)
		{
			return storage.coro.join_from(handle);
		}
		return storage.fast.await_suspend(handle) ? ::std::noop_coroutine()
												  : static_cast<::std::coroutine_handle<>>(handle);
	}

	void await_resume() FAST_IO_ASYNC_THROWS
	{
		if (is_coro)
		{
			storage.coro.get();
		}
		else
		{
			storage.fast.await_resume();
		}
	}

	void get() FAST_IO_ASYNC_THROWS
	{
		if (is_coro)
		{
			storage.coro.get();
		}
		else
		{
			storage.fast.get();
		}
	}
};

template <typename Dev, typename Mk>
[[nodiscard]] inline constexpr auto wrap_async_endpoint_awaiter(Dev &&dev, Mk &&mk) noexcept
{
	decltype(auto) raw{unwrap_async_operand(static_cast<Dev &&>(dev))};
	if constexpr (::std::is_lvalue_reference_v<decltype(raw)>)
	{
		return mk(raw);
	}
	else
	{
		return owning_positioned_region_awaiter<::std::remove_cvref_t<decltype(raw)>, ::std::decay_t<Mk>>{
			static_cast<decltype(raw)>(raw), static_cast<Mk &&>(mk)};
	}
}

template <typename Obs, bool IsWrite, bool All>
struct native_positioned_io_awaiter
{
	using ptr_type = ::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>;

	static constexpr auto start(Obs &o, ptr_type p, ::std::size_t n, ::fast_io::intfpos_t off) noexcept
	{
		if constexpr (IsWrite)
		{
			return async_pwrite_some_define(o, p, n, off);
		}
		else
		{
			return async_pread_some_define(o, p, n, off);
		}
	}

	using inner_type = decltype(start(::std::declval<Obs &>(), ptr_type{}, ::std::size_t{}, ::fast_io::intfpos_t{}));

	static constexpr bool is_batchable_positioned_region_awaiter{true};

	Obs obs;
	ptr_type ptr{};
	::std::size_t count{};
	::fast_io::intfpos_t offset{};
	async_region_error_kind pre_err{async_region_error_kind::none};
	inner_type inner;

	constexpr native_positioned_io_awaiter(Obs o, ptr_type p, ::std::size_t n, ::fast_io::intfpos_t off,
										   async_region_error_kind err = async_region_error_kind::none) noexcept
		: obs(o),
		  ptr(p),
		  count(n),
		  offset(off),
		  pre_err(err),
		  inner(start(obs, p, (err == async_region_error_kind::none ? n : 0u), (off < 0 ? 0 : off)))
	{
	}

	void prepare_batch_scheduler() const noexcept
	{
		if (pre_err == async_region_error_kind::none && count != 0u)
		{
			activate_scheduler<Obs>();
		}
	}

	bool start_in_batch() noexcept
	{
		if (await_ready())
		{
			return false;
		}
		return inner.await_suspend(::std::noop_coroutine());
	}

	constexpr bool await_ready() noexcept
	{
		return pre_err != async_region_error_kind::none || count == 0u || inner.await_ready();
	}

	template <typename Promise>
	bool await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		if (pre_err != async_region_error_kind::none || count == 0u)
		{
			return false;
		}
		activate_scheduler<Obs>();
		return inner.await_suspend(handle);
	}

	auto await_resume() FAST_IO_ASYNC_THROWS
	{
		if (pre_err != async_region_error_kind::none) [[unlikely]]
		{
			raise_async_region_error(pre_err);
		}
		if (count == 0u)
		{
			if constexpr (IsWrite && All)
			{
				return;
			}
			else
			{
				return ::std::size_t{};
			}
		}
		auto const done{inner.await_resume()};
		if (done.error.raise != nullptr) [[unlikely]]
		{
			done.error.raise(done.error.code);
		}
		if (done.transferred == 0u)
		{
			if constexpr (All)
			{
				if constexpr (IsWrite)
				{
					::fast_io::details::raise_region_overflow();
				}
				else
				{
					::fast_io::details::raise_region_eof();
				}
			}
			else
			{
				return ::std::size_t{};
			}
		}
		if constexpr (All)
		{
			if (done.transferred < count) [[unlikely]]
			{
				auto const next_off{::fast_io::details::positioned_offset_add(offset, done.transferred)};
				if constexpr (IsWrite)
				{
					::fast_io::details::p_write_all_bytes_norm(obs, ptr + done.transferred, ptr + count, next_off);
					return;
				}
				else
				{
					::fast_io::details::p_read_all_bytes_norm(obs, ptr + done.transferred, ptr + count, next_off);
					return count;
				}
			}
			if constexpr (IsWrite)
			{
				return;
			}
			else
			{
				return count;
			}
		}
		else
		{
			return static_cast<::std::size_t>(done.transferred);
		}
	}

	auto get() FAST_IO_ASYNC_THROWS
	{
		return join_positioned_region_awaiter(*this).get();
	}
};

template <typename Obs, bool IsWrite, bool All>
struct native_scatter_positioned_io_awaiter
{
	static constexpr auto start(Obs &o, ::fast_io::io_scatter_t const *scs, unsigned cnt,
								::fast_io::intfpos_t off) noexcept
	{
		if constexpr (IsWrite)
		{
			return async_scatter_pwrite_some_define(o, scs, cnt, off);
		}
		else
		{
			return async_scatter_pread_some_define(o, scs, cnt, off);
		}
	}

	using inner_type = decltype(start(::std::declval<Obs &>(), static_cast<::fast_io::io_scatter_t const *>(nullptr),
									  0u, ::fast_io::intfpos_t{}));

	static constexpr bool is_batchable_positioned_region_awaiter{true};

	Obs obs;
	::fast_io::io_scatter_t const *scatters{};
	::std::size_t count{};
	::std::size_t total_bytes{};
	unsigned batch_n{};
	::fast_io::intfpos_t offset{};
	async_region_error_kind pre_err{async_region_error_kind::none};
	inner_type inner;

	constexpr native_scatter_positioned_io_awaiter(
		Obs o, ::fast_io::io_scatter_t const *scs, ::std::size_t n, ::std::size_t tot, ::fast_io::intfpos_t off,
		async_region_error_kind err = async_region_error_kind::none) noexcept
		: obs(o),
		  scatters(scs),
		  count(n),
		  total_bytes(tot),
		  batch_n(static_cast<unsigned>(err == async_region_error_kind::none && tot != 0u ? (n > 1024u ? 1024u : n) : 0u)),
		  offset(off),
		  pre_err(err),
		  inner(start(obs, scs, batch_n, (off < 0 ? 0 : off)))
	{
	}

	void prepare_batch_scheduler() const noexcept
	{
		if (batch_n != 0u)
		{
			activate_scheduler<Obs>();
		}
	}

	bool start_in_batch() noexcept
	{
		if (await_ready())
		{
			return false;
		}
		return inner.await_suspend(::std::noop_coroutine());
	}

	constexpr bool await_ready() noexcept
	{
		return pre_err != async_region_error_kind::none || batch_n == 0u || inner.await_ready();
	}

	template <typename Promise>
	bool await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		if (pre_err != async_region_error_kind::none || batch_n == 0u)
		{
			return false;
		}
		activate_scheduler<Obs>();
		return inner.await_suspend(handle);
	}

	auto await_resume() FAST_IO_ASYNC_THROWS
	{
		if (pre_err != async_region_error_kind::none) [[unlikely]]
		{
			raise_async_region_error(pre_err);
		}
		if (batch_n == 0u)
		{
			if constexpr (All)
			{
				return;
			}
			else
			{
				return ::fast_io::io_scatter_status_t{count, 0u};
			}
		}
		auto const done{inner.await_resume()};
		if (done.error.raise != nullptr) [[unlikely]]
		{
			done.error.raise(done.error.code);
		}
		if constexpr (!All)
		{
			return ::fast_io::scatter_size_to_status(done.transferred, scatters, batch_n);
		}
		else
		{
			if (done.transferred == total_bytes) [[likely]]
			{
				return;
			}
			if (done.transferred == 0u) [[unlikely]]
			{
				if constexpr (IsWrite)
				{
					::fast_io::details::raise_region_overflow();
				}
				else
				{
					::fast_io::details::raise_region_eof();
				}
			}
			auto const st{::fast_io::scatter_size_to_status(done.transferred, scatters, batch_n)};
			::fast_io::intfpos_t cur_off{::fast_io::details::positioned_offset_add(offset, done.transferred)};
			::std::size_t idx{st.position};
			if (st.position_in_scatter != 0u)
			{
				::std::size_t const tail_len{scatters[idx].len - st.position_in_scatter};
				if constexpr (IsWrite)
				{
					auto const *tp{static_cast<::std::byte const *>(scatters[idx].base) + st.position_in_scatter};
					::fast_io::details::p_write_all_bytes_norm(obs, tp, tp + tail_len, cur_off);
				}
				else
				{
					auto *tp{static_cast<::std::byte *>(const_cast<void *>(scatters[idx].base)) + st.position_in_scatter};
					::fast_io::details::p_read_all_bytes_norm(obs, tp, tp + tail_len, cur_off);
				}
				cur_off = ::fast_io::details::positioned_offset_add(cur_off, tail_len);
				++idx;
			}
			if (idx < count)
			{
				if constexpr (IsWrite)
				{
					::fast_io::operations::scatter_pwrite_all_bytes(obs, cur_off, scatters + idx, count - idx);
				}
				else
				{
					::fast_io::operations::scatter_pread_all_bytes(obs, cur_off, scatters + idx, count - idx);
				}
			}
		}
	}

	auto get() FAST_IO_ASYNC_THROWS
	{
		return join_positioned_region_awaiter(*this).get();
	}
};

template <typename Obs, bool IsWrite, ::std::integral Elem>
struct native_positioned_ptr_io_awaiter
{
	static constexpr bool is_batchable_positioned_region_awaiter{true};

	native_positioned_io_awaiter<Obs, IsWrite, false> base;
	using elem_ptr_t = ::std::conditional_t<IsWrite, Elem const *, Elem *>;
	elem_ptr_t base_ptr{};

	constexpr native_positioned_ptr_io_awaiter(Obs o, elem_ptr_t bp, ::std::size_t byte_count, ::fast_io::intfpos_t off,
											   async_region_error_kind err = async_region_error_kind::none) noexcept
		: base(o, reinterpret_cast<::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>>(bp),
			   byte_count, off, err),
		  base_ptr(bp)
	{
	}

	void prepare_batch_scheduler() const noexcept
	{
		base.prepare_batch_scheduler();
	}

	bool start_in_batch() noexcept
	{
		return base.start_in_batch();
	}

	constexpr bool await_ready() noexcept
	{
		return base.await_ready();
	}

	template <typename Promise>
	bool await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		return base.await_suspend(handle);
	}

	elem_ptr_t await_resume() FAST_IO_ASYNC_THROWS
	{
		::std::size_t const bytes_done{base.await_resume()};
		return base_ptr + (bytes_done / sizeof(Elem));
	}

	elem_ptr_t get() FAST_IO_ASYNC_THROWS
	{
		return join_positioned_region_awaiter(*this).get();
	}
};

template <typename T>
concept batchable_positioned_region_awaiter = requires(T &op) {
	requires T::is_batchable_positioned_region_awaiter;
	{ op.prepare_batch_scheduler() } noexcept;
	{ op.start_in_batch() } noexcept -> ::std::same_as<bool>;
	op.await_resume();
};

template <typename Job>
inline decltype(auto) batch_root(Job &job) FAST_IO_ASYNC_THROWS
{
	if constexpr (batchable_positioned_region_awaiter<Job>)
	{
		return join_positioned_region_awaiter(job);
	}
	else
	{
		return (job);
	}
}

template <::std::integral DefaultChar, typename CleanEp>
consteval auto select_async_char_domain() noexcept
{
	if constexpr (::fast_io::details::is_tx_endpoint_v<CleanEp>)
	{
		return select_async_char_domain<DefaultChar, typename CleanEp::tx_inner_endpoint_type>();
	}
	else if constexpr (::fast_io::details::any_otranscoder_wrapper<CleanEp>)
	{
		if constexpr (requires { typename CleanEp::output_char_type; })
		{
			return ::fast_io::io_type<typename CleanEp::output_char_type>;
		}
		else if constexpr (requires { typename CleanEp::input_char_type; })
		{
			return ::fast_io::io_type<typename CleanEp::input_char_type>;
		}
		else
		{
			return ::fast_io::io_type<DefaultChar>;
		}
	}
	else if constexpr (::fast_io::details::any_itranscoder_wrapper<CleanEp>)
	{
		if constexpr (requires { typename CleanEp::input_char_type; })
		{
			return ::fast_io::io_type<typename CleanEp::input_char_type>;
		}
		else
		{
			return ::fast_io::io_type<DefaultChar>;
		}
	}
	else
	{
		return ::fast_io::io_type<DefaultChar>;
	}
}

template <typename CleanEp>
consteval bool is_async_positioned_print_target() noexcept
{
	if constexpr (::fast_io::details::is_tx_endpoint_v<CleanEp>)
	{
		return is_async_positioned_print_target<typename CleanEp::tx_inner_endpoint_type>();
	}
	else if constexpr (::fast_io::positioned_output_device<CleanEp>)
	{
		return true;
	}
	else if constexpr (::fast_io::details::any_otranscoder_wrapper<CleanEp>)
	{
		return ::fast_io::positioned_output_device<
			decltype(::fast_io::details::region_otranscoder_root(::std::declval<CleanEp &>()))>;
	}
	else
	{
		return false;
	}
}

template <typename CleanEp>
consteval bool is_async_region_print_target() noexcept
{
	if constexpr (::fast_io::details::is_tx_endpoint_v<CleanEp>)
	{
		return is_async_region_print_target<typename CleanEp::tx_inner_endpoint_type>();
	}
	else if constexpr (::fast_io::region_output_device<CleanEp>)
	{
		return true;
	}
	else if constexpr (::fast_io::details::any_otranscoder_wrapper<CleanEp>)
	{
		return ::fast_io::region_output_device<
			decltype(::fast_io::details::region_otranscoder_root(::std::declval<CleanEp &>()))>;
	}
	else
	{
		return false;
	}
}

// =========================================================================
// Async Positioned Read / Write Builders (`P`)
// =========================================================================

template <typename Obs, bool IsWrite, bool All, ::fast_io::details::region_value_type Elem>
[[nodiscard]] inline auto make_native_or_immediate_pos_op(
	Obs obs, ::std::conditional_t<IsWrite, Elem const *, Elem *> first,
	::std::conditional_t<IsWrite, Elem const *, Elem *> last, ::fast_io::intfpos_t offset) noexcept
{
	::std::size_t const req_elems{static_cast<::std::size_t>(last - first)};
	::std::size_t req_bytes{};
	bool const ok_off{offset >= 0};
	bool const ok_mul{::fast_io::details::region_checked_mul(req_elems, sizeof(Elem), req_bytes)};
	async_region_error_kind const err{!ok_off ? async_region_error_kind::invalid
											  : (!ok_mul ? async_region_error_kind::overflow
														 : async_region_error_kind::none)};
	if constexpr ((IsWrite ? native_positioned_output<Obs> : native_positioned_input<Obs>))
	{
		if constexpr (All)
		{
			return native_positioned_io_awaiter<Obs, IsWrite, true>{
				obs, reinterpret_cast<::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>>(first),
				req_bytes, offset, err};
		}
		else
		{
			return native_positioned_ptr_io_awaiter<Obs, IsWrite, Elem>{obs, first, req_bytes, offset, err};
		}
	}
	else
	{
		auto fn = [obs, first, last, offset, err, req_bytes]() mutable FAST_IO_ASYNC_THROWS {
			if (err != async_region_error_kind::none) [[unlikely]]
			{
				raise_async_region_error(err);
			}
			if constexpr (IsWrite)
			{
				auto const *bp{reinterpret_cast<::std::byte const *>(first)};
				if constexpr (All)
				{
					::fast_io::details::p_write_all_bytes_norm(obs, bp, bp + req_bytes, offset);
				}
				else
				{
					auto const *ep{::fast_io::details::p_write_some_bytes_norm(obs, bp, bp + req_bytes, offset)};
					return first + static_cast<::std::size_t>(ep - bp) / sizeof(Elem);
				}
			}
			else
			{
				auto *bp{reinterpret_cast<::std::byte *>(first)};
				if constexpr (All)
				{
					::fast_io::details::p_read_all_bytes_norm(obs, bp, bp + req_bytes, offset);
				}
				else
				{
					auto *ep{::fast_io::details::p_read_some_bytes_norm(obs, bp, bp + req_bytes, offset)};
					return first + static_cast<::std::size_t>(ep - bp) / sizeof(Elem);
				}
			}
		};
		return immediate_positioned_region_awaiter<decltype(fn)>{fn};
	}
}

template <typename Obs, bool IsWrite, bool All>
[[nodiscard]] inline auto make_native_or_immediate_pos_byte_n_op(
	Obs obs, ::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *> p,
	::std::size_t bytes, ::fast_io::intfpos_t offset) noexcept
{
	async_region_error_kind const err{
		(offset < 0 || (bytes != 0u && p == nullptr))
			? async_region_error_kind::invalid
			: (All && !::fast_io::details::region_pointer_add_valid(p, bytes)
				   ? async_region_error_kind::overflow
				   : async_region_error_kind::none)};
	if constexpr ((IsWrite ? native_positioned_output<Obs> : native_positioned_input<Obs>))
	{
		return native_positioned_io_awaiter<Obs, IsWrite, All>{
			obs, p, (err == async_region_error_kind::none ? bytes : 0u),
			(err == async_region_error_kind::none ? offset : 0), err};
	}
	else
	{
		auto fn = [obs, offset, p, bytes, err]() mutable FAST_IO_ASYNC_THROWS {
			if (err != async_region_error_kind::none) [[unlikely]]
			{
				raise_async_region_error(err);
			}
			if constexpr (IsWrite)
			{
				if constexpr (All)
				{
					::fast_io::details::p_write_all_bytes_n_norm(obs, p, bytes, offset);
				}
				else
				{
					return ::fast_io::details::p_write_some_bytes_n_norm(obs, p, bytes, offset);
				}
			}
			else
			{
				if constexpr (All)
				{
					::fast_io::details::p_read_all_bytes_n_norm(obs, p, bytes, offset);
				}
				else
				{
					return ::fast_io::details::p_read_some_bytes_n_norm(obs, p, bytes, offset);
				}
			}
		};
		return immediate_positioned_region_awaiter<decltype(fn)>{fn};
	}
}

template <bool IsRegion, typename Raw>
[[nodiscard]] inline async_region_error_kind
validate_region_access_bounds(Raw const &raw, ::std::size_t offset, ::std::size_t req_bytes,
							  bool is_write, bool is_all, ::std::size_t &effective_bytes) noexcept
{
	if constexpr (!IsRegion)
	{
		effective_bytes = req_bytes;
		return async_region_error_kind::none;
	}
	else
	{
		::std::size_t const rsize{region_size_define(raw)};
		if (offset > rsize) [[unlikely]]
		{
			effective_bytes = 0u;
			return async_region_error_kind::overflow;
		}
		::std::size_t const avail{rsize - offset};
		if (is_all)
		{
			if (req_bytes > avail) [[unlikely]]
			{
				effective_bytes = 0u;
				return is_write ? async_region_error_kind::overflow : async_region_error_kind::eof;
			}
			effective_bytes = req_bytes;
		}
		else
		{
			effective_bytes = req_bytes < avail ? req_bytes : avail;
		}
		return async_region_error_kind::none;
	}
}

template <bool IsWrite, bool All, bool PtrMode, typename Elem, typename RawReg>
	requires(::std::integral<Elem> || ::std::same_as<::std::remove_cv_t<Elem>, ::std::byte>)
[[nodiscard]] inline auto make_async_region_op(
	RawReg &raw, ::std::size_t offset,
	::std::conditional_t<IsWrite, Elem const *, Elem *> ptr, ::std::size_t count) noexcept
{
	::std::size_t req_bytes{};
	bool const mul_ok{::fast_io::details::region_checked_mul(count, sizeof(Elem), req_bytes)};
	bool const null_bad{count != 0u && ptr == nullptr};
	::std::size_t eff_bytes{};
	async_region_error_kind err{async_region_error_kind::none};
	if (null_bad) [[unlikely]]
	{
		err = async_region_error_kind::invalid;
	}
	else if (!mul_ok) [[unlikely]]
	{
		err = async_region_error_kind::overflow;
	}
	else
	{
		err = validate_region_access_bounds<true>(raw, offset, req_bytes, IsWrite, All, eff_bytes);
		if (err == async_region_error_kind::none && sizeof(Elem) > 1u && !All)
		{
			eff_bytes = (eff_bytes / sizeof(Elem)) * sizeof(Elem);
		}
	}

	if constexpr ((IsWrite ? contiguous_output_region<RawReg> : contiguous_input_region<RawReg>))
	{
		using stored_t = ::std::conditional_t<::std::copy_constructible<RawReg>, RawReg, RawReg *>;
		auto get_raw = [](stored_t &s) noexcept -> RawReg & {
			if constexpr (::std::copy_constructible<RawReg>)
			{
				return s;
			}
			else
			{
				return *s;
			}
		};
		stored_t stored{[&]() noexcept -> stored_t {
			if constexpr (::std::copy_constructible<RawReg>)
			{
				return raw;
			}
			else
			{
				return __builtin_addressof(raw);
			}
		}()};
		auto fn = [stored, get_raw, offset, ptr, eff_bytes, err]() mutable FAST_IO_ASYNC_THROWS {
			RawReg &r{get_raw(stored)};
			if (err != async_region_error_kind::none) [[unlikely]]
			{
				raise_async_region_error(err);
			}
			if (eff_bytes != 0u)
			{
				if constexpr (IsWrite)
				{
					::std::byte *dst{::fast_io::details::region_as_byte_ptr(region_output_data_define(r)) + offset};
					::fast_io::details::region_copy_bytes_checked(
						reinterpret_cast<::std::byte const *>(ptr), eff_bytes, dst);
				}
				else
				{
					::std::byte const *src{::fast_io::details::region_as_byte_cptr(region_input_data_define(r)) + offset};
					::fast_io::details::region_copy_bytes_checked(
						src, eff_bytes, reinterpret_cast<::std::byte *>(ptr));
				}
			}
			if constexpr (All)
			{
				return;
			}
			else if constexpr (::std::same_as<Elem, ::std::byte> && !PtrMode)
			{
				return eff_bytes;
			}
			else
			{
				return ptr + (eff_bytes / sizeof(Elem));
			}
		};
		return immediate_positioned_region_awaiter<decltype(fn)>{fn};
	}
	else if constexpr (has_native_region_file_handle<RawReg>)
	{
		auto obs{raw.native_observer()};
		using obs_t = decltype(obs);
		::std::uint_least64_t abs_u64{};
		if (!::fast_io::details::region_checked_add_u64(raw.file_offset(), offset, abs_u64) ||
			!::fast_io::details::region_fits_intfpos(abs_u64))
		{
			err = async_region_error_kind::overflow;
		}
		::fast_io::intfpos_t const abs_off{static_cast<::fast_io::intfpos_t>(abs_u64)};
		if constexpr ((IsWrite ? native_positioned_output<obs_t> : native_positioned_input<obs_t>))
		{
			if constexpr (All)
			{
				return native_positioned_io_awaiter<obs_t, IsWrite, true>{
					obs, reinterpret_cast<::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>>(ptr),
					eff_bytes, abs_off, err};
			}
			else if constexpr (::std::same_as<Elem, ::std::byte> && !PtrMode)
			{
				return native_positioned_io_awaiter<obs_t, IsWrite, false>{
					obs, reinterpret_cast<::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>>(ptr),
					eff_bytes, abs_off, err};
			}
			else
			{
				return native_positioned_ptr_io_awaiter<obs_t, IsWrite, Elem>{obs, ptr, eff_bytes, abs_off, err};
			}
		}
		else
		{
			auto fn = [obs, abs_off, ptr, eff_bytes, err]() mutable FAST_IO_ASYNC_THROWS {
				if (err != async_region_error_kind::none) [[unlikely]]
				{
					raise_async_region_error(err);
				}
				if constexpr (All)
				{
					if constexpr (IsWrite)
					{
						::fast_io::details::p_write_all_bytes_norm(
							obs, reinterpret_cast<::std::byte const *>(ptr),
							reinterpret_cast<::std::byte const *>(ptr) + eff_bytes, abs_off);
					}
					else
					{
						::fast_io::details::p_read_all_bytes_norm(
							obs, reinterpret_cast<::std::byte *>(ptr),
							reinterpret_cast<::std::byte *>(ptr) + eff_bytes, abs_off);
					}
					return;
				}
				else
				{
					::std::size_t done_b{};
					if (eff_bytes != 0u)
					{
						if constexpr (IsWrite)
						{
							auto const *bp{reinterpret_cast<::std::byte const *>(ptr)};
							done_b = static_cast<::std::size_t>(
								::fast_io::details::p_write_some_bytes_norm(obs, bp, bp + eff_bytes, abs_off) - bp);
						}
						else
						{
							auto *bp{reinterpret_cast<::std::byte *>(ptr)};
							done_b = static_cast<::std::size_t>(
								::fast_io::details::p_read_some_bytes_norm(obs, bp, bp + eff_bytes, abs_off) - bp);
						}
					}
					if constexpr (::std::same_as<Elem, ::std::byte> && !PtrMode)
					{
						return done_b;
					}
					else
					{
						return ptr + (done_b / sizeof(Elem));
					}
				}
			};
			return immediate_positioned_region_awaiter<decltype(fn)>{fn};
		}
	}
	else
	{
		auto fn = [raw_p = __builtin_addressof(raw), offset, ptr, eff_bytes, err]() FAST_IO_ASYNC_THROWS {
			if (err != async_region_error_kind::none) [[unlikely]]
			{
				raise_async_region_error(err);
			}
			if constexpr (All)
			{
				if constexpr (IsWrite)
				{
					::fast_io::details::r_write_all_bytes_impl(
						*raw_p, offset, reinterpret_cast<::std::byte const *>(ptr),
						reinterpret_cast<::std::byte const *>(ptr) + eff_bytes);
				}
				else
				{
					::fast_io::details::r_read_all_bytes_impl(
						*raw_p, offset, reinterpret_cast<::std::byte *>(ptr),
						reinterpret_cast<::std::byte *>(ptr) + eff_bytes);
				}
				return;
			}
			else
			{
				::std::size_t done_b{};
				if (eff_bytes != 0u)
				{
					if constexpr (IsWrite)
					{
						auto const *bp{reinterpret_cast<::std::byte const *>(ptr)};
						done_b = static_cast<::std::size_t>(
							::fast_io::details::r_write_some_bytes_impl(*raw_p, offset, bp, bp + eff_bytes) - bp);
					}
					else
					{
						auto *bp{reinterpret_cast<::std::byte *>(ptr)};
						done_b = static_cast<::std::size_t>(
							::fast_io::details::r_read_some_bytes_impl(*raw_p, offset, bp, bp + eff_bytes) - bp);
					}
				}
				if constexpr (::std::same_as<Elem, ::std::byte> && !PtrMode)
				{
					return done_b;
				}
				else
				{
					return ptr + (done_b / sizeof(Elem));
				}
			}
		};
		return immediate_positioned_region_awaiter<decltype(fn)>{fn};
	}
}

// Helper for `(reg, off, void *, bytes)` returning `::std::size_t` cleanly without `if constexpr` return-type divergence.
template <bool IsWrite, typename RawReg>
[[nodiscard]] inline auto make_async_region_byte_count_some_op(
	RawReg &raw, ::std::size_t offset,
	::std::conditional_t<IsWrite, void const *, void *> buf, ::std::size_t bytes) noexcept
{
	auto *bp{static_cast<::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>>(buf)};
	return make_async_region_op<IsWrite, false, false, ::std::byte>(raw, offset, bp, bytes);
}

// =========================================================================
// Low-level Async Raw Chunk Helpers (`co_await` able inside tasks!)
// =========================================================================

template <bool IsAsync, bool IsRegion, typename Ep>
inline task<::std::size_t> async_read_chunk_ep(Ep &ep, ::std::uint_least64_t pos,
											   ::std::byte *dst, ::std::size_t want) FAST_IO_ASYNC_THROWS
{
	if (want == 0u)
	{
		co_return 0u;
	}
	if constexpr (IsAsync)
	{
		if constexpr (IsRegion)
		{
			if constexpr (contiguous_input_region<Ep>)
			{
				::std::size_t const rsize{region_size_define(ep)};
				if (pos >= rsize)
				{
					co_return 0u;
				}
				::std::size_t const take{want < (rsize - static_cast<::std::size_t>(pos)) ? want : (rsize - static_cast<::std::size_t>(pos))};
				::fast_io::details::region_copy_bytes_checked(
					::fast_io::details::region_as_byte_cptr(region_input_data_define(ep)) + static_cast<::std::size_t>(pos),
					take, dst);
				co_return take;
			}
			else if constexpr (has_native_region_file_handle<Ep>)
			{
				::std::size_t const rsize{region_size_define(ep)};
				if (pos >= rsize)
				{
					co_return 0u;
				}
				::std::size_t const avail{rsize - static_cast<::std::size_t>(pos)};
				::std::size_t const take{want < avail ? want : avail};
				auto obs{ep.native_observer()};
				using obs_t = decltype(obs);
				::std::uint_least64_t abs_u64{};
				if (!::fast_io::details::region_checked_add_u64(ep.file_offset(), pos, abs_u64) ||
					!::fast_io::details::region_fits_intfpos(abs_u64)) [[unlikely]]
				{
					::fast_io::details::raise_region_overflow();
				}
				if constexpr (native_positioned_input<obs_t>)
				{
					co_return co_await native_positioned_io_awaiter<obs_t, false, false>{
						obs, dst, take, static_cast<::fast_io::intfpos_t>(abs_u64)};
				}
				else
				{
					co_return co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
						return static_cast<::std::size_t>(
							::fast_io::details::r_read_some_bytes_impl(ep, static_cast<::std::size_t>(pos), dst, dst + take) - dst);
					});
				}
			}
			else
			{
				co_return static_cast<::std::size_t>(
					::fast_io::details::r_read_some_bytes_impl(ep, static_cast<::std::size_t>(pos), dst, dst + want) - dst);
			}
		}
		else if constexpr (positioned_byte_input_device<Ep>)
		{
			decltype(auto) obs{::fast_io::details::positioned_in_normalize(ep)};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			if constexpr (native_positioned_input<obs_t>)
			{
				co_return co_await native_positioned_io_awaiter<obs_t, false, false>{
					obs, dst, want, static_cast<::fast_io::intfpos_t>(pos)};
			}
			else
			{
				co_return co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
					return static_cast<::std::size_t>(
						::fast_io::details::p_read_some_bytes_norm(ep, dst, dst + want, static_cast<::fast_io::intfpos_t>(pos)) - dst);
				});
			}
		}
		else
		{
			decltype(auto) inref{::fast_io::operations::input_stream_ref(ep)};
			using inref_t = ::std::remove_cvref_t<decltype(inref)>;
			if constexpr (::fast_io::buffered_stream_input_device<Ep>)
			{
				auto *curr{reinterpret_cast<::std::byte const *>(ibuffer_curr(inref))};
				auto *end{reinterpret_cast<::std::byte const *>(ibuffer_end(inref))};
				::std::size_t const buf_avail{static_cast<::std::size_t>(end - curr)};
				if (buf_avail != 0u)
				{
					::std::size_t const take{want < buf_avail ? want : buf_avail};
					::fast_io::details::region_copy_bytes_checked(curr, take, dst);
					using in_ch = typename inref_t::input_char_type;
					ibuffer_set_curr(inref, reinterpret_cast<in_ch const *>(curr + take));
					co_return take;
				}
			}
			if constexpr (awaitable_input<inref_t>)
			{
				auto res{co_await async_read_some_define(inref, dst, want)};
				if (res.error.raise != nullptr) [[unlikely]]
				{
					res.error.raise(res.error.code);
				}
				co_return static_cast<::std::size_t>(res.transferred);
			}
			else if constexpr (immediate_input<inref_t>)
			{
				co_return static_cast<::std::size_t>(::fast_io::operations::read_some_bytes(inref, dst, dst + want) - dst);
			}
			else
			{
				co_return co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
					return static_cast<::std::size_t>(::fast_io::operations::read_some_bytes(inref, dst, dst + want) - dst);
				});
			}
		}
	}
	else
	{
		if constexpr (IsRegion)
		{
			if constexpr (region_byte_input_device<Ep>)
			{
				co_return static_cast<::std::size_t>(
					::fast_io::details::r_read_some_bytes_impl(ep, static_cast<::std::size_t>(pos), dst, dst + want) - dst);
			}
			else
			{
				co_return 0u;
			}
		}
		else if constexpr (positioned_byte_input_device<Ep>)
		{
			co_return static_cast<::std::size_t>(
				::fast_io::details::p_read_some_bytes_norm(ep, dst, dst + want, static_cast<::fast_io::intfpos_t>(pos)) - dst);
		}
		else if constexpr (stream_input_device<Ep>)
		{
			co_return static_cast<::std::size_t>(
				::fast_io::operations::read_some_bytes(ep, dst, dst + want) - dst);
		}
		else
		{
			co_return 0u;
		}
	}
}

template <bool IsWrite, typename Obs>
inline task<void> drive_native_pos_all_coro(
	Obs obs, ::fast_io::intfpos_t cur_off,
	::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *> ptr,
	::std::size_t bytes) FAST_IO_ASYNC_THROWS
{
	::std::size_t done{};
	while (done < bytes)
	{
		::std::size_t const step{
			(bytes - done) > 0x7fff'ffffu ? static_cast<::std::size_t>(0x7fff'ffffu) : (bytes - done)};
		::std::size_t const got{
			co_await native_positioned_io_awaiter<Obs, IsWrite, false>{obs, ptr + done, step, cur_off}};
		if (got == 0u) [[unlikely]]
		{
			if constexpr (IsWrite)
			{
				::fast_io::details::raise_region_overflow();
			}
			else
			{
				::fast_io::details::raise_region_eof();
			}
		}
		done += got;
		cur_off = ::fast_io::details::positioned_offset_add(cur_off, got);
	}
}

template <bool IsAsync, bool IsRegion, typename Ep>
inline task<void> async_write_all_chunk_ep(Ep &ep, ::std::uint_least64_t pos,
										   ::std::byte const *src, ::std::size_t bytes) FAST_IO_ASYNC_THROWS
{
	if (bytes == 0u)
	{
		co_return;
	}
	if constexpr (IsAsync)
	{
		if constexpr (IsRegion)
		{
			if constexpr (contiguous_output_region<Ep>)
			{
				::std::size_t const rsize{region_size_define(ep)};
				if (!::fast_io::details::region_range_valid(rsize, static_cast<::std::size_t>(pos), bytes)) [[unlikely]]
				{
					::fast_io::details::raise_region_overflow();
				}
				::fast_io::details::region_copy_bytes_checked(
					src, bytes,
					::fast_io::details::region_as_byte_ptr(region_output_data_define(ep)) + static_cast<::std::size_t>(pos));
				co_return;
			}
			else if constexpr (has_native_region_file_handle<Ep>)
			{
				::std::size_t const rsize{region_size_define(ep)};
				if (!::fast_io::details::region_range_valid(rsize, static_cast<::std::size_t>(pos), bytes)) [[unlikely]]
				{
					::fast_io::details::raise_region_overflow();
				}
				auto obs{ep.native_observer()};
				using obs_t = decltype(obs);
				::std::uint_least64_t abs_u64{};
				if (!::fast_io::details::region_checked_add_u64(ep.file_offset(), pos, abs_u64) ||
					!::fast_io::details::region_fits_intfpos(abs_u64)) [[unlikely]]
				{
					::fast_io::details::raise_region_overflow();
				}
				if constexpr (native_positioned_output<obs_t>)
				{
					co_await drive_native_pos_all_coro<true>(
						obs, static_cast<::fast_io::intfpos_t>(abs_u64), src, bytes);
					co_return;
				}
				else
				{
					co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
						::fast_io::details::r_write_all_bytes_impl(ep, static_cast<::std::size_t>(pos), src, src + bytes);
					});
					co_return;
				}
			}
			else
			{
				::fast_io::details::r_write_all_bytes_impl(ep, static_cast<::std::size_t>(pos), src, src + bytes);
				co_return;
			}
		}
		else if constexpr (positioned_byte_output_device<Ep>)
		{
			decltype(auto) obs{::fast_io::details::positioned_out_normalize(ep)};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			if constexpr (native_positioned_output<obs_t>)
			{
				co_await drive_native_pos_all_coro<true>(
					obs, static_cast<::fast_io::intfpos_t>(pos), src, bytes);
				co_return;
			}
			else
			{
				co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
					::fast_io::details::p_write_all_bytes_norm(ep, src, src + bytes, static_cast<::fast_io::intfpos_t>(pos));
				});
				co_return;
			}
		}
		else
		{
			decltype(auto) outref{::fast_io::operations::output_stream_ref(ep)};
			using outref_t = ::std::remove_cvref_t<decltype(outref)>;
			if constexpr (awaitable_output<outref_t>)
			{
				::std::size_t rem{bytes};
				::std::byte const *cur_p{src};
				while (rem != 0u)
				{
					auto res{co_await async_write_some_define(outref, cur_p, rem)};
					if (res.error.raise != nullptr) [[unlikely]]
					{
						res.error.raise(res.error.code);
					}
					if (res.transferred == 0u || res.transferred > rem) [[unlikely]]
					{
						raise_invalid_progress(0);
					}
					cur_p += res.transferred;
					rem -= res.transferred;
				}
				co_return;
			}
			else if constexpr (immediate_output<outref_t>)
			{
				::fast_io::operations::write_all_bytes(outref, src, src + bytes);
				co_return;
			}
			else
			{
				co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
					::fast_io::operations::write_all_bytes(outref, src, src + bytes);
				});
				co_return;
			}
		}
	}
	else
	{
		if constexpr (IsRegion)
		{
			if constexpr (region_byte_output_device<Ep>)
			{
				::fast_io::details::r_write_all_bytes_impl(ep, static_cast<::std::size_t>(pos), src, src + bytes);
			}
		}
		else if constexpr (positioned_byte_output_device<Ep>)
		{
			::fast_io::details::p_write_all_bytes_norm(ep, src, src + bytes, static_cast<::fast_io::intfpos_t>(pos));
		}
		else if constexpr (stream_output_device<Ep>)
		{
			::fast_io::operations::write_all_bytes(ep, src, src + bytes);
		}
		co_return;
	}
}

// =========================================================================
// Async Scatter Operations (`scatter_p*` / `scatter_r*`)
// =========================================================================

template <bool IsWrite, typename Obs>
inline auto native_scatter_pos_step(Obs &obs, ::fast_io::io_scatter_t const *scs, unsigned cnt,
									::fast_io::intfpos_t off) noexcept
{
	if constexpr (IsWrite)
	{
		return async_scatter_pwrite_some_define(obs, scs, cnt, off);
	}
	else
	{
		return async_scatter_pread_some_define(obs, scs, cnt, off);
	}
}

template <bool IsWrite, bool All, bool IsRegion, typename Raw>
inline auto async_scatter_bytes_impl(capture<Raw> ep_cap, ::std::uint_least64_t offset,
									 ::fast_io::io_scatter_t const *scatters, ::std::size_t n) FAST_IO_ASYNC_THROWS
{
	auto run_scatter_coro = [](capture<Raw> ep, ::std::uint_least64_t off, ::fast_io::io_scatter_t const *scs,
							   ::std::size_t cnt) FAST_IO_ASYNC_THROWS -> task<::std::conditional_t<All, void, ::fast_io::io_scatter_status_t>> {
		auto &target{ep.get()};
		using raw_t = ::std::remove_cvref_t<decltype(target)>;
		if constexpr (!IsRegion)
		{
			if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(off))) [[unlikely]]
			{
				::fast_io::details::raise_region_invalid();
			}
		}
		else
		{
			::std::size_t const rsize{region_size_define(target)};
			if (off > rsize) [[unlikely]]
			{
				::fast_io::details::raise_region_overflow();
			}
			if constexpr (All)
			{
				::std::size_t total{};
				if (!::fast_io::details::region_checked_scatter_total(scs, cnt, 1u, total) ||
					!::fast_io::details::region_range_valid(rsize, static_cast<::std::size_t>(off), total)) [[unlikely]]
				{
					if (off <= rsize && !IsWrite &&
						::fast_io::details::region_checked_scatter_total(scs, cnt, 1u, total))
					{
						::fast_io::details::raise_region_eof();
					}
					::fast_io::details::raise_region_overflow();
				}
			}
		}
		if (cnt == 0u)
		{
			if constexpr (All)
			{
				co_return;
			}
			else
			{
				co_return ::fast_io::io_scatter_status_t{};
			}
		}
		if (scs == nullptr) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}

		// Fast path A: Contiguous memory Region (`0` suspensions, direct `region_copy_bytes_checked`)
		if constexpr (IsRegion && (IsWrite ? ::fast_io::contiguous_output_region<raw_t>
										   : ::fast_io::contiguous_input_region<raw_t>))
		{
			if constexpr (All)
			{
				if constexpr (IsWrite)
				{
					::fast_io::operations::scatter_rwrite_all_bytes(target, static_cast<::std::size_t>(off), scs, cnt);
				}
				else
				{
					::fast_io::operations::scatter_rread_all_bytes(target, static_cast<::std::size_t>(off), scs, cnt);
				}
				co_return;
			}
			else
			{
				if constexpr (IsWrite)
				{
					co_return ::fast_io::operations::scatter_rwrite_some_bytes(target, static_cast<::std::size_t>(off), scs, cnt);
				}
				else
				{
					co_return ::fast_io::operations::scatter_rread_some_bytes(target, static_cast<::std::size_t>(off), scs, cnt);
				}
			}
		}

		// Fast path B: Single-SQE `io_uring` `IORING_OP_READV` / `IORING_OP_WRITEV` on positioned observer or file region!
		if constexpr (!IsRegion || has_native_region_file_handle<raw_t>)
		{
			auto obs{[&]() noexcept {
				if constexpr (!IsRegion)
				{
					if constexpr (IsWrite)
					{
						return ::fast_io::details::positioned_out_normalize(target);
					}
					else
					{
						return ::fast_io::details::positioned_in_normalize(target);
					}
				}
				else
				{
					return target.native_observer();
				}
			}()};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			if constexpr (IsWrite ? native_scatter_positioned_output<obs_t> : native_scatter_positioned_input<obs_t>)
			{
				::fast_io::intfpos_t cur_off{};
				if constexpr (!IsRegion)
				{
					cur_off = static_cast<::fast_io::intfpos_t>(off);
				}
				else
				{
					::std::uint_least64_t abs_u64{};
					if (!::fast_io::details::region_checked_add_u64(target.file_offset(), off, abs_u64) ||
						!::fast_io::details::region_fits_intfpos(abs_u64)) [[unlikely]]
					{
						::fast_io::details::raise_region_overflow();
					}
					cur_off = static_cast<::fast_io::intfpos_t>(abs_u64);
				}
				activate_scheduler<obs_t>();
				if constexpr (IsRegion && !All)
				{
					::std::size_t const avail{region_size_define(target) - static_cast<::std::size_t>(off)};
					::std::size_t idx{};
					while (idx != cnt && scs[idx].len == 0u)
					{
						++idx;
					}
					if (idx == cnt)
					{
						co_return ::fast_io::io_scatter_status_t{cnt, 0u};
					}
					if (avail == 0u)
					{
						co_return ::fast_io::io_scatter_status_t{idx, 0u};
					}
					if (scs[idx].len <= avail)
					{
						::std::size_t full_cnt{1u};
						::std::size_t rem_avail{avail - scs[idx].len};
						while (idx + full_cnt != cnt && full_cnt < 1024u && scs[idx + full_cnt].len <= rem_avail)
						{
							rem_avail -= scs[idx + full_cnt].len;
							++full_cnt;
						}
						::std::uint_least64_t end_u64{};
						if (!::fast_io::details::region_checked_add_u64(
								static_cast<::std::uint_least64_t>(cur_off), avail - rem_avail, end_u64) ||
							!::fast_io::details::region_fits_intfpos(end_u64)) [[unlikely]]
						{
							::fast_io::details::raise_region_overflow();
						}
						auto const res{co_await native_scatter_pos_step<IsWrite>(
							obs, scs + idx, static_cast<unsigned>(full_cnt), cur_off)};
						if (res.error.raise != nullptr) [[unlikely]]
						{
							res.error.raise(res.error.code);
						}
						auto st{::fast_io::scatter_size_to_status(res.transferred, scs + idx, static_cast<unsigned>(full_cnt))};
						st.position += idx;
						co_return st;
					}
					else
					{
						auto *bp{[&]() noexcept {
							if constexpr (IsWrite)
							{
								return static_cast<::std::byte const *>(scs[idx].base);
							}
							else
							{
								return static_cast<::std::byte *>(const_cast<void *>(scs[idx].base));
							}
						}()};
						::std::size_t const got{co_await native_positioned_io_awaiter<obs_t, IsWrite, false>{
							obs, bp, avail, cur_off}};
						co_return ::fast_io::io_scatter_status_t{idx, got};
					}
				}
				else
				{
					::std::size_t idx{};
					while (idx != cnt)
					{
						if (scs[idx].len == 0u)
						{
							++idx;
							continue;
						}
						::std::size_t const rem_cnt{cnt - idx};
						unsigned const batch_cnt{static_cast<unsigned>(rem_cnt > 1024u ? 1024u : rem_cnt)};
						auto const res{co_await native_scatter_pos_step<IsWrite>(obs, scs + idx, batch_cnt, cur_off)};
						if (res.error.raise != nullptr) [[unlikely]]
						{
							res.error.raise(res.error.code);
						}
						if constexpr (!All)
						{
							auto st{::fast_io::scatter_size_to_status(res.transferred, scs + idx, batch_cnt)};
							st.position += idx;
							co_return st;
						}
						else
						{
							if (res.transferred == 0u) [[unlikely]]
							{
								if constexpr (IsWrite)
								{
									::fast_io::details::raise_region_overflow();
								}
								else
								{
									::fast_io::details::raise_region_eof();
								}
							}
							auto const st{::fast_io::scatter_size_to_status(res.transferred, scs + idx, batch_cnt)};
							cur_off = ::fast_io::details::positioned_offset_add(cur_off, res.transferred);
							idx += st.position;
							if (st.position_in_scatter != 0u)
							{
								::std::size_t const tail_len{scs[idx].len - st.position_in_scatter};
								if constexpr (IsWrite)
								{
									auto const *tp{static_cast<::std::byte const *>(scs[idx].base) + st.position_in_scatter};
									co_await drive_native_pos_all_coro<true>(obs, cur_off, tp, tail_len);
								}
								else
								{
									auto *tp{static_cast<::std::byte *>(const_cast<void *>(scs[idx].base)) + st.position_in_scatter};
									co_await drive_native_pos_all_coro<false>(obs, cur_off, tp, tail_len);
								}
								cur_off = ::fast_io::details::positioned_offset_add(cur_off, tail_len);
								++idx;
							}
						}
					}
					if constexpr (!All)
					{
						co_return ::fast_io::io_scatter_status_t{cnt, 0u};
					}
					else
					{
						co_return;
					}
				}
			}
		}

		::std::uint_least64_t cur{off};
		::std::size_t rsize{};
		if constexpr (IsRegion)
		{
			rsize = region_size_define(target);
		}
		::std::size_t i{};
		for (; i != cnt; ++i)
		{
			::std::size_t const len{scs[i].len};
			if (len == 0u)
			{
				continue;
			}
			::std::size_t want{len};
			if constexpr (IsRegion && !All)
			{
				::std::size_t const avail{rsize - static_cast<::std::size_t>(cur)};
				if (avail == 0u)
				{
					co_return ::fast_io::io_scatter_status_t{i, 0u};
				}
				if (want > avail)
				{
					want = avail;
				}
			}
			if constexpr (IsWrite)
			{
				auto const *p{static_cast<::std::byte const *>(scs[i].base)};
				co_await async_write_all_chunk_ep<true, IsRegion>(target, cur, p, want);
				cur += want;
				if constexpr (!All)
				{
					if (want < len)
					{
						co_return ::fast_io::io_scatter_status_t{i, want};
					}
				}
			}
			else
			{
				auto *p{static_cast<::std::byte *>(const_cast<void *>(scs[i].base))};
				::std::size_t done_item{};
				while (done_item < want)
				{
					::std::size_t const got{co_await async_read_chunk_ep<true, IsRegion>(target, cur + done_item, p + done_item, want - done_item)};
					done_item += got;
					if (got == 0u)
					{
						if constexpr (All)
						{
							::fast_io::details::raise_region_eof();
						}
						else
						{
							co_return ::fast_io::io_scatter_status_t{i, done_item};
						}
					}
				}
				cur += done_item;
				if constexpr (!All)
				{
					if (want < len)
					{
						co_return ::fast_io::io_scatter_status_t{i, done_item};
					}
				}
			}
		}
		if constexpr (!All)
		{
			co_return ::fast_io::io_scatter_status_t{i, 0u};
		}
	};
	return run_scatter_coro(static_cast<capture<Raw> &&>(ep_cap), offset, scatters, n);
}

// =========================================================================
// Async Stateful Transcoder Output Stage Chain + Print (`pprint` / `rprint`)
// =========================================================================

template <typename Out>
constexpr ::std::size_t transcoder_chain_depth() noexcept
{
	if constexpr (::fast_io::details::any_otranscoder_wrapper<Out>)
	{
		return 1u + transcoder_chain_depth<::std::remove_cvref_t<decltype(::fast_io::details::transcoder_child_handle(::std::declval<Out &>()))>>();
	}
	else
	{
		return 0u;
	}
}

template <typename Eng>
struct async_otranscoder_stage_slot
{
	using storage_type = ::std::conditional_t<::std::copy_constructible<Eng>, Eng, Eng *>;
	storage_type storage;

	static inline constexpr storage_type init(Eng &e) noexcept
	{
		if constexpr (::std::copy_constructible<Eng>)
		{
			return e;
		}
		else
		{
			return __builtin_addressof(e);
		}
	}

	inline constexpr explicit async_otranscoder_stage_slot(Eng &e) noexcept
		: storage(init(e))
	{}

	[[nodiscard]] inline constexpr Eng &get() noexcept
	{
		if constexpr (::std::copy_constructible<Eng>)
		{
			return storage;
		}
		else
		{
			return *storage;
		}
	}
};

template <typename... Elems>
inline constexpr ::fast_io::containers::tuple<::std::remove_cvref_t<Elems>...>
make_async_stage_tuple(Elems &&...elems) noexcept
{
	if constexpr (sizeof...(Elems) == 0u)
	{
		return {};
	}
	else
	{
		return {{{::fast_io::freestanding::forward<Elems>(elems)}...}};
	}
}

template <typename TupleA, typename TupleB, ::std::size_t... Is, ::std::size_t... Js>
inline auto tuple_cat_two_impl(
	TupleA &&a, TupleB &&b, ::std::index_sequence<Is...>, ::std::index_sequence<Js...>) noexcept
{
	return make_async_stage_tuple(
		get<Is>(::fast_io::freestanding::forward<TupleA>(a))...,
		get<Js>(::fast_io::freestanding::forward<TupleB>(b))...);
}

template <typename TupleA, typename TupleB>
inline auto tuple_cat_two(TupleA &&a, TupleB &&b) noexcept
{
	constexpr ::std::size_t na{::std::tuple_size_v<::std::remove_cvref_t<TupleA>>};
	constexpr ::std::size_t nb{::std::tuple_size_v<::std::remove_cvref_t<TupleB>>};
	return tuple_cat_two_impl(
		::fast_io::freestanding::forward<TupleA>(a),
		::fast_io::freestanding::forward<TupleB>(b),
		::std::make_index_sequence<na>{},
		::std::make_index_sequence<nb>{});
}

template <::std::size_t Depth, typename Out>
inline auto extract_otranscoder_engines(Out &out) noexcept
{
	if constexpr (::fast_io::details::any_otranscoder_wrapper<Out>)
	{
		auto &eng_ref{::fast_io::details::otranscoder_engine_member(out)};
		using eng_t = ::std::remove_cvref_t<decltype(eng_ref)>;
		auto head{make_async_stage_tuple(async_otranscoder_stage_slot<eng_t>{eng_ref})};
		auto tail{extract_otranscoder_engines<Depth - 1u>(::fast_io::details::transcoder_child_handle(out))};
		return tuple_cat_two(::fast_io::freestanding::move(head), ::fast_io::freestanding::move(tail));
	}
	else
	{
		return ::fast_io::containers::tuple<>{};
	}
}

template <::std::size_t StageIdx, ::std::size_t TotalStages, typename EnginesTuple, typename LeafAsyncEmit>
inline void feed_async_otranscoder_stages(
	EnginesTuple &engines, ::std::byte const *f, ::std::byte const *l,
	LeafAsyncEmit &leaf_sink, bool is_finish) FAST_IO_ASYNC_THROWS
{
	if constexpr (StageIdx == TotalStages)
	{
		if (f != l)
		{
			leaf_sink(f, l);
		}
	}
	else
	{
		auto &eng{::fast_io::containers::get<StageIdx>(engines).get()};
		auto next_emit = [&](::std::byte const *ef, ::std::byte const *el) FAST_IO_ASYNC_THROWS {
			feed_async_otranscoder_stages<StageIdx + 1u, TotalStages>(engines, ef, el, leaf_sink, false);
		};
		if (f != l)
		{
			::fast_io::details::drive_region_transcode_bytes<char>(eng, f, l, next_emit, false);
		}
		if (is_finish)
		{
			::fast_io::details::drive_region_transcode_bytes<char>(eng, nullptr, nullptr, next_emit, true);
			auto empty_fin = [&](::std::byte const *, ::std::byte const *) FAST_IO_ASYNC_THROWS {};
			(void)empty_fin;
			feed_async_otranscoder_stages<StageIdx + 1u, TotalStages>(engines, nullptr, nullptr, leaf_sink, true);
		}
	}
}

template <bool Line, bool IsRegion, typename Char, typename RetOffset, typename Ep, typename... Saved,
		  ::std::size_t... I>
inline task<RetOffset> drive_positioned_or_region_print(
	capture<Ep> out_cap, ::std::uint_least64_t start_off,
	::fast_io::containers::tuple<Saved...> saved, ::std::index_sequence<I...>) FAST_IO_ASYNC_THROWS
{
	auto &ep{out_cap.get()};
	using ep_clean_t = ::std::remove_cvref_t<decltype(ep)>;
	constexpr bool is_tx{::fast_io::details::is_tx_endpoint_v<ep_clean_t>};
	decltype(auto) raw_ep{[&]() noexcept -> decltype(auto) {
		if constexpr (is_tx)
		{
			return (ep.get());
		}
		else
		{
			return (ep);
		}
	}()};
	using raw_ep_t = ::std::remove_cvref_t<decltype(raw_ep)>;
	auto &root{::fast_io::details::region_otranscoder_root(raw_ep)};
	constexpr ::std::size_t n_stages{transcoder_chain_depth<raw_ep_t>()};
	auto engines{extract_otranscoder_engines<n_stages>(raw_ep)};

	::std::size_t rsize{};
	if constexpr (IsRegion)
	{
		rsize = region_size_define(root);
		if (start_off > rsize) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
	}
	else if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(start_off))) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}

	::std::uint_least64_t cur_off{start_off};
	using leaf_char_t = ::std::conditional_t<(n_stages == 0u), Char, char>;
	typename print_record<leaf_char_t>::base leaf_stage_buf;
	auto stage_sink = [&](::std::byte const *ef, ::std::byte const *el) FAST_IO_ASYNC_THROWS {
		::std::size_t const n{static_cast<::std::size_t>(el - ef)};
		if (n == 0u)
		{
			return;
		}
		auto ref{::fast_io::operations::output_stream_ref(leaf_stage_buf)};
		::fast_io::operations::decay::write_all_bytes_decay(ref, ef, el);
	};

	auto flush_staged_leaf = [&]() FAST_IO_ASYNC_THROWS -> task<void> {
		if constexpr (is_tx)
		{
			// Defer physical commit until all async_print_producer fields complete without error!
			co_return;
		}
		else
		{
			auto const *const bptr{reinterpret_cast<::std::byte const *>(leaf_stage_buf.begin_ptr)};
			::std::size_t const n{
				static_cast<::std::size_t>(leaf_stage_buf.curr_ptr - leaf_stage_buf.begin_ptr) * sizeof(leaf_char_t)};
			if (n != 0u)
			{
				if constexpr (IsRegion)
				{
					::std::size_t const avail{rsize - static_cast<::std::size_t>(cur_off)};
					if (n > avail) [[unlikely]]
					{
						if (avail != 0u)
						{
							co_await async_write_all_chunk_ep<true, true>(root, cur_off, bptr, avail);
						}
						::fast_io::details::raise_region_overflow();
					}
				}
				else
				{
					(void)::fast_io::details::positioned_offset_add(static_cast<::fast_io::intfpos_t>(cur_off), n);
				}
				co_await async_write_all_chunk_ep<true, IsRegion>(root, cur_off, bptr, n);
				cur_off += n;
				leaf_stage_buf.curr_ptr = leaf_stage_buf.begin_ptr;
			}
			co_return;
		}
	};

	::fast_io::containers::tuple<typename print_field_cursor<Char, Saved>::type...> cursors{};
	constexpr ::std::size_t capacity{(sizeof(::std::size_t) <= 2u ? 128u : 4096u) / sizeof(Char)};
	Char local[capacity + (Line ? 1u : 0u)];

	for (::std::size_t field{}; field < sizeof...(Saved);)
	{
		::std::size_t used{};
		for (;;)
		{
			context_print_result<Char *> step{};
			auto advance = [&]<::std::size_t N>() FAST_IO_ASYNC_THROWS {
				auto &val{::fast_io::containers::get<N>(saved)};
				auto next{generate_field(::fast_io::containers::get<N>(cursors), val, local + used, local + capacity)};
				step = {next.iter, next.done};
			};
			(void)((field == I && (advance.template operator()<I>(), true)) || ...);
			used = static_cast<::std::size_t>(step.iter - local);
			if (step.done)
			{
				++field;
				if (field == sizeof...(Saved))
				{
					if constexpr (Line)
					{
						local[used++] = ::fast_io::char_literal_v<u8'\n', Char>;
					}
					break;
				}
				if (used >= capacity)
				{
					break;
				}
			}
			else if (used > 0u)
			{
				break;
			}
		}
		if (used != 0u)
		{
			auto const *bf{reinterpret_cast<::std::byte const *>(local)};
			auto const *bl{bf + used * sizeof(Char)};
			if constexpr (n_stages == 0u)
			{
				if constexpr (is_tx)
				{
					stage_sink(bf, bl);
				}
				else
				{
					if constexpr (IsRegion)
					{
						::std::size_t const n{static_cast<::std::size_t>(bl - bf)};
						::std::size_t const avail{rsize - static_cast<::std::size_t>(cur_off)};
						if (n > avail) [[unlikely]]
						{
							if (avail != 0u)
							{
								co_await async_write_all_chunk_ep<true, true>(root, cur_off, bf, avail);
							}
							::fast_io::details::raise_region_overflow();
						}
					}
					else
					{
						(void)::fast_io::details::positioned_offset_add(
							static_cast<::fast_io::intfpos_t>(cur_off), static_cast<::std::size_t>(bl - bf));
					}
					co_await async_write_all_chunk_ep<true, IsRegion>(root, cur_off, bf, static_cast<::std::size_t>(bl - bf));
					cur_off += static_cast<::std::size_t>(bl - bf);
				}
			}
			else
			{
				feed_async_otranscoder_stages<0u, n_stages>(engines, bf, bl, stage_sink, false);
				co_await flush_staged_leaf();
			}
		}
	}
	if constexpr (n_stages != 0u)
	{
		feed_async_otranscoder_stages<0u, n_stages>(engines, nullptr, nullptr, stage_sink, true);
		co_await flush_staged_leaf();
	}
	if constexpr (is_tx)
	{
		print_record<leaf_char_t> final_rec;
		final_rec.adopt(leaf_stage_buf);
		co_return co_await emit_positioned_or_region_record<IsRegion, leaf_char_t, RetOffset>(
			capture<ep_clean_t &>{ep}, start_off, static_cast<print_record<leaf_char_t> &&>(final_rec));
	}
	co_return static_cast<RetOffset>(cur_off);
}

template <typename RetOffset>
inline task<RetOffset> make_ready_offset_task(RetOffset val) noexcept
{
	co_return val;
}

template <bool IsRegion, typename PayloadChar, typename RetOffset, typename EpCap>
inline task<RetOffset> emit_positioned_or_region_record(
	EpCap out_cap, ::std::uint_least64_t start_off, print_record<PayloadChar> record) FAST_IO_ASYNC_THROWS
{
	auto &ep{out_cap.get()};
	using ep_clean_t = ::std::remove_cvref_t<decltype(ep)>;
	constexpr bool is_tx{::fast_io::details::is_tx_endpoint_v<ep_clean_t>};
	decltype(auto) raw_ep{[&]() noexcept -> decltype(auto) {
		if constexpr (is_tx)
		{
			return (ep.get());
		}
		else
		{
			return (ep);
		}
	}()};
	auto &root{::fast_io::details::region_otranscoder_root(raw_ep)};
	::std::size_t rsize{};
	if constexpr (IsRegion)
	{
		rsize = region_size_define(root);
		if (start_off > rsize) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
	}
	else if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(start_off))) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}

	auto const *const bptr{reinterpret_cast<::std::byte const *>(record.begin())};
	::std::size_t const n{static_cast<::std::size_t>(record.end() - record.begin()) * sizeof(PayloadChar)};
	if (n == 0u)
	{
		if constexpr (is_tx)
		{
			constexpr auto spec{ep_clean_t::spec};
			if constexpr (spec.torn_safe)
			{
				::fast_io::details::raise_region_invalid();
			}
			if constexpr (spec.durability == ::fast_io::tx::durability_mode::pmem_persist)
			{
				::fast_io::details::tx_isa::isa_memory_persist_fence();
			}
			else if constexpr (spec.durability != ::fast_io::tx::durability_mode::none)
			{
				co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
					::fast_io::operations::tx::sync(root, spec.durability);
				});
			}
		}
		co_return static_cast<RetOffset>(start_off);
	}
	if constexpr (IsRegion)
	{
		::std::size_t const avail{rsize - static_cast<::std::size_t>(start_off)};
		if (n > avail) [[unlikely]]
		{
			constexpr auto tx_sp{::fast_io::details::extract_tx_spec<ep_clean_t>()};
			if constexpr (is_tx && (tx_sp.atomic_record || tx_sp.torn_safe))
			{
				// L1/L2 Transactional Region Invariant: 0 target bytes dirtied when record exceeds capacity!
				::fast_io::details::raise_region_overflow();
			}
			else
			{
				if (avail != 0u)
				{
					co_await async_write_all_chunk_ep<true, true>(root, start_off, bptr, avail);
				}
				::fast_io::details::raise_region_overflow();
			}
		}
		using root_t = ::std::remove_cvref_t<decltype(root)>;
		if constexpr (is_tx)
		{
			constexpr auto spec{ep_clean_t::spec};
			if constexpr (has_native_region_file_handle<root_t>)
			{
				auto nat_obs{root.native_observer()};
				::fast_io::details::basic_tx_endpoint<spec, decltype(nat_obs)> tx_nat{nat_obs};
				auto tx_obs{positioned_output_ref_define(tx_nat)};
				using tx_obs_t = ::std::remove_cvref_t<decltype(tx_obs)>;
				if constexpr (native_positioned_output<tx_obs_t>)
				{
					::std::uint_least64_t abs_u64{};
					if (!async_file_region_add_u64(root.file_offset(), start_off, abs_u64) ||
						!async_file_region_fits_intfpos(abs_u64)) [[unlikely]]
					{
						::fast_io::details::raise_region_overflow();
					}
					co_await native_positioned_io_awaiter<tx_obs_t, true, true>{
						tx_obs, bptr, n, static_cast<::fast_io::intfpos_t>(abs_u64)};
					co_return static_cast<RetOffset>(start_off + n);
				}
			}
			co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
				::fast_io::details::basic_tx_endpoint<spec, decltype(root)> root_tx{root};
				::fast_io::operations::rwrite_all_bytes(root_tx, static_cast<::std::size_t>(start_off), bptr, bptr + n);
			});
			co_return static_cast<RetOffset>(start_off + n);
		}
		else if constexpr (has_native_region_file_handle<root_t>)
		{
			auto obs{root.native_observer()};
			using obs_t = decltype(obs);
			if constexpr (native_positioned_output<obs_t>)
			{
				::std::uint_least64_t abs_u64{};
				if (!async_file_region_add_u64(root.file_offset(), start_off, abs_u64) ||
					!async_file_region_fits_intfpos(abs_u64)) [[unlikely]]
				{
					::fast_io::details::raise_region_overflow();
				}
				co_await native_positioned_io_awaiter<obs_t, true, true>{
					obs, bptr, n, static_cast<::fast_io::intfpos_t>(abs_u64)};
				co_return static_cast<RetOffset>(start_off + n);
			}
		}
	}
	else
	{
		(void)::fast_io::details::positioned_offset_add(static_cast<::fast_io::intfpos_t>(start_off), n);
		if constexpr (is_tx)
		{
			constexpr auto spec{ep_clean_t::spec};
			::fast_io::details::basic_tx_endpoint<spec, decltype(root)> root_tx{root};
			decltype(auto) obs{::fast_io::details::positioned_out_normalize(root_tx)};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			if constexpr (native_positioned_output<obs_t>)
			{
				co_await native_positioned_io_awaiter<obs_t, true, true>{
					obs, bptr, n, static_cast<::fast_io::intfpos_t>(start_off)};
				co_return static_cast<RetOffset>(start_off + n);
			}
			co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
				pwrite_all_bytes_overflow_define(obs, bptr, bptr + n, static_cast<::fast_io::intfpos_t>(start_off));
			});
			co_return static_cast<RetOffset>(start_off + n);
		}
		else
		{
			decltype(auto) obs{::fast_io::details::positioned_out_normalize(root)};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			if constexpr (native_positioned_output<obs_t>)
			{
				co_await native_positioned_io_awaiter<obs_t, true, true>{
					obs, bptr, n, static_cast<::fast_io::intfpos_t>(start_off)};
				co_return static_cast<RetOffset>(start_off + n);
			}
		}
	}
	co_await async_write_all_chunk_ep<true, IsRegion>(root, start_off, bptr, n);
	co_return static_cast<RetOffset>(start_off + n);
}

template <bool Line, typename Char, typename... AdaptedArgs>
FAST_IO_GNU_ALWAYS_INLINE inline void format_fused_print_record(
	print_record<Char> &record, AdaptedArgs &&...args) FAST_IO_ASYNC_THROWS
{
	constexpr auto bound{inline_record_bound<Line, Char, AdaptedArgs...>()};
	if constexpr (bound <= inline_record_capacity &&
				  (::fast_io::details::decay::print_fixed_public_source_available<Char, AdaptedArgs>() && ...))
	{
		record.template spell_inline<bound>([&](Char *cursor) noexcept {
			((cursor = emit_reserved_snapshot(cursor, args)), ...);
			if constexpr (Line)
			{
				*cursor++ = ::fast_io::char_literal_v<u8'\n', Char>;
			}
			return cursor;
		});
	}
	else if constexpr ((::fast_io::operations::decay::print_semantic_zero_cpo_bounded_ok<
							Char, ::fast_io::details::decay::print_semantic_forwarded_arg_t<Char, AdaptedArgs>>() &&
						...))
	{
		::std::size_t total{Line ? 1u : 0u};
		(::fast_io::operations::decay::print_semantic_zero_cpo_add_bounded_arg<Char>(
			 total, inline_record_capacity, args),
		 ...);
		if (total != SIZE_MAX) [[likely]]
		{
			record.template spell_inline<inline_record_capacity>([&](Char *cursor) noexcept {
				return ::fast_io::operations::decay::print_semantic_emit_unchecked_run<
					Line, Char, true, false>(cursor, static_cast<AdaptedArgs &&>(args)...);
			});
		}
		else
		{
			typename print_record<Char>::base staging;
			::fast_io::details::print_snapshot_fields<Line>(staging, static_cast<AdaptedArgs &&>(args)...);
			record.adopt(staging);
		}
	}
	else
	{
		typename print_record<Char>::base staging;
		::fast_io::details::print_snapshot_fields<Line>(staging, static_cast<AdaptedArgs &&>(args)...);
		record.adopt(staging);
	}
}

template <bool Line, bool IsRegion, typename DefaultChar, typename Ep, typename... Args>
[[nodiscard]] inline auto issue_positioned_or_region_print(
	Ep &&out, ::std::uint_least64_t start_off, Args &&...args)
{
	using clean_ep = unwrapped_async_t<Ep>;
	using Char = typename decltype(select_async_char_domain<DefaultChar, clean_ep>())::type;
	using ret_t = ::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t>;
	if constexpr (!(annotated_operand<Args> || ...))
	{
		return task_materialize_access::call<task<ret_t>>([&]() FAST_IO_ASYNC_THROWS -> task<ret_t> {
			decltype(auto) clean_fwd{unwrap_async_operand(static_cast<Ep &&>(out))};
			auto &clean_ref{clean_fwd};
			constexpr bool is_tx{::fast_io::details::is_tx_endpoint_v<clean_ep>};
			decltype(auto) raw_ref{[&]() noexcept -> decltype(auto) {
				if constexpr (is_tx)
				{
					return (clean_ref.get());
				}
				else
				{
					return (clean_ref);
				}
			}()};
			using raw_ep_t = ::std::remove_cvref_t<decltype(raw_ref)>;
			if constexpr (IsRegion)
			{
				auto &root_chk{::fast_io::details::region_otranscoder_root(raw_ref)};
				using root_chk_t = ::std::remove_cvref_t<decltype(root_chk)>;
				if constexpr (contiguous_output_region<raw_ep_t> ||
							  (::fast_io::details::any_otranscoder_wrapper<raw_ep_t> &&
							   contiguous_output_region<root_chk_t>))
				{
					::std::size_t const end_off{::fast_io::details::rprint_region_impl<Line, Char>(
						clean_ref, static_cast<::std::size_t>(start_off), static_cast<Args &&>(args)...)};
					return make_ready_offset_task<ret_t>(static_cast<ret_t>(end_off));
				}
			}

			print_record<Char> record;
			format_fused_print_record<Line, Char>(
				record, text_operand<Char>(value_operand(static_cast<Args &&>(args)))...);

			constexpr ::std::size_t n_stages{transcoder_chain_depth<raw_ep_t>()};
			if constexpr (n_stages == 0u)
			{
				return emit_positioned_or_region_record<IsRegion, Char, ret_t>(
					capture<decltype(clean_fwd)>{static_cast<decltype(clean_fwd)>(clean_fwd)},
					start_off, static_cast<print_record<Char> &&>(record));
			}
			else
			{
				typename print_record<char>::base enc_stage;
				auto push_enc = [&](::std::byte const *ef, ::std::byte const *el) FAST_IO_ASYNC_THROWS {
					if (ef != el)
					{
						auto ref{::fast_io::operations::output_stream_ref(enc_stage)};
						::fast_io::operations::decay::write_all_bytes_decay(ref, ef, el);
					}
				};
				auto const *const rf{reinterpret_cast<::std::byte const *>(record.begin())};
				auto const *const rl{reinterpret_cast<::std::byte const *>(record.end())};
				::fast_io::details::region_otranscoder_run_with_stages(
					raw_ref, push_enc, [&](auto &top_sink) FAST_IO_ASYNC_THROWS {
						if (rf != rl)
						{
							top_sink(rf, rl);
						}
					});
				print_record<char> enc_record;
				enc_record.adopt(enc_stage);
				return emit_positioned_or_region_record<IsRegion, char, ret_t>(
					capture<decltype(clean_fwd)>{static_cast<decltype(clean_fwd)>(clean_fwd)},
					start_off, static_cast<print_record<char> &&>(enc_record));
			}
		});
	}
	else
	{
		decltype(auto) clean_fwd{unwrap_async_operand(static_cast<Ep &&>(out))};
		return task_materialize_access::call<task<ret_t>>([&]() FAST_IO_ASYNC_THROWS {
			return with_captured_fields<Char>(
				[&](auto &&values) FAST_IO_ASYNC_THROWS {
					return drive_positioned_or_region_print<Line, IsRegion, Char, ret_t>(
						capture<decltype(clean_fwd)>{static_cast<decltype(clean_fwd)>(clean_fwd)},
						start_off, static_cast<decltype(values)>(values), ::std::index_sequence_for<Args...>{});
				},
				static_cast<Args &&>(args)...);
		});
	}
}

// =========================================================================
// Async Scan (`pscan` / `rscan`) — Exact Cursor + `async_scan_consumer`
// =========================================================================

template <typename Char, typename Issue, typename... Args>
inline auto with_bound_scan_fields(Issue issue, Args &&...args) FAST_IO_ASYNC_THROWS
{
	return [&]<::std::size_t... N>(::std::index_sequence<N...>) FAST_IO_ASYNC_THROWS {
		[[maybe_unused]] ::fast_io::containers::tuple<issue_slot<typename bind_field_type<Char, Args>::type>...> slots{};
		(bind_field<Char>(::fast_io::containers::get<N>(slots), static_cast<Args &&>(args)), ...);
		using values = ::fast_io::containers::tuple<typename bind_field_type<Char, Args>::type...>;
#if defined(__clang__)
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wmissing-braces"
#endif
		return issue(values{static_cast<typename bind_field_type<Char, Args>::type &&>(
			::fast_io::containers::get<N>(slots).value)...});
#if defined(__clang__)
#pragma clang diagnostic pop
#endif
	}(::std::index_sequence_for<Args...>{});
}

template <typename T>
struct stageable_scalar_scan_manip_traits
{
	static inline constexpr bool available{false};
};

template <::fast_io::manipulators::scalar_flags Flags, typename Val>
	requires(::std::default_initializable<Val> && ::std::copyable<Val> && !::std::is_const_v<Val>)
struct stageable_scalar_scan_manip_traits<::fast_io::manipulators::scalar_manip_t<Flags, Val &>>
{
	static inline constexpr bool available{true};
	using value_type = Val;
	using manip_type = ::fast_io::manipulators::scalar_manip_t<Flags, Val &>;
};

template <typename T>
struct stageable_param_scan_traits
{
	static inline constexpr bool available{false};
};

template <typename Val>
	requires(::std::default_initializable<Val> && ::std::movable<Val> && !::std::is_const_v<Val>)
struct stageable_param_scan_traits<::fast_io::parameter<Val &>>
{
	static inline constexpr bool available{true};
	using value_type = Val;
	using param_type = ::fast_io::parameter<Val &>;
};

template <typename Binding>
struct sync_scan_stage_slot
{
	using target_ref = decltype(::std::declval<Binding &>().get());
	using raw_target = ::std::remove_cvref_t<target_ref>;
	static inline constexpr bool is_scalar_manip{stageable_scalar_scan_manip_traits<raw_target>::available};
	static inline constexpr bool is_param_wrap{stageable_param_scan_traits<raw_target>::available};
	static inline constexpr bool is_plain_lval{
		!is_scalar_manip && !is_param_wrap &&
		::std::is_lvalue_reference_v<target_ref> &&
		!::std::is_const_v<::std::remove_reference_t<target_ref>> &&
		::std::default_initializable<raw_target> &&
		::std::movable<raw_target>};
	static inline constexpr bool available{is_scalar_manip || is_param_wrap || is_plain_lval};
};

template <typename Binding>
concept stageable_sync_scan_binding = sync_scan_stage_slot<Binding>::available;

template <stageable_sync_scan_binding Binding>
struct sync_scan_staged_value
{
	using traits = sync_scan_stage_slot<Binding>;
	using raw_target = typename traits::raw_target;

	static consteval auto deduce_storage() noexcept
	{
		if constexpr (traits::is_scalar_manip)
		{
			return ::fast_io::io_type<typename stageable_scalar_scan_manip_traits<raw_target>::value_type>;
		}
		else if constexpr (traits::is_param_wrap)
		{
			return ::fast_io::io_type<typename stageable_param_scan_traits<raw_target>::value_type>;
		}
		else
		{
			return ::fast_io::io_type<raw_target>;
		}
	}

	using storage_type = typename decltype(deduce_storage())::type;
	storage_type temp{};

	[[nodiscard]] inline constexpr decltype(auto) staged_arg() noexcept
	{
		if constexpr (traits::is_scalar_manip)
		{
			return typename stageable_scalar_scan_manip_traits<raw_target>::manip_type{temp};
		}
		else if constexpr (traits::is_param_wrap)
		{
			return typename stageable_param_scan_traits<raw_target>::param_type{temp};
		}
		else
		{
			return (temp);
		}
	}

	inline constexpr void commit(Binding &b) noexcept(::std::is_nothrow_move_assignable_v<storage_type>)
	{
		if constexpr (traits::is_scalar_manip || traits::is_param_wrap)
		{
			b.get().reference = ::fast_io::freestanding::move(temp);
		}
		else
		{
			b.get() = ::fast_io::freestanding::move(temp);
		}
	}
};

template <bool IsRegion, typename Char, typename RetOffset, typename Ep, typename... Bindings, ::std::size_t... K>
inline task<RetOffset> drive_unmarked_positioned_or_region_scan(
	capture<Ep> in_cap, ::std::uint_least64_t start_off,
	::fast_io::containers::tuple<Bindings...> bindings, ::std::index_sequence<K...>) FAST_IO_ASYNC_THROWS
{
	auto &ep{in_cap.get()};
	constexpr bool is_transcoded{::fast_io::details::any_itranscoder_wrapper<Ep>};

	if constexpr (IsRegion)
	{
		::std::size_t const rsize{region_size_define(ep)};
		if (start_off > rsize) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		if constexpr (contiguous_input_region<Ep> && !is_transcoded)
		{
			co_return static_cast<RetOffset>(
				::fast_io::io::rscan<Char>(ep, static_cast<::std::size_t>(start_off),
										   ::fast_io::containers::get<K>(bindings).get()...));
		}
		else if constexpr (!is_transcoded && has_native_region_file_handle<Ep>)
		{
			using obs_t = ::std::remove_cvref_t<decltype(ep.native_observer())>;
			if constexpr (native_positioned_input<obs_t>)
			{
				::std::size_t const avail{rsize - static_cast<::std::size_t>(start_off)};
				constexpr ::std::size_t probe_cap{256u};
				::std::size_t const want{avail < probe_cap ? avail : probe_cap};
				::std::uint_least64_t abs_u64{};
				if (!async_file_region_add_u64(ep.file_offset(), start_off, abs_u64) ||
					!async_file_region_fits_intfpos(abs_u64)) [[unlikely]]
				{
					::fast_io::details::raise_region_invalid();
				}
				::std::byte probe_buf[probe_cap];
				::std::size_t const got{
					want == 0u
						? 0u
						: co_await native_positioned_io_awaiter<obs_t, false, false>{
							  ep.native_observer(), probe_buf, want, static_cast<::fast_io::intfpos_t>(abs_u64)}};
				[[maybe_unused]] ::std::size_t const elems{got / sizeof(Char)};
				auto const *const cptr{reinterpret_cast<Char const *>(probe_buf)};
				if (got == avail || got == 0u)
				{
					::fast_io::basic_ibuffer_view<Char> view{cptr, cptr + elems};
					::fast_io::operations::scan_explicit(view, ::fast_io::containers::get<K>(bindings).get()...);
					::std::size_t const consumed_bytes{
						static_cast<::std::size_t>(view.curr_ptr - view.begin_ptr) * sizeof(Char)};
					co_return static_cast<RetOffset>(start_off + consumed_bytes);
				}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
				if constexpr ((stageable_sync_scan_binding<Bindings> && ...))
				{
					::fast_io::containers::tuple<sync_scan_staged_value<Bindings>...> staged{};
					::fast_io::basic_ibuffer_view<Char> view{cptr, cptr + elems};
					bool ok{};
#if defined(__HERBCEPTIONS__)
					try
					{
						::fast_io::operations::scan_explicit(view, ::fast_io::containers::get<K>(staged).staged_arg()...);
						ok = (view.curr_ptr < view.end_ptr);
					}
					catch throws(::std::error)
					{
						ok = false;
					}
#else
					try
					{
						::fast_io::operations::scan_explicit(view, ::fast_io::containers::get<K>(staged).staged_arg()...);
						ok = (view.curr_ptr < view.end_ptr);
					}
					catch (::fast_io::error)
					{
						ok = false;
					}
#endif
					if (ok) [[likely]]
					{
						(::fast_io::containers::get<K>(staged).commit(::fast_io::containers::get<K>(bindings)), ...);
						::std::size_t const consumed_bytes{
							static_cast<::std::size_t>(view.curr_ptr - view.begin_ptr) * sizeof(Char)};
						co_return static_cast<RetOffset>(start_off + consumed_bytes);
					}
				}
#endif
			}
		}
		co_return co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS -> RetOffset {
			return static_cast<RetOffset>(
				::fast_io::io::rscan<Char>(ep, static_cast<::std::size_t>(start_off),
										   ::fast_io::containers::get<K>(bindings).get()...));
		});
	}
	else
	{
		if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(start_off))) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
		if constexpr (!is_transcoded)
		{
			decltype(auto) obs{::fast_io::details::positioned_in_normalize(ep)};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			if constexpr (native_positioned_input<obs_t>)
			{
				constexpr ::std::size_t probe_cap{256u};
				::std::byte probe_buf[probe_cap];
				::std::size_t const got{co_await native_positioned_io_awaiter<obs_t, false, false>{
					obs, probe_buf, probe_cap, static_cast<::fast_io::intfpos_t>(start_off)}};
				[[maybe_unused]] ::std::size_t const elems{got / sizeof(Char)};
				auto const *const cptr{reinterpret_cast<Char const *>(probe_buf)};
				if (got == 0u) [[unlikely]]
				{
					::fast_io::basic_ibuffer_view<Char> view{cptr, cptr};
					::fast_io::operations::scan_explicit(view, ::fast_io::containers::get<K>(bindings).get()...);
					co_return static_cast<RetOffset>(start_off);
				}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
				if constexpr ((stageable_sync_scan_binding<Bindings> && ...))
				{
					::fast_io::containers::tuple<sync_scan_staged_value<Bindings>...> staged{};
					::fast_io::basic_ibuffer_view<Char> view{cptr, cptr + elems};
					bool ok{};
#if defined(__HERBCEPTIONS__)
					try
					{
						::fast_io::operations::scan_explicit(view, ::fast_io::containers::get<K>(staged).staged_arg()...);
						ok = (view.curr_ptr < view.end_ptr);
					}
					catch throws(::std::error)
					{
						ok = false;
					}
#else
					try
					{
						::fast_io::operations::scan_explicit(view, ::fast_io::containers::get<K>(staged).staged_arg()...);
						ok = (view.curr_ptr < view.end_ptr);
					}
					catch (::fast_io::error)
					{
						ok = false;
					}
#endif
					if (ok) [[likely]]
					{
						(::fast_io::containers::get<K>(staged).commit(::fast_io::containers::get<K>(bindings)), ...);
						::std::size_t const consumed_bytes{
							static_cast<::std::size_t>(view.curr_ptr - view.begin_ptr) * sizeof(Char)};
						co_return static_cast<RetOffset>(::fast_io::details::positioned_offset_add(
							static_cast<::fast_io::intfpos_t>(start_off), consumed_bytes));
					}
				}
#endif
			}
		}
		co_return co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS -> RetOffset {
			return static_cast<RetOffset>(
				::fast_io::io::pscan<Char>(ep, static_cast<::fast_io::intfpos_t>(start_off),
										   ::fast_io::containers::get<K>(bindings).get()...));
		});
	}
}

template <bool IsRegion, typename Char, typename RetOffset, typename Ep, typename... Bindings,
		  ::std::size_t... K, bool... Marked>
inline task<RetOffset> drive_positioned_or_region_scan(
	capture<Ep> in_cap, ::std::uint_least64_t start_off,
	::fast_io::containers::tuple<Bindings...> bindings, ::std::index_sequence<K...>,
	::std::integer_sequence<bool, Marked...>) FAST_IO_ASYNC_THROWS
{
	auto &ep{in_cap.get()};
	constexpr bool is_transcoded{::fast_io::details::any_itranscoder_wrapper<Ep>};
	static constexpr bool adapted[]{Marked..., false};

	if constexpr (IsRegion)
	{
		::std::size_t const rsize{region_size_define(ep)};
		if (start_off > rsize) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
	}
	else if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(start_off))) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}

	// Sliding async input window supporting both `async_scan_consumer` and exact-cursor synchronous scan fields.
	::fast_io::containers::tuple<typename field_cursor<Char, Bindings>::type...> cursors{};
	constexpr ::std::size_t win_bytes{4096u};
	::std::byte buf[win_bytes];
	::std::size_t buf_curr{};
	::std::size_t buf_end{};
	::std::uint_least64_t next_fetch_off{start_off};
	::std::uint_least64_t consumed_total{};
	::std::size_t rsize{};
	if constexpr (IsRegion)
	{
		rsize = region_size_define(ep);
	}
	bool eof{false};

	auto async_refill_buf = [&]() FAST_IO_ASYNC_THROWS -> task<bool> {
		if (buf_curr < buf_end)
		{
			co_return true;
		}
		if (eof)
		{
			co_return false;
		}
		buf_curr = 0u;
		buf_end = 0u;
		if constexpr (is_transcoded)
		{
			auto &child{::fast_io::details::transcoder_child_handle(ep)};
			auto &eng{::fast_io::details::itranscoder_engine_member(ep)};
			::std::size_t got{co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
				auto pull_src{::fast_io::details::make_itranscoder_pull_source<IsRegion>(child, next_fetch_off, rsize)};
				::fast_io::details::itranscoder_window_reader<::std::byte, IsRegion, decltype(pull_src), ::std::remove_cvref_t<decltype(eng)>> rdr{
					::fast_io::freestanding::move(pull_src), eng, next_fetch_off, rsize};
				::std::size_t const n{rdr.pull_bytes(buf, win_bytes)};
				next_fetch_off = static_cast<::std::uint_least64_t>(rdr.next_raw_off);
				return n;
			})};
			buf_end = got;
			eof = (got == 0u);
			co_return !eof;
		}
		else
		{
			::std::size_t want{win_bytes};
			if constexpr (IsRegion)
			{
				::std::size_t const avail{
					next_fetch_off < rsize ? static_cast<::std::size_t>(rsize - static_cast<::std::size_t>(next_fetch_off)) : 0u};
				if (avail == 0u)
				{
					eof = true;
					co_return false;
				}
				if (want > avail)
				{
					want = avail;
				}
			}
			::std::size_t const got{co_await async_read_chunk_ep<true, IsRegion>(ep, next_fetch_off, buf, want)};
			next_fetch_off += got;
			buf_end = got;
			eof = (got == 0u);
			co_return !eof;
		}
	};

	for (::std::size_t field{}; field < sizeof...(Bindings); ++field)
	{
		if (adapted[field])
		{
			for (;;)
			{
				if (!eof && buf_curr == buf_end)
				{
					(void)(co_await async_refill_buf());
				}
				auto const *first{reinterpret_cast<Char const *>(buf + buf_curr)};
				auto const *last{reinterpret_cast<Char const *>(buf + buf_end)};
				::fast_io::parse_code code{};
				auto step_fn = [&]<::std::size_t N>() FAST_IO_ASYNC_THROWS {
					if constexpr (adapted[N])
					{
						auto &b{::fast_io::containers::get<N>(bindings)};
						auto &st{::fast_io::containers::get<N>(cursors)};
						auto res{advance_bound_scan<Char>(st, b, first, last, eof && first == last)};
						code = res.code;
						::std::size_t const used_b{static_cast<::std::size_t>(res.iter - first) * sizeof(Char)};
						buf_curr += used_b;
						consumed_total += used_b;
					}
				};
				(void)((field == K && (step_fn.template operator()<K>(), true)) || ...);
				if (code == ::fast_io::parse_code::partial && !(eof && buf_curr == buf_end))
				{
					// Shift unread tail to front to gather remaining bytes for split tokens.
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
						if constexpr (IsRegion)
						{
							::std::size_t const avail{next_fetch_off < rsize ? (rsize - static_cast<::std::size_t>(next_fetch_off)) : 0u};
							if (want > avail)
							{
								want = avail;
							}
						}
						if (want != 0u && !is_transcoded)
						{
							::std::size_t const got{co_await async_read_chunk_ep<true, IsRegion>(ep, next_fetch_off, buf + rem, want)};
							next_fetch_off += got;
							buf_end = rem + got;
							if (got == 0u)
							{
								eof = true;
							}
						}
						else if (want == 0u)
						{
							eof = true;
						}
					}
					continue;
				}
				if (code == ::fast_io::parse_code::ok)
				{
					auto commit_fn = [&]<::std::size_t N>() FAST_IO_ASYNC_THROWS {
						if constexpr (adapted[N])
						{
							auto &b{::fast_io::containers::get<N>(bindings)};
							async_scan_commit_define(::fast_io::io_reserve_type<Char, ::std::remove_cvref_t<decltype(b)>>,
													 ::fast_io::containers::get<N>(cursors), b);
						}
					};
					(void)((field == K && (commit_fn.template operator()<K>(), true)) || ...);
					break;
				}
				::fast_io::details::raise_scan_error(
					code == ::fast_io::parse_code::partial ? ::fast_io::parse_code::invalid : code);
			}
		}
		else
		{
			// Exact-cursor synchronous scan at exact logical byte `start_off + consumed_total`.
			::std::uint_least64_t const cur_logical{start_off + consumed_total};
			::std::uint_least64_t next_logical{cur_logical};
			auto sync_one = [&]<::std::size_t N>() FAST_IO_ASYNC_THROWS {
				if constexpr (!adapted[N])
				{
					auto &tgt{::fast_io::containers::get<N>(bindings).get()};
					if constexpr (IsRegion)
					{
						next_logical = ::fast_io::io::rscan<Char>(ep, static_cast<::std::size_t>(cur_logical), tgt);
					}
					else
					{
						next_logical = static_cast<::std::uint_least64_t>(
							::fast_io::io::pscan<Char>(ep, static_cast<::fast_io::intfpos_t>(cur_logical), tgt));
					}
				}
			};
			if constexpr (IsRegion && contiguous_input_region<Ep> && !is_transcoded)
			{
				(void)((field == K && (sync_one.template operator()<K>(), true)) || ...);
			}
			else
			{
				co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
					(void)((field == K && (sync_one.template operator()<K>(), true)) || ...);
				});
			}
			consumed_total = next_logical - start_off;
			buf_curr = 0u;
			buf_end = 0u;
			next_fetch_off = next_logical;
			eof = false;
		}
	}
	co_return static_cast<RetOffset>(start_off + consumed_total);
}

struct async_transcode_scratch_buffer
{
	::std::byte *ptr{};
	::std::size_t cap{};

	inline explicit async_transcode_scratch_buffer(::std::size_t total_in) noexcept
		: cap(total_in > 262144u ? 262144u : (total_in > 4096u ? total_in : 4096u))
	{
		ptr = static_cast<::std::byte *>(::fast_io::native_global_allocator::allocate(cap));
	}

	async_transcode_scratch_buffer(async_transcode_scratch_buffer const &) = delete;
	async_transcode_scratch_buffer &operator=(async_transcode_scratch_buffer const &) = delete;

	inline ~async_transcode_scratch_buffer() noexcept
	{
		if (ptr != nullptr)
		{
			::fast_io::native_global_allocator::deallocate_n(ptr, cap);
		}
	}
};

template <bool IsRegion, typename DefaultChar, typename Ep, typename... Args>
[[nodiscard]] inline auto issue_positioned_or_region_scan(
	Ep &&in, ::std::uint_least64_t start_off, Args &&...args)
{
	using clean_ep = unwrapped_async_t<Ep>;
	using Char = typename decltype(select_async_char_domain<DefaultChar, clean_ep>())::type;
	using ret_t = ::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t>;
	decltype(auto) clean_fwd{unwrap_async_operand(static_cast<Ep &&>(in))};
	constexpr bool any_marked{((annotated_operand<Args> && async_scan_consumer<Char, unannotated_t<Args>>) || ...)};
	return task_materialize_access::call<task<ret_t>>([&]() FAST_IO_ASYNC_THROWS {
		return with_bound_scan_fields<Char>(
			[&](auto &&bindings) FAST_IO_ASYNC_THROWS {
				if constexpr (!any_marked)
				{
					return drive_unmarked_positioned_or_region_scan<IsRegion, Char, ret_t>(
						capture<decltype(clean_fwd)>{static_cast<decltype(clean_fwd)>(clean_fwd)},
						start_off, static_cast<decltype(bindings)>(bindings),
						::std::index_sequence_for<Args...>{});
				}
				else
				{
					return drive_positioned_or_region_scan<IsRegion, Char, ret_t>(
						capture<decltype(clean_fwd)>{static_cast<decltype(clean_fwd)>(clean_fwd)},
						start_off, static_cast<decltype(bindings)>(bindings),
						::std::index_sequence_for<Args...>{},
						::std::integer_sequence<bool, (annotated_operand<Args> && async_scan_consumer<Char, unannotated_t<Args>>)...>{});
				}
			},
			static_cast<Args &&>(args)...);
	});
}

// =========================================================================
// Async 9-Way Unified Transmit Engine
// =========================================================================

template <::fast_io::details::transmit_completion_mode Mode,
		  ::fast_io::details::transmit_endpoint_model InM,
		  ::fast_io::details::transmit_endpoint_model OutM,
		  bool InAsync, bool OutAsync,
		  typename InEp, typename OutEp>
inline task<::fast_io::transmit_result> async_transmit_unified_engine(
	capture<InEp> in_cap, ::std::uint_least64_t in_off,
	capture<OutEp> out_cap, ::std::uint_least64_t out_off,
	::std::uint_least64_t requested) FAST_IO_ASYNC_THROWS
{
	auto &in_ep{in_cap.get()};
	auto &out_ep{out_cap.get()};

	::std::size_t in_rsize{};
	::std::size_t out_rsize{};
	if constexpr (InM == ::fast_io::details::transmit_endpoint_model::region)
	{
		in_rsize = region_size_define(in_ep);
		if (in_off > in_rsize) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
	}
	else if constexpr (InM == ::fast_io::details::transmit_endpoint_model::positioned)
	{
		if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(in_off))) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
	}
	if constexpr (OutM == ::fast_io::details::transmit_endpoint_model::region)
	{
		out_rsize = region_size_define(out_ep);
		if (out_off > out_rsize) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
	}
	else if constexpr (OutM == ::fast_io::details::transmit_endpoint_model::positioned)
	{
		if (!::fast_io::details::positioned_offset_valid(static_cast<::fast_io::intfpos_t>(out_off))) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
	}

	::std::size_t const in_rem_lim{
		InM == ::fast_io::details::transmit_endpoint_model::region ? (in_rsize - static_cast<::std::size_t>(in_off)) : 0u};
	::std::size_t const out_rem_lim{
		OutM == ::fast_io::details::transmit_endpoint_model::region ? (out_rsize - static_cast<::std::size_t>(out_off)) : 0u};

	if constexpr (Mode == ::fast_io::details::transmit_completion_mode::all)
	{
		if constexpr (InM == ::fast_io::details::transmit_endpoint_model::region)
		{
			if (requested > in_rem_lim) [[unlikely]]
			{
				::fast_io::details::raise_region_eof();
			}
		}
		if constexpr (OutM == ::fast_io::details::transmit_endpoint_model::region)
		{
			if (requested > out_rem_lim) [[unlikely]]
			{
				::fast_io::details::raise_region_overflow();
			}
		}
	}

	bool has_cap{Mode != ::fast_io::details::transmit_completion_mode::until_eof};
	::std::uint_least64_t cap{requested};
	if constexpr (InM == ::fast_io::details::transmit_endpoint_model::region)
	{
		if (!has_cap || in_rem_lim < cap)
		{
			cap = in_rem_lim;
			has_cap = true;
		}
	}
	if constexpr (OutM == ::fast_io::details::transmit_endpoint_model::region)
	{
		if (!has_cap || out_rem_lim < cap)
		{
			cap = out_rem_lim;
			has_cap = true;
		}
	}

	constexpr bool is_in_r{InM == ::fast_io::details::transmit_endpoint_model::region};
	constexpr bool is_out_r{OutM == ::fast_io::details::transmit_endpoint_model::region};

	auto probe_in_has_more = [&](::std::uint_least64_t cur_in_pos) FAST_IO_ASYNC_THROWS -> task<bool> {
		if constexpr (InM == ::fast_io::details::transmit_endpoint_model::region)
		{
			co_return cur_in_pos < in_rsize;
		}
		else
		{
			::std::byte probe{};
			::std::size_t const got{co_await async_read_chunk_ep<InAsync, false>(in_ep, cur_in_pos, &probe, 1u)};
			co_return got != 0u;
		}
	};

	// Fast path 1: Contiguous memory R -> R (`memmove` overlap safe)
	if constexpr (is_in_r && is_out_r && contiguous_input_region<InEp> && contiguous_output_region<OutEp>)
	{
		::std::size_t const n{static_cast<::std::size_t>(cap)};
		if (n != 0u)
		{
			::fast_io::details::region_copy_bytes_checked(
				::fast_io::details::region_as_byte_cptr(region_input_data_define(in_ep)) + static_cast<::std::size_t>(in_off),
				n,
				::fast_io::details::region_as_byte_ptr(region_output_data_define(out_ep)) + static_cast<::std::size_t>(out_off));
		}
		if constexpr (Mode == ::fast_io::details::transmit_completion_mode::until_eof)
		{
			if (co_await probe_in_has_more(in_off + n)) [[unlikely]]
			{
				::fast_io::details::raise_region_overflow();
			}
		}
		co_return ::fast_io::transmit_result{static_cast<::fast_io::uintfpos_t>(n)};
	}

	// Same-file P/R backward overlap check
	if constexpr ((InM != ::fast_io::details::transmit_endpoint_model::stream) &&
				  (OutM != ::fast_io::details::transmit_endpoint_model::stream))
	{
		auto const id_in{::fast_io::details::probe_endpoint_identity<InM, false>(in_ep, in_off)};
		auto const id_out{::fast_io::details::probe_endpoint_identity<OutM, true>(out_ep, out_off)};
		if (::fast_io::details::identities_refer_same_file(id_in, id_out) &&
			id_in.has_abs_offset && id_out.has_abs_offset)
		{
			::std::uint_least64_t plan_len{};
			bool know_len{};
			if (has_cap)
			{
				plan_len = cap;
				if constexpr (InM == ::fast_io::details::transmit_endpoint_model::positioned)
				{
					if (id_in.has_file_size)
					{
						::std::uint_least64_t const f_rem{
							id_in.abs_offset < id_in.file_size_hint ? (id_in.file_size_hint - id_in.abs_offset) : 0u};
						if (f_rem < plan_len)
						{
							if constexpr (Mode == ::fast_io::details::transmit_completion_mode::all)
							{
								::fast_io::details::raise_region_eof();
							}
							plan_len = f_rem;
						}
						know_len = true;
					}
				}
				else
				{
					know_len = true;
				}
			}
			else if (id_in.has_file_size)
			{
				plan_len = id_in.abs_offset < id_in.file_size_hint ? (id_in.file_size_hint - id_in.abs_offset) : 0u;
				know_len = true;
			}
			if (know_len && id_out.abs_offset > id_in.abs_offset &&
				(id_out.abs_offset - id_in.abs_offset) < plan_len)
			{
				constexpr ::std::size_t rev_chunk{65536u};
				::std::byte buf[rev_chunk];
				::std::uint_least64_t rem{plan_len};
				while (rem != 0u)
				{
					::std::size_t const step{rem < rev_chunk ? static_cast<::std::size_t>(rem) : rev_chunk};
					::std::uint_least64_t const rel{rem - step};
					::std::size_t filled{};
					while (filled < step)
					{
						::std::size_t const got{
							co_await async_read_chunk_ep<InAsync, is_in_r>(in_ep, in_off + rel + filled, buf + filled, step - filled)};
						if (got == 0u) [[unlikely]]
						{
							::fast_io::details::raise_region_eof();
						}
						filled += got;
					}
					co_await async_write_all_chunk_ep<OutAsync, is_out_r>(out_ep, out_off + rel, buf, step);
					rem -= step;
				}
				if constexpr (Mode == ::fast_io::details::transmit_completion_mode::until_eof && is_out_r)
				{
					if (co_await probe_in_has_more(in_off + plan_len)) [[unlikely]]
					{
						::fast_io::details::raise_region_overflow();
					}
				}
				co_return ::fast_io::transmit_result{static_cast<::fast_io::uintfpos_t>(plan_len)};
			}
		}
	}

	// Fast path 2: Contiguous Region destination (`prtransmit*` / `srtransmit*` / file `rrtransmit*`)
	// Reads directly into `d_base + cur_out` with ZERO 64 KiB user-space staging copies!
	if constexpr (is_out_r && contiguous_output_region<OutEp>)
	{
		::std::byte *const d_base{::fast_io::details::region_as_byte_ptr(region_output_data_define(out_ep))};
		::std::uint_least64_t cur_in{in_off};
		::std::size_t cur_out{static_cast<::std::size_t>(out_off)};
		::std::size_t rem{static_cast<::std::size_t>(cap)};
		::std::size_t total_got{};
		while (rem != 0u)
		{
			::std::size_t const step{rem > 0x4000'0000u ? 0x4000'0000u : rem};
			::std::size_t const got{co_await async_read_chunk_ep<InAsync, is_in_r>(in_ep, cur_in, d_base + cur_out, step)};
			if (got == 0u)
			{
				if constexpr (Mode == ::fast_io::details::transmit_completion_mode::all)
				{
					::fast_io::details::raise_region_eof();
				}
				break;
			}
			cur_in += got;
			cur_out += got;
			total_got += got;
			rem -= got;
		}
		if constexpr (Mode == ::fast_io::details::transmit_completion_mode::until_eof)
		{
			if (co_await probe_in_has_more(cur_in)) [[unlikely]]
			{
				::fast_io::details::raise_region_overflow();
			}
		}
		co_return ::fast_io::transmit_result{static_cast<::fast_io::uintfpos_t>(total_got)};
	}

	// Fast path 3: Contiguous Region source (`rptransmit*` / `rstransmit*` / file `rrtransmit*`)
	// Writes directly from `s_base + in_off` with ZERO 64 KiB user-space staging copies!
	if constexpr (is_in_r && contiguous_input_region<InEp>)
	{
		::std::byte const *const s_base{::fast_io::details::region_as_byte_cptr(region_input_data_define(in_ep))};
		::std::size_t const total_put{static_cast<::std::size_t>(cap)};
		if (total_put != 0u)
		{
			co_await async_write_all_chunk_ep<OutAsync, is_out_r>(
				out_ep, out_off, s_base + static_cast<::std::size_t>(in_off), total_put);
		}
		if constexpr (Mode == ::fast_io::details::transmit_completion_mode::until_eof && is_out_r)
		{
			if (co_await probe_in_has_more(in_off + total_put)) [[unlikely]]
			{
				::fast_io::details::raise_region_overflow();
			}
		}
		co_return ::fast_io::transmit_result{static_cast<::fast_io::uintfpos_t>(total_put)};
	}

	constexpr ::std::size_t buf_sz{131072u};
	::std::byte chunk[buf_sz];
	::std::uint_least64_t cur_in{in_off};
	::std::uint_least64_t cur_out{out_off};
	::fast_io::uintfpos_t total{};
	while (!has_cap || total < cap)
	{
		::std::size_t want{buf_sz};
		if (has_cap)
		{
			::std::uint_least64_t const rem{cap - total};
			if (rem < want)
			{
				want = static_cast<::std::size_t>(rem);
			}
		}
		if (want == 0u)
		{
			break;
		}
		::std::size_t const got{co_await async_read_chunk_ep<InAsync, is_in_r>(in_ep, cur_in, chunk, want)};
		if (got == 0u)
		{
			if constexpr (Mode == ::fast_io::details::transmit_completion_mode::all)
			{
				::fast_io::details::raise_region_eof();
			}
			break;
		}
		co_await async_write_all_chunk_ep<OutAsync, is_out_r>(out_ep, cur_out, chunk, got);
		cur_in += got;
		cur_out += got;
		total += got;
	}
	if constexpr (Mode == ::fast_io::details::transmit_completion_mode::until_eof && is_out_r)
	{
		if (co_await probe_in_has_more(cur_in)) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
	}
	co_return ::fast_io::transmit_result{total};
}

inline void pump_batch_scheduler_loop(scheduler &loop, ::std::size_t pending) noexcept
{
	while (pending != 0u)
	{
		if (loop.step != nullptr) [[likely]]
		{
			loop.step(loop.context, loop.ready);
		}
		while (!loop.ready.empty())
		{
			(void)loop.ready.pop();
			--pending;
		}
	}
}

} // namespace details

/**
 * @brief Schedules a batch of asynchronous operations concurrently on the active ring/issuer and consumes all results.
 * @details When `details::current_loop == nullptr` AND every operand satisfies `batchable_positioned_region_awaiter`,
 * stages requests directly on a stack-local `scheduler loop{}`. Nested calls inside an active loop delegate through `details::run`.
 */
template <typename... Jobs>
inline void wait_all(Jobs &&...jobs) FAST_IO_ASYNC_THROWS
{
	if constexpr (sizeof...(Jobs) == 0u)
	{
		return;
	}
	else
	{
		if constexpr ((details::batchable_positioned_region_awaiter<::std::remove_cvref_t<Jobs>> && ...))
		{
			if (details::current_loop == nullptr && (details::can_batch_awaiter(jobs) && ...))
			{
				auto run_batch = [](auto &...ops) FAST_IO_ASYNC_THROWS {
					details::scheduler loop{};
					loop.root_count = sizeof...(Jobs);
					details::scheduler_scope scope{loop};
					(ops.prepare_batch_scheduler(), ...);
					::std::size_t pending{};
					((ops.start_in_batch() ? (++pending, 0) : 0), ...);
					details::pump_batch_scheduler_loop(loop, pending);
					(ops.await_resume(), ...);
				};
				run_batch(jobs...);
				return;
			}
		}
		auto run_lvalues = [](auto &&...ljobs) FAST_IO_ASYNC_THROWS {
			details::run(ljobs...);
			(void(ljobs.get()), ...);
		};
		run_lvalues(details::batch_root(jobs)...);
	}
}

/**
 * @brief Schedules a dynamic contiguous/random-access range `[first, last)` of asynchronous operations
 *        concurrently on a single issuer (`io_uring` / `IoRing` / `IOCP`) and consumes all results in order.
 */
template <::std::contiguous_iterator Iter>
inline void wait_all_range(Iter first, Iter last) FAST_IO_ASYNC_THROWS
{
	::std::size_t const count{static_cast<::std::size_t>(last - first)};
	if (count == 0u)
	{
		return;
	}
	using job_t = ::std::remove_cvref_t<decltype(*first)>;
	if constexpr (details::batchable_positioned_region_awaiter<job_t>)
	{
		if (details::current_loop == nullptr)
		{
			bool all_direct{true};
			for (::std::size_t i{}; i != count; ++i)
			{
				if (!details::can_batch_awaiter(first[static_cast<::std::ptrdiff_t>(i)]))
				{
					all_direct = false;
					break;
				}
			}
			if (all_direct) [[likely]]
			{
				details::scheduler loop{};
				loop.root_count = count;
				details::scheduler_scope scope{loop};
				for (::std::size_t i{}; i != count; ++i)
				{
					first[static_cast<::std::ptrdiff_t>(i)].prepare_batch_scheduler();
				}
				::std::size_t pending{};
				for (::std::size_t i{}; i != count; ++i)
				{
					if (first[static_cast<::std::ptrdiff_t>(i)].start_in_batch())
					{
						++pending;
					}
				}
				details::pump_batch_scheduler_loop(loop, pending);
				for (::std::size_t i{}; i != count; ++i)
				{
					(void)first[static_cast<::std::ptrdiff_t>(i)].await_resume();
				}
				return;
			}
		}
	}
	if constexpr (details::scheduler_root<job_t>)
	{
		details::run(first, last);
		for (::std::size_t i{}; i != count; ++i)
		{
			(void)first[static_cast<::std::ptrdiff_t>(i)].get();
		}
	}
	else
	{
		for (::std::size_t i{}; i != count; ++i)
		{
			(void)details::batch_root(first[static_cast<::std::ptrdiff_t>(i)]).get();
		}
	}
}

} // namespace fast_io::async

namespace fast_io
{

namespace operations
{

// =========================================================================
// Quadrant (1, 0): Async Positioned Primitive Operations (`P`)
// =========================================================================

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte *first,
										   ::std::byte *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), false, false, ::std::byte>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void *dst,
										   ::std::size_t bytes) noexcept
{
	auto *p{static_cast<::std::byte *>(dst)};
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, p, bytes](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_byte_n_op<decltype(obs), false, false>(
				obs, p, bytes, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte *first,
										  ::std::byte *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), false, true, ::std::byte>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void *dst,
										  ::std::size_t bytes) noexcept
{
	auto *p{static_cast<::std::byte *>(dst)};
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, p, bytes](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_byte_n_op<decltype(obs), false, true>(
				obs, p, bytes, offset);
		});
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_some(Dev &&dev, ::fast_io::intfpos_t offset, Elem *first, Elem *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), false, false, Elem>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_some(Dev &&dev, ::fast_io::intfpos_t offset, void *dst, ::std::size_t bytes) noexcept
{
	return pread_some_bytes(::fast_io::freestanding::forward<Dev>(dev), offset, dst, bytes);
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_all(Dev &&dev, ::fast_io::intfpos_t offset, Elem *first, Elem *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), false, true, Elem>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pread_all(Dev &&dev, ::fast_io::intfpos_t offset, void *dst, ::std::size_t bytes) noexcept
{
	return pread_all_bytes(::fast_io::freestanding::forward<Dev>(dev), offset, dst, bytes);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte const *first,
											::std::byte const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), true, false, ::std::byte>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void const *src,
											::std::size_t bytes) noexcept
{
	auto const *p{static_cast<::std::byte const *>(src)};
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, p, bytes](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_byte_n_op<decltype(obs), true, false>(
				obs, p, bytes, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte const *first,
										   ::std::byte const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), true, true, ::std::byte>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, void const *src,
										   ::std::size_t bytes) noexcept
{
	auto const *p{static_cast<::std::byte const *>(src)};
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, p, bytes](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_byte_n_op<decltype(obs), true, true>(
				obs, p, bytes, offset);
		});
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_some(Dev &&dev, ::fast_io::intfpos_t offset, Elem const *first,
									  Elem const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), true, false, Elem>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_some(Dev &&dev, ::fast_io::intfpos_t offset, void const *src,
									  ::std::size_t bytes) noexcept
{
	return pwrite_some_bytes(::fast_io::freestanding::forward<Dev>(dev), offset, src, bytes);
}

template <typename Dev, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_all(Dev &&dev, ::fast_io::intfpos_t offset, Elem const *first,
									 Elem const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Dev>(dev),
		[offset, first, last](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			return ::fast_io::async::details::make_native_or_immediate_pos_op<decltype(obs), true, true, Elem>(
				obs, first, last, offset);
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto pwrite_all(Dev &&dev, ::fast_io::intfpos_t offset, void const *src,
									 ::std::size_t bytes) noexcept
{
	return pwrite_all_bytes(::fast_io::freestanding::forward<Dev>(dev), offset, src, bytes);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto
scatter_pread_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_dev_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	using obs_t = ::std::remove_cvref_t<decltype(::fast_io::details::positioned_in_normalize(::std::declval<raw_dev_t &>()))>;
	if constexpr (::fast_io::async::native_scatter_positioned_input<obs_t>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Dev>(dev),
			[offset, scatters, n](auto &raw) noexcept {
				auto obs{::fast_io::details::positioned_in_normalize(raw)};
				::std::size_t tot{};
				bool const ok_sc{::fast_io::details::region_checked_scatter_total(scatters, n, 1u, tot)};
				auto const err{(offset < 0 || (n != 0u && scatters == nullptr))
								   ? ::fast_io::async::details::async_region_error_kind::invalid
								   : (!ok_sc ? ::fast_io::async::details::async_region_error_kind::overflow
											 : ::fast_io::async::details::async_region_error_kind::none)};
				return ::fast_io::async::details::native_scatter_positioned_io_awaiter<obs_t, false, false>{
					obs, scatters, n, tot, offset, err};
			});
	}
	else
	{
		auto &raw{::fast_io::async::details::unwrap_async_operand(dev)};
		return ::fast_io::async::details::async_scatter_bytes_impl<false, false, false>(
			::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)},
			static_cast<::std::uint_least64_t>(offset), scatters, n);
	}
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto
scatter_pread_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_dev_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	using obs_t = ::std::remove_cvref_t<decltype(::fast_io::details::positioned_in_normalize(::std::declval<raw_dev_t &>()))>;
	if constexpr (::fast_io::async::native_scatter_positioned_input<obs_t>)
	{
		auto mk = [offset, scatters, n](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_in_normalize(raw)};
			::std::size_t tot{};
			bool const ok_sc{::fast_io::details::region_checked_scatter_total(scatters, n, 1u, tot)};
			auto const err{(offset < 0 || (n != 0u && scatters == nullptr))
							   ? ::fast_io::async::details::async_region_error_kind::invalid
							   : (!ok_sc ? ::fast_io::async::details::async_region_error_kind::overflow
										 : ::fast_io::async::details::async_region_error_kind::none)};
			return ::fast_io::async::details::native_scatter_positioned_io_awaiter<obs_t, false, true>{
				obs, scatters, n, tot, offset, err};
		};
		using fast_t = decltype(::fast_io::async::details::wrap_async_endpoint_awaiter(::std::declval<Dev>(), mk));
		if (n <= 1024u || offset < 0 || scatters == nullptr) [[likely]]
		{
			return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
				::fast_io::async::details::wrap_async_endpoint_awaiter(::fast_io::freestanding::forward<Dev>(dev), mk)};
		}
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
			::fast_io::async::details::async_scatter_bytes_impl<false, true, false>(
				::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
				static_cast<::std::uint_least64_t>(offset), scatters, n)};
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::async_scatter_bytes_impl<false, true, false>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
			static_cast<::std::uint_least64_t>(offset), scatters, n);
	}
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto
scatter_pwrite_some_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						  ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_dev_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	using obs_t = ::std::remove_cvref_t<decltype(::fast_io::details::positioned_out_normalize(::std::declval<raw_dev_t &>()))>;
	if constexpr (::fast_io::async::native_scatter_positioned_output<obs_t>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Dev>(dev),
			[offset, scatters, n](auto &raw) noexcept {
				auto obs{::fast_io::details::positioned_out_normalize(raw)};
				::std::size_t tot{};
				bool const ok_sc{::fast_io::details::region_checked_scatter_total(scatters, n, 1u, tot)};
				auto const err{(offset < 0 || (n != 0u && scatters == nullptr))
								   ? ::fast_io::async::details::async_region_error_kind::invalid
								   : (!ok_sc ? ::fast_io::async::details::async_region_error_kind::overflow
											 : ::fast_io::async::details::async_region_error_kind::none)};
				return ::fast_io::async::details::native_scatter_positioned_io_awaiter<obs_t, true, false>{
					obs, scatters, n, tot, offset, err};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::async_scatter_bytes_impl<true, false, false>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
			static_cast<::std::uint_least64_t>(offset), scatters, n);
	}
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto
scatter_pwrite_all_bytes(Dev &&dev, ::fast_io::intfpos_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_dev_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	using obs_t = ::std::remove_cvref_t<decltype(::fast_io::details::positioned_out_normalize(::std::declval<raw_dev_t &>()))>;
	if constexpr (::fast_io::async::native_scatter_positioned_output<obs_t>)
	{
		auto mk = [offset, scatters, n](auto &raw) noexcept {
			auto obs{::fast_io::details::positioned_out_normalize(raw)};
			::std::size_t tot{};
			bool const ok_sc{::fast_io::details::region_checked_scatter_total(scatters, n, 1u, tot)};
			auto const err{(offset < 0 || (n != 0u && scatters == nullptr))
							   ? ::fast_io::async::details::async_region_error_kind::invalid
							   : (!ok_sc ? ::fast_io::async::details::async_region_error_kind::overflow
										 : ::fast_io::async::details::async_region_error_kind::none)};
			return ::fast_io::async::details::native_scatter_positioned_io_awaiter<obs_t, true, true>{
				obs, scatters, n, tot, offset, err};
		};
		using fast_t = decltype(::fast_io::async::details::wrap_async_endpoint_awaiter(::std::declval<Dev>(), mk));
		if (n <= 1024u || offset < 0 || scatters == nullptr) [[likely]]
		{
			return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
				::fast_io::async::details::wrap_async_endpoint_awaiter(::fast_io::freestanding::forward<Dev>(dev), mk)};
		}
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
			::fast_io::async::details::async_scatter_bytes_impl<true, true, false>(
				::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
				static_cast<::std::uint_least64_t>(offset), scatters, n)};
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::async_scatter_bytes_impl<true, true, false>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
			static_cast<::std::uint_least64_t>(offset), scatters, n);
	}
}

} // namespace operations

inline namespace io
{

template <::std::integral DefaultChar = char, typename Dev, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dev, Args...> &&
			 !::fast_io::details::has_parallel_intent<Dev, Args...> &&
			 ::fast_io::async::details::is_async_positioned_print_target<::fast_io::async::details::unwrapped_async_t<Dev>>())
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pprint(Dev &&dev, ::fast_io::intfpos_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::issue_positioned_or_region_print<false, false, DefaultChar>(
		::fast_io::freestanding::forward<Dev>(dev), static_cast<::std::uint_least64_t>(offset),
		::fast_io::freestanding::forward<Args>(args)...);
}

template <::std::integral DefaultChar = char, typename Dev, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dev, Args...> &&
			 !::fast_io::details::has_parallel_intent<Dev, Args...> &&
			 ::fast_io::async::details::is_async_positioned_print_target<::fast_io::async::details::unwrapped_async_t<Dev>>())
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pprintln(Dev &&dev, ::fast_io::intfpos_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::issue_positioned_or_region_print<true, false, DefaultChar>(
		::fast_io::freestanding::forward<Dev>(dev), static_cast<::std::uint_least64_t>(offset),
		::fast_io::freestanding::forward<Args>(args)...);
}

template <::std::integral DefaultChar = char, typename Dev, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dev, Args...> &&
			 !::fast_io::details::has_parallel_intent<Dev, Args...> &&
			 (::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<Dev>> ||
			  (::fast_io::details::any_itranscoder_wrapper<::fast_io::async::details::unwrapped_async_t<Dev>> &&
			   ::fast_io::positioned_byte_input_device<decltype(::fast_io::details::region_otranscoder_root(
				   ::std::declval<::fast_io::async::details::unwrapped_async_t<Dev> &>()))>)))
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pscan(Dev &&dev, ::fast_io::intfpos_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::issue_positioned_or_region_scan<false, DefaultChar>(
		::fast_io::freestanding::forward<Dev>(dev), static_cast<::std::uint_least64_t>(offset),
		::fast_io::freestanding::forward<Args>(args)...);
}

} // namespace io

namespace async::details
{

template <bool IsRegion, typename DstCap>
inline task<::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t>>
drive_async_fill_chunks(DstCap dst_cap, ::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t> off,
						::std::size_t cnt, ::std::byte val) FAST_IO_HERBCEPTIONS_THROWS
{
	::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t> fin{};
	if constexpr (IsRegion)
	{
		::std::size_t const rsize{region_size_define(dst_cap.get())};
		if (!::fast_io::details::region_range_valid(rsize, off, cnt)) [[unlikely]]
		{
			::fast_io::details::raise_region_overflow();
		}
		fin = off + cnt;
	}
	else
	{
		fin = ::fast_io::details::positioned_offset_add(off, cnt);
	}
	if (cnt == 0u)
	{
		co_return fin;
	}
	constexpr ::std::size_t chunk_sz{4096u};
	::std::byte pat[chunk_sz];
	::fast_io::details::my_memset(pat, static_cast<int>(static_cast<unsigned char>(val)), cnt < chunk_sz ? cnt : chunk_sz);
	::std::uint_least64_t cur{static_cast<::std::uint_least64_t>(off)};
	::std::size_t rem{cnt};
	while (rem != 0u)
	{
		::std::size_t const step{rem < chunk_sz ? rem : chunk_sz};
		co_await async_write_all_chunk_ep<true, IsRegion>(dst_cap.get(), cur, pat, step);
		cur += step;
		rem -= step;
	}
	co_return fin;
}

template <bool IsRegion, bool InAsync, bool OutAsync, typename InCap, typename OutCap, typename Engine>
inline task<::std::conditional_t<IsRegion, ::fast_io::region_transcode_result, ::fast_io::positioned_transcode_result>>
drive_async_chunked_transcode(
	InCap ic, ::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t> in_off, ::std::size_t in_len,
	OutCap oc, ::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t> out_off,
	Engine eng) FAST_IO_HERBCEPTIONS_THROWS
{
	::std::size_t rem_out{};
	::std::conditional_t<IsRegion, ::std::size_t, ::fast_io::intfpos_t> end_in{};
	if constexpr (IsRegion)
	{
		::std::size_t const in_size{region_size_define(ic.get())};
		::std::size_t const out_size{region_size_define(oc.get())};
		if (!::fast_io::details::region_range_valid(in_size, in_off, in_len)) [[unlikely]]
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
		rem_out = out_size - out_off;
		end_in = in_off + in_len;
	}
	else
	{
		end_in = ::fast_io::details::positioned_offset_add(in_off, in_len);
		if (out_off < 0) [[unlikely]]
		{
			::fast_io::details::raise_region_invalid();
		}
	}
	::std::uint_least64_t cur_in{static_cast<::std::uint_least64_t>(in_off)};
	::std::uint_least64_t cur_out{static_cast<::std::uint_least64_t>(out_off)};
	::std::size_t rem_in{in_len};
	::std::size_t written{};
	typename print_record<char>::base stage;
	auto stage_emit = [&](::std::byte const *ef, ::std::byte const *el) FAST_IO_HERBCEPTIONS_THROWS {
		if (ef != el)
		{
			auto ref{::fast_io::operations::output_stream_ref(stage)};
			::fast_io::operations::decay::write_all_bytes_decay(ref, ef, el);
		}
	};
	auto flush_stage = [&]() FAST_IO_HERBCEPTIONS_THROWS -> task<void> {
		auto const *const p{reinterpret_cast<::std::byte const *>(stage.begin_ptr)};
		::std::size_t const n{static_cast<::std::size_t>(stage.curr_ptr - stage.begin_ptr)};
		if constexpr (IsRegion)
		{
			if (n > rem_out) [[unlikely]]
			{
				if (rem_out != 0u)
				{
					co_await async_write_all_chunk_ep<OutAsync, true>(oc.get(), cur_out, p, rem_out);
				}
				::fast_io::details::raise_region_overflow();
			}
		}
		if (n != 0u)
		{
			if constexpr (!IsRegion)
			{
				(void)::fast_io::details::positioned_offset_add(static_cast<::fast_io::intfpos_t>(cur_out), n);
			}
			co_await async_write_all_chunk_ep<OutAsync, IsRegion>(oc.get(), cur_out, p, n);
			cur_out += n;
			if constexpr (IsRegion)
			{
				rem_out -= n;
			}
			written += n;
			stage.curr_ptr = stage.begin_ptr;
		}
	};
	async_transcode_scratch_buffer scratch_in{in_len};
	::std::byte *const in_buf{scratch_in.ptr};
	::std::size_t const chunk_sz{scratch_in.cap};
	using from_u = typename Engine::from_value_type;
	::std::size_t carry{};
	while (rem_in != 0u)
	{
		::std::size_t const want{(chunk_sz - carry) < rem_in ? (chunk_sz - carry) : rem_in};
		::std::size_t const got{
			co_await async_read_chunk_ep<InAsync, IsRegion>(ic.get(), cur_in, in_buf + carry, want)};
		if (got == 0u) [[unlikely]]
		{
			::fast_io::details::raise_region_eof();
		}
		cur_in += got;
		rem_in -= got;
		::std::size_t const total{carry + got};
		::std::size_t const aligned{(total / sizeof(from_u)) * sizeof(from_u)};
		if (aligned != 0u)
		{
			::fast_io::details::drive_region_transcode_bytes<char>(eng, in_buf, in_buf + aligned, stage_emit, false);
			co_await flush_stage();
		}
		carry = total - aligned;
		if (carry != 0u)
		{
			__builtin_memmove(in_buf, in_buf + aligned, carry);
		}
	}
	if (carry != 0u) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}
	::fast_io::details::drive_region_transcode_bytes<char>(eng, nullptr, nullptr, stage_emit, true);
	co_await flush_stage();
	if constexpr (IsRegion)
	{
		co_return ::fast_io::region_transcode_result{in_len, written, end_in, static_cast<::std::size_t>(cur_out)};
	}
	else
	{
		co_return ::fast_io::positioned_transcode_result{
			in_len, written, end_in, static_cast<::fast_io::intfpos_t>(cur_out)};
	}
}

template <::fast_io::details::transmit_completion_mode Mode,
		  ::fast_io::details::transmit_endpoint_model InM,
		  ::fast_io::details::transmit_endpoint_model OutM,
		  typename InEp, typename OutEp>
[[nodiscard]] inline task<::fast_io::transmit_result>
launch_async_transmit(InEp &&in_ep, ::std::uint_least64_t in_off,
					  OutEp &&out_ep, ::std::uint_least64_t out_off,
					  ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) ri{unwrap_async_operand(::fast_io::freestanding::forward<InEp>(in_ep))};
	decltype(auto) ro{unwrap_async_operand(::fast_io::freestanding::forward<OutEp>(out_ep))};
	return async_transmit_unified_engine<
		Mode, InM, OutM, has_async_intent<InEp>, has_async_intent<OutEp>>(
		make_capture(static_cast<decltype(ri)>(ri)), in_off,
		make_capture(static_cast<decltype(ro)>(ro)), out_off, bytes);
}

} // namespace async::details

namespace operations
{

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> && !::fast_io::details::has_parallel_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t>
pfill(Dev &&dev, ::fast_io::intfpos_t offset, ::std::size_t byte_count,
	  ::std::byte value = ::std::byte{}) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
	return ::fast_io::async::details::drive_async_fill_chunks<false>(
		::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, byte_count, value);
}

template <typename InDev, typename OutDev, typename Engine>
	requires(::fast_io::async::details::has_async_intent<InDev, OutDev> &&
			 !::fast_io::details::has_parallel_intent<InDev, OutDev> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InDev>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutDev>> &&
			 ::fast_io::bounded_transcoder<::std::remove_cvref_t<Engine>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::positioned_transcode_result>
ptranscode(InDev &&in, ::fast_io::intfpos_t in_offset, ::std::size_t in_bytes,
		   OutDev &&out, ::fast_io::intfpos_t out_offset, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) raw_in{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<InDev>(in))};
	decltype(auto) raw_out{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutDev>(out))};
	return ::fast_io::async::details::drive_async_chunked_transcode<
		false, ::fast_io::async::details::has_async_intent<InDev>, ::fast_io::async::details::has_async_intent<OutDev>>(
		::fast_io::async::details::make_capture(static_cast<decltype(raw_in)>(raw_in)), in_offset, in_bytes,
		::fast_io::async::details::make_capture(static_cast<decltype(raw_out)>(raw_out)), out_offset,
		::std::remove_cvref_t<Engine>{::fast_io::freestanding::forward<Engine>(engine)});
}

// =========================================================================
// Quadrant (1, 0): Async Bounded Region Operations (`R`)
// =========================================================================

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_some_bytes(Reg &&reg, ::std::size_t offset, ::std::byte *first,
										   ::std::byte *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<false, false, true, ::std::byte>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_some_bytes(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, dst, bytes](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_byte_count_some_op<false>(raw, offset, dst, bytes);
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_all_bytes(Reg &&reg, ::std::size_t offset, ::std::byte *first,
										  ::std::byte *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<false, true, false, ::std::byte>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_all_bytes(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, dst, bytes](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<false, true, false, ::std::byte>(
				raw, offset, static_cast<::std::byte *>(dst), bytes);
		});
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_some(Reg &&reg, ::std::size_t offset, Elem *first, Elem *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<false, false, true, Elem>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_some(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) noexcept
{
	return rread_some_bytes(::fast_io::freestanding::forward<Reg>(reg), offset, dst, bytes);
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_all(Reg &&reg, ::std::size_t offset, Elem *first, Elem *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<false, true, false, Elem>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rread_all(Reg &&reg, ::std::size_t offset, void *dst, ::std::size_t bytes) noexcept
{
	return rread_all_bytes(::fast_io::freestanding::forward<Reg>(reg), offset, dst, bytes);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_some_bytes(Reg &&reg, ::std::size_t offset, ::std::byte const *first,
											::std::byte const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<true, false, true, ::std::byte>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_some_bytes(Reg &&reg, ::std::size_t offset, void const *src,
											::std::size_t bytes) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, src, bytes](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_byte_count_some_op<true>(raw, offset, src, bytes);
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_all_bytes(Reg &&reg, ::std::size_t offset, ::std::byte const *first,
										   ::std::byte const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<true, true, false, ::std::byte>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_all_bytes(Reg &&reg, ::std::size_t offset, void const *src,
										   ::std::size_t bytes) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, src, bytes](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<true, true, false, ::std::byte>(
				raw, offset, static_cast<::std::byte const *>(src), bytes);
		});
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_some(Reg &&reg, ::std::size_t offset, Elem const *first, Elem const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<true, false, true, Elem>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_some(Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes) noexcept
{
	return rwrite_some_bytes(::fast_io::freestanding::forward<Reg>(reg), offset, src, bytes);
}

template <typename Reg, ::std::integral Elem>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_all(Reg &&reg, ::std::size_t offset, Elem const *first, Elem const *last) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, first, last](auto &raw) noexcept {
			return ::fast_io::async::details::make_async_region_op<true, true, false, Elem>(
				raw, offset, first, static_cast<::std::size_t>(last - first));
		});
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto rwrite_all(Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes) noexcept
{
	return rwrite_all_bytes(::fast_io::freestanding::forward<Reg>(reg), offset, src, bytes);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto
scatter_rread_some_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (::fast_io::contiguous_input_region<::fast_io::async::details::unwrapped_async_t<Reg>>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Reg>(reg),
			[offset, scatters, n](auto &raw) noexcept {
				auto fn = [raw_p = __builtin_addressof(raw), offset, scatters, n]() FAST_IO_ASYNC_THROWS {
					return ::fast_io::operations::scatter_rread_some_bytes(*raw_p, offset, scatters, n);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else
	{
		auto &raw{::fast_io::async::details::unwrap_async_operand(reg)};
		return ::fast_io::async::details::async_scatter_bytes_impl<false, false, true>(
			::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)}, offset, scatters, n);
	}
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto
scatter_rread_all_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_reg_t = ::fast_io::async::details::unwrapped_async_t<Reg>;
	if constexpr (::fast_io::contiguous_input_region<raw_reg_t>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Reg>(reg),
			[offset, scatters, n](auto &raw) noexcept {
				auto fn = [raw_p = __builtin_addressof(raw), offset, scatters, n]() FAST_IO_ASYNC_THROWS {
					::fast_io::operations::scatter_rread_all_bytes(*raw_p, offset, scatters, n);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else if constexpr (::fast_io::async::details::has_native_region_file_handle<raw_reg_t> &&
					   ::fast_io::async::native_scatter_positioned_input<decltype(::std::declval<raw_reg_t &>().native_observer())>)
	{
		auto mk = [offset, scatters, n](auto &raw) noexcept {
			auto obs{raw.native_observer()};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			::std::size_t const rsize{region_size_define(raw)};
			::std::size_t tot{};
			bool const ok_sc{::fast_io::details::region_checked_scatter_total(scatters, n, 1u, tot)};
			::std::uint_least64_t abs_u64{};
			bool const ok_abs{::fast_io::details::region_checked_add_u64(raw.file_offset(), offset, abs_u64) &&
							  ::fast_io::details::region_fits_intfpos(abs_u64)};
			auto err{::fast_io::async::details::async_region_error_kind::none};
			if (n != 0u && scatters == nullptr)
			{
				err = ::fast_io::async::details::async_region_error_kind::invalid;
			}
			else if (offset > rsize || !ok_sc || !ok_abs)
			{
				err = ::fast_io::async::details::async_region_error_kind::overflow;
			}
			else if (!::fast_io::details::region_range_valid(rsize, offset, tot))
			{
				err = ::fast_io::async::details::async_region_error_kind::eof;
			}
			return ::fast_io::async::details::native_scatter_positioned_io_awaiter<obs_t, false, true>{
				obs, scatters, n, tot, static_cast<::fast_io::intfpos_t>(abs_u64), err};
		};
		using fast_t = decltype(::fast_io::async::details::wrap_async_endpoint_awaiter(::std::declval<Reg>(), mk));
		if (n <= 1024u || scatters == nullptr) [[likely]]
		{
			return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
				::fast_io::async::details::wrap_async_endpoint_awaiter(::fast_io::freestanding::forward<Reg>(reg), mk)};
		}
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
			::fast_io::async::details::async_scatter_bytes_impl<false, true, true>(
				::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, scatters, n)};
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return ::fast_io::async::details::async_scatter_bytes_impl<false, true, true>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, scatters, n);
	}
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto
scatter_rwrite_some_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						  ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (::fast_io::contiguous_output_region<::fast_io::async::details::unwrapped_async_t<Reg>>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Reg>(reg),
			[offset, scatters, n](auto &raw) noexcept {
				auto fn = [raw_p = __builtin_addressof(raw), offset, scatters, n]() FAST_IO_ASYNC_THROWS {
					return ::fast_io::operations::scatter_rwrite_some_bytes(*raw_p, offset, scatters, n);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return ::fast_io::async::details::async_scatter_bytes_impl<true, false, true>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, scatters, n);
	}
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto
scatter_rwrite_all_bytes(Reg &&reg, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
						 ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_reg_t = ::fast_io::async::details::unwrapped_async_t<Reg>;
	if constexpr (::fast_io::contiguous_output_region<raw_reg_t>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Reg>(reg),
			[offset, scatters, n](auto &raw) noexcept {
				auto fn = [raw_p = __builtin_addressof(raw), offset, scatters, n]() FAST_IO_ASYNC_THROWS {
					::fast_io::operations::scatter_rwrite_all_bytes(*raw_p, offset, scatters, n);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else if constexpr (::fast_io::async::details::has_native_region_file_handle<raw_reg_t> &&
					   ::fast_io::async::native_scatter_positioned_output<decltype(::std::declval<raw_reg_t &>().native_observer())>)
	{
		auto mk = [offset, scatters, n](auto &raw) noexcept {
			auto obs{raw.native_observer()};
			using obs_t = ::std::remove_cvref_t<decltype(obs)>;
			::std::size_t const rsize{region_size_define(raw)};
			::std::size_t tot{};
			bool const ok_sc{::fast_io::details::region_checked_scatter_total(scatters, n, 1u, tot)};
			::std::uint_least64_t abs_u64{};
			bool const ok_abs{::fast_io::details::region_checked_add_u64(raw.file_offset(), offset, abs_u64) &&
							  ::fast_io::details::region_fits_intfpos(abs_u64)};
			auto err{::fast_io::async::details::async_region_error_kind::none};
			if (n != 0u && scatters == nullptr)
			{
				err = ::fast_io::async::details::async_region_error_kind::invalid;
			}
			else if (!ok_sc || !ok_abs || !::fast_io::details::region_range_valid(rsize, offset, tot))
			{
				err = ::fast_io::async::details::async_region_error_kind::overflow;
			}
			return ::fast_io::async::details::native_scatter_positioned_io_awaiter<obs_t, true, true>{
				obs, scatters, n, tot, static_cast<::fast_io::intfpos_t>(abs_u64), err};
		};
		using fast_t = decltype(::fast_io::async::details::wrap_async_endpoint_awaiter(::std::declval<Reg>(), mk));
		if (n <= 1024u || scatters == nullptr) [[likely]]
		{
			return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
				::fast_io::async::details::wrap_async_endpoint_awaiter(::fast_io::freestanding::forward<Reg>(reg), mk)};
		}
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return ::fast_io::async::details::adaptive_scatter_all_awaiter<fast_t>{
			::fast_io::async::details::async_scatter_bytes_impl<true, true, true>(
				::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, scatters, n)};
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return ::fast_io::async::details::async_scatter_bytes_impl<true, true, true>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, scatters, n);
	}
}

} // namespace operations

inline namespace io
{

template <::std::integral DefaultChar = char, typename Reg, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Reg, Args...> &&
			 !::fast_io::details::has_parallel_intent<Reg, Args...> &&
			 ::fast_io::async::details::is_async_region_print_target<::fast_io::async::details::unwrapped_async_t<Reg>>())
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rprint(Reg &&reg, ::std::size_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::issue_positioned_or_region_print<false, true, DefaultChar>(
		::fast_io::freestanding::forward<Reg>(reg), offset, ::fast_io::freestanding::forward<Args>(args)...);
}

template <::std::integral DefaultChar = char, typename Reg, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Reg, Args...> &&
			 !::fast_io::details::has_parallel_intent<Reg, Args...> &&
			 ::fast_io::async::details::is_async_region_print_target<::fast_io::async::details::unwrapped_async_t<Reg>>())
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rprintln(Reg &&reg, ::std::size_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::issue_positioned_or_region_print<true, true, DefaultChar>(
		::fast_io::freestanding::forward<Reg>(reg), offset, ::fast_io::freestanding::forward<Args>(args)...);
}

template <::std::integral DefaultChar = char, typename Reg, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Reg, Args...> &&
			 !::fast_io::details::has_parallel_intent<Reg, Args...> &&
			 (::fast_io::region_input_device<::fast_io::async::details::unwrapped_async_t<Reg>> ||
			  (::fast_io::details::any_itranscoder_wrapper<::fast_io::async::details::unwrapped_async_t<Reg>> &&
			   ::fast_io::region_input_device<decltype(::fast_io::details::region_otranscoder_root(
				   ::std::declval<::fast_io::async::details::unwrapped_async_t<Reg> &>()))>)))
[[nodiscard]] inline ::fast_io::async::task<::std::size_t>
rscan(Reg &&reg, ::std::size_t offset, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::issue_positioned_or_region_scan<true, DefaultChar>(
		::fast_io::freestanding::forward<Reg>(reg), offset, ::fast_io::freestanding::forward<Args>(args)...);
}

} // namespace io

namespace operations
{

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> && !::fast_io::details::has_parallel_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto
rfill(Reg &&reg, ::std::size_t offset, ::std::size_t byte_count,
	  ::std::byte value = ::std::byte{}) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (::fast_io::contiguous_output_region<::fast_io::async::details::unwrapped_async_t<Reg>>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Reg>(reg),
			[offset, byte_count, value](auto &raw) noexcept {
				auto fn = [raw_p = __builtin_addressof(raw), offset, byte_count, value]() FAST_IO_ASYNC_THROWS {
					return ::fast_io::operations::rfill(*raw_p, offset, byte_count, value);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return ::fast_io::async::details::drive_async_fill_chunks<true>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)), offset, byte_count, value);
	}
}

template <typename InReg, typename OutReg, typename Engine>
	requires(::fast_io::async::details::has_async_intent<InReg, OutReg> &&
			 !::fast_io::details::has_parallel_intent<InReg, OutReg> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InReg>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutReg>> &&
			 ::fast_io::bounded_transcoder<::std::remove_cvref_t<Engine>>)
[[nodiscard]] inline auto
rtranscode(InReg &&in_reg, ::std::size_t in_off, ::std::size_t in_bytes,
		   OutReg &&out_reg, ::std::size_t out_off, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) raw_in{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<InReg>(in_reg))};
	decltype(auto) raw_out{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutReg>(out_reg))};
	if constexpr (::fast_io::contiguous_input_region<::std::remove_cvref_t<decltype(raw_in)>> &&
				  ::fast_io::contiguous_output_region<::std::remove_cvref_t<decltype(raw_out)>>)
	{
		auto fn = [in_c = ::fast_io::async::details::make_capture(static_cast<decltype(raw_in)>(raw_in)),
				   out_c = ::fast_io::async::details::make_capture(static_cast<decltype(raw_out)>(raw_out)),
				   in_off, in_bytes, out_off,
				   eng = ::std::remove_cvref_t<Engine>{::fast_io::freestanding::forward<Engine>(engine)}]() mutable FAST_IO_ASYNC_THROWS {
			return ::fast_io::operations::rtranscode(
				in_c.get(), in_off, in_bytes, out_c.get(), out_off, ::fast_io::freestanding::move(eng));
		};
		return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{::fast_io::freestanding::move(fn)};
	}
	else
	{
		return ::fast_io::async::details::drive_async_chunked_transcode<
			true, ::fast_io::async::details::has_async_intent<InReg>, ::fast_io::async::details::has_async_intent<OutReg>>(
			::fast_io::async::details::make_capture(static_cast<decltype(raw_in)>(raw_in)), in_off, in_bytes,
			::fast_io::async::details::make_capture(static_cast<decltype(raw_out)>(raw_out)), out_off,
			::std::remove_cvref_t<Engine>{::fast_io::freestanding::forward<Engine>(engine)});
	}
}

} // namespace operations

inline namespace io
{

// =========================================================================
// Quadrant (1, 0): Async 9-Way `*transmit*` Families (`S/P/R -> S/P/R`)
// =========================================================================

// ---- 1. S -> S (`transmit_some`, `transmit_all`) ----

template <typename InS, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InS, OutS> && !::fast_io::details::has_parallel_intent<InS, OutS> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
transmit_some(InS &&in_s, OutS &&out_s, ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutS>(out_s), 0u, bytes);
}

template <typename InS, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InS, OutS> && !::fast_io::details::has_parallel_intent<InS, OutS> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
transmit_all(InS &&in_s, OutS &&out_s, ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutS>(out_s), 0u, bytes);
}

// ---- 2. S -> P (`sptransmit*`) ----

template <typename InS, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InS, OutP> && !::fast_io::details::has_parallel_intent<InS, OutP> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
sptransmit(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutP>(out_p),
		static_cast<::std::uint_least64_t>(out_offset), 0u);
}

template <typename InS, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InS, OutP> && !::fast_io::details::has_parallel_intent<InS, OutP> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
sptransmit_some(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset,
				::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutP>(out_p),
		static_cast<::std::uint_least64_t>(out_offset), bytes);
}

template <typename InS, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InS, OutP> && !::fast_io::details::has_parallel_intent<InS, OutP> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
sptransmit_all(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset,
			   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutP>(out_p),
		static_cast<::std::uint_least64_t>(out_offset), bytes);
}

// ---- 3. S -> R (`srtransmit*`) ----

template <typename InS, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InS, OutR> && !::fast_io::details::has_parallel_intent<InS, OutR> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
srtransmit(InS &&in_s, OutR &&out_r, ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::region>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutR>(out_r), out_offset, 0u);
}

template <typename InS, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InS, OutR> && !::fast_io::details::has_parallel_intent<InS, OutR> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
srtransmit_some(InS &&in_s, OutR &&out_r, ::std::size_t out_offset, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::region>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutR>(out_r), out_offset, bytes);
}

template <typename InS, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InS, OutR> && !::fast_io::details::has_parallel_intent<InS, OutR> &&
			 ::fast_io::stream_input_device<::fast_io::async::details::unwrapped_async_t<InS>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
srtransmit_all(InS &&in_s, OutR &&out_r, ::std::size_t out_offset, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::stream,
		::fast_io::details::transmit_endpoint_model::region>(
		::fast_io::freestanding::forward<InS>(in_s), 0u, ::fast_io::freestanding::forward<OutR>(out_r), out_offset, bytes);
}

// ---- 4. P -> S (`pstransmit*`) ----

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutS>(out_s), 0u, 0u);
}

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit(InP &&in_p, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return pstransmit(::fast_io::freestanding::forward<InP>(in_p), 0, ::fast_io::freestanding::forward<OutS>(out_s));
}

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s,
				::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutS>(out_s), 0u, bytes);
}

template <typename InP, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pstransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s,
			   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutS>(out_s), 0u, bytes);
}

// ---- 5. P -> P (`pptransmit*`) ----

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit(InP &&in_p, ::fast_io::intfpos_t in_offset, OutP &&out_p,
		   ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutP>(out_p), static_cast<::std::uint_least64_t>(out_offset), 0u);
}

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit(InP &&in_p, OutP &&out_p) FAST_IO_HERBCEPTIONS_THROWS
{
	return pptransmit(::fast_io::freestanding::forward<InP>(in_p), 0, ::fast_io::freestanding::forward<OutP>(out_p), 0);
}

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
				::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutP>(out_p), static_cast<::std::uint_least64_t>(out_offset), bytes);
}

template <typename InP, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
pptransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
			   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutP>(out_p), static_cast<::std::uint_least64_t>(out_offset), bytes);
}

// ---- 6. P -> R (`prtransmit*`) ----

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit(InP &&in_p, ::fast_io::intfpos_t in_offset, OutR &&out_r,
		   ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::region>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutR>(out_r), out_offset, 0u);
}

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit(InP &&in_p, OutR &&out_r) FAST_IO_HERBCEPTIONS_THROWS
{
	return prtransmit(::fast_io::freestanding::forward<InP>(in_p), 0, ::fast_io::freestanding::forward<OutR>(out_r), 0u);
}

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutR &&out_r, ::std::size_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::region>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutR>(out_r), out_offset, bytes);
}

template <typename InP, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR> &&
			 ::fast_io::positioned_byte_input_device<::fast_io::async::details::unwrapped_async_t<InP>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
prtransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutR &&out_r, ::std::size_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::positioned,
		::fast_io::details::transmit_endpoint_model::region>(
		::fast_io::freestanding::forward<InP>(in_p), static_cast<::std::uint_least64_t>(in_offset),
		::fast_io::freestanding::forward<OutR>(out_r), out_offset, bytes);
}

// ---- 7. R -> S (`rstransmit*`) ----

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit(InR &&in_r, ::std::size_t in_offset, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::region,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InR>(in_r), in_offset, ::fast_io::freestanding::forward<OutS>(out_s), 0u, 0u);
}

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit(InR &&in_r, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return rstransmit(::fast_io::freestanding::forward<InR>(in_r), 0u, ::fast_io::freestanding::forward<OutS>(out_s));
}

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit_some(InR &&in_r, ::std::size_t in_offset, OutS &&out_s, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::region,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InR>(in_r), in_offset, ::fast_io::freestanding::forward<OutS>(out_s), 0u, bytes);
}

template <typename InR, typename OutS>
	requires(::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rstransmit_all(InR &&in_r, ::std::size_t in_offset, OutS &&out_s, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::region,
		::fast_io::details::transmit_endpoint_model::stream>(
		::fast_io::freestanding::forward<InR>(in_r), in_offset, ::fast_io::freestanding::forward<OutS>(out_s), 0u, bytes);
}

// ---- 8. R -> P (`rptransmit*`) ----

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit(InR &&in_r, ::std::size_t in_offset, OutP &&out_p,
		   ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::until_eof,
		::fast_io::details::transmit_endpoint_model::region,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InR>(in_r), in_offset, ::fast_io::freestanding::forward<OutP>(out_p),
		static_cast<::std::uint_least64_t>(out_offset), 0u);
}

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit(InR &&in_r, OutP &&out_p) FAST_IO_HERBCEPTIONS_THROWS
{
	return rptransmit(::fast_io::freestanding::forward<InR>(in_r), 0u, ::fast_io::freestanding::forward<OutP>(out_p), 0);
}

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit_some(InR &&in_r, ::std::size_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::some,
		::fast_io::details::transmit_endpoint_model::region,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InR>(in_r), in_offset, ::fast_io::freestanding::forward<OutP>(out_p),
		static_cast<::std::uint_least64_t>(out_offset), bytes);
}

template <typename InR, typename OutP>
	requires(::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::transmit_result>
rptransmit_all(InR &&in_r, ::std::size_t in_offset, OutP &&out_p, ::fast_io::intfpos_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::async::details::launch_async_transmit<
		::fast_io::details::transmit_completion_mode::all,
		::fast_io::details::transmit_endpoint_model::region,
		::fast_io::details::transmit_endpoint_model::positioned>(
		::fast_io::freestanding::forward<InR>(in_r), in_offset, ::fast_io::freestanding::forward<OutP>(out_p),
		static_cast<::std::uint_least64_t>(out_offset), bytes);
}

// ---- 9. R -> R (`rrtransmit*`) ----

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline auto
rrtransmit(InR &&in_r, ::std::size_t in_offset, OutR &&out_r,
		   ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) ri{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<InR>(in_r))};
	decltype(auto) ro{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutR>(out_r))};
	if constexpr (::fast_io::contiguous_input_region<::std::remove_cvref_t<decltype(ri)>> &&
				  ::fast_io::contiguous_output_region<::std::remove_cvref_t<decltype(ro)>>)
	{
		auto fn = [in_c = ::fast_io::async::details::make_capture(static_cast<decltype(ri)>(ri)),
				   out_c = ::fast_io::async::details::make_capture(static_cast<decltype(ro)>(ro)),
				   in_offset, out_offset]() mutable FAST_IO_ASYNC_THROWS {
			return ::fast_io::io::rrtransmit(in_c.get(), in_offset, out_c.get(), out_offset);
		};
		return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{::fast_io::freestanding::move(fn)};
	}
	else
	{
		return ::fast_io::async::details::async_transmit_unified_engine<
			::fast_io::details::transmit_completion_mode::until_eof,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::async::details::has_async_intent<InR>,
			::fast_io::async::details::has_async_intent<OutR>>(
			::fast_io::async::details::make_capture(static_cast<decltype(ri)>(ri)), in_offset,
			::fast_io::async::details::make_capture(static_cast<decltype(ro)>(ro)), out_offset, 0u);
	}
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline auto
rrtransmit(InR &&in_r, OutR &&out_r) FAST_IO_HERBCEPTIONS_THROWS
{
	return rrtransmit(::fast_io::freestanding::forward<InR>(in_r), 0u, ::fast_io::freestanding::forward<OutR>(out_r), 0u);
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline auto
rrtransmit_some(InR &&in_r, ::std::size_t in_offset, OutR &&out_r, ::std::size_t out_offset,
				::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) ri{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<InR>(in_r))};
	decltype(auto) ro{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutR>(out_r))};
	if constexpr (::fast_io::contiguous_input_region<::std::remove_cvref_t<decltype(ri)>> &&
				  ::fast_io::contiguous_output_region<::std::remove_cvref_t<decltype(ro)>>)
	{
		auto fn = [in_c = ::fast_io::async::details::make_capture(static_cast<decltype(ri)>(ri)),
				   out_c = ::fast_io::async::details::make_capture(static_cast<decltype(ro)>(ro)),
				   in_offset, out_offset, bytes]() mutable FAST_IO_ASYNC_THROWS {
			return ::fast_io::io::rrtransmit_some(in_c.get(), in_offset, out_c.get(), out_offset, bytes);
		};
		return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{::fast_io::freestanding::move(fn)};
	}
	else
	{
		return ::fast_io::async::details::async_transmit_unified_engine<
			::fast_io::details::transmit_completion_mode::some,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::async::details::has_async_intent<InR>,
			::fast_io::async::details::has_async_intent<OutR>>(
			::fast_io::async::details::make_capture(static_cast<decltype(ri)>(ri)), in_offset,
			::fast_io::async::details::make_capture(static_cast<decltype(ro)>(ro)), out_offset, bytes);
	}
}

template <typename InR, typename OutR>
	requires(::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR> &&
			 ::fast_io::region_byte_input_device<::fast_io::async::details::unwrapped_async_t<InR>> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline auto
rrtransmit_all(InR &&in_r, ::std::size_t in_offset, OutR &&out_r, ::std::size_t out_offset,
			   ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) ri{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<InR>(in_r))};
	decltype(auto) ro{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutR>(out_r))};
	if constexpr (::fast_io::contiguous_input_region<::std::remove_cvref_t<decltype(ri)>> &&
				  ::fast_io::contiguous_output_region<::std::remove_cvref_t<decltype(ro)>>)
	{
		auto fn = [in_c = ::fast_io::async::details::make_capture(static_cast<decltype(ri)>(ri)),
				   out_c = ::fast_io::async::details::make_capture(static_cast<decltype(ro)>(ro)),
				   in_offset, out_offset, bytes]() mutable FAST_IO_ASYNC_THROWS {
			return ::fast_io::io::rrtransmit_all(in_c.get(), in_offset, out_c.get(), out_offset, bytes);
		};
		return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{::fast_io::freestanding::move(fn)};
	}
	else
	{
		return ::fast_io::async::details::async_transmit_unified_engine<
			::fast_io::details::transmit_completion_mode::all,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::details::transmit_endpoint_model::region,
			::fast_io::async::details::has_async_intent<InR>,
			::fast_io::async::details::has_async_intent<OutR>>(
			::fast_io::async::details::make_capture(static_cast<decltype(ri)>(ri)), in_offset,
			::fast_io::async::details::make_capture(static_cast<decltype(ro)>(ro)), out_offset, bytes);
	}
}

} // namespace io

// =========================================================================
// Asynchronous Transactional Storage Primitives (`fast_io::operations::tx`)
// =========================================================================

namespace async::details
{

template <typename Inner, typename RetOffset>
struct positioned_offset_return_awaiter
{
	Inner inner;
	RetOffset ret_val{};

	static constexpr bool is_batchable_positioned_region_awaiter{true};

	void prepare_batch_scheduler() const noexcept
	{
		inner.prepare_batch_scheduler();
	}

	bool start_in_batch() noexcept
	{
		return inner.start_in_batch();
	}

	constexpr bool await_ready() noexcept
	{
		return inner.await_ready();
	}

	template <typename Promise>
	bool await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		return inner.await_suspend(handle);
	}

	RetOffset await_resume() FAST_IO_ASYNC_THROWS
	{
		inner.await_resume();
		return ret_val;
	}

	RetOffset get() FAST_IO_ASYNC_THROWS
	{
		return join_positioned_region_awaiter(*this).get();
	}
};

template <typename Obs>
struct dynamic_pwrite_flags_observer
{
	Obs inner;
	unsigned flags{};
};

template <typename Obs>
	requires requires(Obs o, ::std::byte const *d, ::std::size_t sz, ::fast_io::intfpos_t off) {
		async_pwrite_flags_some_define(o, d, sz, off, 0u);
	}
inline constexpr auto async_pwrite_some_define(
	dynamic_pwrite_flags_observer<Obs> o, ::std::byte const *d, ::std::size_t sz, ::fast_io::intfpos_t off) noexcept
{
	return async_pwrite_flags_some_define(o.inner, d, sz, off, o.flags);
}

template <typename Obs>
inline ::std::byte const *pwrite_some_bytes_overflow_define(
	dynamic_pwrite_flags_observer<Obs> o, ::std::byte const *first, ::std::byte const *last, ::fast_io::intfpos_t off)
{
	return ::fast_io::details::p_write_some_bytes_norm(o.inner, first, last, off);
}

template <typename Obs>
concept has_native_posix_sync = requires(Obs o) {
	async_posix_sync_define(o, ::fast_io::tx::sync_op_kind::fsync, ::fast_io::intfpos_t{0}, ::std::size_t{0u});
};

template <typename Obs>
struct native_posix_sync_awaiter
{
	using inner_type = decltype(async_posix_sync_define(
		::std::declval<Obs &>(), ::fast_io::tx::sync_op_kind::fsync, ::fast_io::intfpos_t{0}, ::std::size_t{0u}));

	static constexpr bool is_batchable_positioned_region_awaiter{true};

	Obs obs;
	::fast_io::tx::sync_op_kind sync_kind{::fast_io::tx::sync_op_kind::none};
	async_region_error_kind pre_err{async_region_error_kind::none};
	inner_type inner;

	constexpr native_posix_sync_awaiter(Obs o, ::fast_io::tx::sync_op_kind kind, ::fast_io::intfpos_t off = 0,
										::std::size_t bytes = 0u,
										async_region_error_kind err = async_region_error_kind::none) noexcept
		: obs(o),
		  sync_kind(kind),
		  pre_err(err),
		  inner(async_posix_sync_define(
			  obs, (err == async_region_error_kind::none ? kind : ::fast_io::tx::sync_op_kind::none),
			  (off < 0 ? 0 : off), bytes))
	{
	}

	void prepare_batch_scheduler() const noexcept
	{
		if (pre_err == async_region_error_kind::none && sync_kind != ::fast_io::tx::sync_op_kind::none)
		{
			activate_scheduler<Obs>();
		}
	}

	bool start_in_batch() noexcept
	{
		if (await_ready())
		{
			return false;
		}
		return inner.await_suspend(::std::noop_coroutine());
	}

	constexpr bool await_ready() noexcept
	{
		return pre_err != async_region_error_kind::none || sync_kind == ::fast_io::tx::sync_op_kind::none || inner.await_ready();
	}

	template <typename Promise>
	bool await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		if (pre_err != async_region_error_kind::none || sync_kind == ::fast_io::tx::sync_op_kind::none)
		{
			return false;
		}
		activate_scheduler<Obs>();
		return inner.await_suspend(handle);
	}

	void await_resume() FAST_IO_ASYNC_THROWS
	{
		if (pre_err != async_region_error_kind::none) [[unlikely]]
		{
			raise_async_region_error(pre_err);
		}
		if (sync_kind == ::fast_io::tx::sync_op_kind::none)
		{
			return;
		}
		auto const done{inner.await_resume()};
		if (done.error.raise != nullptr) [[unlikely]]
		{
			done.error.raise(done.error.code);
		}
	}

	void get() FAST_IO_ASYNC_THROWS
	{
		join_positioned_region_awaiter(*this).get();
	}
};

template <typename CapDev>
inline task<void> async_blocking_sync_coro(CapDev dev_cap, ::fast_io::tx::durability_mode mode) FAST_IO_ASYNC_THROWS
{
	if (mode == ::fast_io::tx::durability_mode::none)
	{
		co_return;
	}
	if (mode == ::fast_io::tx::durability_mode::pmem_persist)
	{
		::fast_io::details::tx_isa::isa_memory_persist_fence();
		co_return;
	}
	co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
		::fast_io::operations::tx::sync(dev_cap.get(), mode);
	});
}

template <typename CapDev>
inline task<void> async_blocking_sync_range_coro(
	CapDev dev_cap, ::fast_io::intfpos_t offset, ::std::size_t bytes,
	::fast_io::tx::durability_mode mode) FAST_IO_ASYNC_THROWS
{
	if (offset < 0) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}
	if (mode == ::fast_io::tx::durability_mode::none || bytes == 0u)
	{
		co_return;
	}
	co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
		::fast_io::operations::tx::sync_range(dev_cap.get(), offset, bytes, mode);
	});
}

template <typename Alloc, typename CapOutS>
inline task<::std::size_t> async_commit_batch_stream_coro(
	::fast_io::tx::basic_write_batch<Alloc> *batch_p, CapOutS out_cap,
	::fast_io::tx::durability_mode mode) FAST_IO_ASYNC_THROWS
{
	auto const *const p{batch_p->frame_bytes()};
	::std::size_t const n{batch_p->frame_size()};
	co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
		::fast_io::operations::write_all_bytes(out_cap.get(), p, p + n);
		if (mode != ::fast_io::tx::durability_mode::none)
		{
			::fast_io::operations::tx::sync(out_cap.get(), mode);
		}
	});
	co_return n;
}

template <typename CapOutP>
inline task<::fast_io::intfpos_t> async_pcommit_batch_blocking_coro(
	::std::byte const *p, ::std::size_t n, CapOutP out_cap, ::fast_io::intfpos_t offset,
	::fast_io::tx::durability_mode mode, bool require_torn_safe) FAST_IO_ASYNC_THROWS
{
	if (offset < 0) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}
	::fast_io::intfpos_t const next_off{::fast_io::details::positioned_offset_add(offset, n)};
	co_await invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
		decltype(auto) obs{::fast_io::details::positioned_out_normalize(out_cap.get())};
		using obs_t = ::std::remove_cvref_t<decltype(obs)>;
		if (require_torn_safe)
		{
			if constexpr (::fast_io::tx::atomic_positioned_output_device<obs_t>)
			{
				atomic_pwrite_all_bytes_define(obs, p, p + n, offset, mode);
				return;
			}
			else
			{
				::fast_io::details::raise_region_invalid();
			}
		}
		if (mode != ::fast_io::tx::durability_mode::none)
		{
			if constexpr (::fast_io::tx::fused_durable_positioned_output_device<obs_t>)
			{
				durable_pwrite_all_bytes_define(obs, p, p + n, offset, mode);
				return;
			}
		}
		::fast_io::details::p_write_all_bytes_norm(obs, p, p + n, offset);
		if (mode != ::fast_io::tx::durability_mode::none)
		{
			::fast_io::operations::tx::sync(obs, mode);
		}
	});
	co_return next_off;
}

} // namespace async::details

namespace operations::transactional
{

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::tx::persistent_memory_region<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto persist_region(Reg &&reg, ::std::size_t offset, ::std::size_t bytes) noexcept
{
	return ::fast_io::async::details::wrap_async_endpoint_awaiter(
		::fast_io::freestanding::forward<Reg>(reg),
		[offset, bytes](auto &raw) noexcept {
			auto fn = [raw_p = __builtin_addressof(raw), offset, bytes]() FAST_IO_ASYNC_THROWS {
				::fast_io::operations::tx::persist_region(*raw_p, offset, bytes);
			};
			return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
		});
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev>)
[[nodiscard]] inline auto sync(Dev &&dev, ::fast_io::tx::durability_mode mode) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	if constexpr (requires(raw_t &r) { ::fast_io::details::positioned_out_normalize(r); } &&
				  ::fast_io::async::details::has_native_posix_sync<
					  ::std::remove_cvref_t<decltype(::fast_io::details::positioned_out_normalize(::std::declval<raw_t &>()))>>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Dev>(dev),
			[mode](auto &raw) noexcept {
				auto obs{::fast_io::details::positioned_out_normalize(raw)};
				using obs_t = ::std::remove_cvref_t<decltype(obs)>;
				if (mode == ::fast_io::tx::durability_mode::pmem_persist)
				{
					::fast_io::details::tx_isa::isa_memory_persist_fence();
					return ::fast_io::async::details::native_posix_sync_awaiter<obs_t>{
						obs, ::fast_io::tx::sync_op_kind::none};
				}
				return ::fast_io::async::details::native_posix_sync_awaiter<obs_t>{
					obs, ::fast_io::tx::durability_to_sync_op(mode, false)};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::async_blocking_sync_coro(
			::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)}, mode);
	}
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev>)
[[nodiscard]] inline auto sync_data(Dev &&dev) FAST_IO_HERBCEPTIONS_THROWS
{
	return sync(::fast_io::freestanding::forward<Dev>(dev), ::fast_io::tx::durability_mode::data_only);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev>)
[[nodiscard]] inline auto sync_all(Dev &&dev) FAST_IO_HERBCEPTIONS_THROWS
{
	return sync(::fast_io::freestanding::forward<Dev>(dev), ::fast_io::tx::durability_mode::full_metadata);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev>)
[[nodiscard]] inline auto sync_physical(Dev &&dev) FAST_IO_HERBCEPTIONS_THROWS
{
	return sync(::fast_io::freestanding::forward<Dev>(dev), ::fast_io::tx::durability_mode::full_physical);
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev>)
[[nodiscard]] inline auto sync_range(
	Dev &&dev, ::fast_io::intfpos_t offset, ::std::size_t bytes,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::data_only) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	if constexpr (requires(raw_t &r) { ::fast_io::details::positioned_out_normalize(r); } &&
				  ::fast_io::async::details::has_native_posix_sync<
					  ::std::remove_cvref_t<decltype(::fast_io::details::positioned_out_normalize(::std::declval<raw_t &>()))>>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Dev>(dev),
			[offset, bytes, mode](auto &raw) noexcept {
				auto obs{::fast_io::details::positioned_out_normalize(raw)};
				using obs_t = ::std::remove_cvref_t<decltype(obs)>;
				auto const err{offset < 0 ? ::fast_io::async::details::async_region_error_kind::invalid
										  : ::fast_io::async::details::async_region_error_kind::none};
				auto const kind{bytes != 0u ? ::fast_io::tx::durability_to_sync_op(mode, true)
											: ::fast_io::tx::sync_op_kind::none};
				return ::fast_io::async::details::native_posix_sync_awaiter<obs_t>{obs, kind, offset, bytes, err};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return ::fast_io::async::details::async_blocking_sync_range_coro(
			::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)}, offset, bytes, mode);
	}
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto atomic_pwrite_all_bytes(
	Dev &&dev, ::fast_io::intfpos_t offset, ::std::byte const *first, ::std::byte const *last,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_t = ::fast_io::async::details::unwrapped_async_t<Dev>;
	if constexpr (requires(raw_t &r) {
					  async_pwrite_flags_some_define(::fast_io::details::positioned_out_normalize(r), first, ::std::size_t{}, offset, 0u);
				  })
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Dev>(dev),
			[offset, first, last, mode](auto &raw) noexcept {
				auto obs{::fast_io::details::positioned_out_normalize(raw)};
				using obs_t = ::std::remove_cvref_t<decltype(obs)>;
				::std::size_t const n{static_cast<::std::size_t>(last - first)};
				unsigned const rwf{::fast_io::tx::tx_to_rwf_flags(mode, true)};
				auto err{::fast_io::async::details::async_region_error_kind::none};
				if (offset < 0 || n == 0u)
				{
					err = ::fast_io::async::details::async_region_error_kind::invalid;
				}
				using dyn_obs_t = ::fast_io::async::details::dynamic_pwrite_flags_observer<obs_t>;
				return ::fast_io::async::details::native_positioned_io_awaiter<dyn_obs_t, true, true>{
					dyn_obs_t{obs, rwf}, first, n, offset, err};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Dev>(dev))};
		return [cap = ::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)},
				offset, first, last, mode]() mutable FAST_IO_ASYNC_THROWS -> ::fast_io::async::task<void> {
			co_await ::fast_io::async::details::invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
				::fast_io::operations::tx::atomic_pwrite_all_bytes(cap.get(), offset, first, last, mode);
			});
		}();
	}
}

template <typename Dev>
	requires(::fast_io::async::details::has_async_intent<Dev> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<Dev>>)
[[nodiscard]] inline auto atomic_pwrite_all_bytes(
	Dev &&dev, ::fast_io::intfpos_t offset, void const *src, ::std::size_t bytes,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none) FAST_IO_HERBCEPTIONS_THROWS
{
	auto const *const p{static_cast<::std::byte const *>(src)};
	return atomic_pwrite_all_bytes(::fast_io::freestanding::forward<Dev>(dev), offset, p, p + bytes, mode);
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto atomic_rwrite_all_bytes(
	Reg &&reg, ::std::size_t offset, ::std::byte const *first, ::std::byte const *last,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_t = ::fast_io::async::details::unwrapped_async_t<Reg>;
	if constexpr (::fast_io::contiguous_output_region<raw_t>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<Reg>(reg),
			[offset, first, last, mode](auto &raw) noexcept {
				auto fn = [raw_p = __builtin_addressof(raw), offset, first, last, mode]() FAST_IO_ASYNC_THROWS {
					::fast_io::operations::tx::atomic_rwrite_all_bytes(*raw_p, offset, first, last, mode);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<Reg>(reg))};
		return [cap = ::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)},
				offset, first, last, mode]() mutable FAST_IO_ASYNC_THROWS -> ::fast_io::async::task<void> {
			co_await ::fast_io::async::details::invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
				::fast_io::operations::tx::atomic_rwrite_all_bytes(cap.get(), offset, first, last, mode);
			});
		}();
	}
}

template <typename Reg>
	requires(::fast_io::async::details::has_async_intent<Reg> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<Reg>>)
[[nodiscard]] inline auto atomic_rwrite_all_bytes(
	Reg &&reg, ::std::size_t offset, void const *src, ::std::size_t bytes,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none) FAST_IO_HERBCEPTIONS_THROWS
{
	auto const *const p{static_cast<::std::byte const *>(src)};
	return atomic_rwrite_all_bytes(::fast_io::freestanding::forward<Reg>(reg), offset, p, p + bytes, mode);
}

template <typename Alloc, typename OutS>
	requires(::fast_io::async::details::has_async_intent<OutS> &&
			 ::fast_io::stream_output_device<::fast_io::async::details::unwrapped_async_t<OutS>>)
[[nodiscard]] inline ::fast_io::async::task<::std::size_t> commit_batch(
	::fast_io::tx::basic_write_batch<Alloc> &batch, OutS &&out_s,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutS>(out_s))};
	return ::fast_io::async::details::async_commit_batch_stream_coro(
		__builtin_addressof(batch),
		::fast_io::async::details::capture<decltype(raw)>{static_cast<decltype(raw)>(raw)},
		mode);
}

/** @brief Batchable `io_uring` `WriteBatch` WAL commit: seals CRC32C and submits 1 `IORING_OP_WRITE(RWF_DSYNC|RWF_ATOMIC)` SQE! */
template <typename Alloc, typename OutP>
	requires(::fast_io::async::details::has_async_intent<OutP> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline auto pcommit_batch(
	::fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, ::fast_io::intfpos_t offset,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none,
	bool require_torn_safe = false) FAST_IO_HERBCEPTIONS_THROWS
{
	auto const *const p{batch.frame_bytes()};
	::std::size_t const n{batch.frame_size()};
	using raw_t = ::fast_io::async::details::unwrapped_async_t<OutP>;
	if constexpr (requires(raw_t &r) {
					  async_pwrite_flags_some_define(::fast_io::details::positioned_out_normalize(r), p, n, offset, 0u);
				  })
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<OutP>(out_p),
			[p, n, offset, mode, require_torn_safe](auto &raw) noexcept {
				auto obs{::fast_io::details::positioned_out_normalize(raw)};
				using obs_t = ::std::remove_cvref_t<decltype(obs)>;
				unsigned const rwf{::fast_io::tx::tx_to_rwf_flags(mode, require_torn_safe)};
				constexpr ::std::uint_least64_t max_pos{
					static_cast<::std::uint_least64_t>((~::std::uint_least64_t{}) >> 1u)};
				bool const ok_off{offset >= 0 && static_cast<::std::uint_least64_t>(offset) <= max_pos &&
								  n <= max_pos - static_cast<::std::uint_least64_t>(offset)};
				auto const err{offset < 0 ? ::fast_io::async::details::async_region_error_kind::invalid
										  : (!ok_off ? ::fast_io::async::details::async_region_error_kind::overflow
													 : ::fast_io::async::details::async_region_error_kind::none)};
				::fast_io::intfpos_t const nxt{
					ok_off ? static_cast<::fast_io::intfpos_t>(static_cast<::std::uint_least64_t>(offset) + n) : 0};
				using dyn_obs_t = ::fast_io::async::details::dynamic_pwrite_flags_observer<obs_t>;
				using inner_awaiter_t = ::fast_io::async::details::native_positioned_io_awaiter<dyn_obs_t, true, true>;
				return ::fast_io::async::details::positioned_offset_return_awaiter<inner_awaiter_t, ::fast_io::intfpos_t>{
					inner_awaiter_t{dyn_obs_t{obs, rwf}, p, n, offset, err}, nxt};
			});
	}
	else
	{
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutP>(out_p))};
		return ::fast_io::async::details::async_pcommit_batch_blocking_coro(
			p, n, ::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
			offset, mode, require_torn_safe);
	}
}

template <typename Alloc, typename OutR>
	requires(::fast_io::async::details::has_async_intent<OutR> &&
			 ::fast_io::region_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutR>>)
[[nodiscard]] inline auto rcommit_batch(
	::fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, ::std::size_t offset,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::none,
	bool require_torn_safe = false) FAST_IO_HERBCEPTIONS_THROWS
{
	using raw_t = ::fast_io::async::details::unwrapped_async_t<OutR>;
	if constexpr (::fast_io::contiguous_output_region<raw_t>)
	{
		return ::fast_io::async::details::wrap_async_endpoint_awaiter(
			::fast_io::freestanding::forward<OutR>(out_r),
			[b_p = __builtin_addressof(batch), offset, mode, require_torn_safe](auto &raw) noexcept {
				auto fn = [b_p, raw_p = __builtin_addressof(raw), offset, mode, require_torn_safe]() FAST_IO_ASYNC_THROWS {
					return ::fast_io::operations::tx::rcommit_batch(*b_p, *raw_p, offset, mode, require_torn_safe);
				};
				return ::fast_io::async::details::immediate_positioned_region_awaiter<decltype(fn)>{fn};
			});
	}
	else
	{
		auto const *const p{batch.frame_bytes()};
		::std::size_t const n{batch.frame_size()};
		decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutR>(out_r))};
		return [cap = ::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw)),
				p, n, offset, mode, require_torn_safe]() mutable FAST_IO_ASYNC_THROWS -> ::fast_io::async::task<::std::size_t> {
			auto &r{cap.get()};
			::std::size_t const rsize{region_size_define(r)};
			if (!::fast_io::details::region_range_valid(rsize, offset, n)) [[unlikely]]
			{
				::fast_io::details::raise_region_overflow();
			}
			co_await ::fast_io::async::details::invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
				if (require_torn_safe)
				{
					::fast_io::operations::tx::atomic_rwrite_all_bytes(r, offset, p, p + n, mode);
				}
				else
				{
					::fast_io::operations::rwrite_all_bytes(r, offset, p, p + n);
					if (mode != ::fast_io::tx::durability_mode::none)
					{
						::fast_io::operations::tx::sync(r, mode);
					}
				}
			});
			co_return offset + n;
		}();
	}
}

/** @brief Async Zero-Copy Vectored Group-Commit (`IORING_OP_WRITEV(RWF_DSYNC|RWF_ATOMIC)` in 1 single SQE + 1 NVMe flush!). */
template <::std::contiguous_iterator BatchIter, typename OutP>
	requires(::fast_io::async::details::has_async_intent<OutP> &&
			 ::fast_io::positioned_byte_output_device<::fast_io::async::details::unwrapped_async_t<OutP>>)
[[nodiscard]] inline ::fast_io::async::task<::fast_io::intfpos_t> pcommit_batches(
	BatchIter first, BatchIter last, OutP &&out_p, ::fast_io::intfpos_t offset,
	::fast_io::tx::durability_mode mode = ::fast_io::tx::durability_mode::data_only,
	bool require_torn_safe = false) FAST_IO_HERBCEPTIONS_THROWS
{
	decltype(auto) raw{::fast_io::async::details::unwrap_async_operand(::fast_io::freestanding::forward<OutP>(out_p))};
	auto out_cap{::fast_io::async::details::make_capture(static_cast<decltype(raw)>(raw))};
	if (offset < 0) [[unlikely]]
	{
		::fast_io::details::raise_region_invalid();
	}
	::std::size_t const count{static_cast<::std::size_t>(last - first)};
	if (count == 0u)
	{
		if (mode != ::fast_io::tx::durability_mode::none)
		{
			co_await ::fast_io::operations::tx::sync(::fast_io::manipulators::async(out_cap.get()), mode);
		}
		co_return offset;
	}
	::fast_io::operations::tx::details::write_batch_scatter_span<BatchIter, 64u> span{first, last};
	::fast_io::io_scatter_t *const iov{span.iov};
	::std::size_t const total_bytes{span.total_bytes};
	::fast_io::intfpos_t const next_off{::fast_io::details::positioned_offset_add(offset, total_bytes)};
	decltype(auto) obs{::fast_io::details::positioned_out_normalize(out_cap.get())};
	using obs_t = ::std::remove_cvref_t<decltype(obs)>;
	if constexpr (requires {
					  async_scatter_pwrite_flags_some_define(obs, iov, static_cast<unsigned>(count), offset, 0u);
				  })
	{
		if (count <= 1024u) [[likely]]
		{
			unsigned const rwf{::fast_io::tx::tx_to_rwf_flags(mode, require_torn_safe)};
			::fast_io::async::details::activate_scheduler<obs_t>();
			auto req{async_scatter_pwrite_flags_some_define(obs, iov, static_cast<unsigned>(count), offset, rwf)};
			auto const done{co_await req};
			if (done.error.raise != nullptr) [[unlikely]]
			{
				done.error.raise(done.error.code);
			}
			if (done.transferred == total_bytes) [[likely]]
			{
				co_return next_off;
			}
			// Complete any short tail cleanly:
			::std::size_t skip{done.transferred};
			::fast_io::intfpos_t cur_off{offset + static_cast<::fast_io::intfpos_t>(skip)};
			for (::std::size_t i{}; i != count; ++i)
			{
				if (skip >= iov[i].len)
				{
					skip -= iov[i].len;
					continue;
				}
				auto const *f{static_cast<::std::byte const *>(iov[i].base) + skip};
				::std::size_t const rem{iov[i].len - skip};
				skip = 0u;
				co_await ::fast_io::operations::pwrite_all_bytes(
					::fast_io::manipulators::async(out_cap.get()), cur_off, f, f + rem);
				cur_off += static_cast<::fast_io::intfpos_t>(rem);
			}
			if (mode != ::fast_io::tx::durability_mode::none)
			{
				co_await ::fast_io::operations::tx::sync(::fast_io::manipulators::async(out_cap.get()), mode);
			}
			co_return next_off;
		}
	}
	co_await ::fast_io::async::details::invoke_blocking([&]() FAST_IO_ASYNC_THROWS {
		(void)::fast_io::operations::tx::pcommit_batches(first, last, out_cap.get(), offset, mode, require_torn_safe);
	});
	co_return next_off;
}

} // namespace operations::transactional

} // namespace fast_io
