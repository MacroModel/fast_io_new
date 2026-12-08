export namespace fast_io
{

inline namespace io
{
using ::fast_io::io::print;
using ::fast_io::io::println;
using ::fast_io::io::perr;
using ::fast_io::io::perrln;
using ::fast_io::io::panic;
using ::fast_io::io::panicln;
using ::fast_io::io::scan;
using ::fast_io::io::device;
using ::fast_io::io::input_device;
using ::fast_io::io::output_device;
using ::fast_io::io::basic_to;
using ::fast_io::io::basic_inplace_to;
using ::fast_io::io::to;
using ::fast_io::io::inplace_to;
using ::fast_io::io::wto;
using ::fast_io::io::winplace_to;
using ::fast_io::io::u8to;
using ::fast_io::io::u8inplace_to;
using ::fast_io::io::u16to;
using ::fast_io::io::u16inplace_to;
using ::fast_io::io::u32to;
using ::fast_io::io::u32inplace_to;
using ::fast_io::io::transmit;
using ::fast_io::io::transmit_some;
using ::fast_io::io::transmit_all;
using ::fast_io::io::sptransmit;
using ::fast_io::io::sptransmit_some;
using ::fast_io::io::sptransmit_all;
using ::fast_io::io::srtransmit;
using ::fast_io::io::srtransmit_some;
using ::fast_io::io::srtransmit_all;
using ::fast_io::io::pstransmit;
using ::fast_io::io::pstransmit_some;
using ::fast_io::io::pstransmit_all;
using ::fast_io::io::pptransmit;
using ::fast_io::io::pptransmit_some;
using ::fast_io::io::pptransmit_all;
using ::fast_io::io::prtransmit;
using ::fast_io::io::prtransmit_some;
using ::fast_io::io::prtransmit_all;
using ::fast_io::io::rstransmit;
using ::fast_io::io::rstransmit_some;
using ::fast_io::io::rstransmit_all;
using ::fast_io::io::rptransmit;
using ::fast_io::io::rptransmit_some;
using ::fast_io::io::rptransmit_all;
using ::fast_io::io::rrtransmit;
using ::fast_io::io::rrtransmit_some;
using ::fast_io::io::rrtransmit_all;
using ::fast_io::io::pprint;
using ::fast_io::io::pprintln;
using ::fast_io::io::pscan;
using ::fast_io::io::rprint;
using ::fast_io::io::rprintln;
using ::fast_io::io::rscan;

#ifndef FAST_IO_DISABLE_DEBUG_PRINT
using ::fast_io::io::debug_print;
using ::fast_io::io::debug_println;
using ::fast_io::io::debug_perr;
using ::fast_io::io::debug_perrln;
#endif
} // namespace io

#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
namespace async
{
using ::fast_io::async::annotated_operand;
using ::fast_io::async::async_operation;
using ::fast_io::async::async_printable;
using ::fast_io::async::async_scannable;
using ::fast_io::async::async_print_producer;
using ::fast_io::async::async_scan_consumer;
using ::fast_io::async::async_print_materializable;
using ::fast_io::async::materialize_at_issue;
using ::fast_io::async::async_scan_reusable;
using ::fast_io::async::borrow_scan_target;
using ::fast_io::async::argument_point;
using ::fast_io::async::argument_subpoint;
using ::fast_io::async::value_dependency;
using ::fast_io::async::value_points;
using ::fast_io::async::value_checkpoint;
using ::fast_io::async::value_print_step;
using ::fast_io::async::value_scan_step;
using ::fast_io::async::value_eof_step;
using ::fast_io::async::point_dependency;
using ::fast_io::async::point_dependencies;
using ::fast_io::async::point_precedes;
using ::fast_io::async::valid_observable_order;
using ::fast_io::async::complete_point;
using ::fast_io::async::unused_point;
using ::fast_io::async::failed_point;
using ::fast_io::async::observable_point;
using ::fast_io::async::point_state;
using ::fast_io::async::point_side;
using ::fast_io::async::point_kind;
using ::fast_io::async::algorithm;
using ::fast_io::async::point_selection;
using ::fast_io::async::decorated_point_selection;
using ::fast_io::async::no_point_selection;
using ::fast_io::async::ordered_start_points;
using ::fast_io::async::file_point_description;
using ::fast_io::async::file_points;
using ::fast_io::async::no_file_points;
using ::fast_io::async::composed_file_points;
using ::fast_io::async::operation_points;
using ::fast_io::async::file_capabilities;
using ::fast_io::async::wrapped_file_points;
using ::fast_io::async::input_point;
using ::fast_io::async::output_point;
using ::fast_io::async::byte_completion;
using ::fast_io::async::direct_transfer;
using ::fast_io::async::transfer_completion;
using ::fast_io::async::byte_io_awaiter;
using ::fast_io::async::immediate_input;
using ::fast_io::async::immediate_output;
using ::fast_io::async::immediate_output_range;
using ::fast_io::async::immediate_output_reserve;
using ::fast_io::async::immediate_input_scan;
using ::fast_io::async::parse_code_input_scan;
using ::fast_io::async::snapshot_printable;
using ::fast_io::async::native_error;
using ::fast_io::async::native_input;
using ::fast_io::async::native_output;
using ::fast_io::async::native_positioned_input;
using ::fast_io::async::native_positioned_output;
using ::fast_io::async::native_scatter_positioned_input;
using ::fast_io::async::native_scatter_positioned_output;
using ::fast_io::async::awaitable_input;
using ::fast_io::async::awaitable_output;
using ::fast_io::async::resumable_transcode_step;
using ::fast_io::async::prefix_output;
using ::fast_io::async::coalescible_transmit_output;
using ::fast_io::async::completion_awaiter;
using ::fast_io::async::issuer_record_output;
using ::fast_io::async::issuer_range_output;
using ::fast_io::async::kernel_byte_output;
using ::fast_io::async::native_buffer_completion_required;
using ::fast_io::async::composed_input;
using ::fast_io::async::composed_output;
using ::fast_io::async::issuer_prefix_output;
using ::fast_io::async::native_input_sequence;
using ::fast_io::async::native_output_sequence;
using ::fast_io::async::native_transfer_request;
using ::fast_io::async::task;
using ::fast_io::async::invoke;
using ::fast_io::async::wait_all;
using ::fast_io::async::wait_all_range;
}

namespace manipulators
{
using ::fast_io::manipulators::async;
using ::fast_io::manipulators::basic_async;
} // namespace manipulators
#endif

} // namespace fast_io
