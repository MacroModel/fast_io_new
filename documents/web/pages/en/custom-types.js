FIO.page('en', 'custom-types', {
  title: 'Making Custom Types & Devices Satisfy Concepts',
  lead: 'How user-defined value types and custom I/O endpoints participate cleanly in fast_io zero-overhead dispatch through ADL-discovered *_define customization point objects.',
  badges: [
    { kind: 'accent', text: 'ADL Customization' },
    { kind: 'info', text: 'Value & Device Domains' },
    { kind: 'ok', text: 'Compile-Time Checked' }
  ],
  html: String.raw`
<div class="callout note"><strong>Most application developers never need to extend fast_io.</strong> If you only want to print values, format numbers, or build strings, use the built-in helpers in <a href="#/quickstart">Quick Start</a>, <a href="#/tut-format">Formatting &amp; Manipulators</a>, and <a href="#/tut-strings">Strings &amp; Conversion</a>. Return here only when adding native support for your own library types or custom I/O sinks.</div>

<p><strong>Goal:</strong> Suppose you have a domain struct like <code>struct Point { int x, y; };</code> and want <code>fast_io::io::println(out, Point{3, 4})</code> — as well as <code>io::rprint</code> and <code>fast_io::concat_std</code> — to work with <strong>zero heap allocations</strong> and full buffer fusion, without inheriting from any base class:</p>
<script type="text/x-code" data-lang="cpp">
// User call site remains identical to built-in integers:
fast_io::io::println(out, Point{3, 4});
</script>
<p>At compile time, <code>fast_io</code> checks whether <code>Point</code> exposes fixed-bound reservation (<code>print_reserve_define</code>), zero-copy scatter slices, or general recursive <code>print_define</code> via ADL, picking the highest-throughput tier automatically.</p>

<h2 id="overview">1. ADL Extension Points in Both Domains</h2>
<p>In Concept-Driven Instantiation Programming (CDP), neither your domain values nor your custom sinks need to inherit from abstract base classes. Instead, <code>fast_io</code> looks up unqualified free functions in your type&rsquo;s associated namespace using Argument-Dependent Lookup (ADL) tagged with <code>fast_io::io_reserve_type&lt;CharT, T&gt;</code> (for values and scan targets) or <code>output_stream_ref_define</code> / <code>input_stream_ref_define</code> (for devices). Choose the highest-priority protocol your type naturally satisfies:</p>
<table>
  <thead><tr><th>Protocol Concept</th><th>Required Free Functions</th><th>Allocation / Syscalls</th><th>Header Reference</th></tr></thead>
  <tbody>
    <tr><td><code>reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size</code> (consteval/constexpr) + <code>print_reserve_define</code></td><td>0 heap allocs; direct pointer write inside buffer</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a></td></tr>
    <tr><td><code>dynamic_reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size(tag, val)</code> + <code>print_reserve_define</code></td><td>1 runtime size query; contiguous pointer write</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">operation.h</a></td></tr>
    <tr><td><code>scatter_printable&lt;CharT, T&gt;</code></td><td><code>print_scatter_define</code></td><td>Zero-copy slice vectored directly into <code>writev</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h</a></td></tr>
    <tr><td><code>printable&lt;CharT, T&gt;</code></td><td><code>print_define(tag, out, val)</code></td><td>Fallback recursive formatting directly onto device</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a></td></tr>
    <tr><td><code>context_scannable&lt;CharT, T&gt;</code></td><td><code>scan_context_type</code> + <code>scan_context_define</code> + <code>scan_context_eof_define</code></td><td>Resumable state machine across arbitrary buffer refills</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a></td></tr>
    <tr><td><code>stream_output_device&lt;Dev&gt;</code></td><td><code>output_char_type</code> + <code>output_stream_ref_define</code> + <code>write_all_overflow_define</code> (or buffer cursor triple)</td><td>Direct pointer convergence onto your sink</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h</a></td></tr>
  </tbody>
</table>

<h2 id="reserve-printable">2. Fixed-Bound <code>reserve_printable</code></h2>
<p>When a value&rsquo;s serialized character length has a tight compile-time upper bound <code>N &gt; 0</code> (such as integers, coordinates, UUIDs, or short codes), implementing <code>print_reserve_size</code> and <code>print_reserve_define</code> lets <code>io::print</code> fold your type&rsquo;s bound into the surrounding call&rsquo;s single capacity check.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(
    fast_io::io_reserve_type_t<char_type, MyType>) noexcept;

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(
    fast_io::io_reserve_type_t<char_type, MyType>,
    char_type *iter, MyType const &val) noexcept;
</script>
<div class="api-body">
  <p>Contract defined in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a>. Note that <code>print_reserve_size</code> must evaluate as an <code>integral_constant</code> strictly within <code>(0, PTRDIFF_MAX)</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MyType&gt;</code></td><td>ADL dispatch tag identifying character width and decayed user type.</td><td>Never pass values; used solely for overload resolution.</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>Mutable destination cursor pointing to at least <code>print_reserve_size(...)</code> writable elements.</td><td>Must never dereference past <code>iter + print_reserve_size(...)</code>.</td></tr>
      <tr><td>val</td><td><code>MyType</code> / <code>MyType const&amp;</code></td><td>Value object being formatted into <code>[iter, returned_end)</code>.</td><td>Actual length emitted may be smaller than the upper bound.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>std::size_t</code> compile-time upper bound from <code>print_reserve_size</code>; updated end cursor <code>char_type*</code> from <code>print_reserve_define</code>.</div>
  <div class="throws"><strong>Throws:</strong> Should be marked <code>noexcept</code> so callers retain compile-time noexcept guarantees.</div>
</div>
</div>

<h2 id="scatter-printable">3. Zero-Copy <code>scatter_printable</code></h2>
<p>If your type already owns a contiguous slice of characters in memory (for instance a config key, header name, or interned symbol), expose it as a zero-copy <code>basic_io_scatter_t&lt;char_type&gt;</code> instead of copying bytes into scratch space.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr fast_io::basic_io_scatter_t<char_type> print_scatter_define(
    fast_io::io_reserve_type_t<char_type, MySlice>, MySlice val) noexcept;
</script>
<div class="api-body">
  <p>Concept <code>scatter_printable&lt;char_type, T&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2266">operation.h</a>). Combine with <code>print_borrowed_scatter_source</code> only when re-invoking yields identical pointers across measurement and coalescing.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySlice&gt;</code></td><td>Compile-time tag carrying character type and slice owner type.</td><td>Match exact <code>char_type</code> (e.g., constrain with <code>std::same_as&lt;char_type, char&gt;</code>).</td></tr>
      <tr><td>val</td><td><code>MySlice</code> (forwarding expression)</td><td>Object exposing contiguous character data that stays alive for the enclosing <code>print</code> call.</td><td>Never return pointers into destroyed locals.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_io_scatter_t&lt;char_type&gt;{base_ptr, element_count}</code>.</div>
  <div class="throws"><strong>Throws:</strong> Customarily <code>noexcept</code>.</div>
</div>
</div>

<h2 id="print-define">4. General <code>print_define</code> Fallback</h2>
<p>For composite or arbitrary-length records whose size cannot be bounded upfront (such as repeating elements or streaming structured AST nodes directly to an arbitrary output), define <code>print_define</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename Output>
inline constexpr void print_define(
    fast_io::io_reserve_type_t<char_type, MySeq>,
    Output &out, MySeq const &val);
</script>
<div class="api-body">
  <p>Verified against <code>direct_printable_to&lt;char_type, output, T&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a>) inside the freestanding dispatcher, whereas public <code>printable</code> probes a dummy buffered stream.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySeq&gt;</code></td><td>Character width and target value tag.</td><td>Discovered via ADL in <code>MySeq</code>&rsquo;s namespace.</td></tr>
      <tr><td>out</td><td><code>Output&amp;</code></td><td>Normalized destination stream reference passed by the dispatcher.</td><td>Forward child chunks through <code>io::print(out, ...)</code> or low-level write CPOs.</td></tr>
      <tr><td>val</td><td><code>MySeq const&amp;</code></td><td>User object to format piece-by-piece.</td><td>Preferred only when neither reserve nor scatter applies.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Propagates any device write exceptions thrown through <code>out</code>.</div>
</div>
</div>

<h2 id="context-scannable">5. Resumable State-Machine <code>context_scannable</code></h2>
<p>When scanning via <code>io::scan</code>, input may split arbitrarily across OS read refills. Implementing a small value-type state machine satisfies <code>context_scannable</code> without allocating or re-parsing earlier chunks. Note that <code>io::scan</code> forwards lvalue targets as <code>fast_io::parameter&lt;T&amp;&gt;</code> (or you may supply <code>scan_alias_define(fast_io::io_alias, T&amp;)</code> returning a lightweight pointer proxy).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *> scan_context_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, char_type const *first, char_type const *last,
    fast_io::parameter<MyTarget &> out) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_code scan_context_eof_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, fast_io::parameter<MyTarget &> out) noexcept;
</script>
<div class="api-body">
  <p>Contract defined in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a>; state normalization matches <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2674">scan_freestanding.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>st</td><td><code>State&amp;</code> (unqualified non-array object)</td><td>State struct whose type is returned via <code>fast_io::io_type&lt;State&gt;</code> from <code>scan_context_type</code>.</td><td>Initialized fresh before each scanned item.</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>Current contiguous unread input chunk <code>[first, last)</code>.</td><td>Must always return an iterator inside closed range <code>[first, last]</code>.</td></tr>
      <tr><td>out</td><td><code>fast_io::parameter&lt;MyTarget&amp;&gt;</code></td><td>Normalized reference wrapper (<code>out.reference</code> mutates the user object).</td><td>Mutate <code>out.reference</code> only once parsing returns <code>parse_code::ok</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>io_type_t&lt;State&gt;</code> from <code>scan_context_type</code>; <code>parse_result{next_ptr, parse_code}</code> (<code>ok</code>, <code>partial</code>, <code>invalid</code>) from <code>scan_context_define</code>; terminal <code>parse_code</code> from <code>scan_context_eof_define</code>.</div>
  <div class="throws"><strong>Throws:</strong> Customarily <code>noexcept</code>; <code>io::scan</code> converts non-<code>ok</code> terminal codes into <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="custom-device">6. Minimal Custom Output Stream Device</h2>
<p>To make your own buffer, network channel, or logger sink satisfy <code>fast_io::stream_output_device</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="449">region_io.h</a>) and accept every <code>io::print</code> / <code>io::println</code> overload, provide an <code>output_char_type</code> typedef, an identity/projection <code>output_stream_ref_define</code>, and <code>write_all_overflow_define</code> (optionally adding <code>obuffer_begin</code> / <code>obuffer_curr</code> / <code>obuffer_end</code> / <code>obuffer_set_curr</code> to expose a hot inline buffer as seen in <a class="src" data-src="tests/0002.printscan/context_printable_state.cc" data-line="19">context_printable_state.cc</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last);
</script>
<div class="api-body">
  <p>Contract verified against <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>s</td><td><code>string_sink</code> (lightweight non-owning handle / observer)</td><td>Returned by <code>output_stream_ref_define</code> so pointer/handle decay stays zero-overhead.</td><td>Must define <code>output_char_type</code> matching <code>first</code>/<code>last</code> pointer type.</td></tr>
      <tr><td>first, last</td><td><code>char const*</code></td><td>Half-open byte span <code>[first, last)</code> to write completely to the underlying sink.</td><td>If a write fails permanently, throw <code>fast_io::error</code>; never silently drop bytes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Normalized stream observer from <code>output_stream_ref_define</code>; <code>void</code> from <code>write_all_overflow_define</code>.</div>
  <div class="throws"><strong>Throws:</strong> May throw if the underlying storage/allocation or syscall fails.</div>
</div>
</div>

<h2 id="compiled-example">7. Compiled &amp; Verified End-to-End Example</h2>
<p>Every custom protocol above is verified together using <code>static_assert</code> concepts and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="All 5 custom-type & device protocols verified together">
#include <concepts>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace my
{
struct point2d { int x{}; int y{}; };

template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char_type, point2d>) noexcept
{
    return 3 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<char_type, int>);
}

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(fast_io::io_reserve_type_t<char_type, point2d>,
                                                 char_type *iter, point2d p) noexcept
{
    *iter++ = '(';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.x);
    *iter++ = ',';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.y);
    *iter++ = ')';
    return iter;
}

struct tag_label { std::string_view text; };

template <std::integral char_type>
requires std::same_as<char_type, char>
inline constexpr fast_io::basic_io_scatter_t<char_type>
print_scatter_define(fast_io::io_reserve_type_t<char_type, tag_label>, tag_label lbl) noexcept
{
    return {lbl.text.data(), lbl.text.size()};
}

struct stars { std::size_t count{}; };

template <std::integral char_type, typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char_type, stars>, Output &out, stars s)
{
    for (std::size_t i{}; i != s.count; ++i)
        fast_io::io::print(out, fast_io::mnp::chvw('*'));
}

struct paren_int { int value{}; };
struct paren_int_ctx
{
    enum class phase { want_lparen, sign_or_digit, digits, done } st{phase::want_lparen};
    bool neg{};
    unsigned acc{};
    bool has_digit{};
};

template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>) noexcept
{
    return fast_io::io_type<paren_int_ctx>;
}

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *>
scan_context_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                    paren_int_ctx &ctx, char_type const *first, char_type const *last,
                    fast_io::parameter<paren_int &> out) noexcept
{
    for (auto it{first}; it != last; ++it)
    {
        char_type const ch{*it};
        switch (ctx.st)
        {
        case paren_int_ctx::phase::want_lparen:
            if (ch == '(') ctx.st = paren_int_ctx::phase::sign_or_digit;
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::sign_or_digit:
            if (ch == '-') { ctx.neg = true; ctx.st = paren_int_ctx::phase::digits; }
            else if (ch >= '0' && ch <= '9') { ctx.acc = static_cast<unsigned>(ch - '0'); ctx.has_digit = true; ctx.st = paren_int_ctx::phase::digits; }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::digits:
            if (ch >= '0' && ch <= '9') { ctx.acc = ctx.acc * 10u + static_cast<unsigned>(ch - '0'); ctx.has_digit = true; }
            else if (ch == ')' && ctx.has_digit)
            {
                int const v = static_cast<int>(ctx.acc);
                out.reference.value = ctx.neg ? -v : v;
                ctx.st = paren_int_ctx::phase::done;
                return {it + 1, fast_io::parse_code::ok};
            }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::done:
            return {it, fast_io::parse_code::ok};
        }
    }
    return {last, fast_io::parse_code::partial};
}

template <std::integral char_type>
inline constexpr fast_io::parse_code
scan_context_eof_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                        paren_int_ctx &, fast_io::parameter<paren_int &>) noexcept
{
    return fast_io::parse_code::end_of_file;
}

struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last)
{
    s.target->append(first, last);
}

static_assert(fast_io::reserve_printable<char, point2d>);
static_assert(fast_io::scatter_printable<char, tag_label>);
static_assert(fast_io::printable<char, stars>);
static_assert(fast_io::context_scannable<char, fast_io::parameter<paren_int &>>);
static_assert(fast_io::stream_output_device<string_sink>);
} // namespace my

int main()
{
    std::string out;
    my::string_sink sink{&out};
    fast_io::io::print(sink, my::tag_label{"PT="}, my::point2d{-7, 42}, " ", my::stars{3});

    std::string chunk1 = "(12", chunk2 = "34)";
    my::paren_int pi{};
    my::paren_int_ctx ctx{};
    fast_io::parameter<my::paren_int &> ref{pi};
    auto r1 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk1.data(), chunk1.data() + chunk1.size(), ref);
    auto r2 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk2.data(), chunk2.data() + chunk2.size(), ref);

    std::string_view sv{"(-987)"};
    fast_io::ibuffer_view ibv{sv};
    my::paren_int pi2{};
    fast_io::io::scan(ibv, pi2);

    fast_io::io::println("sink=", out,
                         " r1=", static_cast<unsigned>(r1.code),
                         " r2=", static_cast<unsigned>(r2.code),
                         " pi=", pi.value,
                         " scan_pi2=", pi2.value);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Observed stdout (g++ 15.2 -std=c++26 -O2)">
sink=PT=(-7,42) *** r1=2 r2=0 pi=1234 scan_pi2=-987
</script>
`
});
