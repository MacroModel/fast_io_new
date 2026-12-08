#!/usr/bin/env node
/* gen-api-index.mjs — parses share/fast_io/fast_io_inc/*.inc (and subdirs)
   and emits documents/web/data/api.js with FIO.data.api.
   Usage: node documents/web/tools/gen-api-index.mjs */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(WEB, '../..');
const INC_DIR = path.join(ROOT, 'share/fast_io/fast_io_inc');

/* Load concepts set for accurate concept vs type/function classification */
const conceptCtx = { window: { FIO: { data: {} } }, FIO: { data: {} } };
vm.createContext(conceptCtx);
if (fs.existsSync(path.join(WEB, 'data/concepts.js'))) {
  vm.runInContext(fs.readFileSync(path.join(WEB, 'data/concepts.js'), 'utf8'), conceptCtx);
}
const CONCEPTS = new Set();
const CPOS = new Set();
for (const n of (conceptCtx.FIO.data.concepts || {}).nodes || []) {
  if (n.k === 'concept') CONCEPTS.add(n.n);
  if (n.k === 'cpo') CPOS.add(n.n);
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.inc')) out.push(p);
  }
  return out;
}

const KNOWN_FUNCS = new Set([
  'print', 'println', 'perr', 'perrln', 'panic', 'panicln', 'scan', 'debug_print', 'debug_println',
  'debug_perr', 'debug_perrln', 'to', 'inplace_to', 'basic_to', 'basic_inplace_to', 'wto', 'winplace_to',
  'u8to', 'u8inplace_to', 'u16to', 'u16inplace_to', 'u32to', 'u32inplace_to',
  'pprint', 'pprintln', 'pscan', 'rprint', 'rprintln', 'rscan', 'parse_by_scan',
  'transmit', 'transmit_some', 'transmit_all',
  'sptransmit', 'sptransmit_some', 'sptransmit_all', 'srtransmit', 'srtransmit_some', 'srtransmit_all',
  'pstransmit', 'pstransmit_some', 'pstransmit_all', 'pptransmit', 'pptransmit_some', 'pptransmit_all',
  'prtransmit', 'prtransmit_some', 'prtransmit_all', 'rstransmit', 'rstransmit_some', 'rstransmit_all',
  'rptransmit', 'rptransmit_some', 'rptransmit_all', 'rrtransmit', 'rrtransmit_some', 'rrtransmit_all',
  'concat', 'wconcat', 'u8concat', 'u16concat', 'u32concat', 'concat_fast_io', 'basic_general_concat',
  'to_lf', 'to_cr', 'to_crlf', 'make_itranscoder', 'make_otranscoder', 'make_iotranscoder',
  'subregion', 'establish_file_region', 'iregion', 'oregion', 'ioregion', 'padded_iregion', 'commit',
  'invoke', 'wait_all', 'wait_all_range', 'schedule_on', 'schedule_on_node', 'schedule_coroutines_batch',
  'schedule_delayed', 'schedule_repeating', 'advance_tick', 'parallel_for', 'parallel_reduce', 'parallel_sort',
  'parallel_submit', 'parallel_wait', 'simd_timsort', 'simd_vqsort', 'cache_numa_topology',
  'scheduler_concurrency', 'scheduler_is_single_threaded', 'scheduler_worker_index', 'make_executor_ref',
  'fast_terminate', 'unreachable', 'noexcept_call', 'byte_swap', 'cstr_len', 'cstr_nlen', 'throw_parse_code',
  'to_code', 'parse_domain_value', 'poly1305_authenticate', 'poly1305_verify', 'rapidhash64',
  'nt_stdin', 'nt_stdout', 'nt_stderr', 'in', 'out', 'err', 'dbg', 'u8in', 'u8out', 'u8err', 'u8dbg',
  'win', 'wout', 'werr', 'wdbg', 'u16in', 'u16out', 'u16err', 'u32in', 'u32out', 'u32err',
  'c_stdin', 'c_stdout', 'c_stderr', 'wc_stdin', 'wc_stdout', 'wc_stderr',
  'posix_stdin', 'posix_stdout', 'posix_stderr', 'win32_stdin', 'win32_stdout', 'win32_stderr',
  'zw_stdin', 'zw_stdout', 'zw_stderr'
]);

const KNOWN_CPO = new Set([
  'print_alias_define', 'print_reserve_size', 'print_reserve_define', 'print_define_internal_shift',
  'print_scatter_define', 'scan_contiguous_define', 'scan_context_type', 'scan_context_define',
  'scan_context_eof_define', 'output_checkpoint_define', 'output_rollback_define', 'region_persist_define',
  'atomic_write_granularity_define', 'device_sync_define', 'device_sync_range_define',
  'atomic_pwrite_all_bytes_define', 'scatter_atomic_pwrite_all_bytes_define',
  'durable_pwrite_all_bytes_define', 'durable_scatter_pwrite_all_bytes_define',
  'transcode_buffer_sizes_define', 'io_print_forward', 'io_print_alias'
]);

function classifyKind(name, ns) {
  if (CONCEPTS.has(name)) return 'concept';
  if (KNOWN_CPO.has(name) || CPOS.has(name) || /_define$/.test(name)) return 'cpo';
  if (ns.includes('manipulators') || ns.includes('mnp')) return 'manip';
  if (KNOWN_FUNCS.has(name) || /^(write|read|pwrite|pread|rwrite|rread|scatter_|rfill|pfill|rtranscode|ptranscode|io_stream_|persist_|crc32c|mask_crc32c|unmask_crc32c|checkpoint|rollback|atomic_write_limits|atomic_pwrite|atomic_rwrite|commit_batch|pcommit_batch|rcommit_batch|verify_batch_frame|sync_|flush_cachelines|memory_persist|print_|scan_|my_|uninitialized_|find_|copy|fill|rotate|equal|lower_bound|lexicographical_|nonoverlapped_|non_overlapped_)/.test(name)) return 'function';
  return 'type';
}

const EXACT_PAGE = {
  print: 'print', println: 'print', perr: 'print', perrln: 'print', panic: 'print', panicln: 'print',
  debug_print: 'print', debug_println: 'print', debug_perr: 'print', debug_perrln: 'print',
  scan: 'scan', parse_by_scan: 'scan', parse_code: 'scan', throw_parse_code: 'scan',
  to: 'to-concat', inplace_to: 'to-concat', basic_to: 'to-concat', basic_inplace_to: 'to-concat',
  wto: 'to-concat', winplace_to: 'to-concat', u8to: 'to-concat', u8inplace_to: 'to-concat',
  u16to: 'to-concat', u16inplace_to: 'to-concat', u32to: 'to-concat', u32inplace_to: 'to-concat',
  concat: 'to-concat', wconcat: 'to-concat', u8concat: 'to-concat', u16concat: 'to-concat', u32concat: 'to-concat',
  basic_general_concat: 'to-concat', concat_fast_io: 'to-concat',
  pprint: 'positioned', pprintln: 'positioned', pscan: 'positioned',
  rprint: 'region', rprintln: 'region', rscan: 'region', subregion: 'region',
  establish_file_region: 'region', iregion: 'region', oregion: 'region', ioregion: 'region',
  padded_iregion: 'region', commit: 'region', region_cache_policy: 'region',
  region_copy_spec: 'region', region_relocation_kind: 'region', region_relocation_patch: 'region',
  region_relocated_copy_spec: 'region',
  transmit: 'transmit', transmit_some: 'transmit', transmit_all: 'transmit',
  print_alias_define: 'custom-types', print_reserve_size: 'custom-types', print_reserve_define: 'custom-types',
  print_define_internal_shift: 'custom-types', print_scatter_define: 'custom-types',
  scan_contiguous_define: 'custom-types', scan_context_type: 'custom-types',
  scan_context_define: 'custom-types', scan_context_eof_define: 'custom-types',
  io_alias_type_t: 'custom-types', io_reserve_type_t: 'custom-types', io_reserve_type: 'custom-types',
  io_print_forward: 'cpo-network', io_print_alias: 'cpo-network', print_freestanding: 'print-dispatch',
  print_freestanding_okay: 'print-dispatch', print_freestanding_decay: 'print-dispatch',
  scan_freestanding_decay: 'scan', output_stream_ref: 'cpo-network',
  basic_io_scatter_t: 'buffers', pr_rsv_size: 'custom-types', pr_rsv_to_iterator_unchecked: 'custom-types',
  open_mode: 'tut-files', io_temp: 'tut-files', io_temp_t: 'tut-files', io_dup: 'tut-files',
  dir_file: 'tut-files', dir_io_observer: 'tut-files', access_how: 'tut-files', file_lock_mode: 'tut-files',
  mmap_prot: 'tut-files', mmap_flags: 'tut-files', utime_flags: 'tut-files', unix_timestamp_option: 'tut-files',
  well_known_directory: 'tut-files',
  in: 'tut-input', u8in: 'tut-input', win: 'tut-input', u16in: 'tut-input', u32in: 'tut-input',
  out: 'tut-output', err: 'tut-output', u8out: 'tut-output', u8err: 'tut-output',
  wout: 'tut-output', werr: 'tut-output', u16out: 'tut-output', u32out: 'tut-output',
  debug_out: 'tut-output', debug_err: 'tut-output',
  print: 'tut-output', println: 'tut-output', perr: 'tut-output', perrln: 'tut-output',
  debug_print: 'tut-output', debug_println: 'tut-output', debug_perr: 'tut-output', debug_perrln: 'tut-output',
  panic: 'tut-output', panicln: 'tut-output',
  scan: 'tut-input', parse_by_scan: 'tut-input', parse_code: 'tut-input', throw_parse_code: 'tut-input',
  concat_std: 'tut-strings', concat_fast_io: 'tut-strings', concatln_fast_io: 'tut-strings',
  concatln_std: 'tut-strings', to: 'tut-strings', inplace_to: 'tut-strings', basic_to: 'tut-strings',
  basic_inplace_to: 'tut-strings', basic_general_concat: 'tut-strings',
  wto: 'tut-strings', u8to: 'tut-strings', u16to: 'tut-strings', u32to: 'tut-strings',
  winplace_to: 'tut-strings', u8inplace_to: 'tut-strings', u16inplace_to: 'tut-strings', u32inplace_to: 'tut-strings',
  pprint: 'tut-positioned', pprintln: 'tut-positioned', pscan: 'tut-positioned',
  seekdir: 'tut-positioned', seekdir_constant: 'tut-positioned', seek_beg: 'tut-positioned',
  seek_cur: 'tut-positioned', seek_end: 'tut-positioned', seek_beg_t: 'tut-positioned',
  seek_cur_t: 'tut-positioned', seek_end_t: 'tut-positioned', basic_io_fpos: 'tut-positioned',
  io_fpos: 'tut-positioned', fpos: 'tut-positioned', beg: 'tut-positioned', cur: 'tut-positioned', end: 'tut-positioned',
  rprint: 'tut-memory', rprintln: 'tut-memory', rscan: 'tut-memory',
  basic_file_ioregion: 'tut-memory', basic_file_iregion: 'tut-memory', basic_file_oregion: 'tut-memory',
  allocation_region_file_writer: 'tut-memory',
  transmit: 'tut-copy', transmit64: 'tut-copy',
  ipv4: 'net-ipc', ipv6: 'net-ipc', to_ip: 'net-ipc', to_ip_address: 'net-ipc',
  contiguous_range_padding_size: 'region', scatter_atomic_pwrite_all_bytes_define: 'tx-batch',
  get_id: 'tut-parallel', sleep_for: 'tut-parallel', sleep_until: 'tut-parallel', yield: 'tut-parallel',
  error: 'quickstart', error_type_t: 'quickstart', error_type: 'quickstart', error_domain: 'quickstart',
  is_domain: 'quickstart', to_code: 'quickstart', parse_domain_value: 'quickstart',
  fast_terminate: 'install', unreachable: 'install', noexcept_call: 'install',
  little_endian: 'manipulators', big_endian: 'manipulators', byte_swap: 'numeric',
  cstr_len: 'numeric', cstr_nlen: 'numeric',
  basic_io_lockable: 'buffers', basic_io_lockable_nonmovable: 'buffers',
  stream_ref_decay_lock_guard: 'buffers', unlock_stream_ref_decay_lock_guard: 'buffers',
  output_stream_mutex_ref_decay: 'buffers', output_stream_unlocked_ref_decay: 'buffers',
  io_stream_seek_bytes: 'stream', borrowed_terminal_input: 'stream', char_literal_v: 'print',
  input_device: 'stream', output_device: 'stream', device: 'stream',
  stream_input_device: 'stream', stream_output_device: 'stream', stream_io_device: 'stream',
  buffered_stream_input_device: 'buffers', buffered_stream_output_device: 'buffers',
  dummy_buffer_output_stream: 'buffers', uint_least64_subseconds_per_second: 'quickstart'
};

function mapPage(name, ns, incFile) {
  if (/^(hex|dec|oct|bin|base|width|left|right|middle|fixed|scientific|general|hexfloat|boolalpha|os_c_str|strvw|chvw|cond|follow|pointervw|addrvw|comma|rgvw|escaped|upper|lower)$/.test(name) && ns.includes('manipulators')) return 'tut-format';
  if (name === 'async' || name === 'basic_async') return ns.includes('manipulators') ? 'tut-async' : 'sync-async';
  if (EXACT_PAGE[name]) return EXACT_PAGE[name];
  if (ns.includes('manipulators::transactional') || /^(rollback_guard|write_batch)$/.test(name)) return 'tut-transactions';
  if (incFile.startsWith('dsal/')) return 'dsal';
  if (incFile.startsWith('legacy/')) return 'legacy';
  if (incFile.startsWith('core/allocation')) return 'dsal';
  if (incFile === 'crypto.inc' || ns.includes('secure')) return 'crypto';
  if (incFile === 'freestanding.inc' || incFile === 'intrinsics.inc' || incFile === 'detail.inc') return 'header-map';
  if (incFile === 'io_buffer.inc') return 'buffers';
  if (incFile.startsWith('host/')) return 'device-layers';
  if (ns.includes('tx') || ns.includes('transactional') || /^(atomic_|durable_|device_sync_|output_checkpoint|output_rollback|region_persist|rollback|crc32c|mask_crc32c|unmask_crc32c|persist_|flush_cachelines|memory_persist|sync_|checkpoint|commit_batch|pcommit_batch|rcommit_batch|verify_batch|write_batch|basic_write_batch|persistent_memory|range_durable)/.test(name)) {
    return /^(write_batch|basic_write_batch|rollback_guard|checkpoint|rollback|commit_batch|pcommit|rcommit|verify_batch|sync_|persist_|flush_cachelines|memory_persist|write_batch_savepoint|atomic_pwrite|atomic_rwrite|scatter_atomic)/.test(name) ? 'tx-batch' : 'transactional';
  }
  if (ns.includes('async') || name === 'async' || name === 'basic_async') {
    if (/uring|ioring|iocp|kqueue|epoll|poll|tick|coro_frame_slab|detached_fiber|schedule_delayed|schedule_repeating|advance_tick/.test(name)) return 'async-backends';
    return 'sync-async';
  }
  if (ns.includes('parallel') || /^parallel|simd_timsort|simd_vqsort|cache_numa|work_stealing|executor_ref|affinity_partitioner|blocked_range|deterministic_serial|inline_serial|locality_affinity|scheduler|splittable_range|task_leaf|range_leaf|wait_token|absorbable_sink|transcode_absorbable|annotated_operand|default_scheduler|io_options|schedule_kind|task_kind/.test(name)) {
    if (/(work_stealing_pool|scheduler|locality_affinity|deterministic_serial|inline_serial|cache_numa|executor_ref|schedule_on|schedule_coroutines|simd_|parallel_for|parallel_reduce|parallel_invoke|parallel_merge|parallel_inclusive|parallel_exclusive|parallel_find|blocked_range|affinity_partitioner|task_group|feeder)/.test(name)) return 'parallel-algorithms';
    return 'parallel';
  }
  if (ns.includes('manipulators') || ns.includes('mnp')) return 'manipulators';
  if (ns.includes('transcoders') || /transcod|eol|crlf|lf_to|cr_to/.test(name)) return 'transcode';
  if (/^[spr]{2}transmit/.test(name)) return 'transmit';
  if (/^(pwrite|pread|scatter_p|pfill|ptranscode|positioned_|vectored_positioned)/.test(name)) return 'positioned';
  if (/^(rwrite|rread|scatter_r|rfill|rtranscode|region_|contiguous_.*region|padded_input_region|cache_temporal|commit_capable|sliceable_|direct_transcodable_region|vectored_region)/.test(name) || /region_view$/.test(name)) return /region_view$/.test(name) ? 'tut-memory' : 'region';
  if (/^(write_|read_|scatter_write|scatter_read)/.test(name)) return 'stream';
  if (/buffer_view|ibuf|obuf|iobuf/.test(name)) return 'buffers';
  if (/pipe|socket|process|net/.test(name)) return 'net-ipc';
  if (/^(posix|win32|nt|zw|native|w?c_file|w?filebuf)/.test(name) || /(posix|win32|nt|zw)_/.test(name)) return 'device-layers';
  if (incFile === 'device.inc') return 'tut-files';
  if (incFile === 'hosted.inc') return 'tut-files';
  if (ns.includes('char_category')) return 'scan';
  return 'header-map';
}

const files = walk(INC_DIR).sort();
const seen = new Map();
const items = [];

for (const f of files) {
  const relInc = path.relative(INC_DIR, f).split(path.sep).join('/');
  const raw = fs.readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  const nsStack = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\/\/.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const nsOpen = /^(?:export\s+)?(?:inline\s+)?namespace\s+([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)\s*\{?$/.exec(line);
    if (nsOpen) {
      nsStack.push(nsOpen[1]);
      continue;
    }
    if (line === '{') {
      if (!nsStack.length) nsStack.push('');
      continue;
    }
    if (line.startsWith('}')) {
      nsStack.pop();
      continue;
    }
    const nsAlias = /^namespace\s+([A-Za-z_]\w*)\s*=\s*([^;]+);/.exec(line);
    if (nsAlias) {
      const ns = nsStack.filter(Boolean).join('::') || 'fast_io';
      const key = ns + '::' + nsAlias[1];
      if (!seen.has(key)) {
        seen.set(key, true);
        items.push({
          n: nsAlias[1],
          ns,
          k: 'alias',
          inc: relInc,
          ln: i + 1,
          p: mapPage(nsAlias[1], ns, relInc)
        });
      }
      continue;
    }
    const um = /^using\s+(::fast_io::[^;]+);/.exec(line);
    if (um) {
      const target = um[1].trim();
      const parts = target.split('::').filter(Boolean);
      const name = parts[parts.length - 1];
      const ns = nsStack.filter(Boolean).join('::') || 'fast_io';
      const key = ns + '::' + name;
      if (!seen.has(key)) {
        seen.set(key, true);
        items.push({
          n: name,
          ns,
          q: target,
          k: classifyKind(name, ns),
          inc: relInc,
          ln: i + 1,
          p: mapPage(name, ns, relInc)
        });
      }
    }
  }
}

items.sort((a, b) => a.n.localeCompare(b.n) || a.ns.localeCompare(b.ns));
const payload = {
  generated: new Date().toISOString().slice(0, 10),
  count: items.length,
  items
};
fs.mkdirSync(path.join(WEB, 'data'), { recursive: true });
fs.writeFileSync(
  path.join(WEB, 'data/api.js'),
  '/* GENERATED by documents/web/tools/gen-api-index.mjs — do not edit by hand. */\n(window.FIO = window.FIO || { data: {} }).data = window.FIO.data || {};\nFIO.data.api = ' + JSON.stringify(payload) + ';\n'
);
const unmapped = items.filter((x) => !x.p).length;
console.log('API items:', items.length, 'files:', files.length, 'unmapped:', unmapped);
