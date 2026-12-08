#!/usr/bin/env node
/**
 * Generate documents/web/data/satisfaction.js by compiling and running a real
 * C++26 concept-satisfaction probe against the fast_io headers.
 *
 * Output schema:
 *   FIO.data.satisfaction = {
 *     generated: ISO-8601 timestamp,
 *     compiler: compiler version string + flags,
 *     types: [{ id, cpp, group }],
 *     concepts: [exact concept ID strings from data/concepts.js],
 *     matrix: number[][] // matrix[conceptIndex][typeIndex] -> 1 | 0
 *   };
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(WEB_DIR, '../..');
const CONCEPTS_JS = path.join(WEB_DIR, 'data/concepts.js');
const OUT_JS = path.join(WEB_DIR, 'data/satisfaction.js');

const CXX = process.env.CXX || 'g++';
const CXX_FLAGS = ['-std=c++26', '-O2', '-I', path.join(REPO_ROOT, 'include'), '-pthread'];

// 1. Load real concept inventory from data/concepts.js
function loadConceptsMap() {
  const code = fs.readFileSync(CONCEPTS_JS, 'utf8');
  const ctx = { FIO: { data: {} } };
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  const byId = new Map();
  for (const n of ctx.FIO.data.concepts.nodes) {
    if (n.k === 'concept') byId.set(n.id, n);
  }
  return byId;
}

// 2. Curated list of real concepts (all validated against data/concepts.js)
// arity: 'type' -> Concept<T>; 'char_type' -> Concept<char, T>
const PROBE_CONCEPTS = [
  // Stream family (S)
  { id: 'fast_io::io::input_device', arity: 'type' },
  { id: 'fast_io::io::output_device', arity: 'type' },
  { id: 'fast_io::io::device', arity: 'type' },
  { id: 'fast_io::io::stream_input_device', arity: 'type' },
  { id: 'fast_io::io::stream_output_device', arity: 'type' },
  { id: 'fast_io::io::stream_io_device', arity: 'type' },
  { id: 'fast_io::io::buffered_stream_input_device', arity: 'type' },
  { id: 'fast_io::io::buffered_stream_output_device', arity: 'type' },
  { id: 'fast_io::operations::decay::defines::has_obuffer_basic_operations', arity: 'type' },
  { id: 'fast_io::operations::decay::defines::has_output_or_io_stream_mutex_ref_define', arity: 'type' },

  // Positioned family (P)
  { id: 'fast_io::io::positioned_input_device', arity: 'type' },
  { id: 'fast_io::io::positioned_output_device', arity: 'type' },
  { id: 'fast_io::io::positioned_io_device', arity: 'type' },
  { id: 'fast_io::io::positioned_byte_output_device', arity: 'type' },
  { id: 'fast_io::io::vectored_positioned_output_device', arity: 'type' },

  // Region family (R)
  { id: 'fast_io::io::region_size_measurable', arity: 'type' },
  { id: 'fast_io::io::region_input_device', arity: 'type' },
  { id: 'fast_io::io::region_output_device', arity: 'type' },
  { id: 'fast_io::io::region_io_device', arity: 'type' },
  { id: 'fast_io::io::contiguous_input_region', arity: 'type' },
  { id: 'fast_io::io::contiguous_output_region', arity: 'type' },
  { id: 'fast_io::io::sliceable_output_region', arity: 'type' },

  // Value domain (V): print, scan, string-like
  { id: 'fast_io::alias_printable', arity: 'type' },
  { id: 'fast_io::reserve_printable', arity: 'char_type' },
  { id: 'fast_io::dynamic_reserve_printable', arity: 'char_type' },
  { id: 'fast_io::precise_reserve_printable', arity: 'char_type' },
  { id: 'fast_io::static_precise_reserve_printable', arity: 'char_type' },
  { id: 'fast_io::reserve_scatters_printable', arity: 'char_type' },
  { id: 'fast_io::scatter_printable', arity: 'char_type' },
  { id: 'fast_io::borrowed_scatter_source', arity: 'char_type' },
  { id: 'fast_io::context_printable', arity: 'char_type' },
  { id: 'fast_io::printable', arity: 'char_type' },
  { id: 'fast_io::contiguous_scannable', arity: 'char_type' },
  { id: 'fast_io::context_scannable', arity: 'char_type' },
  { id: 'fast_io::terminal_scannable', arity: 'char_type' },
  { id: 'fast_io::strlike', arity: 'char_type' }
];

// 3. Curated sample types spanning primitives, manipulators, strings, custom CPO types, and I/O devices
const PROBE_TYPES = [
  // Built-in scalars
  { id: 'int', cpp: 'int', group: 'scalar' },
  { id: 'unsigned', cpp: 'unsigned', group: 'scalar' },
  { id: 'int_least64_t', cpp: 'std::int_least64_t', group: 'scalar' },
  { id: 'double', cpp: 'double', group: 'scalar' },
  { id: 'char', cpp: 'char', group: 'scalar' },

  // Strings & literals
  { id: 'str_literal_6', cpp: 'char const (&)[6]', group: 'string' },
  { id: 'std_string_view', cpp: 'std::string_view', group: 'string' },
  { id: 'std_string', cpp: 'std::string', group: 'string' },
  { id: 'fast_io_string', cpp: 'fast_io::string', group: 'string' },
  { id: 'io_scatter_t', cpp: 'fast_io::basic_io_scatter_t<char>', group: 'string' },

  // Manipulators & normalized alias forms
  { id: 'mnp_hex_uint', cpp: 'decltype(fast_io::mnp::hex(0u))', group: 'manip' },
  { id: 'mnp_os_c_str', cpp: 'decltype(fast_io::mnp::os_c_str(""))', group: 'manip' },
  { id: 'mnp_chvw', cpp: 'decltype(fast_io::mnp::chvw(\'a\'))', group: 'manip' },
  { id: 'alias_double', cpp: 'decltype(fast_io::io_print_alias(1.5))', group: 'manip' },
  { id: 'alias_literal', cpp: 'decltype(fast_io::io_print_alias("hello"))', group: 'manip' },
  { id: 'mnp_whole_get', cpp: 'decltype(fast_io::mnp::whole_get(std::declval<std::string&>()))', group: 'manip' },
  { id: 'scan_int_alias', cpp: 'decltype(fast_io::io_scan_alias(std::declval<int&>()))', group: 'manip' },

  // Custom CPO structs
  { id: 'custom_reserve', cpp: 'batchd_probe::custom_reserve', group: 'custom' },
  { id: 'custom_precise', cpp: 'batchd_probe::custom_precise', group: 'custom' },
  { id: 'custom_dynamic_reserve', cpp: 'batchd_probe::custom_dynamic_reserve', group: 'custom' },
  { id: 'custom_scatter', cpp: 'batchd_probe::custom_scatter', group: 'custom' },
  { id: 'custom_reserve_scatters', cpp: 'batchd_probe::custom_reserve_scatters', group: 'custom' },
  { id: 'custom_context', cpp: 'batchd_probe::custom_context', group: 'custom' },
  { id: 'custom_direct', cpp: 'batchd_probe::custom_direct', group: 'custom' },

  // File & stream handles / observers
  { id: 'native_file', cpp: 'fast_io::native_file', group: 'device' },
  { id: 'obuf_file', cpp: 'fast_io::obuf_file', group: 'device' },
  { id: 'obuf_file_ref', cpp: 'decltype(fast_io::operations::output_stream_ref(std::declval<fast_io::obuf_file&>()))', group: 'buffer' },
  { id: 'ibuf_file', cpp: 'fast_io::ibuf_file', group: 'device' },
  { id: 'c_file', cpp: 'fast_io::c_file', group: 'device' },
  { id: 'c_file_unlocked', cpp: 'fast_io::c_file_unlocked', group: 'device' },
  { id: 'posix_file', cpp: 'fast_io::posix_file', group: 'device' },
  { id: 'obuffer_view', cpp: 'fast_io::obuffer_view', group: 'buffer' },
  { id: 'dynamic_output_buffer', cpp: 'fast_io::basic_dynamic_output_buffer<char>', group: 'buffer' },

  // Memory regions
  { id: 'oregion_view', cpp: 'fast_io::oregion_view', group: 'region' },
  { id: 'iregion_view', cpp: 'fast_io::iregion_view', group: 'region' },
  { id: 'ioregion_view', cpp: 'fast_io::ioregion_view', group: 'region' }
];

function validateAgainstConcepts(byId) {
  const missing = [];
  for (const c of PROBE_CONCEPTS) {
    if (!byId.has(c.id)) missing.push(c.id);
  }
  if (missing.length) {
    throw new Error(`Concept IDs missing from data/concepts.js:\n  ${missing.join('\n  ')}`);
  }
}

function buildCppSource() {
  const conceptChecks = PROBE_CONCEPTS.map((c, ci) => {
    const fn = c.arity === 'char_type'
      ? `::${c.id}<char, T>`
      : `::${c.id}<T>`;
    return `  row[${ci}] = ${fn} ? 1 : 0;`;
  }).join('\n');

  const typeInvocations = PROBE_TYPES.map((t, ti) => {
    return `  probe_type<${t.cpp}>("${t.id}", ${ti}, grid);`;
  }).join('\n');

  return `// Auto-generated temporary probe by documents/web/tools/gen-satisfaction.mjs
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <utility>

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

namespace batchd_probe {

struct custom_reserve {
  int val{};
};
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, custom_reserve>) noexcept {
  return 16;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, custom_reserve>, char* iter, custom_reserve v) noexcept {
  *iter++ = '#';
  return fast_io::print_reserve_define(fast_io::io_reserve_type<char, int>, iter, v.val);
}

struct custom_precise {
  std::uint32_t id{};
};
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, custom_precise>) noexcept {
  return 6;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, custom_precise>, char* iter, custom_precise v) noexcept {
  *iter++ = 'P';
  *iter++ = '0' + static_cast<char>((v.id / 10) % 10);
  *iter++ = '0' + static_cast<char>(v.id % 10);
  return iter;
}
inline constexpr std::size_t print_reserve_precise_size(fast_io::io_reserve_type_t<char, custom_precise>, custom_precise) noexcept {
  return 3;
}
inline constexpr char* print_reserve_precise_define(fast_io::io_reserve_type_t<char, custom_precise>, char* iter, std::size_t, custom_precise v) noexcept {
  return print_reserve_define(fast_io::io_reserve_type<char, custom_precise>, iter, v);
}

struct custom_dynamic_reserve {
  std::size_t count{};
};
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, custom_dynamic_reserve>, custom_dynamic_reserve v) noexcept {
  return v.count;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, custom_dynamic_reserve>, char* iter, custom_dynamic_reserve v) noexcept {
  for (std::size_t i = 0; i < v.count; ++i) {
    *iter++ = '*';
  }
  return iter;
}

struct custom_scatter {
  char const* ptr{};
  std::size_t len{};
};
inline constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(fast_io::io_reserve_type_t<char, custom_scatter>, custom_scatter v) noexcept {
  return {v.ptr, v.len};
}

struct custom_reserve_scatters {
  int code{};
  std::string_view tag{};
};
inline constexpr fast_io::reserve_scatters_size_result print_reserve_scatters_size(fast_io::io_reserve_type_t<char, custom_reserve_scatters>) noexcept {
  return {2, 16};
}
inline constexpr fast_io::basic_reserve_scatters_define_result<char> print_reserve_scatters_define(
    fast_io::io_reserve_type_t<char, custom_reserve_scatters>,
    fast_io::basic_io_scatter_t<char>* sc,
    char* ptr,
    custom_reserve_scatters v) noexcept {
  char* end = fast_io::print_reserve_define(fast_io::io_reserve_type<char, int>, ptr, v.code);
  *sc++ = {ptr, static_cast<std::size_t>(end - ptr)};
  *sc++ = {v.tag.data(), v.tag.size()};
  return {sc, end};
}

struct custom_context {
  std::size_t total{5};
};
struct custom_context_state {
  std::size_t emitted{};
  constexpr fast_io::context_print_result<char*> print_context_define(custom_context v, char* begin, char* end) noexcept {
    while (begin != end && emitted < v.total) {
      *begin++ = '+';
      ++emitted;
    }
    return {begin, emitted == v.total};
  }
};
inline constexpr fast_io::io_type_t<custom_context_state> print_context_type(fast_io::io_reserve_type_t<char, custom_context>) noexcept {
  return {};
}

struct custom_direct {
  int a{};
  int b{};
};
template <typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char, custom_direct>, Output out, custom_direct v) {
  fast_io::operations::print_freestanding<false>(out, "(", v.a, ",", v.b, ")");
}

} // namespace batchd_probe

inline constexpr std::size_t kConceptCount = ${PROBE_CONCEPTS.length};
inline constexpr std::size_t kTypeCount = ${PROBE_TYPES.length};

template <typename T>
void probe_type(char const*, std::size_t ti, std::array<std::array<int, kConceptCount>, kTypeCount>& grid) {
  auto& row = grid[ti];
${conceptChecks}
}

int main() {
  std::array<std::array<int, kConceptCount>, kTypeCount> grid{};
${typeInvocations}
  std::printf("[\\n");
  for (std::size_t ci = 0; ci < kConceptCount; ++ci) {
    std::printf("  [");
    for (std::size_t ti = 0; ti < kTypeCount; ++ti) {
      std::printf("%d%s", grid[ti][ci], (ti + 1 == kTypeCount) ? "" : ",");
    }
    std::printf("]%s\\n", (ci + 1 == kConceptCount) ? "" : ",");
  }
  std::printf("]\\n");
  return 0;
}
`;
}

function main() {
  const byId = loadConceptsMap();
  validateAgainstConcepts(byId);

  const stamp = `${process.pid}_${Date.now()}`;
  const srcPath = `/tmp/fio_batchD_sat_${stamp}.cc`;
  const binPath = `/tmp/fio_batchD_sat_${stamp}`;

  let matrix;
  let compilerVer;
  try {
    compilerVer = execFileSync(CXX, ['--version'], { encoding: 'utf8' }).split('\n')[0].trim();
    fs.writeFileSync(srcPath, buildCppSource(), 'utf8');
    execFileSync(CXX, [...CXX_FLAGS, srcPath, '-o', binPath], {
      cwd: REPO_ROOT,
      stdio: 'inherit'
    });
    const out = execFileSync(binPath, [], { cwd: REPO_ROOT, encoding: 'utf8' });
    matrix = JSON.parse(out);
  } finally {
    for (const p of [srcPath, binPath]) {
      try { fs.unlinkSync(p); } catch {}
    }
  }

  if (matrix.length !== PROBE_CONCEPTS.length) {
    throw new Error(`Expected ${PROBE_CONCEPTS.length} rows, got ${matrix.length}`);
  }
  for (let i = 0; i < matrix.length; ++i) {
    if (matrix[i].length !== PROBE_TYPES.length) {
      throw new Error(`Row ${i} expected ${PROBE_TYPES.length} cols, got ${matrix[i].length}`);
    }
  }

  const payload = {
    generated: new Date().toISOString(),
    compiler: `${compilerVer} (${CXX_FLAGS.filter(f => f !== path.join(REPO_ROOT, 'include') && f !== '-I').join(' ')})`,
    types: PROBE_TYPES,
    concepts: PROBE_CONCEPTS.map(c => c.id),
    matrix
  };

  const js = `// Generated by documents/web/tools/gen-satisfaction.mjs — do not hand-edit.
(function(){
  var root = typeof window !== 'undefined' ? window : globalThis;
  root.FIO = root.FIO || { data: {} };
  root.FIO.data = root.FIO.data || {};
  root.FIO.data.satisfaction = ${JSON.stringify(payload, null, 2)};
})();
`;
  fs.writeFileSync(OUT_JS, js, 'utf8');
  console.log(`Wrote ${OUT_JS} (${Buffer.byteLength(js)} bytes): ${payload.concepts.length} concepts x ${payload.types.length} types`);
}

main();
