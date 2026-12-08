/*
 * Print Dispatch Simulator Widget (`FIO.widget('print-dispatch', ...)`)
 * Pure logic exported on `window.FIO_PRINT_DISPATCH_PURE` for Node testing.
 *
 * ============================================================================
 * VERIFIED COMPILE-TIME PRINT DISPATCH PRIORITY ORDER (fast_io_new)
 * ============================================================================
 * 1. Raw unsafe-arg static_assert gate:
 *    include/fast_io_core_impl/io_print_source.h:70,124
 *      `has_raw_print_arg` rejects bare `char`, `char const*`, and raw pointers
 *      at compile time (must use `mnp::chvw`, `mnp::os_c_str`, `mnp::pointervw`).
 * 2. Public freestanding entry & fixed integral fast door:
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:26762,26789
 *      Checks `print_freestanding_fixed_integral_manip_entry_available`
 *      (`direct_obuffer_copy_safe`, <= 32 integral scalar manips), else acquires
 *      `basic_output_operation_guard` and enters pre-normalization gate.
 * 3. Pre-normalization compiler-constant gate:
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:26040-26329
 *      Static provider runs (L26158, L26191), constant fragment runs (L26236),
 *      exact obuffer (L26265), general `__builtin_constant_p` materialization
 *      (L26281), falling back to `print_freestanding_decay_unforwarded` (L26327).
 * 4. Single-pass alias & forward decay:
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:20435,20470
 *      Applies `io_print_forward<char_type>(io_print_alias(arg))` once per arg
 *      (or `print_semantic_input_forward` at L9500/L20445 for semantic nodes).
 * 5. Normalized record dispatcher (`print_freestanding_decay_impl`):
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:18702-18914
 *      - L18704: empty no-line -> no-op (`print_freestanding_empty_run`)
 *      - L18710: mutex ref unwrap (`has_output_or_io_stream_mutex_ref_define`)
 *      - L18755: whole-record `status_print_define<line>(optstm, args...)`
 *      - L18760: empty line -> `char_put_decay_dispatch('\n')`
 *      - L18770: semantic tree (`pack`/`cond`/`width`) -> `print_semantic_emit`
 *                (L18503; linear plan at L18641 -> print_semantic_linear.h:994)
 *      - L18777: staged group (`curr + static_bound <= end`)
 *      - L18829: `print_fixed_static_reserve_run_available` (L5973/L6191)
 *      - L18836: `print_runtime_scatter_plan_fast_entry_available_v` (L2876/L3294)
 *      - L18847: singleton `print_cached_precise_growable_obuffer_available_v` (L4168)
 *      - L18872: `print_plain_single_pass_staging_run` (L12603)
 *      - L18887: singleton `print_one_pass_direct_streaming_available_v` (L3919)
 *      - L18900: `print_controls_dynamic_scatters_reserve_fast_entry` (L8417)
 *      - L18911: `print_freestanding_decay_no_pack` (L12513)
 * 6. No-pack dispatcher (`print_freestanding_decay_no_pack`):
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:12513-12590
 *      - L12569: singleton hot decimal scalar (`print_buffered_hot_decimal_scalar_run_available`, L5882)
 *      - L12578: `has_obuffer_basic_operations` -> `print_controls_buffer_impl` (L9011)
 *      - L12583: unbuffered fallback -> `print_controls_impl` (L8536)
 * 7. Buffered put-area controller (`print_controls_buffer_impl`):
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9011-9287
 *      - L9031: singleton -> `print_control_buffered_one` (L8866)
 *      - L9069/L9082: mixed put-area preflight (`print_buffered_mixed_put_area_try`, L7077)
 *      - L9132: scatter-only prefix (`print_controls_scatters`, L7817)
 *      - L9160: reserve-only prefix -> in-place `[curr, end)` or `obuffer_minimum_size_flush_prepare_define` (L766)
 *      - L9264: per-arg `print_control_single` (L4351) + tail recursion
 * 8. Unbuffered controller (`print_controls_impl`):
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8536-8837
 *      - L8558: singleton -> `print_control_single` (L4351)
 *      - L8578: `find_context_capture_run_n` (L5166) context capture window
 *      - L8640: scatter-only -> `print_controls_scatters` (L7817; `write_all` coalesce or `scatter_write_all_bytes`)
 *      - L8663/L8741: dynamic/static reserve-only -> stack/heap fuse + single `write_all`
 *      - L8790/L8800: mixed scatter + reserve -> `print_controls_scatters_reserve` (L8136)
 *                     + Theorem 11 small-vector <= 512B stack coalesce (`writeimpl/scatter.h:207-232`)
 * 9. Single-arg leaf priority (`print_control_single`):
 *    include/fast_io_core_impl/operations/printimpl/print_freestanding.h:4351-4939
 *      L4362 static_scatter -> L4381 scatter_printable -> L4492 reserve_printable ->
 *      L4650 direct_printable_to+preferred -> L4703 dynamic_reserve_printable ->
 *      L4756 reserve_scatters_printable -> L4761 context_printable ->
 *      L4901 single_pass_staging -> L4914 print_define fallback -> L4924 io_null_t ->
 *      L4932 static_assert not printable
 * 10. Region (`oregion_view`) & `io::to<std::string>` specialization:
 *    include/fast_io_core_impl/operations/region/impl.h:2926,2652,2909
 *      `rprint_region_impl` checks `offset <= rsize`, tries zero-syscall direct contiguous
 *      write (`try_rprint_direct_contiguous`, L2652), falls back to cold bounded sink
 *      (`rprint_bounded_contiguous_cold_impl`, L2909; throws `parse_code::overflow` on spill).
 *    include/fast_io_core_impl/to.h:2716,2642,2664
 *      Single `c_space_free_print_fragment` into `std::string` routes through `concat` exact
 *      allocation (`to.h:2716`); otherwise `inplace_to_decay` formats & scans (`to.h:2642,2664`).
 */
(function () {
  var PRESETS = [
    {
      id: 'str_lit',
      label: '"hello"',
      cppType: 'char const (&)[6]',
      normalizedType: 'static_scatter_t<char, 5>',
      category: 'static_scatter',
      concept: 'reserve_printable',
      extraConcepts: ['alias_printable', 'borrowed_scatter_source', 'static_precise_reserve_printable'],
      cpos: ['io_print_alias', 'print_reserve_size', 'print_reserve_define', 'print_scatter_define'],
      reserveBound: 5,
      dynamicBound: 0,
      emitted: 'hello',
      whitespace: false,
      noteKey: 'str_lit'
    },
    {
      id: 'int',
      label: '42 (int)',
      cppType: 'int',
      normalizedType: 'scalar_manip_t<..., int>',
      category: 'reserve',
      concept: 'reserve_printable',
      extraConcepts: ['alias_printable', 'precise_reserve_printable'],
      cpos: ['io_print_alias', 'print_reserve_size', 'print_reserve_define', 'print_reserve_precise_size'],
      reserveBound: 11,
      dynamicBound: 0,
      emitted: '42',
      whitespace: false,
      noteKey: 'int'
    },
    {
      id: 'unsigned',
      label: '4294967295u',
      cppType: 'unsigned',
      normalizedType: 'scalar_manip_t<..., unsigned>',
      category: 'reserve',
      concept: 'reserve_printable',
      extraConcepts: ['alias_printable', 'precise_reserve_printable'],
      cpos: ['io_print_alias', 'print_reserve_size', 'print_reserve_define'],
      reserveBound: 10,
      dynamicBound: 0,
      emitted: '4294967295',
      whitespace: false,
      noteKey: 'unsigned'
    },
    {
      id: 'int64',
      label: '9000000000000ll',
      cppType: 'std::int_least64_t',
      normalizedType: 'scalar_manip_t<..., std::int_least64_t>',
      category: 'reserve',
      concept: 'reserve_printable',
      extraConcepts: ['alias_printable', 'precise_reserve_printable'],
      cpos: ['io_print_alias', 'print_reserve_size', 'print_reserve_define'],
      reserveBound: 20,
      dynamicBound: 0,
      emitted: '9000000000000',
      whitespace: false,
      noteKey: 'int64'
    },
    {
      id: 'double',
      label: '3.14 (double)',
      cppType: 'double',
      normalizedType: 'scalar_manip_t<..., double>',
      category: 'reserve',
      concept: 'reserve_printable',
      extraConcepts: ['alias_printable', 'precise_reserve_printable'],
      cpos: ['io_print_alias', 'print_reserve_size', 'print_reserve_define', 'print_reserve_precise_size'],
      reserveBound: 27,
      dynamicBound: 0,
      emitted: '3.14',
      whitespace: false,
      noteKey: 'double'
    },
    {
      id: 'char_raw',
      label: "'A' (raw char)",
      cppType: 'char',
      normalizedType: 'COMPILE_ERROR',
      category: 'error',
      concept: 'static_assert(!has_raw_print_arg)',
      extraConcepts: [],
      cpos: ['io_print_source.h:70,124'],
      reserveBound: 0,
      dynamicBound: 0,
      emitted: '',
      whitespace: false,
      noteKey: 'char_raw'
    },
    {
      id: 'string_view',
      label: 'sv("world")',
      cppType: 'std::string_view',
      normalizedType: 'basic_io_scatter_t<char>',
      category: 'scatter',
      concept: 'scatter_printable',
      extraConcepts: ['alias_printable', 'borrowed_scatter_source'],
      cpos: ['io_print_alias', 'print_scatter_define', 'print_borrowed_scatter_source'],
      reserveBound: 0,
      dynamicBound: 0,
      emitted: 'world',
      whitespace: false,
      noteKey: 'string_view'
    },
    {
      id: 'os_c_str',
      label: 'mnp::os_c_str("fast")',
      cppType: 'decltype(mnp::os_c_str("fast"))',
      normalizedType: 'basic_io_scatter_t<char>',
      category: 'scatter',
      concept: 'scatter_printable',
      extraConcepts: ['alias_printable', 'borrowed_scatter_source'],
      cpos: ['io_print_alias', 'print_scatter_define', 'print_borrowed_scatter_source'],
      reserveBound: 0,
      dynamicBound: 0,
      emitted: 'fast',
      whitespace: false,
      noteKey: 'os_c_str'
    },
    {
      id: 'mnp_hex',
      label: 'mnp::hex(255u)',
      cppType: 'decltype(mnp::hex(255u))',
      normalizedType: 'scalar_manip_t<hex_flags, unsigned>',
      category: 'precise',
      concept: 'reserve_printable',
      extraConcepts: ['precise_reserve_printable'],
      cpos: ['print_reserve_size', 'print_reserve_define', 'print_reserve_precise_size', 'print_reserve_precise_define'],
      reserveBound: 9,
      dynamicBound: 0,
      emitted: 'ff',
      whitespace: false,
      noteKey: 'mnp_hex'
    },
    {
      id: 'mnp_chvw',
      label: "mnp::chvw(':')",
      cppType: 'decltype(mnp::chvw(\':\'))',
      normalizedType: 'chvw_t<char>',
      category: 'reserve',
      concept: 'reserve_printable',
      extraConcepts: ['static_precise_reserve_printable', 'precise_reserve_printable'],
      cpos: ['print_reserve_size', 'print_reserve_define', 'print_reserve_static_precise_size'],
      reserveBound: 1,
      dynamicBound: 0,
      emitted: ':',
      whitespace: false,
      noteKey: 'mnp_chvw'
    },
    {
      id: 'reserve_custom',
      label: 'Tag{7} (reserve)',
      cppType: 'custom_reserve',
      normalizedType: 'custom_reserve',
      category: 'reserve',
      concept: 'reserve_printable',
      extraConcepts: [],
      cpos: ['print_reserve_size(tag)', 'print_reserve_define(tag, iter, v)'],
      reserveBound: 16,
      dynamicBound: 0,
      emitted: '#7',
      whitespace: false,
      noteKey: 'reserve_custom'
    },
    {
      id: 'precise_custom',
      label: 'Pin{7} (precise)',
      cppType: 'custom_precise',
      normalizedType: 'custom_precise',
      category: 'precise',
      concept: 'precise_reserve_printable',
      extraConcepts: ['reserve_printable'],
      cpos: ['print_reserve_size', 'print_reserve_precise_size', 'print_reserve_precise_define'],
      reserveBound: 6,
      dynamicBound: 0,
      emitted: 'P07',
      whitespace: false,
      noteKey: 'precise_custom'
    },
    {
      id: 'dyn_reserve_custom',
      label: 'Stars{4} (dynamic)',
      cppType: 'custom_dynamic_reserve',
      normalizedType: 'custom_dynamic_reserve',
      category: 'dynamic',
      concept: 'dynamic_reserve_printable',
      extraConcepts: [],
      cpos: ['print_reserve_size(tag, v)', 'print_reserve_define(tag, iter, v)'],
      reserveBound: 0,
      dynamicBound: 4,
      emitted: '****',
      whitespace: false,
      noteKey: 'dyn_reserve_custom'
    },
    {
      id: 'scatter_custom',
      label: 'Slice{"[vec]"} (scatter)',
      cppType: 'custom_scatter',
      normalizedType: 'custom_scatter',
      category: 'scatter',
      concept: 'scatter_printable',
      extraConcepts: [],
      cpos: ['print_scatter_define(tag, v)'],
      reserveBound: 0,
      dynamicBound: 0,
      emitted: '[vec]',
      whitespace: false,
      noteKey: 'scatter_custom'
    },
    {
      id: 'context_custom',
      label: 'Dots{5} (context)',
      cppType: 'custom_context',
      normalizedType: 'custom_context',
      category: 'context',
      concept: 'context_printable',
      extraConcepts: [],
      cpos: ['print_context_type(tag)', 'state.print_context_define(v, begin, end)'],
      reserveBound: 0,
      dynamicBound: 0,
      emitted: '+++++',
      whitespace: false,
      noteKey: 'context_custom'
    },
    {
      id: 'direct_custom',
      label: 'Pair{1,2} (print_define)',
      cppType: 'custom_direct',
      normalizedType: 'custom_direct',
      category: 'direct',
      concept: 'printable',
      extraConcepts: [],
      cpos: ['print_define(tag, out, v)'],
      reserveBound: 0,
      dynamicBound: 0,
      emitted: '(1,2)',
      whitespace: false,
      noteKey: 'direct_custom'
    }
  ];

  var PRESET_MAP = {};
  for (var i = 0; i < PRESETS.length; ++i) PRESET_MAP[PRESETS[i].id] = PRESETS[i];

  var DEVICES = [
    { id: 'obuf', label: 'fast_io::obuf_file', buffered: true, supportsFree: true },
    { id: 'native', label: 'fast_io::native_file', buffered: false, supportsFree: false },
    { id: 'region', label: 'fast_io::oregion_view', buffered: false, supportsFree: true },
    { id: 'to_string', label: 'fast_io::io::to<std::string>', buffered: false, supportsFree: false }
  ];

  function classifyArg(argId) {
    var p = PRESET_MAP[argId];
    if (!p) return null;
    return {
      id: p.id,
      label: p.label,
      cppType: p.cppType,
      normalizedType: p.normalizedType,
      category: p.category,
      concept: p.concept,
      extraConcepts: p.extraConcepts.slice(),
      cpos: p.cpos.slice(),
      reserveBound: p.reserveBound,
      dynamicBound: p.dynamicBound,
      emittedBytes: p.emitted.length,
      emitted: p.emitted,
      valid: p.category !== 'error'
    };
  }

  function planDispatch(config) {
    var cfg = config || {};
    var argIds = Array.isArray(cfg.args) ? cfg.args : ['str_lit', 'int', 'mnp_hex', 'reserve_custom'];
    var device = cfg.device || 'obuf';
    if (device !== 'obuf' && device !== 'native' && device !== 'region' && device !== 'to_string') {
      device = 'obuf';
    }
    var free = typeof cfg.free === 'number' && isFinite(cfg.free) ? Math.max(0, Math.floor(cfg.free)) : 32;

    var classified = [];
    var errors = [];
    var staticReserveSum = 0;
    var dynamicReserveSum = 0;
    var scatterBytesSum = 0;
    var staticScatterBytes = 0;
    var hasStaticScatter = false;
    var hasReserve = false;
    var hasPrecise = false;
    var hasDynamic = false;
    var hasScatter = false;
    var hasContext = false;
    var hasDirect = false;
    var emittedParts = [];

    for (var i = 0; i < argIds.length; ++i) {
      var info = classifyArg(argIds[i]);
      if (!info) continue;
      classified.push(info);
      if (!info.valid) {
        errors.push(info);
        continue;
      }
      emittedParts.push(info.emitted);
      if (info.category === 'static_scatter') {
        hasStaticScatter = true;
        staticReserveSum += info.reserveBound;
        staticScatterBytes += info.emittedBytes;
      } else if (info.category === 'reserve') {
        hasReserve = true;
        staticReserveSum += info.reserveBound;
      } else if (info.category === 'precise') {
        hasReserve = true;
        hasPrecise = true;
        staticReserveSum += info.reserveBound;
      } else if (info.category === 'dynamic') {
        hasDynamic = true;
        dynamicReserveSum += info.dynamicBound;
      } else if (info.category === 'scatter') {
        hasScatter = true;
        scatterBytesSum += info.emittedBytes;
      } else if (info.category === 'context') {
        hasContext = true;
      } else if (info.category === 'direct') {
        hasDirect = true;
      }
    }

    var emittedText = emittedParts.join('');
    var emittedBytes = emittedText.length;
    var totalReserveBound = staticReserveSum + dynamicReserveSum;
    var unfusable = hasContext || hasDirect;
    var contiguousWorstBound = totalReserveBound + scatterBytesSum;

    var status = 'ok';
    var branchId = '';
    var headerRef = '';
    var syscalls = 0;
    var iovecCount = 0;
    var tempBufferBytes = 0;
    var pointerDelta = emittedBytes;
    var pathKind = '';

    if (errors.length > 0) {
      status = 'error';
      branchId = 'compile_time_raw_arg_reject';
      headerRef = 'include/fast_io_core_impl/io_print_source.h:70,124';
      pathKind = 'compile_error';
      pointerDelta = 0;
    } else if (classified.length === 0) {
      status = 'ok';
      branchId = 'empty_run';
      headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:18704';
      pathKind = 'noop';
      pointerDelta = 0;
    } else if (device === 'obuf') {
      if (hasDirect) {
        status = 'warn';
        branchId = 'obuf_per_arg_print_define';
        headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9264,4650,4914';
        pathKind = 'direct_fallback';
        syscalls = free < emittedBytes ? 1 : 0;
        tempBufferBytes = staticReserveSum + dynamicReserveSum;
      } else if (hasContext) {
        status = free < emittedBytes ? 'warn' : 'ok';
        branchId = 'obuf_context_window_loop';
        headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9264,4773';
        pathKind = 'context_window';
        syscalls = free < emittedBytes ? 1 : 0;
        tempBufferBytes = staticReserveSum + dynamicReserveSum;
      } else if (hasDynamic || hasScatter) {
        if (contiguousWorstBound <= free) {
          status = 'ok';
          branchId = 'obuf_mixed_put_area_inplace';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9082,7077';
          pathKind = 'put_area_inplace';
          syscalls = 0;
        } else {
          status = 'warn';
          branchId = 'obuf_flush_and_spill_write';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9160,766';
          pathKind = 'flush_spill';
          syscalls = 1;
          tempBufferBytes = Math.max(totalReserveBound, emittedBytes);
        }
      } else {
        // pure reserve / precise / static_scatter
        if (totalReserveBound <= free) {
          status = 'ok';
          branchId = 'obuf_reserve_put_area_inplace';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9160,9200';
          pathKind = 'put_area_inplace';
          syscalls = 0;
        } else {
          status = 'warn';
          branchId = 'obuf_minimum_size_flush_prepare';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:9160,766';
          pathKind = 'flush_prepare';
          syscalls = 1;
          tempBufferBytes = totalReserveBound;
        }
      }
    } else if (device === 'native') {
      pointerDelta = 0; // unbuffered device has no user-space put-area cursor
      if (hasDirect) {
        status = 'warn';
        branchId = 'native_per_arg_print_define';
        headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8621,4914';
        pathKind = 'direct_fallback';
        syscalls = Math.max(1, classified.length);
        tempBufferBytes = totalReserveBound;
      } else if (hasContext) {
        status = 'warn';
        branchId = 'native_context_capture_window';
        headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8578,4878';
        pathKind = 'context_window';
        syscalls = 1;
        tempBufferBytes = Math.max(32, totalReserveBound);
      } else if ((hasScatter || hasStaticScatter) && !hasReserve && !hasDynamic) {
        // scatter-only (e.g. string_view + mnp::os_c_str + static literal)
        iovecCount = classified.length;
        if (emittedBytes <= 512 && iovecCount <= 16) {
          status = 'ok';
          branchId = 'native_scatter_coalesce_write';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8640,7817;writeimpl/scatter.h:207';
          pathKind = 'coalesced_write';
          syscalls = 1;
          tempBufferBytes = emittedBytes;
        } else {
          status = 'ok';
          branchId = 'native_scatter_writev';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8640,7817';
          pathKind = 'scatter_writev';
          syscalls = 1;
        }
      } else if ((hasScatter || hasStaticScatter) && (hasReserve || hasDynamic)) {
        iovecCount = classified.length;
        tempBufferBytes = totalReserveBound - (hasStaticScatter && !hasReserve && !hasDynamic ? staticScatterBytes : 0);
        if (hasDynamic) {
          branchId = 'native_dynamic_scatters_reserve_coalesce';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8800,8290;writeimpl/scatter.h:207';
        } else {
          branchId = 'native_scatters_reserve_coalesce';
          headerRef = 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8790,8136;writeimpl/scatter.h:207';
        }
        status = 'ok';
        pathKind = emittedBytes <= 512 ? 'coalesced_write' : 'scatter_writev';
        syscalls = 1;
        tempBufferBytes = Math.max(totalReserveBound, 0);
      } else {
        // pure reserve / dynamic reserve on native_file
        status = 'ok';
        branchId = hasDynamic ? 'native_fused_dynamic_reserve_write' : 'native_fused_reserve_write';
        headerRef = hasDynamic
          ? 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8663,7448'
          : 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h:8741';
        pathKind = 'single_write';
        syscalls = 1;
        tempBufferBytes = totalReserveBound;
      }
    } else if (device === 'region') {
      if (hasDirect || hasContext) {
        if (emittedBytes <= free) {
          status = 'warn';
          branchId = 'region_bounded_sink_cold';
          headerRef = 'include/fast_io_core_impl/operations/region/impl.h:2909,2926';
          pathKind = 'region_cold_sink';
        } else {
          status = 'error';
          branchId = 'region_overflow_throw';
          headerRef = 'include/fast_io_core_impl/operations/region/impl.h:2909';
          pathKind = 'overflow';
          pointerDelta = 0;
        }
      } else if (contiguousWorstBound <= free) {
        status = 'ok';
        branchId = 'region_direct_contiguous';
        headerRef = 'include/fast_io_core_impl/operations/region/impl.h:2926,2652';
        pathKind = 'region_direct';
      } else if (emittedBytes <= free) {
        status = 'warn';
        branchId = 'region_bounded_sink_cold';
        headerRef = 'include/fast_io_core_impl/operations/region/impl.h:2926,2909';
        pathKind = 'region_cold_sink';
      } else {
        status = 'error';
        branchId = 'region_overflow_throw';
        headerRef = 'include/fast_io_core_impl/operations/region/impl.h:2909';
        pathKind = 'overflow';
        pointerDelta = 0;
      }
    } else {
      // to_string
      var hasWs = /\s/.test(emittedText);
      if (classified.length === 1 && !hasWs && !hasContext && !hasDirect) {
        status = 'ok';
        branchId = 'to_string_concat_fast_path';
        headerRef = 'include/fast_io_core_impl/to.h:2716';
        pathKind = 'concat_fast';
        tempBufferBytes = hasPrecise ? emittedBytes : totalReserveBound + scatterBytesSum;
      } else if (hasWs) {
        status = 'warn';
        branchId = 'to_string_inplace_scan_whitespace_stop';
        headerRef = 'include/fast_io_core_impl/to.h:2642,2664';
        pathKind = 'inplace_to';
        tempBufferBytes = totalReserveBound + scatterBytesSum;
      } else {
        status = 'ok';
        branchId = 'to_string_inplace_scan';
        headerRef = 'include/fast_io_core_impl/to.h:2642,2664';
        pathKind = 'inplace_to';
        tempBufferBytes = totalReserveBound + scatterBytesSum;
      }
    }

    return {
      device: device,
      free: free,
      args: classified,
      errors: errors,
      staticReserveSum: staticReserveSum,
      dynamicReserveSum: dynamicReserveSum,
      totalReserveBound: totalReserveBound,
      scatterBytesSum: scatterBytesSum,
      contiguousWorstBound: contiguousWorstBound,
      unfusable: unfusable,
      emittedText: emittedText,
      emittedBytes: emittedBytes,
      pointerDelta: pointerDelta,
      syscalls: syscalls,
      iovecCount: iovecCount,
      tempBufferBytes: tempBufferBytes,
      status: status,
      branchId: branchId,
      headerRef: headerRef,
      pathKind: pathKind
    };
  }

  var root = typeof window !== 'undefined' ? window : globalThis;
  root.FIO_PRINT_DISPATCH_PURE = {
    PRESETS: PRESETS,
    DEVICES: DEVICES,
    classifyArg: classifyArg,
    planDispatch: planDispatch
  };

  if (typeof root.FIO === 'undefined' || !root.FIO.widget) return;

  var I18N = {
    en: {
      device: 'Target device',
      freeBytes: 'Free / cap bytes',
      args: 'Arguments',
      addArg: 'Add arg preset:',
      clear: 'Clear',
      reset: 'Reset default',
      stepNames: ['1. Classify & Decay', '2. Reserve Size Fusion', '3. Bounds & Dispatch', '4. Bytes & Pointer Δ'],
      noArgs: 'Add at least one argument preset above to trace print dispatch.',
      errGate: 'Compile-time gate triggered: raw character / C-string / pointer rejected by has_raw_print_arg (use mnp::chvw or mnp::os_c_str).',
      staticSum: 'Static reserve bound',
      dynamicSum: 'Dynamic reserve bound',
      scatterSum: 'Scatter byte len',
      emittedBytes: 'Emitted bytes',
      syscalls: 'OS syscalls',
      ptrDelta: 'Pointer Δcurr',
      stackBuf: 'Temp / iovec bytes',
      emittedOut: 'Final emitted output bytes',
      putAreaViz: 'Put-area / capacity fit',
      branches: {
        compile_time_raw_arg_reject: { title: 'Compile error: has_raw_print_arg rejected argument', desc: 'print_freestanding requires wrapped chars/pointers (mnp::chvw, mnp::os_c_str) to eliminate accidental numeric/pointer ambiguity.' },
        empty_run: { title: 'Empty argument pack (no-op)', desc: 'print_freestanding_empty_run returns immediately when line=false and sizeof...(Args)==0.' },
        obuf_reserve_put_area_inplace: { title: 'Fast path: direct in-place write to [curr, end)', desc: 'Fused reserve bound fits inside free put-area bytes: emits every argument contiguously into obuf_file buffer and commits curr once (0 syscalls).' },
        obuf_mixed_put_area_inplace: { title: 'Fast path: mixed put-area preflight write', desc: 'print_buffered_mixed_put_area_try subtracts exact scatter lengths and reserve bounds across [curr, end) and commits curr in one shot (0 syscalls).' },
        obuf_minimum_size_flush_prepare: { title: 'Overflow path: obuffer_minimum_size_flush_prepare_define', desc: 'Fused reserve bound exceeds remaining free bytes in put-area: flushes buffer first (1 syscall), then emits into fresh [curr, end).' },
        obuf_flush_and_spill_write: { title: 'Overflow path: flush buffer & spill write_all', desc: 'Combined payload exceeds free put-area bytes; flushes buffered bytes and writes overflow span via write_all (1+ syscalls).' },
        obuf_context_window_loop: { title: 'Context window loop inside obuf put-area', desc: 'context_printable cannot fuse total reserve at compile time; loops state.print_context_define into [curr, end) until done=true.' },
        obuf_per_arg_print_define: { title: 'Fallback: per-argument print_define recursion', desc: 'Presence of custom print_define splits fusion; tail-recurses through print_control_single for each remaining argument.' },
        native_fused_reserve_write: { title: 'Unbuffered fast path: fused stack buffer + single write_all', desc: 'Sums static print_reserve_size bounds into one stack buffer, formats all arguments sequentially, and executes 1 write_all syscall.' },
        native_fused_dynamic_reserve_write: { title: 'Unbuffered fast path: runtime dynamic fusion + 1 write_all', desc: 'Evaluates runtime print_reserve_size(tag, val) sum, allocates stack/temp storage, and emits in 1 syscall.' },
        native_scatter_coalesce_write: { title: 'Unbuffered scatter path: <= 512B stack coalesce -> 1 write', desc: 'Builds io_scatter_t descriptors without copying input strings, then writeimpl/scatter.h Theorem 11 coalesces <= 512B to 1 write.' },
        native_scatter_writev: { title: 'Unbuffered scatter path: vectored scatter_write_all_bytes (writev)', desc: 'Dispatches io_scatter_t vector directly to OS vectored I/O (writev) with zero intermediate string copies.' },
        native_scatters_reserve_coalesce: { title: 'Unbuffered mixed path: temp reserve + iovec + <= 512B coalesce', desc: 'Formats reserve leaves into stack storage, builds io_scatter_t[] alongside rodata/string slices, then coalesces or calls writev in 1 syscall.' },
        native_dynamic_scatters_reserve_coalesce: { title: 'Unbuffered mixed dynamic path: dynamic reserve + iovec plan', desc: 'Computes runtime dynamic reserve bound, builds mixed io_scatter_t descriptors, and emits via coalesce/writev in 1 syscall.' },
        native_context_capture_window: { title: 'Unbuffered context capture: reusable >= 32B window loop', desc: 'find_context_capture_run_n loops state.print_context_define over a reusable staging window and flushes chunks via write_all.' },
        native_per_arg_print_define: { title: 'Unbuffered fallback: per-arg print_define writes', desc: 'print_define opaque streaming breaks fusion; dispatches each argument separately via print_control_single.' },
        region_direct_contiguous: { title: 'Region fast path: try_rprint_direct_contiguous (0 syscalls)', desc: 'Worst-case contiguous bound fits in remaining region capacity; writes directly to raw_base + offset and advances region offset.' },
        region_bounded_sink_cold: { title: 'Region cold bounded sink (runtime fit)', desc: 'Worst-case static reserve bound exceeded free elements, so rprint_bounded_contiguous_cold_impl tracks actual emitted bytes via bounded_region_output_sink.' },
        region_overflow_throw: { title: 'Throws fast_io::error (parse_code::overflow)', desc: 'Emitted byte count exceeds remaining oregion_view capacity; bounded_region_output_sink aborts and throws parse_code::overflow.' },
        to_string_concat_fast_path: { title: 'Zero-waste fast path: io::to<std::string> -> concat', desc: 'Single c_space_free_print_fragment delegates directly to basic_general_concat_phase1_decay_ref_impl with exact/reserved std::string allocation.' },
        to_string_inplace_scan: { title: 'General inplace_to_decay formatting + scan pipeline', desc: 'Formats multi-argument pack into a temporary staging buffer and runs scan_context_define for std::string.' },
        to_string_inplace_scan_whitespace_stop: { title: 'General inplace_to_decay (stops at whitespace)', desc: 'Multi-arg output is routed through std::string whitespace-delimited scanner; whitespace in formatted text splits/fails full-string capture.' }
      }
    },
    'zh-CN': {
      device: '目标设备',
      freeBytes: '可用空间 / 容量 (字节)',
      args: '参数列表',
      addArg: '添加参数预设：',
      clear: '清空',
      reset: '恢复默认',
      stepNames: ['1. 概念分类与衰变', '2. 预留长度融合', '3. 边界检查与分派', '4. 输出字节与指针 Δ'],
      noArgs: '请在上方至少添加一个参数预设以追踪 print 分派路径。',
      errGate: '编译期安全门触发：has_raw_print_arg 拒绝裸 char / C 字符串 / 裸指针（请改用 mnp::chvw 或 mnp::os_c_str）。',
      staticSum: '静态预留上界',
      dynamicSum: '动态预留上界',
      scatterSum: '分散切片长度',
      emittedBytes: '实际输出字节',
      syscalls: '系统调用次数',
      ptrDelta: '指针偏移 Δcurr',
      stackBuf: '临时 / iovec 字节',
      emittedOut: '最终输出字节流',
      putAreaViz: '放区 / 容量适配情况',
      branches: {
        compile_time_raw_arg_reject: { title: '编译期错误：has_raw_print_arg 拒绝裸参数', desc: 'print_freestanding 要求使用 mnp::chvw / mnp::os_c_str 包装字符与 C 字符串，防止整数/指针重载歧义。' },
        empty_run: { title: '空参数包（无操作）', desc: '当 line=false 且参数包为空时，print_freestanding_empty_run 直接返回。' },
        obuf_reserve_put_area_inplace: { title: '极速路径：直接原地写入 [curr, end)', desc: '融合后的预留上界未超过缓冲区剩余空间，所有参数连续写入 obuf_file 缓冲区并仅提交一次 curr 指针（0 次系统调用）。' },
        obuf_mixed_put_area_inplace: { title: '极速路径：混合放区预检原地写入', desc: 'print_buffered_mixed_put_area_try 在 [curr, end) 上统一扣除分散切片与预留空间并单次提交指针（0 次系统调用）。' },
        obuf_minimum_size_flush_prepare: { title: '溢出路径：obuffer_minimum_size_flush_prepare_define', desc: '总预留字节超过剩余放区空间：先刷出已有缓冲（1 次系统调用），再直接写入刷新后的 [curr, end)。' },
        obuf_flush_and_spill_write: { title: '溢出路径：刷出缓冲并溢出写入 write_all', desc: '总输出超过剩余缓冲容量；先刷出旧数据再通过 write_all 写出（>=1 次系统调用）。' },
        obuf_context_window_loop: { title: '缓冲放区内循环 context_printable 窗口', desc: 'context_printable 无法在编译期确定总量，需循环调用 state.print_context_define 写入 [curr, end) 直至 done=true。' },
        obuf_per_arg_print_define: { title: '回退路径：逐参数 print_define 递归', desc: '自定义 print_define 阻断融合，退化为 print_control_single 逐参数尾递归输出。' },
        native_fused_reserve_write: { title: '无缓冲快速路径：栈缓冲融合 + 单次 write_all', desc: '将编译期 print_reserve_size 求和分配单块栈空间，依次格式化后一次系统调用 write_all 输出。' },
        native_fused_dynamic_reserve_write: { title: '无缓冲快速路径：运行期动态预留融合 + 单次 write_all', desc: '求值运行期 print_reserve_size(tag, v) 之和后单块写出（1 次系统调用）。' },
        native_scatter_coalesce_write: { title: '无缓冲分散路径：<= 512B 栈合并 -> 单次 write', desc: '构造免拷贝 io_scatter_t 描述符，writeimpl/scatter.h 定理 11 将 <= 512B 合并为 1 次 write。' },
        native_scatter_writev: { title: '无缓冲分散路径：向量化 scatter_write_all_bytes (writev)', desc: '直接向内核提交 io_scatter_t 描述符数组执行 writev，零中间字符串拷贝。' },
        native_scatters_reserve_coalesce: { title: '无缓冲混合路径：栈预留 + iovec + <= 512B 合并', desc: '将 reserve 参数格式化入栈缓冲，与字面量/string_view 组成 io_scatter_t[]，在 1 次系统调用内合并或 writev。' },
        native_dynamic_scatters_reserve_coalesce: { title: '无缓冲动态混合路径：动态预留 + iovec 计划', desc: '计算运行期动态预留上界并组装混合 io_scatter_t，单次系统调用输出。' },
        native_context_capture_window: { title: '无缓冲上下文捕获：可复用 >= 32B 窗口循环', desc: 'find_context_capture_run_n 复用捕获窗口驱动 print_context_define 并分块 write_all。' },
        native_per_arg_print_define: { title: '无缓冲回退路径：逐参数 print_define', desc: '存在不透明 print_define 无法融合，只能按参数依次分派。' },
        region_direct_contiguous: { title: '区域极速路径：try_rprint_direct_contiguous（0 系统调用）', desc: '最坏预留上界满足区域剩余容量，直接写入 raw_base + offset 并推进偏移量。' },
        region_bounded_sink_cold: { title: '区域冷边界槽（按实际长度成功）', desc: '静态最坏上界虽大于剩余容量，但 rprint_bounded_contiguous_cold_impl 按实际写入字节检查并通过。' },
        region_overflow_throw: { title: '抛出 fast_io::error (parse_code::overflow)', desc: '实际输出字节超出 oregion_view 剩余容量，bounded_region_output_sink 抛出溢出异常。' },
        to_string_concat_fast_path: { title: '零浪费路径：io::to<std::string> 转交 concat', desc: '单个无空白 c_space_free_print_fragment 直接进入 exact concat 单次分配路径。' },
        to_string_inplace_scan: { title: '通用 inplace_to_decay 暂存格式化 + 扫描解析', desc: '多参数经临时缓冲格式化后再由 std::string 的 scan_context_define 解析读入。' },
        to_string_inplace_scan_whitespace_stop: { title: '通用 inplace_to_decay（遇到空白字符将截断）', desc: '默认 std::string 扫描按空白分隔；输出中含空白时仅读取首段或引发 parse_code 错误。' }
      }
    },
    'zh-TW': {
      device: '目標裝置',
      freeBytes: '可用空間 / 容量 (位元組)',
      args: '引數清單',
      addArg: '加入引數預設：',
      clear: '清空',
      reset: '重設預設',
      stepNames: ['1. 概念分類與衰變', '2. 預留長度融合', '3. 邊界檢查與分派', '4. 輸出位元組與指標 Δ'],
      noArgs: '請在上方至少加入一個引數預設以追蹤 print 分派路徑。',
      errGate: '編譯期安全閘觸發：has_raw_print_arg 拒絕裸 char / C 字串 / 裸指標（請改用 mnp::chvw 或 mnp::os_c_str）。',
      staticSum: '靜態預留上界',
      dynamicSum: '動態預留上界',
      scatterSum: '分散切片長度',
      emittedBytes: '實際輸出位元組',
      syscalls: '系統呼叫次數',
      ptrDelta: '指標偏移 Δcurr',
      stackBuf: '暫存 / iovec 位元組',
      emittedOut: '最終輸出位元組流',
      putAreaViz: '放區 / 容量適配狀態',
      branches: {
        compile_time_raw_arg_reject: { title: '編譯期錯誤：has_raw_print_arg 拒絕裸引數', desc: 'print_freestanding 要求使用 mnp::chvw / mnp::os_c_str 包裝字元與 C 字串，避免整數與指標重載歧義。' },
        empty_run: { title: '空引數包（無操作）', desc: '當 line=false 且引數包為空時，print_freestanding_empty_run 直接返回。' },
        obuf_reserve_put_area_inplace: { title: '極速路徑：直接原地寫入 [curr, end)', desc: '融合後的預留上界小於緩衝區剩餘空間，所有引數連續寫入 obuf_file 緩衝區並僅提交一次 curr 指標（0 次系統呼叫）。' },
        obuf_mixed_put_area_inplace: { title: '極速路徑：混合放區預檢原地寫入', desc: 'print_buffered_mixed_put_area_try 在 [curr, end) 上一次扣除分散切片與預留容量並單次提交指標（0 次系統呼叫）。' },
        obuf_minimum_size_flush_prepare: { title: '溢位路徑：obuffer_minimum_size_flush_prepare_define', desc: '總預留位元組超過剩餘放區空間：先清刷現有緩衝（1 次系統呼叫），再直接寫入更新後的 [curr, end)。' },
        obuf_flush_and_spill_write: { title: '溢位路徑：清刷緩衝並溢位寫入 write_all', desc: '總輸出超過剩餘緩衝容量；先清刷舊資料再經 write_all 寫出（>=1 次系統呼叫）。' },
        obuf_context_window_loop: { title: '緩衝放區內迴圈 context_printable 視窗', desc: 'context_printable 無法於編譯期估算總量，需反覆呼叫 state.print_context_define 寫入 [curr, end) 直至 done=true。' },
        obuf_per_arg_print_define: { title: '回退路徑：逐引數 print_define 遞迴', desc: '自訂 print_define 中斷融合，改由 print_control_single 逐引數尾遞迴輸出。' },
        native_fused_reserve_write: { title: '無緩衝快速路徑：堆疊緩衝融合 + 單次 write_all', desc: '將編譯期 print_reserve_size 加總配置單塊堆疊空間，依序格式化後以單次系統呼叫 write_all 輸出。' },
        native_fused_dynamic_reserve_write: { title: '無緩衝快速路徑：執行期動態預留融合 + 單次 write_all', desc: '計算執行期 print_reserve_size(tag, v) 總和後單塊寫出（1 次系統呼叫）。' },
        native_scatter_coalesce_write: { title: '無緩衝分散路徑：<= 512B 堆疊合併 -> 單次 write', desc: '建構零複製 io_scatter_t 描述子，writeimpl/scatter.h 定理 11 將 <= 512B 合併為 1 次 write。' },
        native_scatter_writev: { title: '無緩衝分散路徑：向量化 scatter_write_all_bytes (writev)', desc: '直接向作業系統核心送出 io_scatter_t 描述子陣列執行 writev，零中間字串複製。' },
        native_scatters_reserve_coalesce: { title: '無緩衝混合路徑：堆疊預留 + iovec + <= 512B 合併', desc: '將 reserve 引數格式化進堆疊緩衝，與唯讀字面量/string_view 組成 io_scatter_t[]，於單次系統呼叫內合併或 writev。' },
        native_dynamic_scatters_reserve_coalesce: { title: '無緩衝動態混合路徑：動態預留 + iovec 計畫', desc: '計算執行期動態預留上界並組裝混合 io_scatter_t，單次系統呼叫輸出。' },
        native_context_capture_window: { title: '無緩衝語境擷取：可重複使用 >= 32B 視窗迴圈', desc: 'find_context_capture_run_n 重用擷取視窗驅動 print_context_define 並分段 write_all。' },
        native_per_arg_print_define: { title: '無緩衝回退路徑：逐引數 print_define', desc: '不透明的 print_define 無法融合，僅能依引數順序個別分派。' },
        region_direct_contiguous: { title: '區域極速路徑：try_rprint_direct_contiguous（0 系統呼叫）', desc: '最壞預留上界符合區域剩餘容量，直接寫入 raw_base + offset 並推進位移。' },
        region_bounded_sink_cold: { title: '區域冷邊界槽（依實際長度成功）', desc: '靜態最壞上界雖超過剩餘容量，但 rprint_bounded_contiguous_cold_impl 依實際寫入位元組驗證並通過。' },
        region_overflow_throw: { title: '擲出 fast_io::error (parse_code::overflow)', desc: '實際輸出位元組超過 oregion_view 剩餘容量，bounded_region_output_sink 擲出溢位例外。' },
        to_string_concat_fast_path: { title: '零浪費路徑：io::to<std::string> 轉交 concat', desc: '單一無空白 c_space_free_print_fragment 直接進入 exact concat 單次配置路徑。' },
        to_string_inplace_scan: { title: '通用 inplace_to_decay 暫存格式化 + 掃描解析', desc: '多引數先寫入暫存緩衝再交由 std::string 的 scan_context_define 解析讀入。' },
        to_string_inplace_scan_whitespace_stop: { title: '通用 inplace_to_decay（遇空白字元將截斷）', desc: '預設 std::string 掃描以空白分隔；輸出含空白時僅擷取首段或觸發 parse_code 錯誤。' }
      }
    },
    ja: {
      device: '出力デバイス',
      freeBytes: '空き容量 (バイト)',
      args: '引数リスト',
      addArg: 'プリセット追加：',
      clear: 'クリア',
      reset: '初期値に戻す',
      stepNames: ['1. 分類とDecay', '2. 予約サイズ融合', '3. 境界確認と分岐', '4. 出力バイトとポインタΔ'],
      noArgs: '上で1つ以上の引数プリセットを追加してください。',
      errGate: 'コンパイル時チェック失敗：has_raw_print_arg が生の char / C文字列 / ポインタを拒否（mnp::chvw / mnp::os_c_str を使用）。',
      staticSum: '静的予約上限',
      dynamicSum: '動的予約上限',
      scatterSum: 'スキャッタ長',
      emittedBytes: '実出力バイト数',
      syscalls: 'システムコール',
      ptrDelta: 'ポインタ Δcurr',
      stackBuf: '一時 / iovec 長',
      emittedOut: '出力バイト列',
      putAreaViz: 'put-area / 容量適合度',
      branches: {
        compile_time_raw_arg_reject: { title: 'コンパイルエラー：has_raw_print_arg による拒否', desc: 'char・C文字列・生ポインタは暗黙曖昧性を防ぐため mnp::chvw / mnp::os_c_str が必須です。' },
        empty_run: { title: '空引数パック（何もしない）', desc: 'line=false かつ空引数の場合、即座にリターンします。' },
        obuf_reserve_put_area_inplace: { title: '高速パス：[curr, end) へ直接インプレース書込', desc: '融合予約サイズが空き容量内に収まり、obuf_file バッファへ連続書込後 curr を1回だけ更新（syscall 0）。' },
        obuf_mixed_put_area_inplace: { title: '高速パス：混合 put-area 事前検査書込', desc: 'print_buffered_mixed_put_area_try が分散スライスと予約サイズを一括差引きして1回で確定（syscall 0）。' },
        obuf_minimum_size_flush_prepare: { title: '溢れパス：obuffer_minimum_size_flush_prepare_define', desc: '予約上限が空き容量を超過：先にバッファをフラッシュ（1 syscall）してから新規 [curr, end) に出力します。' },
        obuf_flush_and_spill_write: { title: '溢れパス：フラッシュ後に write_all 出力', desc: '空き容量不足のためフラッシュし、write_all で書き出します。' },
        obuf_context_window_loop: { title: 'obuf 内の context_printable ループ', desc: '総量不明のため state.print_context_define を done=true まで [curr, end) に反復書込します。' },
        obuf_per_arg_print_define: { title: 'フォールバック：引数毎の print_define 再帰', desc: 'カスタム print_define により融合不可、print_control_single で順次出力します。' },
        native_fused_reserve_write: { title: '非バッファ高速パス：スタック融合 + 1回 write_all', desc: 'print_reserve_size 合計分のスタックに全て整形し、1回の write_all syscall で出力します。' },
        native_fused_dynamic_reserve_write: { title: '非バッファ高速パス：動的予約融合 + 1回 write_all', desc: '実行時サイズ総和を計算し、1ブロックに整形して1回の syscall で出力します。' },
        native_scatter_coalesce_write: { title: '非バッファ分散パス：<= 512B 結合 -> 1回 write', desc: '入力文字列をコピーせず io_scatter_t を組み、Theorem 11 により 512B 以下を1回の write に結合。' },
        native_scatter_writev: { title: '非バッファ分散パス：scatter_write_all_bytes (writev)', desc: 'io_scatter_t 配列をそのまま OS の writev へ渡し、中間コピーなしで出力します。' },
        native_scatters_reserve_coalesce: { title: '非バッファ混合パス：一時 reserve + iovec + <= 512B 結合', desc: 'reserve 引数をスタックへ整形し、定数/string_view と io_scatter_t[] を組んで 1 syscall で出力。' },
        native_dynamic_scatters_reserve_coalesce: { title: '非バッファ動的混合パス：動的 reserve + iovec 計画', desc: '実行時動的予約長から混合 io_scatter_t 計画を構築し 1 syscall で出力。' },
        native_context_capture_window: { title: '非バッファ文脈出力：>= 32B 再利用ウィンドウ', desc: '再利用ウィンドウで print_context_define を回し write_all へ流します。' },
        native_per_arg_print_define: { title: '非バッファフォールバック：引数毎 print_define', desc: '不透明な print_define により融合できず引数毎に出力します。' },
        region_direct_contiguous: { title: 'リージョン高速パス：try_rprint_direct_contiguous (0 syscall)', desc: '最悪予約長が領域残容量以下のため raw_base + offset へ直接書き込みます。' },
        region_bounded_sink_cold: { title: 'リージョン境界シンク（実長で成功）', desc: '静的上限は残容量超えだが、実出力バイト数が収まるため bounded_region_output_sink が成功します。' },
        region_overflow_throw: { title: 'fast_io::error (parse_code::overflow) 送出', desc: '実出力バイト数が oregion_view 残容量を超過し例外を送出します。' },
        to_string_concat_fast_path: { title: '無駄ゼロ経路：io::to<std::string> -> concat', desc: '空白を含まない単一 c_space_free_print_fragment は concat の厳密アロケーションに委譲されます。' },
        to_string_inplace_scan: { title: '汎用 inplace_to_decay ステージング + スキャン', desc: '一時バッファへ出力後、std::string の scan_context_define で読み取ります。' },
        to_string_inplace_scan_whitespace_stop: { title: '汎用 inplace_to_decay（空白で中断）', desc: 'std::string スキャナは空白区切りのため、空白を含む出力は先頭トークンのみ読み取られます。' }
      }
    },
    de: {
      device: 'Zielgerät',
      freeBytes: 'Freier Puffer / Kapazität (Bytes)',
      args: 'Argumentliste',
      addArg: 'Preset hinzufügen:',
      clear: 'Leeren',
      reset: 'Standard wiederherstellen',
      stepNames: ['1. Konzept & Decay', '2. Reserve-Fusion', '3. Prüfung & Dispatch', '4. Bytes & Zeiger-Δ'],
      noArgs: 'Fügen Sie oben mindestens ein Argument-Preset hinzu.',
      errGate: 'Compile-Zeit-Gate: has_raw_print_arg lehnt rohes char / C-String / Zeiger ab (mnp::chvw / mnp::os_c_str verwenden).',
      staticSum: 'Statische Reserve',
      dynamicSum: 'Dynamische Reserve',
      scatterSum: 'Scatter-Byte-Länge',
      emittedBytes: 'Ausgegebene Bytes',
      syscalls: 'OS-Syscalls',
      ptrDelta: 'Zeiger Δcurr',
      stackBuf: 'Temp- / iovec-Bytes',
      emittedOut: 'Endgültige Ausgabe-Bytes',
      putAreaViz: 'Put-Area / Kapazitäts-Check',
      branches: {
        compile_time_raw_arg_reject: { title: 'Compile-Fehler: has_raw_print_arg lehnt Argument ab', desc: 'Rohe char/Zeiger erfordern mnp::chvw bzw. mnp::os_c_str zur Vermeidung von Typambiguität.' },
        empty_run: { title: 'Leeres Argument-Pack (No-Op)', desc: 'print_freestanding_empty_run kehrt bei line=false ohne Arbeit zurück.' },
        obuf_reserve_put_area_inplace: { title: 'Fast Path: Direktes In-Place-Schreiben in [curr, end)', desc: 'Die fusionierte Reserve passt in den Put-Area-Rest: alle Argumente werden direkt geschrieben, curr einmal erhöht (0 Syscalls).' },
        obuf_mixed_put_area_inplace: { title: 'Fast Path: Gemischter Put-Area-Preflight', desc: 'print_buffered_mixed_put_area_try prüft Scatter- und Reservegrößen gegen [curr, end) und committet curr einmal (0 Syscalls).' },
        obuf_minimum_size_flush_prepare: { title: 'Überlaufpfad: obuffer_minimum_size_flush_prepare_define', desc: 'Reservegrenze übersteigt freien Puffer: flusht zuerst (1 Syscall) und schreibt dann in den leeren Puffer.' },
        obuf_flush_and_spill_write: { title: 'Überlaufpfad: Flush & write_all-Ausgabe', desc: 'Ausgabe übersteigt freien Puffer; alter Inhalt wird geflusht und via write_all ausgegeben.' },
        obuf_context_window_loop: { title: 'Kontext-Schleife im obuf-Puffer', desc: 'context_printable besitzt keine Gesamtlänge; schleift state.print_context_define bis done=true.' },
        obuf_per_arg_print_define: { title: 'Fallback: Argumentweise print_define-Rekursion', desc: 'Benutzerdefiniertes print_define verhindert Fusion; fällt auf print_control_single zurück.' },
        native_fused_reserve_write: { title: 'Ungepufferter Fast Path: Stack-Fusion + 1 write_all', desc: 'Summiert statische print_reserve_size auf den Stack, formatiert alles und ruft einmal write_all auf.' },
        native_fused_dynamic_reserve_write: { title: 'Ungepufferter Fast Path: Dynamische Fusion + 1 write_all', desc: 'Berechnet dynamische Obergrenze zur Laufzeit und schreibt mit genau 1 Syscall.' },
        native_scatter_coalesce_write: { title: 'Scatter-Pfad: <= 512B Stack-Koaleszenz -> 1 write', desc: 'Erzeugt io_scatter_t ohne Kopie; Theorem 11 koalesziert <= 512B zu einem einzigen write.' },
        native_scatter_writev: { title: 'Scatter-Pfad: Vektorisiertes scatter_write_all_bytes (writev)', desc: 'Übergibt io_scatter_t[] direkt an OS-writev ohne Zwischenkopie.' },
        native_scatters_reserve_coalesce: { title: 'Gemischter Pfad: Temp-Reserve + iovec + <= 512B-Koaleszenz', desc: 'Formatiert Reserve-Teile auf dem Stack, kombiniert io_scatter_t[] mit String-Slices und schreibt in 1 Syscall.' },
        native_dynamic_scatters_reserve_coalesce: { title: 'Gemischter Dynamik-Pfad: Dynamische Reserve + iovec', desc: 'Ermittelt dynamische Reservegrenze und emittiert via Koaleszenz/writev in 1 Syscall.' },
        native_context_capture_window: { title: 'Kontext-Capture-Fenster (>= 32B) + write_all', desc: 'find_context_capture_run_n treibt print_context_define über ein wiederverwendetes Fenster.' },
        native_per_arg_print_define: { title: 'Ungepufferter Fallback: print_define pro Argument', desc: 'Undurchsichtiges print_define teilt den Dispatch in Einzelschritte.' },
        region_direct_contiguous: { title: 'Region Fast Path: try_rprint_direct_contiguous (0 Syscalls)', desc: 'Worst-Case-Grenze passt in oregion_view; schreibt direkt nach raw_base + offset.' },
        region_bounded_sink_cold: { title: 'Region Cold Bounded Sink (passt zur Laufzeit)', desc: 'Statische Grenze > Restkapazität, tatsächliche Bytes passen jedoch über bounded_region_output_sink.' },
        region_overflow_throw: { title: 'Wirft fast_io::error (parse_code::overflow)', desc: 'Ausgabelänge übersteigt oregion_view-Kapazität; wirft parse_code::overflow.' },
        to_string_concat_fast_path: { title: 'Zero-Waste-Pfad: io::to<std::string> -> concat', desc: 'Einzelnes leerzeichenfreies Fragment nutzt direkt basic_general_concat_phase1_decay_ref_impl.' },
        to_string_inplace_scan: { title: 'Allgemeine inplace_to_decay + Scanner-Pipeline', desc: 'Formatiert in einen Zwischenpuffer und scannt via std::string::scan_context_define.' },
        to_string_inplace_scan_whitespace_stop: { title: 'Allgemeine inplace_to_decay (stoppt an Whitespace)', desc: 'Standard-std::string-Scanner trennt an Whitespace; Leerzeichen unterbrechen die Gesamtübernahme.' }
      }
    }
  };

  var CAT_CLASS = {
    reserve: 'cap-reserve',
    precise: 'cap-precise',
    dynamic: 'cap-dynamic',
    scatter: 'cap-scatter',
    static_scatter: 'cap-reserve',
    context: 'cap-context',
    direct: 'cap-direct',
    error: 'cap-error'
  };

  FIO.widget('print-dispatch', {
    deps: ['assets/js/anim-kit.js'],
    mount: function (el, config, ctx) {
      var lang = I18N[ctx.lang] ? ctx.lang : 'en';
      var L = I18N[lang];
      var esc = ctx.esc;

      var state = {
        args: Array.isArray(config && config.args) && config.args.length ? config.args.slice() : ['str_lit', 'int', 'mnp_hex', 'reserve_custom'],
        device: (config && config.device) || 'obuf',
        free: typeof (config && config.free) === 'number' ? config.free : 32,
        step: 0,
        activeArg: 0
      };

      el.classList.add('wpd-root');
      el.innerHTML =
        '<div class="wpd-bar">' +
          '<div class="wpd-ctrl-group">' +
            '<span class="w-label">' + esc(L.device) + '</span>' +
            '<div class="w-seg" data-role="dev-seg" role="group" aria-label="' + esc(L.device) + '"></div>' +
          '</div>' +
          '<div class="wpd-ctrl-group">' +
            '<label class="wpd-free-wrap" data-role="free-wrap">' +
              '<span>' + esc(L.freeBytes) + '</span>' +
              '<input class="w-range" type="range" min="0" max="96" step="1" data-role="free-range">' +
              '<input class="w-input wpd-free-num" type="number" min="0" max="4096" data-role="free-num">' +
            '</label>' +
          '</div>' +
        '</div>' +
        '<div class="wpd-args-sec">' +
          '<div class="wpd-sec-head">' +
            '<span class="w-label">' + esc(L.args) + '</span>' +
            '<div class="wpd-ctrl-group">' +
              '<button type="button" class="w-btn" data-act="reset">' + esc(L.reset) + '</button>' +
              '<button type="button" class="w-btn" data-act="clear">' + esc(L.clear) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="wpd-arg-pills" data-role="pills"></div>' +
          '<div class="wpd-add-bar">' +
            '<span class="w-label">' + esc(L.addArg) + '</span>' +
            '<div class="wpd-palette" data-role="palette"></div>' +
          '</div>' +
        '</div>' +
        '<div class="wpd-stage-wrap">' +
          '<div class="wpd-stepper" data-role="stepper"></div>' +
          '<div class="wpd-body-grid">' +
            '<div class="wpd-card">' +
              '<div class="wpd-card-head"><span data-role="left-title"></span><span class="w-chip" data-role="left-badge"></span></div>' +
              '<div class="wpd-card-body" data-role="left-body"></div>' +
            '</div>' +
            '<div class="wpd-card">' +
              '<div class="wpd-card-head"><span data-role="right-title"></span><span class="w-chip" data-role="right-badge"></span></div>' +
              '<div class="wpd-card-body" data-role="right-body"></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="wpd-ctrl-host" data-role="ctrl-host"></div>';

      var q = function (role) { return el.querySelector('[data-role="' + role + '"]'); };
      var devSeg = q('dev-seg');
      var freeWrap = q('free-wrap');
      var freeRange = q('free-range');
      var freeNum = q('free-num');
      var pillsEl = q('pills');
      var paletteEl = q('palette');
      var stepperEl = q('stepper');
      var leftTitle = q('left-title');
      var leftBadge = q('left-badge');
      var leftBody = q('left-body');
      var rightTitle = q('right-title');
      var rightBadge = q('right-badge');
      var rightBody = q('right-body');
      var ctrlHost = q('ctrl-host');

      // Device buttons
      devSeg.innerHTML = DEVICES.map(function (d) {
        return '<button type="button" data-dev="' + esc(d.id) + '" aria-pressed="' + (d.id === state.device) + '">' + esc(d.id) + '</button>';
      }).join('');

      // Preset add buttons
      paletteEl.innerHTML = PRESETS.map(function (p) {
        return '<button type="button" class="w-btn wpd-preset-btn" data-add="' + esc(p.id) + '">+ ' + esc(p.label) + '</button>';
      }).join('');

      // Timeline via anim-kit
      var tl = FIO.anim ? FIO.anim.timeline({
        length: 4,
        interval: 1500,
        reduced: !!ctx.reducedMotion,
        onStep: function (idx) {
          state.step = idx;
          render();
        }
      }) : {
        index: function () { return state.step; },
        length: 4,
        playing: function () { return false; },
        seek: function (i) { state.step = ((i % 4) + 4) % 4; render(); },
        next: function () { this.seek(state.step + 1); },
        prev: function () { this.seek(state.step - 1); },
        play: function () {},
        pause: function () {},
        toggle: function () {},
        on: function () {},
        destroy: function () {}
      };

      if (FIO.anim && FIO.anim.controls) {
        FIO.anim.controls(ctrlHost, tl, {
          labels: {
            play: ctx.t ? ctx.t('anim.play') : 'Play',
            pause: ctx.t ? ctx.t('anim.pause') : 'Pause',
            prev: ctx.t ? ctx.t('anim.prev') : 'Prev',
            next: ctx.t ? ctx.t('anim.next') : 'Next',
            step: ''
          }
        });
      }

      function renderPills(plan) {
        if (!state.args.length) {
          pillsEl.innerHTML = '<span style="color:var(--fg-subtle);font-size:12.5px">' + esc(L.noArgs) + '</span>';
          return;
        }
        pillsEl.innerHTML = plan.args.map(function (a, idx) {
          var cls = 'wpd-arg-pill' + (idx === state.activeArg ? ' active' : '') + (a.valid ? '' : ' is-err');
          var capCls = 'wpd-pill-cap ' + (CAT_CLASS[a.category] || '');
          return '<div class="' + cls + '" data-idx="' + idx + '">' +
            '<span>' + esc(a.label) + '</span>' +
            '<span class="' + capCls + '">' + esc(a.category) + '</span>' +
            '<button type="button" class="wpd-pill-act" data-move="left" data-idx="' + idx + '" aria-label="Move left">&larr;</button>' +
            '<button type="button" class="wpd-pill-act" data-move="right" data-idx="' + idx + '" aria-label="Move right">&rarr;</button>' +
            '<button type="button" class="wpd-pill-act del" data-del="' + idx + '" aria-label="Remove">&times;</button>' +
          '</div>';
        }).join('');
      }

      function render() {
        var plan = planDispatch(state);
        if (state.activeArg >= plan.args.length) state.activeArg = Math.max(0, plan.args.length - 1);

        // Sync device controls
        var devBtns = devSeg.querySelectorAll('button');
        for (var i = 0; i < devBtns.length; ++i) {
          devBtns[i].setAttribute('aria-pressed', String(devBtns[i].getAttribute('data-dev') === state.device));
        }
        var curDev = DEVICES.filter(function (d) { return d.id === state.device; })[0];
        freeWrap.style.opacity = curDev && curDev.supportsFree ? '1' : '0.45';
        freeRange.disabled = !(curDev && curDev.supportsFree);
        freeNum.disabled = !(curDev && curDev.supportsFree);
        freeRange.value = String(Math.min(96, state.free));
        freeNum.value = String(state.free);

        renderPills(plan);

        // Stepper header
        stepperEl.innerHTML = L.stepNames.map(function (title, sIdx) {
          return '<button type="button" class="wpd-step-card' + (sIdx === state.step ? ' is-current' : '') + '" data-step="' + sIdx + '">' +
            '<div class="wpd-step-num">STEP ' + (sIdx + 1) + ' / 4</div>' +
            '<div class="wpd-step-title">' + esc(title) + '</div>' +
          '</button>';
        }).join('');

        // Left card: per-arg classification & fusion summary
        leftTitle.textContent = L.stepNames[Math.min(state.step, 1)];
        leftBadge.textContent = plan.args.length + ' args';
        if (!plan.args.length) {
          leftBody.innerHTML = '<div style="color:var(--fg-subtle)">' + esc(L.noArgs) + '</div>';
        } else {
          leftBody.innerHTML = '<div class="wpd-arg-rows">' + plan.args.map(function (a) {
            var capCls = 'wpd-pill-cap ' + (CAT_CLASS[a.category] || '');
            var boundLabel = a.category === 'error'
              ? 'ERROR'
              : (a.reserveBound ? ('rsv ' + a.reserveBound + 'B') : a.dynamicBound ? ('dyn ' + a.dynamicBound + 'B') : (a.emittedBytes + 'B'));
            return '<div class="wpd-arg-row' + (a.valid ? '' : ' is-err') + '">' +
              '<span class="' + capCls + '">' + esc(a.concept) + '</span>' +
              '<span class="w-mono">' + esc(a.cppType) + ' &rarr; ' + esc(a.normalizedType) + '</span>' +
              '<span class="w-chip">' + esc(boundLabel) + '</span>' +
              '<div class="wpd-arg-cpo">CPO: ' + esc(a.cpos.join(', ')) + '</div>' +
            '</div>';
          }).join('') + '</div>';
        }

        // Right card: step-dependent dispatch & byte visualization
        var bInfo = L.branches[plan.branchId] || { title: plan.branchId, desc: '' };
        var bannerCls = 'wpd-path-banner ' + (plan.status === 'error' ? 'err' : plan.status === 'warn' ? 'warn' : 'ok');
        rightTitle.textContent = L.stepNames[state.step];
        rightBadge.textContent = curDev ? curDev.label : state.device;

        var freeDenom = Math.max(state.free, plan.contiguousWorstBound, plan.emittedBytes, 1);
        var usedPct = Math.round((Math.min(plan.emittedBytes, freeDenom) / freeDenom) * 100);
        var spillOrOver = plan.status === 'error' ? 'over' : (plan.status === 'warn' ? 'spill' : 'used');

        var metricsHtml =
          '<div class="wpd-metrics">' +
            '<div class="wpd-metric"><b>' + plan.staticReserveSum + ' B</b><span>' + esc(L.staticSum) + '</span></div>' +
            '<div class="wpd-metric"><b>' + plan.dynamicReserveSum + ' B</b><span>' + esc(L.dynamicSum) + '</span></div>' +
            '<div class="wpd-metric"><b>' + plan.scatterBytesSum + ' B</b><span>' + esc(L.scatterSum) + '</span></div>' +
            '<div class="wpd-metric"><b>' + plan.emittedBytes + ' B</b><span>' + esc(L.emittedBytes) + '</span></div>' +
            '<div class="wpd-metric"><b>' + plan.syscalls + '</b><span>' + esc(L.syscalls) + '</span></div>' +
            '<div class="wpd-metric"><b>+' + plan.pointerDelta + ' B</b><span>' + esc(L.ptrDelta) + '</span></div>' +
          '</div>';

        var bannerHtml =
          '<div class="' + bannerCls + '" aria-live="polite">' +
            '<div class="wpd-path-title"><span>' + esc(bInfo.title) + '</span><span class="w-chip">' + esc(plan.headerRef) + '</span></div>' +
            '<div class="wpd-path-detail">' + esc(bInfo.desc) + '</div>' +
          '</div>';

        var vizHtml = '';
        if (state.step === 2 || curDev.supportsFree) {
          vizHtml += '<div><div class="w-label" style="margin-bottom:4px">' + esc(L.putAreaViz) +
            ' (need ' + (plan.contiguousWorstBound || plan.emittedBytes) + 'B / free ' + state.free + 'B)</div>' +
            '<div class="wpd-ptr-bar"><div class="wpd-ptr-seg ' + spillOrOver + '" style="width:' + usedPct + '%"></div></div></div>';
        }
        if (state.step === 3 || plan.status !== 'error') {
          vizHtml += '<div><div class="w-label" style="margin-bottom:4px">' + esc(L.emittedOut) + ' (' + plan.emittedBytes + 'B)</div>' +
            '<div class="wpd-emitted">' + esc(plan.emittedText || '(empty)') + '</div></div>' +
            '<div class="wpd-grid-host" data-role="grid-host"></div>';
        }

        rightBody.innerHTML = metricsHtml + bannerHtml + vizHtml;

        var gridHost = rightBody.querySelector('[data-role="grid-host"]');
        if (gridHost && FIO.anim && FIO.anim.byteGrid && plan.emittedText && state.step >= 2) {
          var cells = [];
          for (var ci = 0; ci < Math.min(plan.emittedText.length, 48); ++ci) {
            cells.push({ label: plan.emittedText[ci], state: plan.status === 'error' ? 'err' : (state.step === 3 ? 'ok' : 'hot') });
          }
          FIO.anim.byteGrid(gridHost, cells, { label: 'CharT[' + plan.emittedText.length + ']' });
        }
      }

      function closestAttr(node, stopEl, attr) {
        var cur = node;
        while (cur && cur !== stopEl) {
          if (cur.getAttribute && cur.getAttribute(attr) !== null) return cur;
          cur = cur.parentNode;
        }
        return null;
      }

      function closestClass(node, stopEl, cls) {
        var cur = node;
        while (cur && cur !== stopEl) {
          if (cur.classList && cur.classList.contains && cur.classList.contains(cls)) return cur;
          cur = cur.parentNode;
        }
        return null;
      }

      // Event delegation
      el.addEventListener('click', function (ev) {
        var t = ev.target;
        var devBtn = closestAttr(t, el, 'data-dev');
        if (devBtn) {
          state.device = devBtn.getAttribute('data-dev');
          render();
          return;
        }
        var addBtn = closestAttr(t, el, 'data-add');
        if (addBtn) {
          state.args.push(addBtn.getAttribute('data-add'));
          state.activeArg = state.args.length - 1;
          render();
          return;
        }
        var delBtn = closestAttr(t, el, 'data-del');
        if (delBtn) {
          var idx = parseInt(delBtn.getAttribute('data-del'), 10);
          if (!isNaN(idx)) state.args.splice(idx, 1);
          render();
          return;
        }
        var mvBtn = closestAttr(t, el, 'data-move');
        if (mvBtn) {
          var mIdx = parseInt(mvBtn.getAttribute('data-idx'), 10);
          var dir = mvBtn.getAttribute('data-move') === 'left' ? -1 : 1;
          var target = mIdx + dir;
          if (target >= 0 && target < state.args.length) {
            var tmp = state.args[mIdx];
            state.args[mIdx] = state.args[target];
            state.args[target] = tmp;
            state.activeArg = target;
            render();
          }
          return;
        }
        var pill = closestClass(t, el, 'wpd-arg-pill');
        if (pill && !closestAttr(t, pill, 'data-del') && !closestAttr(t, pill, 'data-move')) {
          state.activeArg = parseInt(pill.getAttribute('data-idx'), 10) || 0;
          render();
          return;
        }
        var stepBtn = closestAttr(t, el, 'data-step');
        if (stepBtn) {
          tl.seek(parseInt(stepBtn.getAttribute('data-step'), 10) || 0);
          return;
        }
        var actBtn = closestAttr(t, el, 'data-act');
        if (actBtn) {
          var act = actBtn.getAttribute('data-act');
          if (act === 'clear') { state.args = []; render(); }
          if (act === 'reset') {
            state.args = ['str_lit', 'int', 'mnp_hex', 'reserve_custom'];
            state.device = 'obuf';
            state.free = 32;
            render();
          }
        }
      });

      function onFreeInput(ev) {
        var val = parseInt(ev.target.value, 10);
        state.free = isNaN(val) ? 0 : Math.max(0, Math.min(4096, val));
        render();
      }
      freeRange.addEventListener('input', onFreeInput);
      freeNum.addEventListener('input', onFreeInput);

      render();
      return function () {
        if (tl && tl.destroy) tl.destroy();
      };
    }
  });
})();
