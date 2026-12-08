#include <cassert>
#include <cstddef>
#include <cstdint>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_legacy.h>

namespace
{

// ============================================================================
// 1. Coordinate Lattice (L_coord, <=): 9-Way Simultaneous Pure-Concept Dispatch
//    Zero `&& !` negative constraints anywhere — 100% ISO C++20 subsumption!
// ============================================================================

template <::fast_io::io_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 1;
}
template <::fast_io::positioned_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 2;
}
template <::fast_io::region_mid_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 3;
}
template <::fast_io::task_cur_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 4;
}
template <::fast_io::region_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 5;
}
template <::fast_io::dev_cur_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 6;
}
template <::fast_io::end_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 7;
}
template <::fast_io::region_end_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 8;
}
template <::fast_io::beg_coordinate C>
consteval int rank_coord(C) noexcept
{
	return 9;
}

static_assert(rank_coord(::fast_io::mnp::beg(0)) == 9);
static_assert(rank_coord(::fast_io::mnp::beg(::fast_io::mnp::static_arg<64>)) == 9);
static_assert(rank_coord(::fast_io::fpos(16, ::fast_io::seek_beg)) == 9);
static_assert(rank_coord(::fast_io::mnp::end(-8)) == 8);
static_assert(rank_coord(::fast_io::mnp::end(::fast_io::mnp::static_arg<-8>)) == 8);
static_assert(rank_coord(::fast_io::mnp::end(::fast_io::mnp::static_arg<8>)) == 7);
static_assert(rank_coord(::fast_io::mnp::dev_cur(0)) == 6);
static_assert(rank_coord(::fast_io::mnp::dev_cur(-12)) == 6);
static_assert(rank_coord(::fast_io::fpos(0, ::fast_io::seekdir::beg)) == 5);
static_assert(rank_coord(::fast_io::mnp::task_cur(0)) == 4);
static_assert(rank_coord(::fast_io::mnp::task_cur(-4)) == 4);

// Static-offset orthogonal refinement subsumes `io_coordinate`:
template <::fast_io::io_coordinate C>
consteval int rank_static_coord(C) noexcept
{
	return 1;
}
template <::fast_io::static_offset_coordinate C>
consteval int rank_static_coord(C) noexcept
{
	return 2;
}
template <typename C>
	requires(::fast_io::beg_coordinate<C> && ::fast_io::static_offset_coordinate<C>)
consteval int rank_static_coord(C) noexcept
{
	return 3;
}

static_assert(rank_static_coord(::fast_io::mnp::dev_cur(4)) == 1);
static_assert(rank_static_coord(::fast_io::mnp::task_cur(::fast_io::mnp::static_arg<4>)) == 2);
static_assert(rank_static_coord(::fast_io::mnp::beg(::fast_io::mnp::static_arg<4>)) == 3);
static_assert(rank_static_coord(::fast_io::mnp::static_arg<::fast_io::mnp::beg(4)>) == 3);

// ============================================================================
// 2. Stream (S), Positioned (P), & Region (R) Device Subsumption Witnesses
// ============================================================================

// 2A. Stream Output Chain: device < output_device < stream_output_device < seekable < byte_seekable
template <::fast_io::io::device D>
consteval int rank_stream_out_seek(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::io::output_device D>
consteval int rank_stream_out_seek(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}
template <::fast_io::stream_output_device D>
consteval int rank_stream_out_seek(::fast_io::io_type_t<D>) noexcept
{
	return 3;
}
template <::fast_io::seekable_stream_output_device D>
consteval int rank_stream_out_seek(::fast_io::io_type_t<D>) noexcept
{
	return 4;
}
template <::fast_io::byte_seekable_stream_output_device D>
consteval int rank_stream_out_seek(::fast_io::io_type_t<D>) noexcept
{
	return 5;
}

// 2B. Stream Duplex Diamond: {stream_input_device, stream_output_device} < stream_io_device < seekable_stream_io_device
template <::fast_io::stream_input_device D>
consteval int rank_stream_io(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::stream_output_device D>
consteval int rank_stream_io(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}
template <::fast_io::stream_io_device D>
consteval int rank_stream_io(::fast_io::io_type_t<D>) noexcept
{
	return 3;
}
template <::fast_io::seekable_stream_io_device D>
consteval int rank_stream_io(::fast_io::io_type_t<D>) noexcept
{
	return 4;
}

// 2C. Positioned Output & Duplex Chain
template <::fast_io::positioned_output_device D>
consteval int rank_pos_out(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::positioned_byte_output_device D>
consteval int rank_pos_out(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}
template <::fast_io::vectored_positioned_output_device D>
consteval int rank_pos_out(::fast_io::io_type_t<D>) noexcept
{
	return 3;
}

template <::fast_io::positioned_input_device D>
consteval int rank_pos_io(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::positioned_output_device D>
consteval int rank_pos_io(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}
template <::fast_io::positioned_io_device D>
consteval int rank_pos_io(::fast_io::io_type_t<D>) noexcept
{
	return 3;
}
template <::fast_io::vectored_positioned_io_device D>
consteval int rank_pos_io(::fast_io::io_type_t<D>) noexcept
{
	return 4;
}

// 2D. Region Input / Output / Duplex Chains (including pure-positive `vectored_region_*`)
template <::fast_io::region_size_measurable R>
consteval int rank_reg_in(::fast_io::io_type_t<R>) noexcept
{
	return 1;
}
template <::fast_io::region_input_device R>
consteval int rank_reg_in(::fast_io::io_type_t<R>) noexcept
{
	return 2;
}
template <::fast_io::contiguous_input_region R>
consteval int rank_reg_in(::fast_io::io_type_t<R>) noexcept
{
	return 3;
}
template <::fast_io::padded_input_region R>
consteval int rank_reg_in(::fast_io::io_type_t<R>) noexcept
{
	return 4;
}

template <::fast_io::region_size_measurable R>
consteval int rank_reg_vec_in(::fast_io::io_type_t<R>) noexcept
{
	return 1;
}
template <::fast_io::region_input_device R>
consteval int rank_reg_vec_in(::fast_io::io_type_t<R>) noexcept
{
	return 2;
}
template <::fast_io::vectored_region_input_device R>
consteval int rank_reg_vec_in(::fast_io::io_type_t<R>) noexcept
{
	return 3;
}

template <::fast_io::region_input_device R>
consteval int rank_reg_io(::fast_io::io_type_t<R>) noexcept
{
	return 1;
}
template <::fast_io::region_output_device R>
consteval int rank_reg_io(::fast_io::io_type_t<R>) noexcept
{
	return 2;
}
template <::fast_io::region_io_device R>
consteval int rank_reg_io(::fast_io::io_type_t<R>) noexcept
{
	return 3;
}
template <::fast_io::contiguous_io_region R>
consteval int rank_reg_io(::fast_io::io_type_t<R>) noexcept
{
	return 4;
}

// 2E. Transactional, Async, and Parallel Subsumption Chains
template <::fast_io::positioned_output_device D>
consteval int rank_tx_pos(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::positioned_byte_output_device D>
consteval int rank_tx_pos(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}
template <::fast_io::tx::atomic_positioned_output_device D>
consteval int rank_tx_pos(::fast_io::io_type_t<D>) noexcept
{
	return 3;
}
template <::fast_io::tx::vectored_atomic_positioned_output_device D>
consteval int rank_tx_pos(::fast_io::io_type_t<D>) noexcept
{
	return 4;
}

template <::fast_io::async::awaitable_output D>
consteval int rank_async_out(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::async::native_output D>
consteval int rank_async_out(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}
template <::fast_io::async::kernel_byte_output D>
consteval int rank_async_out(::fast_io::io_type_t<D>) noexcept
{
	return 3;
}

template <::fast_io::async::native_positioned_output D>
consteval int rank_async_pos_out(::fast_io::io_type_t<D>) noexcept
{
	return 1;
}
template <::fast_io::async::native_scatter_positioned_output D>
consteval int rank_async_pos_out(::fast_io::io_type_t<D>) noexcept
{
	return 2;
}

template <::fast_io::parallel::scheduler S>
consteval int rank_par_sched(::fast_io::io_type_t<S>) noexcept
{
	return 1;
}
template <::fast_io::parallel::work_stealing_scheduler S>
consteval int rank_par_sched(::fast_io::io_type_t<S>) noexcept
{
	return 2;
}
template <::fast_io::parallel::locality_affinity_scheduler S>
consteval int rank_par_sched(::fast_io::io_type_t<S>) noexcept
{
	return 3;
}

// ============================================================================
// 3. Synthetic Witnesses for Acyclic CPO DAG (G_CPO) & Non-Cursor-Mutation Law
// ============================================================================

// Witness A:Async-only output handle (models `io::output_device`, NOT `stream_output_device`).
struct async_only_output_witness
{
	using output_char_type = char;
};
inline constexpr async_only_output_witness output_stream_ref_define(async_only_output_witness w) noexcept
{
	return w;
}

// Witness B: Non-seekable stream output (`write` only).
struct nonseekable_stream_out_witness
{
	using output_char_type = char;
};
inline constexpr nonseekable_stream_out_witness output_stream_ref_define(nonseekable_stream_out_witness w) noexcept
{
	return w;
}
[[maybe_unused]] inline constexpr void write_all_bytes_overflow_define(
	nonseekable_stream_out_witness, ::std::byte const *, ::std::byte const *) noexcept
{
}

// Witness C: `(seek + write)` stream WITHOUT `pwrite`!
// Must satisfy `seekable_stream_output_device`, and MUST NOT satisfy `positioned_output_device` or `pwritable`!
struct seek_write_only_stream_witness
{
	using output_char_type = char;
};
inline constexpr seek_write_only_stream_witness output_stream_ref_define(seek_write_only_stream_witness w) noexcept
{
	return w;
}
[[maybe_unused]] inline constexpr void write_all_bytes_overflow_define(
	seek_write_only_stream_witness, ::std::byte const *, ::std::byte const *) noexcept
{
}
[[maybe_unused]] inline constexpr ::fast_io::intfpos_t output_stream_seek_define(
	seek_write_only_stream_witness, ::fast_io::intfpos_t off, ::fast_io::seekdir) noexcept
{
	return off;
}

// Witness D: `(seek + pwrite)` stream WITHOUT `write`!
// Must synthesize `S` from `(seek + P)`, satisfying BOTH `seekable_stream_output_device` AND `positioned_output_device`!
struct seek_pwrite_synthesized_stream_witness
{
	using output_char_type = char;
	::fast_io::intfpos_t cursor{};
	::fast_io::intfpos_t last_pwrite_off{-1};
};
inline constexpr seek_pwrite_synthesized_stream_witness &
output_stream_ref_define(seek_pwrite_synthesized_stream_witness &w) noexcept
{
	return w;
}
inline constexpr ::fast_io::intfpos_t output_stream_seek_bytes_define(
	seek_pwrite_synthesized_stream_witness &w, ::fast_io::intfpos_t off, ::fast_io::seekdir sdir) noexcept
{
	if (sdir == ::fast_io::seekdir::beg)
	{
		w.cursor = off;
	}
	else if (sdir == ::fast_io::seekdir::cur)
	{
		w.cursor += off;
	}
	return w.cursor;
}
inline constexpr ::std::byte const *pwrite_some_bytes_overflow_define(
	seek_pwrite_synthesized_stream_witness &w, ::std::byte const *, ::std::byte const *last,
	::fast_io::intfpos_t off, ::fast_io::seekdir sdir) noexcept
{
	w.last_pwrite_off = (sdir == ::fast_io::seekdir::cur ? (w.cursor + off) : off);
	return last;
}

// Witness E: Pure `P` device (`pwrite` only, NO `seek` and NO `write`, no `output_stream_ref_define`).
struct pure_positioned_only_witness
{
};
[[maybe_unused]] inline constexpr ::std::byte const *pwrite_some_bytes_overflow_define(
	pure_positioned_only_witness &, ::std::byte const *, ::std::byte const *last,
	::fast_io::intfpos_t, ::fast_io::seekdir) noexcept
{
	return last;
}

// Compile-time subsumption & separation assertions:
static_assert(rank_stream_out_seek(::fast_io::io_type<async_only_output_witness>) == 2);
static_assert(rank_stream_out_seek(::fast_io::io_type<nonseekable_stream_out_witness>) == 3);
static_assert(rank_stream_out_seek(::fast_io::io_type<seek_write_only_stream_witness>) == 4);
static_assert(rank_stream_out_seek(::fast_io::io_type<seek_pwrite_synthesized_stream_witness>) == 5);
static_assert(rank_stream_out_seek(::fast_io::io_type<::fast_io::posix_file>) == 5);
static_assert(rank_stream_out_seek(::fast_io::io_type<::fast_io::c_file>) == 5);
static_assert(rank_stream_out_seek(::fast_io::io_type<::fast_io::basic_io_lockable<::fast_io::posix_file>>) == 5);

// Crucial Non-Cursor-Mutation & DAG Acyclicity proof:
static_assert(::fast_io::seekable_stream_output_device<seek_write_only_stream_witness>);
static_assert(!::fast_io::positioned_output_device<seek_write_only_stream_witness>);
static_assert(!::fast_io::operations::decay::defines::pwritable<seek_write_only_stream_witness>);
static_assert(!::fast_io::operations::decay::defines::bytes_pwritable<seek_write_only_stream_witness>);

static_assert(::fast_io::seekable_stream_output_device<seek_pwrite_synthesized_stream_witness>);
static_assert(::fast_io::positioned_output_device<seek_pwrite_synthesized_stream_witness>);
static_assert(::fast_io::operations::decay::defines::pwritable<seek_pwrite_synthesized_stream_witness>);
static_assert(::fast_io::operations::decay::defines::writable<seek_pwrite_synthesized_stream_witness>);

static_assert(::fast_io::positioned_output_device<pure_positioned_only_witness>);
static_assert(!::fast_io::stream_output_device<pure_positioned_only_witness>);
static_assert(!::fast_io::io::device<pure_positioned_only_witness>);

// Mutex-locked `c_file` vs unlocked `c_file_unlocked` & `iobuf_file`:
static_assert(rank_stream_io(::fast_io::io_type<::fast_io::posix_file>) == 4);
static_assert(rank_stream_io(::fast_io::io_type<::fast_io::c_file>) == 4);
static_assert(rank_stream_io(::fast_io::io_type<::fast_io::basic_io_lockable<::fast_io::posix_file>>) == 4);
static_assert(!::fast_io::buffered_stream_output_device<::fast_io::c_file>);
static_assert(::fast_io::buffered_stream_output_device<::fast_io::c_file_unlocked>);
static_assert(::fast_io::buffered_stream_output_device<::fast_io::obuf_file>);
static_assert(::fast_io::buffered_stream_io_device<::fast_io::iobuf_file>);
static_assert(::fast_io::vectored_stream_io_device<::fast_io::posix_file>);
static_assert(::fast_io::vectored_stream_io_device<::fast_io::basic_io_lockable<::fast_io::posix_file>>);

// Positioned, Region, Transactional, Async, and Parallel subsumption ranks on real library types:
static_assert(rank_pos_out(::fast_io::io_type<seek_pwrite_synthesized_stream_witness>) == 2);
static_assert(rank_pos_out(::fast_io::io_type<::fast_io::posix_file>) == 3);
static_assert(rank_pos_io(::fast_io::io_type<::fast_io::posix_file>) == 4);
static_assert(rank_pos_io(::fast_io::io_type<::fast_io::c_file>) == 4);
static_assert(rank_pos_io(::fast_io::io_type<::fast_io::basic_io_lockable<::fast_io::posix_file>>) == 4);

static_assert(rank_reg_in(::fast_io::io_type<::fast_io::basic_file_iregion<::fast_io::posix_io_observer>>) == 2);
static_assert(rank_reg_in(::fast_io::io_type<::fast_io::iregion_view>) == 3);
static_assert(rank_reg_in(::fast_io::io_type<::fast_io::padded_iregion_view>) == 4);
static_assert(rank_reg_vec_in(::fast_io::io_type<::fast_io::iregion_view>) == 2);
static_assert(rank_reg_vec_in(::fast_io::io_type<::fast_io::basic_file_iregion<::fast_io::posix_io_observer>>) == 3);
static_assert(::fast_io::vectored_region_io_device<::fast_io::basic_file_ioregion<::fast_io::posix_io_observer>>);
static_assert(::fast_io::sliceable_io_region<::fast_io::ioregion_view>);
static_assert(rank_reg_io(::fast_io::io_type<::fast_io::iregion_view>) == 1);
static_assert(rank_reg_io(::fast_io::io_type<::fast_io::oregion_view>) == 2);
static_assert(rank_reg_io(::fast_io::io_type<::fast_io::basic_file_ioregion<::fast_io::posix_io_observer>>) == 3);
static_assert(rank_reg_io(::fast_io::io_type<::fast_io::ioregion_view>) == 4);

static_assert(rank_tx_pos(::fast_io::io_type<::fast_io::posix_file>) == 4);
static_assert(rank_async_out(::fast_io::io_type<::fast_io::posix_io_observer>) == 3);
static_assert(rank_async_pos_out(::fast_io::io_type<::fast_io::posix_io_observer>) == 2);
static_assert(rank_par_sched(::fast_io::io_type<::fast_io::parallel::inline_serial_scheduler>) == 3);
static_assert(::fast_io::parallel::deterministic_serial_scheduler<::fast_io::parallel::inline_serial_scheduler>);

} // namespace

int main()
{
	// Runtime verification of `S`-from-`(seek + P)` cursor mutation vs `P` non-cursor-mutation:
	seek_pwrite_synthesized_stream_witness dev{};
	dev.cursor = 40;

	// 1. Positioned (`P`) call via `mnp::dev_cur(8)` resolves at `40 + 8 = 48` and NEVER mutates `dev.cursor`:
	::std::byte const payload[4]{::std::byte{1}, ::std::byte{2}, ::std::byte{3}, ::std::byte{4}};
	::fast_io::operations::pwrite_all_bytes(dev, ::fast_io::mnp::dev_cur(8), payload, payload + 4);
	assert(dev.last_pwrite_off == 48);
	assert(dev.cursor == 40);

	// 2. Stream (`S`) call synthesized from `(seek + P)` writes at `dev.cursor == 40` and advances `dev.cursor` to `44`:
	::fast_io::operations::write_all_bytes(dev, payload, payload + 4);
	assert(dev.last_pwrite_off == 40);
	assert(dev.cursor == 44);

	// 3. Segmented `io::print` with mid-call `mnp::beg` / `mnp::task_cur` works on synthesized seekable stream:
	::fast_io::io::print(dev, ::fast_io::mnp::beg(100), "AB", ::fast_io::mnp::task_cur(6), "CD");
	assert(dev.cursor == 110);
	return 0;
}
