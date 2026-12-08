export namespace fast_io
{
using ::fast_io::basic_io_scatter_t;
using ::fast_io::borrowed_terminal_input;
using ::fast_io::char_literal_v;
using ::fast_io::pr_rsv_size;
using ::fast_io::pr_rsv_to_iterator_unchecked;

using ::fast_io::io_alias_type_t;
using ::fast_io::io_temp_t;
using ::fast_io::io_temp;

using ::fast_io::io_reserve_type_t;
using ::fast_io::io_reserve_type;
using ::fast_io::print_alias_define;
using ::fast_io::print_reserve_size;
using ::fast_io::print_reserve_define;
using ::fast_io::print_define_internal_shift;

using ::fast_io::print_scatter_define;

using ::fast_io::scan_contiguous_define;
using ::fast_io::scan_context_type;
using ::fast_io::scan_context_define;
using ::fast_io::scan_context_eof_define;

using ::fast_io::unreachable;
using ::fast_io::noexcept_call;

using ::fast_io::little_endian;
using ::fast_io::big_endian;
using ::fast_io::byte_swap;

using ::fast_io::error;
using ::fast_io::error_type_t;
using ::fast_io::error_type;
using ::fast_io::error_domain;
using ::fast_io::is_domain;
using ::fast_io::to_code;
using ::fast_io::throw_parse_code;
using ::fast_io::parse_domain_value;

using ::fast_io::cstr_len;
using ::fast_io::cstr_nlen;

using ::fast_io::parse_code;

using ::fast_io::io_dup;
using ::fast_io::open_mode;

using ::fast_io::basic_io_lockable;
using ::fast_io::basic_io_lockable_nonmovable;

using ::fast_io::make_itranscoder;
using ::fast_io::make_otranscoder;
using ::fast_io::make_iotranscoder;
using ::fast_io::transcode_buffer_capacity;
using ::fast_io::transcode_stage_projection;
using ::fast_io::transcode_stage_witness;
using ::fast_io::transcode_stage_composition_t;
using ::fast_io::composable_transcode_stages;
using ::fast_io::basic_transcode_endpoint;
inline namespace io
{
using ::fast_io::io::to_lf;
using ::fast_io::io::to_cr;
using ::fast_io::io::to_crlf;
} // namespace io
using ::fast_io::transcoder;
using ::fast_io::bounded_transcoder;
using ::fast_io::transcode_input_window;
using ::fast_io::transcode_output_window;
using ::fast_io::duplex_protocol_engine;
using ::fast_io::output_stream_publishable;
using ::fast_io::transcode_phase;
using ::fast_io::transcode_buffer_sizes;
using ::fast_io::transcode_buffer_sizes_provider;
using ::fast_io::transcode_reserve_t;
using ::fast_io::transcode_step_status;
using ::fast_io::transcode_drain_status;
using ::fast_io::basic_transcode_process_result;
using ::fast_io::basic_transcode_drain_result;

namespace transcoders
{
using ::fast_io::transcoders::eol_scheme;
using ::fast_io::transcoders::basic_eol;
using ::fast_io::transcoders::lf_to_crlf;
using ::fast_io::transcoders::crlf_to_lf;
using ::fast_io::transcoders::crlf_to_cr;
using ::fast_io::transcoders::cr_to_lf;
using ::fast_io::transcoders::lf_to_cr;
using ::fast_io::transcoders::cr_to_crlf;
using ::fast_io::transcoders::to_lf;
using ::fast_io::transcoders::to_cr;
using ::fast_io::transcoders::to_crlf;
using ::fast_io::transcoders::wlf_to_crlf;
using ::fast_io::transcoders::wcrlf_to_lf;
using ::fast_io::transcoders::u8lf_to_crlf;
using ::fast_io::transcoders::u8crlf_to_lf;
using ::fast_io::transcoders::u16lf_to_crlf;
using ::fast_io::transcoders::u16crlf_to_lf;
using ::fast_io::transcoders::u32lf_to_crlf;
using ::fast_io::transcoders::u32crlf_to_lf;
#if !defined(__clang__)
using ::fast_io::transcoders::transcode_process_define;
using ::fast_io::transcoders::transcode_sync_flush_define;
using ::fast_io::transcoders::transcode_finish_define;
using ::fast_io::transcoders::transcode_min_output_size_define;
using ::fast_io::transcoders::transcode_output_prefixes_define;
using ::fast_io::transcoders::transcode_sync_boundary_define;
using ::fast_io::transcoders::transcode_max_expansion_define;
using ::fast_io::transcoders::transcode_fresh_engine_define;
#endif
} // namespace transcoders

using ::fast_io::basic_ibuffer_view;
using ::fast_io::basic_ibuffer_view_ref;
using ::fast_io::basic_obuffer_view;
using ::fast_io::basic_obuffer_view_ref;

using ::fast_io::basic_iregion_view;
using ::fast_io::basic_padded_iregion_view;
using ::fast_io::basic_oregion_view;
using ::fast_io::basic_ioregion_view;
using ::fast_io::iregion_view;
using ::fast_io::oregion_view;
using ::fast_io::ioregion_view;
using ::fast_io::padded_iregion_view;
using ::fast_io::wiregion_view;
using ::fast_io::woregion_view;
using ::fast_io::wioregion_view;
using ::fast_io::wpadded_iregion_view;
using ::fast_io::u8iregion_view;
using ::fast_io::u8oregion_view;
using ::fast_io::u8ioregion_view;
using ::fast_io::u8padded_iregion_view;
using ::fast_io::u16iregion_view;
using ::fast_io::u16oregion_view;
using ::fast_io::u16ioregion_view;
using ::fast_io::u16padded_iregion_view;
using ::fast_io::u32iregion_view;
using ::fast_io::u32oregion_view;
using ::fast_io::u32ioregion_view;
using ::fast_io::u32padded_iregion_view;
using ::fast_io::byte_iregion_view;
using ::fast_io::byte_oregion_view;
using ::fast_io::byte_ioregion_view;
using ::fast_io::byte_padded_iregion_view;
using ::fast_io::region_cache_policy;
using ::fast_io::positioned_transcode_result;
using ::fast_io::region_transcode_result;
using ::fast_io::transmit_result;
using ::fast_io::seekdir_constant;
using ::fast_io::seek_beg_t;
using ::fast_io::seek_cur_t;
using ::fast_io::seek_dev_cur_t;
using ::fast_io::seek_end_t;
using ::fast_io::seek_task_cur_t;
using ::fast_io::seek_beg;
using ::fast_io::seek_cur;
using ::fast_io::seek_dev_cur;
using ::fast_io::seek_end;
using ::fast_io::seek_task_cur;
using ::fast_io::seekdir_constant_carrier;
using ::fast_io::positioned_seekdir_anchor;
using ::fast_io::region_seekdir_anchor;
using ::fast_io::integral_offset_constant_carrier;
using ::fast_io::io_offset_value;
using ::fast_io::basic_io_fpos;
using ::fast_io::basic_task_cur_fpos;
using ::fast_io::io_fpos;
using ::fast_io::positioned_io_fpos;
using ::fast_io::region_io_fpos;
using ::fast_io::task_cur_io_fpos;
using ::fast_io::io_coordinate;
using ::fast_io::task_cur_coordinate;
using ::fast_io::positioned_coordinate;
using ::fast_io::region_coordinate;
using ::fast_io::region_mid_coordinate;
using ::fast_io::beg_coordinate;
using ::fast_io::dev_cur_coordinate;
using ::fast_io::end_coordinate;
using ::fast_io::region_end_coordinate;
using ::fast_io::static_offset_coordinate;
using ::fast_io::loose_seekdir_anchor_arg;
using ::fast_io::fpos;
using ::fast_io::stream_input_device;
using ::fast_io::stream_output_device;
using ::fast_io::stream_io_device;
using ::fast_io::buffered_stream_input_device;
using ::fast_io::buffered_stream_output_device;
using ::fast_io::buffered_stream_io_device;
using ::fast_io::byte_seekable_stream_input_device;
using ::fast_io::element_seekable_stream_input_device;
using ::fast_io::seekable_stream_input_device;
using ::fast_io::byte_seekable_stream_output_device;
using ::fast_io::element_seekable_stream_output_device;
using ::fast_io::seekable_stream_output_device;
using ::fast_io::seekable_stream_io_device;
using ::fast_io::vectored_stream_input_device;
using ::fast_io::vectored_stream_output_device;
using ::fast_io::vectored_stream_io_device;
using ::fast_io::positioned_input_device;
using ::fast_io::positioned_output_device;
using ::fast_io::positioned_io_device;
using ::fast_io::positioned_byte_input_device;
using ::fast_io::positioned_byte_output_device;
using ::fast_io::positioned_char_input_device;
using ::fast_io::positioned_char_output_device;
using ::fast_io::region_size_measurable;
using ::fast_io::region_input_device;
using ::fast_io::region_output_device;
using ::fast_io::region_io_device;
using ::fast_io::region_byte_input_device;
using ::fast_io::region_byte_output_device;
using ::fast_io::vectored_positioned_input_device;
using ::fast_io::vectored_positioned_output_device;
using ::fast_io::vectored_positioned_io_device;
using ::fast_io::vectored_region_input_device;
using ::fast_io::vectored_region_output_device;
using ::fast_io::vectored_region_io_device;
using ::fast_io::direct_transcodable_region_pair;
using ::fast_io::zero_copy_file_range_transmit_observer;
using ::fast_io::transmit_src_pos_t;
using ::fast_io::transmit_dst_pos_t;
using ::fast_io::transmit_transfer_bytes_t;
using ::fast_io::transmit_transfer_eof_t;
using ::fast_io::transmit_transfer_eof;
using ::fast_io::transmit_segment_desc_t;
using ::fast_io::transmit_transcode_via_t;
using ::fast_io::transmit_src_pos_control;
using ::fast_io::transmit_dst_pos_control;
using ::fast_io::transmit_transfer_bytes_control;
using ::fast_io::transmit_transfer_eof_control;
using ::fast_io::transmit_segment_control;
using ::fast_io::transmit_transcode_control;
using ::fast_io::transmit_mnp_control;
using ::fast_io::contiguous_input_region;
using ::fast_io::contiguous_output_region;
using ::fast_io::contiguous_io_region;
using ::fast_io::padded_input_region;
using ::fast_io::cache_temporal_output_region;
using ::fast_io::commit_capable_region;
using ::fast_io::sliceable_input_region;
using ::fast_io::sliceable_output_region;
using ::fast_io::sliceable_io_region;
using ::fast_io::region_block_transcoder;
using ::fast_io::boundary_synchronizable_transcoder;
using ::fast_io::exact_two_pass_transcoder;
using ::fast_io::simd_sortable_value;
using ::fast_io::cache_topology_provider;
using ::fast_io::numa_allocator_device;
using ::fast_io::region_sequence_source;
using ::fast_io::ibuffer_view;
using ::fast_io::wibuffer_view;
using ::fast_io::u8ibuffer_view;
using ::fast_io::u16ibuffer_view;
using ::fast_io::u32ibuffer_view;
using ::fast_io::obuffer_view;
using ::fast_io::wobuffer_view;
using ::fast_io::u8obuffer_view;
using ::fast_io::u16obuffer_view;
using ::fast_io::u32obuffer_view;

#if !defined(__clang__) // The gcc and msvc module does not support non-exported functions adl matching
using ::fast_io::input_stream_ref_define;
using ::fast_io::output_stream_ref_define;
using ::fast_io::io_stream_ref_define;

using ::fast_io::input_decorators_ref_define;
using ::fast_io::output_decorators_ref_define;
// using ::fast_io::io_decorators_ref_define;

using ::fast_io::ibuffer_begin;
using ::fast_io::ibuffer_curr;
using ::fast_io::ibuffer_end;
using ::fast_io::ibuffer_set_curr;
// using ::fast_io::status_scan_define;
using ::fast_io::read_some_underflow_define;
// using ::fast_io::read_all_underflow_define;
using ::fast_io::read_some_bytes_underflow_define;
#ifdef _WIN32
using ::fast_io::read_all_bytes_underflow_define;
#endif
using ::fast_io::scatter_read_some_bytes_underflow_define;
// using ::fast_io::scatter_read_all_bytes_underflow_define;
// using ::fast_io::ibuffer_underflow_never_define;
using ::fast_io::pread_some_bytes_underflow_define;
// using ::fast_io::pread_all_bytes_underflow_define;
using ::fast_io::scatter_pread_some_bytes_underflow_define;
// using ::fast_io::scatter_pread_all_bytes_underflow_define;
using ::fast_io::pread_some_underflow_define;
using ::fast_io::pread_all_underflow_define;
using ::fast_io::ibuffer_minimum_size_define;
using ::fast_io::ibuffer_minimum_size_underflow_all_prepare_define;
// using ::fast_io::input_stream_mutex_ref_define;
// using ::fast_io::output_stream_mutex_ref_define;
using ::fast_io::io_stream_mutex_ref_define;
using ::fast_io::input_stream_unlocked_ref_define;
using ::fast_io::output_stream_unlocked_ref_define;
using ::fast_io::io_stream_unlocked_ref_define;
using ::fast_io::obuffer_begin;
using ::fast_io::obuffer_curr;
using ::fast_io::obuffer_end;
using ::fast_io::obuffer_set_curr;
// using ::fast_io::status_print_define;
using ::fast_io::write_some_overflow_define;
using ::fast_io::write_all_overflow_define;
using ::fast_io::write_some_bytes_overflow_define;
using ::fast_io::write_all_bytes_overflow_define;
using ::fast_io::scatter_write_some_bytes_overflow_define;
#ifdef _WIN32
using ::fast_io::scatter_write_all_bytes_overflow_define;
#endif
// using ::fast_io::obuffer_overflow_never_define;
// using ::fast_io::output_stream_char_put_overflow_define;
using ::fast_io::pwrite_some_bytes_overflow_define;
using ::fast_io::pwrite_all_bytes_overflow_define;
using ::fast_io::scatter_pwrite_some_bytes_overflow_define;
// using ::fast_io::scatter_pwrite_all_bytes_overflow_define;
using ::fast_io::pwrite_some_overflow_define;
using ::fast_io::pwrite_all_overflow_define;
// using ::fast_io::obuffer_is_line_buffering_define;
using ::fast_io::output_stream_buffer_flush_define;
using ::fast_io::io_stream_buffer_flush_define;
using ::fast_io::output_checkpoint_define;
using ::fast_io::output_rollback_define;
using ::fast_io::region_persist_define;
using ::fast_io::region_size_define;
using ::fast_io::region_input_data_define;
using ::fast_io::region_output_data_define;
using ::fast_io::region_input_padding_define;
using ::fast_io::region_read_some_bytes_define;
using ::fast_io::region_write_some_bytes_define;
using ::fast_io::transcode_process_define;
using ::fast_io::transcode_sync_flush_define;
using ::fast_io::transcode_finish_define;
using ::fast_io::transcode_min_output_size_define;
using ::fast_io::transcode_max_output_size_define;
using ::fast_io::transcode_preferred_buffer_sizes_define;
using ::fast_io::transcode_ref_value_transport_safe_define;
using ::fast_io::transcode_byte_window_define;
using ::fast_io::input_stream_drain_and_finish_define;
using ::fast_io::input_stream_require_secure_clear_define;
using ::fast_io::output_stream_require_secure_clear_define;
#endif

namespace manipulators
{

using ::fast_io::manipulators::print_alias_define;
using ::fast_io::manipulators::print_reserve_size;
using ::fast_io::manipulators::print_reserve_define;

using ::fast_io::manipulators::scalar_placement;
using ::fast_io::manipulators::floating_format;
using ::fast_io::manipulators::lc_time_flag;
using ::fast_io::manipulators::percentage_flag;

using ::fast_io::manipulators::ip_flags;
using ::fast_io::manipulators::ip_default_flags;
using ::fast_io::manipulators::ip_default_inaddr_flags;
using ::fast_io::manipulators::ip_manip_t;
using ::fast_io::manipulators::ip_scan_manip_t;
using ::fast_io::manipulators::ip_scan_default_flags;
using ::fast_io::manipulators::ip_scan_default_inaddr_flags;

using ::fast_io::manipulators::scalar_flags;
using ::fast_io::manipulators::integral_default_scalar_flags;
using ::fast_io::manipulators::floating_point_default_scalar_flags;
using ::fast_io::manipulators::address_default_scalar_flags;
using ::fast_io::manipulators::scalar_manip_t;

using ::fast_io::manipulators::member_function_pointer_holder_t;
using ::fast_io::manipulators::whole_get_t;

using ::fast_io::manipulators::leb128_get;
using ::fast_io::manipulators::leb128_put;

using ::fast_io::manipulators::boolalpha;

using ::fast_io::manipulators::fieldptrvw;
using ::fast_io::manipulators::pointervw;
using ::fast_io::manipulators::handlevw;
using ::fast_io::manipulators::methodvw;
using ::fast_io::manipulators::addrvw;
using ::fast_io::manipulators::dfvw;

using ::fast_io::manipulators::os_c_str;
using ::fast_io::manipulators::os_c_str_carr;

using ::fast_io::manipulators::rgvw;

using ::fast_io::manipulators::cond;

using ::fast_io::manipulators::code_cvt;
using ::fast_io::manipulators::code_cvt_os_c_str;
using ::fast_io::manipulators::os_c_str_null_terminated;
using ::fast_io::manipulators::os_c_str_null_terminated_carr;
using ::fast_io::manipulators::os_c_str_or_nullptr;
using ::fast_io::manipulators::os_c_str_with_known_size;

using ::fast_io::manipulators::base_get;
using ::fast_io::manipulators::base;
using ::fast_io::manipulators::bin;
using ::fast_io::manipulators::bin0b;
using ::fast_io::manipulators::oct;
using ::fast_io::manipulators::oct0;
using ::fast_io::manipulators::oct0o;
using ::fast_io::manipulators::dec;
using ::fast_io::manipulators::hex;
using ::fast_io::manipulators::hexupper;
using ::fast_io::manipulators::hex0x;
using ::fast_io::manipulators::hex0xupper;

using ::fast_io::manipulators::decimal;
using ::fast_io::manipulators::general;
using ::fast_io::manipulators::fixed;
using ::fast_io::manipulators::scientific;
using ::fast_io::manipulators::hexfloat;
using ::fast_io::manipulators::hexfloat0x;

using ::fast_io::manipulators::comma_decimal;
using ::fast_io::manipulators::comma_general;
using ::fast_io::manipulators::comma_fixed;
using ::fast_io::manipulators::comma_scientific;
using ::fast_io::manipulators::comma_hexfloat;
using ::fast_io::manipulators::comma_hexfloat0x;

using ::fast_io::manipulators::width;
using ::fast_io::manipulators::left;
using ::fast_io::manipulators::middle;
using ::fast_io::manipulators::right;
using ::fast_io::manipulators::internal;

using ::fast_io::manipulators::bitfieldvw;

using ::fast_io::manipulators::ip_generic;
using ::fast_io::manipulators::cur_src_loc;
using ::fast_io::manipulators::ip_scan_generic;
using ::fast_io::manipulators::strvw;

using ::fast_io::manipulators::dec_get;
using ::fast_io::manipulators::oct_get;
using ::fast_io::manipulators::oct0_get;
using ::fast_io::manipulators::oct0o_get;
using ::fast_io::manipulators::bin_get;
using ::fast_io::manipulators::bin0b_get;
using ::fast_io::manipulators::hex0x_get;
using ::fast_io::manipulators::hexfloat_get;
using ::fast_io::manipulators::hexfloat0x_get;
using ::fast_io::manipulators::basic_parallel_enter_marker;
using ::fast_io::manipulators::parallel_enter;
using ::fast_io::manipulators::parallel_global_enter;
using ::fast_io::manipulators::basic_parallel_hint;
using ::fast_io::manipulators::parallel;
using ::fast_io::manipulators::parallel_static;
using ::fast_io::manipulators::parallel_affinity;
using ::fast_io::manipulators::parallel_numa;
using ::fast_io::manipulators::parallel_streaming;
using ::fast_io::manipulators::parallel_grained;
using ::fast_io::manipulators::basic_static_string;
using ::fast_io::manipulators::static_argument_constant;
using ::fast_io::manipulators::static_arg_t;
using ::fast_io::manipulators::static_named_arg_t;
using ::fast_io::manipulators::static_arg;
using ::fast_io::manipulators::fpos;
using ::fast_io::manipulators::beg;
using ::fast_io::manipulators::cur;
using ::fast_io::manipulators::dev_cur;
using ::fast_io::manipulators::task_cur;
using ::fast_io::manipulators::end;
using ::fast_io::manipulators::seek_beg;
using ::fast_io::manipulators::seek_dev_cur;
using ::fast_io::manipulators::seek_end;
using ::fast_io::manipulators::seek_task_cur;
using ::fast_io::manipulators::transmit_transfer_eof;
using ::fast_io::manipulators::transfer_eof;
using ::fast_io::manipulators::src_pos;
using ::fast_io::manipulators::dst_pos;
using ::fast_io::manipulators::transfer_bytes;
using ::fast_io::manipulators::transmit_seg;
using ::fast_io::manipulators::transmit_eof_seg;
using ::fast_io::manipulators::transcode_via;

namespace transactional
{
using ::fast_io::manipulators::transactional::atomic_record;
using ::fast_io::manipulators::transactional::torn_safe;
using ::fast_io::manipulators::transactional::durable;
using ::fast_io::manipulators::transactional::dsync;
using ::fast_io::manipulators::transactional::fsync;
using ::fast_io::manipulators::transactional::fullfsync;
using ::fast_io::manipulators::transactional::persist;
} // namespace transactional

namespace tx = transactional;
} // namespace manipulators

namespace char_category
{
using ::fast_io::char_category::is_c_digit;
using ::fast_io::char_category::is_dos_file_invalid_character;
} // namespace char_category

namespace parallel
{
using ::fast_io::parallel::absorbable_sink;
using ::fast_io::parallel::affinity_partitioner;
using ::fast_io::parallel::annotated_operand;
using ::fast_io::parallel::cache_numa_topology;
using ::fast_io::parallel::default_scheduler_tag;
using ::fast_io::parallel::io_options;
using ::fast_io::parallel::transcode_absorbable_sink;
using ::fast_io::parallel::backend;
using ::fast_io::parallel::blocked_range;
using ::fast_io::parallel::deterministic_serial_scheduler;
using ::fast_io::parallel::executor_ref;
using ::fast_io::parallel::inline_serial_scheduler;
using ::fast_io::parallel::locality_affinity_scheduler;
using ::fast_io::parallel::make_executor_ref;
using ::fast_io::parallel::parallel_for;
using ::fast_io::parallel::parallel_for_cpo;
using ::fast_io::parallel::parallel_reduce;
using ::fast_io::parallel::parallel_reduce_cpo;
using ::fast_io::parallel::parallel_submit;
using ::fast_io::parallel::parallel_wait;
using ::fast_io::parallel::range_leaf_fn;
using ::fast_io::parallel::schedule_kind;
using ::fast_io::parallel::scheduler;
using ::fast_io::parallel::scheduler_concurrency;
using ::fast_io::parallel::scheduler_is_single_threaded;
using ::fast_io::parallel::scheduler_worker_index;
using ::fast_io::parallel::splittable_range;
using ::fast_io::parallel::task_kind;
using ::fast_io::parallel::task_leaf_fn;
using ::fast_io::parallel::wait_token;
using ::fast_io::parallel::work_stealing_scheduler;
} // namespace parallel

namespace mnp = manipulators;

namespace operations
{
using ::fast_io::operations::write_all;
using ::fast_io::operations::write_all_bytes;
using ::fast_io::operations::write_some;
using ::fast_io::operations::write_some_bytes;
using ::fast_io::operations::pwrite_all;
using ::fast_io::operations::pwrite_all_bytes;
using ::fast_io::operations::pwrite_some;
using ::fast_io::operations::pwrite_some_bytes;
using ::fast_io::operations::scatter_write_all;
using ::fast_io::operations::scatter_write_all_bytes;
using ::fast_io::operations::scatter_write_some;
using ::fast_io::operations::scatter_write_some_bytes;
using ::fast_io::operations::scatter_pwrite_all;
using ::fast_io::operations::scatter_pwrite_all_bytes;
using ::fast_io::operations::scatter_pwrite_some;
using ::fast_io::operations::scatter_pwrite_some_bytes;
using ::fast_io::operations::write_some_span;
using ::fast_io::operations::write_all_span;
using ::fast_io::operations::write_some_bytes_span;
using ::fast_io::operations::write_all_bytes_span;
using ::fast_io::operations::scatter_write_some_span;
using ::fast_io::operations::scatter_write_all_span;
using ::fast_io::operations::scatter_write_some_bytes_span;
using ::fast_io::operations::scatter_write_all_bytes_span;
using ::fast_io::operations::pwrite_some_span;
using ::fast_io::operations::pwrite_all_span;
using ::fast_io::operations::pwrite_some_bytes_span;
using ::fast_io::operations::pwrite_all_bytes_span;
using ::fast_io::operations::scatter_pwrite_some_span;
using ::fast_io::operations::scatter_pwrite_all_span;
using ::fast_io::operations::scatter_pwrite_some_bytes_span;
using ::fast_io::operations::scatter_pwrite_all_bytes_span;

using ::fast_io::operations::read_all;
using ::fast_io::operations::read_all_bytes;
using ::fast_io::operations::read_some;
using ::fast_io::operations::read_some_bytes;
using ::fast_io::operations::pread_all;
using ::fast_io::operations::pread_all_bytes;
using ::fast_io::operations::pread_some;
using ::fast_io::operations::pread_some_bytes;
using ::fast_io::operations::scatter_read_all;
using ::fast_io::operations::scatter_read_all_bytes;
using ::fast_io::operations::scatter_read_some;
using ::fast_io::operations::scatter_read_some_bytes;
using ::fast_io::operations::scatter_pread_all;
using ::fast_io::operations::scatter_pread_all_bytes;
using ::fast_io::operations::scatter_pread_some;
using ::fast_io::operations::scatter_pread_some_bytes;
using ::fast_io::operations::read_some_span;
using ::fast_io::operations::read_all_span;
using ::fast_io::operations::read_some_bytes_span;
using ::fast_io::operations::read_all_bytes_span;
using ::fast_io::operations::scatter_read_some_span;
using ::fast_io::operations::scatter_read_all_span;
using ::fast_io::operations::scatter_read_some_bytes_span;
using ::fast_io::operations::scatter_read_all_bytes_span;
using ::fast_io::operations::pread_some_span;
using ::fast_io::operations::pread_all_span;
using ::fast_io::operations::pread_some_bytes_span;
using ::fast_io::operations::pread_all_bytes_span;
using ::fast_io::operations::scatter_pread_some_span;
using ::fast_io::operations::scatter_pread_all_span;
using ::fast_io::operations::scatter_pread_some_bytes_span;
using ::fast_io::operations::scatter_pread_all_bytes_span;

using ::fast_io::operations::pfill;
using ::fast_io::operations::ptranscode;

using ::fast_io::operations::iregion;
using ::fast_io::operations::padded_iregion;
using ::fast_io::operations::oregion;
using ::fast_io::operations::ioregion;
using ::fast_io::operations::subregion;
using ::fast_io::operations::commit;

using ::fast_io::operations::rread_some;
using ::fast_io::operations::rread_some_bytes;
using ::fast_io::operations::rread_all;
using ::fast_io::operations::rread_all_bytes;
using ::fast_io::operations::rread_some_span;
using ::fast_io::operations::rread_all_span;
using ::fast_io::operations::rread_some_bytes_span;
using ::fast_io::operations::rread_all_bytes_span;
using ::fast_io::operations::rwrite_some;
using ::fast_io::operations::rwrite_some_bytes;
using ::fast_io::operations::rwrite_all;
using ::fast_io::operations::rwrite_all_bytes;
using ::fast_io::operations::rwrite_some_span;
using ::fast_io::operations::rwrite_all_span;
using ::fast_io::operations::rwrite_some_bytes_span;
using ::fast_io::operations::rwrite_all_bytes_span;
using ::fast_io::operations::scatter_rread_some_bytes;
using ::fast_io::operations::scatter_rread_all_bytes;
using ::fast_io::operations::scatter_rwrite_some_bytes;
using ::fast_io::operations::scatter_rwrite_all_bytes;
using ::fast_io::operations::rfill;
using ::fast_io::operations::rtranscode;

using ::fast_io::operations::transmit_until_eof;
using ::fast_io::operations::transmit_bytes_until_eof;
using ::fast_io::operations::transmit_some;
using ::fast_io::operations::transmit_bytes_some;
using ::fast_io::operations::transmit_all;
using ::fast_io::operations::transmit_bytes_all;
using ::fast_io::operations::sptransmit;
using ::fast_io::operations::sptransmit_some;
using ::fast_io::operations::sptransmit_all;
using ::fast_io::operations::srtransmit;
using ::fast_io::operations::srtransmit_some;
using ::fast_io::operations::srtransmit_all;
using ::fast_io::operations::pstransmit;
using ::fast_io::operations::pstransmit_some;
using ::fast_io::operations::pstransmit_all;
using ::fast_io::operations::pptransmit;
using ::fast_io::operations::pptransmit_some;
using ::fast_io::operations::pptransmit_all;
using ::fast_io::operations::prtransmit;
using ::fast_io::operations::prtransmit_some;
using ::fast_io::operations::prtransmit_all;
using ::fast_io::operations::rstransmit;
using ::fast_io::operations::rstransmit_some;
using ::fast_io::operations::rstransmit_all;
using ::fast_io::operations::rptransmit;
using ::fast_io::operations::rptransmit_some;
using ::fast_io::operations::rptransmit_all;
using ::fast_io::operations::rrtransmit;
using ::fast_io::operations::rrtransmit_some;
using ::fast_io::operations::rrtransmit_all;

using ::fast_io::operations::input_stream_ref;
using ::fast_io::operations::output_stream_ref;
using ::fast_io::operations::io_stream_ref;

using ::fast_io::operations::input_stream_seek;
using ::fast_io::operations::output_stream_seek;
using ::fast_io::operations::io_stream_seek;
using ::fast_io::operations::input_stream_seek_bytes;
using ::fast_io::operations::output_stream_seek_bytes;
using ::fast_io::operations::io_stream_seek_bytes;

namespace decay
{
using ::fast_io::operations::decay::scan_freestanding_decay;
using ::fast_io::operations::decay::print_freestanding_decay;

using ::fast_io::operations::decay::stream_ref_decay_lock_guard;
using ::fast_io::operations::decay::unlock_stream_ref_decay_lock_guard;
using ::fast_io::operations::decay::output_stream_mutex_ref_decay;
using ::fast_io::operations::decay::output_stream_unlocked_ref_decay;

} // namespace decay

namespace defines
{
using ::fast_io::operations::defines::print_freestanding_okay;
} // namespace defines

using ::fast_io::operations::print_freestanding;

namespace transactional
{
using ::fast_io::operations::transactional::active_persist_isa;
using ::fast_io::operations::transactional::persist_memory;
using ::fast_io::operations::transactional::flush_cachelines_nofence;
using ::fast_io::operations::transactional::memory_persist_fence;
using ::fast_io::operations::transactional::crc32c;
using ::fast_io::operations::transactional::mask_crc32c;
using ::fast_io::operations::transactional::unmask_crc32c;
using ::fast_io::operations::transactional::checkpoint;
using ::fast_io::operations::transactional::rollback;
using ::fast_io::operations::transactional::persist_region;
using ::fast_io::operations::transactional::atomic_write_limits;
using ::fast_io::operations::transactional::sync;
using ::fast_io::operations::transactional::sync_data;
using ::fast_io::operations::transactional::sync_all;
using ::fast_io::operations::transactional::sync_physical;
using ::fast_io::operations::transactional::sync_range;
using ::fast_io::operations::transactional::atomic_pwrite_all_bytes;
using ::fast_io::operations::transactional::scatter_atomic_pwrite_all_bytes;
using ::fast_io::operations::transactional::atomic_rwrite_all_bytes;
using ::fast_io::operations::transactional::commit_batch;
using ::fast_io::operations::transactional::pcommit_batch;
using ::fast_io::operations::transactional::pcommit_batches;
using ::fast_io::operations::transactional::rcommit_batch;
using ::fast_io::operations::transactional::rcommit_batches;
using ::fast_io::operations::transactional::verify_batch_frame;
} // namespace transactional

namespace tx = transactional;

} // namespace operations

namespace transactional
{
using ::fast_io::transactional::durability_mode;
using ::fast_io::transactional::sync_op_kind;
using ::fast_io::transactional::durability_to_sync_op;
using ::fast_io::transactional::tx_to_rwf_flags;
using ::fast_io::transactional::persist_isa_kind;
using ::fast_io::transactional::atomic_write_granularity;
using ::fast_io::transactional::write_batch_savepoint;
using ::fast_io::transactional::tx_spec;
using ::fast_io::transactional::rollbackable_output_device;
using ::fast_io::transactional::atomic_positioned_output_device;
using ::fast_io::transactional::vectored_atomic_positioned_output_device;
using ::fast_io::transactional::atomic_region_output_device;
using ::fast_io::transactional::durable_sync_device;
using ::fast_io::transactional::range_durable_device;
using ::fast_io::transactional::persistent_memory_region;
using ::fast_io::transactional::fused_durable_positioned_output_device;
using ::fast_io::transactional::vectored_fused_durable_positioned_output_device;
using ::fast_io::transactional::rollback_guard;
using ::fast_io::transactional::basic_write_batch;
using ::fast_io::transactional::write_batch;
namespace operations = ::fast_io::operations::transactional;
} // namespace transactional

namespace tx = transactional;

// filesystem
using ::fast_io::access_how;
using ::fast_io::file_lock_mode;
using ::fast_io::mmap_prot;
using ::fast_io::mmap_flags;
using ::fast_io::utime_flags;
using ::fast_io::unix_timestamp_option;
using ::fast_io::well_known_directory;
// flags enum
using ::fast_io::operator&;
using ::fast_io::operator|;
using ::fast_io::operator^;
using ::fast_io::operator~;
using ::fast_io::operator&=;
using ::fast_io::operator|=;
using ::fast_io::operator^=;

namespace intrinsics
{
// simd
using ::fast_io::intrinsics::simd_vector;
using ::fast_io::intrinsics::optimal_simd_vector_run_with_cpu_instruction_size;
using ::fast_io::intrinsics::is_all_zeros;
using ::fast_io::intrinsics::can_intrinsics_accelerate_mask_countr;
using ::fast_io::intrinsics::vector_mask_countr_one;
using ::fast_io::intrinsics::vector_mask_countr_zero;

using ::fast_io::intrinsics::operator+;
using ::fast_io::intrinsics::operator-;
using ::fast_io::intrinsics::operator*;
using ::fast_io::intrinsics::operator/;
using ::fast_io::intrinsics::operator&;
using ::fast_io::intrinsics::operator|;
using ::fast_io::intrinsics::operator^;
using ::fast_io::intrinsics::operator<<;
using ::fast_io::intrinsics::operator>>;
using ::fast_io::intrinsics::operator<;
using ::fast_io::intrinsics::operator>;
using ::fast_io::intrinsics::operator<=;
using ::fast_io::intrinsics::operator>=;
using ::fast_io::intrinsics::operator==;
using ::fast_io::intrinsics::operator!=;
using ::fast_io::intrinsics::wrap_add;
using ::fast_io::intrinsics::wrap_sub;

} // namespace intrinsics

namespace bitops
{
// remove trailing zeros
using ::fast_io::bitops::rtz_iec559;
using ::fast_io::bitops::rtz;
} // namespace bitops

// network
using ::fast_io::ip;
using ::fast_io::posix_empty_network_service;
using ::fast_io::sock_family;
using ::fast_io::sock_protocol;
using ::fast_io::sock_type;
using ::fast_io::posix_sockaddr;
using ::fast_io::posix_in_addr;
using ::fast_io::posix_sockaddr_in;
using ::fast_io::posix_in6_addr;
using ::fast_io::posix_sockaddr_in6;
using ::fast_io::posix_sockaddr_storage;

using ::fast_io::io_scatter_t;
using ::fast_io::io_scatter_status_t;
using ::fast_io::perms;
using ::fast_io::intfpos_t;
using ::fast_io::fposoffadd_scatters;
using ::fast_io::seekdir;

using ::fast_io::basic_timestamp;
using ::fast_io::unix_timestamp;
using ::fast_io::win32_timestamp;
using ::fast_io::csharp_timestamp;
using ::fast_io::year0_timestamp;
using ::fast_io::universe_timestamp;
using ::fast_io::iso8601_timestamp;

using ::fast_io::local;
using ::fast_io::utc;

using ::fast_io::operator==;
using ::fast_io::operator!=;
using ::fast_io::operator<=>;
using ::fast_io::operator+;
using ::fast_io::operator-;
using ::fast_io::operator/;
using ::fast_io::operator+=;
using ::fast_io::operator-=;
using ::fast_io::operator/=;
using ::fast_io::operator*;
using ::fast_io::operator++;

namespace details
{
using ::fast_io::details::dummy_buffer_output_stream;
} // namespace details

using ::fast_io::basic_general_concat;
using ::fast_io::io_print_forward;
using ::fast_io::io_print_alias;

using ::fast_io::uint_least64_subseconds_per_second;

inline namespace io
{
using ::fast_io::io::parse_by_scan;
} // namespace io
} // namespace fast_io
