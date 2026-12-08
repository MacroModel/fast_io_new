export namespace fast_io
{

using ::fast_io::fast_terminate;

#if defined(_WIN32) || defined(__CYGWIN__)
using ::fast_io::win32_family;
using ::fast_io::nt_family;

using ::fast_io::basic_nt_family_io_observer;
using ::fast_io::basic_nt_family_file;

using ::fast_io::basic_nt_io_observer;
using ::fast_io::basic_nt_file;

using ::fast_io::nt_io_observer;
using ::fast_io::nt_file;
using ::fast_io::wnt_io_observer;
using ::fast_io::wnt_file;
using ::fast_io::u8nt_io_observer;
using ::fast_io::u8nt_file;
using ::fast_io::u16nt_io_observer;
using ::fast_io::u16nt_file;
using ::fast_io::u32nt_io_observer;
using ::fast_io::u32nt_file;

using ::fast_io::nt_stdin;
using ::fast_io::nt_stdout;
using ::fast_io::nt_stderr;

using ::fast_io::basic_zw_io_observer;
using ::fast_io::basic_zw_file;

using ::fast_io::zw_io_observer;
using ::fast_io::zw_file;
using ::fast_io::wzw_io_observer;
using ::fast_io::wzw_file;
using ::fast_io::u8zw_io_observer;
using ::fast_io::u8zw_file;
using ::fast_io::u16zw_io_observer;
using ::fast_io::u16zw_file;
using ::fast_io::u32zw_io_observer;
using ::fast_io::u32zw_file;

using ::fast_io::zw_stdin;
using ::fast_io::zw_stdout;
using ::fast_io::zw_stderr;

using ::fast_io::basic_win32_family_io_observer;
using ::fast_io::basic_win32_family_file;

using ::fast_io::basic_win32_io_observer;
using ::fast_io::basic_win32_file;

using ::fast_io::win32_io_observer;
using ::fast_io::win32_file;
using ::fast_io::wwin32_io_observer;
using ::fast_io::wwin32_file;
using ::fast_io::u8win32_io_observer;
using ::fast_io::u8win32_file;
using ::fast_io::u16win32_io_observer;
using ::fast_io::u16win32_file;
using ::fast_io::u32win32_io_observer;
using ::fast_io::u32win32_file;

using ::fast_io::win32_stdin;
using ::fast_io::win32_stdout;
using ::fast_io::win32_stderr;

#endif

using ::fast_io::basic_posix_family_io_observer;
using ::fast_io::basic_posix_family_file;

using ::fast_io::posix_io_observer;
using ::fast_io::posix_file;
using ::fast_io::wposix_io_observer;
using ::fast_io::wposix_file;
using ::fast_io::u8posix_io_observer;
using ::fast_io::u8posix_file;
using ::fast_io::u16posix_io_observer;
using ::fast_io::u16posix_file;
using ::fast_io::u32posix_io_observer;
using ::fast_io::u32posix_file;

using ::fast_io::native_file;
using ::fast_io::native_io_observer;
using ::fast_io::wnative_file;
using ::fast_io::wnative_io_observer;
using ::fast_io::u8native_file;
using ::fast_io::u8native_io_observer;
using ::fast_io::u16native_file;
using ::fast_io::u16native_io_observer;
using ::fast_io::u32native_file;
using ::fast_io::u32native_io_observer;

using ::fast_io::at;
using ::fast_io::drt;
using ::fast_io::current;
using ::fast_io::recursive;

using ::fast_io::native_file_loader;
using ::fast_io::native_mmap_options;
using ::fast_io::region_writer_options;
using ::fast_io::allocation_region_file_writer;
using ::fast_io::native_region_file_writer;
#if defined(_WIN32) || defined(__CYGWIN__)
using ::fast_io::nt_family_region_file_writer;
using ::fast_io::nt_region_file_writer;
using ::fast_io::zw_region_file_writer;
using ::fast_io::win32_region_file_writer;
#elif !defined(_WIN32) && !defined(__MSDOS__) && !defined(__wasi__) && !defined(__SINGLE_THREAD__) && __has_include(<pthread.h>)
using ::fast_io::posix_region_file_writer;
#endif
using ::fast_io::basic_file_iregion;
using ::fast_io::basic_file_oregion;
using ::fast_io::basic_file_ioregion;
namespace operations
{
using ::fast_io::operations::establish_file_region;
}
using ::fast_io::contiguous_range_padding_size;

using ::fast_io::in;
using ::fast_io::out;
using ::fast_io::err;
using ::fast_io::u8in;
using ::fast_io::u8out;
using ::fast_io::u8err;

using ::fast_io::posix_stdin;
using ::fast_io::posix_stdout;
using ::fast_io::posix_stderr;

#if(defined(_WIN32) || defined(__CYGWIN__)) || ((!defined(_WIN32) || defined(__WINE__)) && (defined(__CYGWIN__) || (!defined(__NEWLIB__) && !defined(__wasi__))))
using ::fast_io::native_dll_file;
using ::fast_io::dll_mode;
using ::fast_io::dll_load_symbol;
#endif

#if defined(__linux__)
using ::fast_io::system_call;
#endif

using ::fast_io::posix_clock_id;
using ::fast_io::posix_clock_gettime;
using ::fast_io::posix_clock_getres;

using ::fast_io::native_mutex;

#if ((defined(_WIN32) && !defined(__WINE__)) && !defined(__CYGWIN__)) || (defined(__wasi__) && defined(__wasi_thread__)) || (!defined(__SINGLE_THREAD__) && !defined(__NEWLIB__) && !defined(__MSDOS__) && !defined(__DJGPP__) && __has_include(<pthread.h>))
using ::fast_io::native_thread;
#endif

using ::fast_io::native_socklen_t;

namespace this_thread
{
#if ((defined(_WIN32) && !defined(__WINE__)) && !defined(__CYGWIN__)) || (defined(__MSDOS__) || defined(__DJGPP__)) || defined(__wasi__) || (!defined(__SINGLE_THREAD__) && !defined(__NEWLIB__) && !defined(__MSDOS__) && __has_include(<pthread.h>))
using ::fast_io::this_thread::get_id;
using ::fast_io::this_thread::sleep_for;
using ::fast_io::this_thread::sleep_until;
using ::fast_io::this_thread::yield;
#endif
} // namespace this_thread

using ::fast_io::native_readlinkat;
using ::fast_io::native_symlinkat;
using ::fast_io::native_unlinkat;
using ::fast_io::native_renameat;
using ::fast_io::native_mkdirat;
using ::fast_io::native_fstatat;
using ::fast_io::native_at_flags;
using ::fast_io::native_utimensat;
using ::fast_io::native_linkat;

using ::fast_io::posix_accept;
using ::fast_io::posix_connect;
using ::fast_io::posix_bind;
using ::fast_io::posix_listen;

using ::fast_io::begin;
using ::fast_io::end;
using ::fast_io::u8filename;
using ::fast_io::inode_ul64;
using ::fast_io::type;
using ::fast_io::is_dot;

using ::fast_io::status;
using ::fast_io::file_type;
using ::fast_io::posix_file_status;

using ::fast_io::truncate;

using ::fast_io::native_white_hole;
using ::fast_io::native_socket_file;
using ::fast_io::native_socket_io_observer;

using ::fast_io::ipv4;
using ::fast_io::ipv6;

using ::fast_io::native_dns_file;
using ::fast_io::to_ip;
using ::fast_io::to_ip_address;

using ::fast_io::io_kernel;

#if defined(__linux__)
using ::fast_io::fast_exit;
#endif

#if !defined(__AVR__)
#if defined(_WIN32) && !defined(_WIN32_WINDOWS) && !defined(__CYGWIN__) && !defined(__WINE__) && defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
using ::fast_io::positioned_read_request;
using ::fast_io::positioned_write_request;
using ::fast_io::nt_positioned_backend;
using ::fast_io::basic_nt_positioned_file;
using ::fast_io::nt_positioned_file;
using ::fast_io::nt_positioned_output_file;
inline namespace io
{
using ::fast_io::io::pread_batch;
using ::fast_io::io::pwrite_batch;
}
#endif
namespace parallel
{
using ::fast_io::parallel::basic_task_group;
using ::fast_io::parallel::default_backend_ref;
using ::fast_io::parallel::fast_io_parallel;
using ::fast_io::parallel::fast_io_parallel_backend_t;
#if defined(FAST_IO_HAS_OMP_PARALLEL_BACKEND)
using ::fast_io::parallel::omp_parallel;
using ::fast_io::parallel::omp_parallel_backend_t;
#endif
#if defined(FAST_IO_HAS_TBB_PARALLEL_BACKEND)
using ::fast_io::parallel::tbb_parallel;
using ::fast_io::parallel::tbb_parallel_backend_t;
#endif
using ::fast_io::parallel::feeder;
using ::fast_io::parallel::global_scheduler;
using ::fast_io::parallel::has_custom_default_backend;
using ::fast_io::parallel::mpsc_strand_mailbox;
using ::fast_io::parallel::strand_mailbox_drainable;
using ::fast_io::parallel::strand_mailbox_pushable;
using ::fast_io::parallel::reset_default_backend;
using ::fast_io::parallel::scoped_default_backend;
using ::fast_io::parallel::serial_parallel;
using ::fast_io::parallel::set_default_backend;
using ::fast_io::parallel::strand_drain;
using ::fast_io::parallel::strand_push;
using ::fast_io::parallel::striped_counter;
using ::fast_io::parallel::parallel_exclusive_scan;
using ::fast_io::parallel::parallel_find_first;
using ::fast_io::parallel::parallel_for_each;
using ::fast_io::parallel::parallel_for_each_cpo;
using ::fast_io::parallel::parallel_inclusive_scan;
using ::fast_io::parallel::parallel_invoke;
using ::fast_io::parallel::parallel_invoke_cpo;
using ::fast_io::parallel::parallel_merge;
using ::fast_io::parallel::parallel_merge_cpo;
using ::fast_io::parallel::parallel_pipeline;
using ::fast_io::parallel::parallel_prefix_sum;
using ::fast_io::parallel::parallel_sort;
using ::fast_io::parallel::parallel_sort_cpo;
using ::fast_io::parallel::native_hardware_topology;
using ::fast_io::parallel::parallel_qsort;
using ::fast_io::parallel::parallel_timsort;
using ::fast_io::parallel::parallel_transform_reduce;
using ::fast_io::parallel::parallel_transform_reduce_cpo;
using ::fast_io::parallel::task_group;
using ::fast_io::parallel::work_stealing_pool;
#if defined(FAST_IO_HAS_HOSTED_PARALLEL_SCHEDULER)
using ::fast_io::parallel::basic_work_stealing_pool;
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
using ::fast_io::parallel::win32_work_stealing_pool;
using ::fast_io::parallel::win32_work_stealing_pool_9xa;
using ::fast_io::parallel::win32_work_stealing_pool_ntw;
#if !defined(_WIN32_WINDOWS)
using ::fast_io::parallel::nt_work_stealing_pool;
using ::fast_io::parallel::zw_work_stealing_pool;
#endif
#elif !(defined(__wasi__) && defined(_REENTRANT))
using ::fast_io::parallel::posix_work_stealing_pool;
#endif
#endif
#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
using ::fast_io::parallel::schedule_coroutines_batch;
using ::fast_io::parallel::schedule_on;
using ::fast_io::parallel::schedule_on_node;
#endif
} // namespace parallel

namespace async
{
using ::fast_io::async::advance_tick;
using ::fast_io::async::basic_tick_wheel_scheduler;
using ::fast_io::async::coro_frame_slab;
using ::fast_io::async::global_coro_frame_slab;
using ::fast_io::async::schedule_delayed;
using ::fast_io::async::schedule_repeating;
using ::fast_io::async::tick_scheduler_advanceable;
using ::fast_io::async::tick_scheduler_delayable;
using ::fast_io::async::tick_scheduler_repeatable;
using ::fast_io::async::tick_wheel_scheduler;
#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
using ::fast_io::async::detached_fiber;
#endif
} // namespace async

namespace operations
{
using ::fast_io::operations::simd_timsort;
using ::fast_io::operations::simd_vqsort;
} // namespace operations

namespace manipulators
{
using ::fast_io::manipulators::as_bytes;
using ::fast_io::manipulators::region_copy_spec;
using ::fast_io::manipulators::region_relocation_kind;
using ::fast_io::manipulators::region_relocation_patch;
using ::fast_io::manipulators::region_relocated_copy_spec;
using ::fast_io::manipulators::parallel_filter_mode;
using ::fast_io::manipulators::basic_parallel_filter_stage;
using ::fast_io::manipulators::basic_parallel_records_descriptor;
using ::fast_io::manipulators::basic_parallel_range_descriptor;
using ::fast_io::manipulators::basic_parallel_scatter_descriptor;
using ::fast_io::manipulators::basic_parallel_relocated_scatter_descriptor;
using ::fast_io::manipulators::basic_parallel_fill_descriptor;
using ::fast_io::manipulators::basic_parallel_lines_descriptor;
using ::fast_io::manipulators::basic_parallel_lines_ordered_descriptor;
using ::fast_io::manipulators::basic_parallel_chunks_descriptor;
using ::fast_io::manipulators::basic_parallel_feeder_print_descriptor;
using ::fast_io::manipulators::basic_parallel_transcode_descriptor;
using ::fast_io::manipulators::basic_parallel_pipeline_3stage_descriptor;
using ::fast_io::manipulators::basic_parallel_pipeline_emit_descriptor;
using ::fast_io::manipulators::basic_parallel_scan_pipeline_descriptor;
using ::fast_io::manipulators::parallel_chunks;
using ::fast_io::manipulators::parallel_feeder_print;
using ::fast_io::manipulators::parallel_fill;
using ::fast_io::manipulators::parallel_lines;
using ::fast_io::manipulators::parallel_lines_ordered;
using ::fast_io::manipulators::parallel_pipeline;
using ::fast_io::manipulators::parallel_scan_pipeline;
using ::fast_io::manipulators::parallel_range;
using ::fast_io::manipulators::parallel_records;
using ::fast_io::manipulators::parallel_scatter;
using ::fast_io::manipulators::parallel_relocated_scatter;
using ::fast_io::manipulators::parallel_stage;
using ::fast_io::manipulators::parallel_transcode;
using ::fast_io::manipulators::serial_in_order;
using ::fast_io::manipulators::serial_out_of_order;
} // namespace manipulators

#if !defined(__clang__)
using ::fast_io::atomic_write_granularity_define;
using ::fast_io::device_sync_define;
using ::fast_io::device_sync_range_define;
using ::fast_io::atomic_pwrite_all_bytes_define;
using ::fast_io::scatter_atomic_pwrite_all_bytes_define;
using ::fast_io::durable_pwrite_all_bytes_define;
using ::fast_io::durable_scatter_pwrite_all_bytes_define;
#endif
#endif
} // namespace fast_io
