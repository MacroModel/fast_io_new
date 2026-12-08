FIO.page('en', 'dsal', {
  title: 'DSAL Containers',
  lead: 'Use fast_io::vector, string, array, deque, list, span, and index_span in freestanding or hosted builds without pulling in heavy STL headers.',
  badges: [
    { text: '<fast_io_dsal/*.h>', kind: 'info' },
    { text: 'Freestanding Safe', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Available DSAL Headers</h2>
<p><code>fast_io</code>'s Data Structure Abstraction Layer (DSAL) provides lightweight, fast-compiling containers under <code>&lt;fast_io_dsal/*.h&gt;</code> that work identically in freestanding kernels, embedded builds, and hosted C++20/26 applications. Unlike standard library containers that transitively pull thousands of lines of locale, iterator-debugging, and exception plumbing, each DSAL header includes only what that single container needs.</p>
<ul>
  <li><strong>Strings &amp; views</strong>: <code>&lt;fast_io_dsal/string.h&gt;</code> (<code>fast_io::string</code>, <code>u8string</code>, <code>u16string</code>, <code>u32string</code>, <code>wstring</code>) and <code>&lt;fast_io_dsal/string_view.h&gt;</code> (<code>fast_io::string_view</code>, <code>fast_io::cstring_view</code>).</li>
  <li><strong>Sequence containers</strong>: <code>&lt;fast_io_dsal/vector.h&gt;</code> (<code>fast_io::vector&lt;T&gt;</code>), <code>&lt;fast_io_dsal/array.h&gt;</code> (<code>fast_io::array&lt;T, N&gt;</code>), <code>&lt;fast_io_dsal/deque.h&gt;</code> (<code>fast_io::deque&lt;T&gt;</code>), <code>&lt;fast_io_dsal/list.h&gt;</code> (<code>fast_io::list&lt;T&gt;</code>), and <code>&lt;fast_io_dsal/forward_list.h&gt;</code>.</li>
  <li><strong>Non-owning slices</strong>: <code>&lt;fast_io_dsal/span.h&gt;</code> (<code>fast_io::span&lt;T&gt;</code>) and <code>&lt;fast_io_dsal/index_span.h&gt;</code> (<code>fast_io::index_span&lt;T, N&gt;</code> for fixed-extent bounds checks).</li>
  <li><strong>Adaptors &amp; utilities</strong>: <code>&lt;fast_io_dsal/stack.h&gt;</code>, <code>&lt;fast_io_dsal/queue.h&gt;</code>, <code>&lt;fast_io_dsal/priority_queue.h&gt;</code>, <code>&lt;fast_io_dsal/bitvec.h&gt;</code>, <code>&lt;fast_io_dsal/tuple.h&gt;</code>, and <code>&lt;fast_io_dsal/str_btree_set.h&gt;</code>.</li>
</ul>
<p>Every dynamically allocating container also has a thread-local-cache allocator counterpart under <code>fast_io::tlc::*</code> (such as <code>fast_io::tlc::vector</code> or <code>fast_io::tlc::string</code>) for low-contention multithreaded workloads.</p>

<h2 id="construction-printing">2. Constructing &amp; Printing Directly with fast_io</h2>
<p><code>fast_io::string</code>, <code>fast_io::string_view</code>, and <code>fast_io::cstring_view</code> print directly when passed to <code>fast_io::io::print</code> / <code>io::println</code>, and you can build strings in one reserve-sized allocation via <code>fast_io::concat_fast_io(args...)</code> without including <code>&lt;string&gt;</code> at all.</p>
<p>For containers and spans (<code>vector</code>, <code>array</code>, <code>deque</code>, <code>list</code>, <code>span</code>, <code>index_span</code>), format every element cleanly in one pass with the range-view manipulator <code>fast_io::mnp::rgvw(container, separator)</code>.</p>

<h3 id="api-dsal">Key Types &amp; Parameters</h3>
<table class="params">
  <thead><tr><th>Type / Helper</th><th>Parameter</th><th>Meaning &amp; Caller Rules</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::concat_fast_io(args...)</code></td>
      <td><code>args...</code></td>
      <td>Printable values concatenated into a new <code>fast_io::string</code> in a single allocation; replace deprecated <code>concat</code> with <code>concat_fast_io</code> or <code>concat_std</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::string_view(ptr, len)</code></td>
      <td><code>ptr, len</code></td>
      <td>Pointer and character length (construct explicitly from <code>str.data(), str.size()</code> when slicing a <code>fast_io::string</code>).</td>
    </tr>
    <tr>
      <td><code>fast_io::span&lt;T&gt;(ptr, count)</code></td>
      <td><code>ptr, count</code></td>
      <td>Mutable or const contiguous pointer and element count; supports <code>.subspan(offset, count)</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::index_span&lt;T, N&gt;(from_range, rng)</code></td>
      <td><code>fast_io::freestanding::from_range, rng</code></td>
      <td>Contiguous source range checked to hold at least <code>N</code> elements; throws or traps on short inputs.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::rgvw(rng, sep)</code></td>
      <td><code>rng, sep</code></td>
      <td>Any iterable container/span and separator string printed between consecutive elements without trailing delimiter.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. Complete Compiled Example</h2>
<p>This example builds strings with <code>concat_fast_io</code>, populates <code>vector</code>, <code>array</code>, <code>deque</code>, and <code>list</code>, slices subranges with <code>span</code> and <code>index_span</code>, and prints all of them directly:</p>
<script type="text/x-code">
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/array.h>
#include <fast_io_dsal/deque.h>
#include <fast_io_dsal/index_span.h>
#include <fast_io_dsal/list.h>
#include <fast_io_dsal/span.h>
#include <fast_io_dsal/string.h>
#include <fast_io_dsal/string_view.h>
#include <fast_io_dsal/vector.h>

int main() {
    fast_io::string title = fast_io::concat_fast_io("DSAL-", 2026);
    fast_io::string_view vw(title.data(), title.size());

    fast_io::vector<int> vec{10, 20, 30};
    vec.push_back(40);

    fast_io::array<int, 3> arr{7, 8, 9};
    fast_io::deque<int> deq;
    deq.push_back(2);
    deq.push_front(1);
    deq.push_back(3);

    fast_io::list<int> lst;
    lst.push_back(100);
    lst.push_back(200);

    fast_io::span<int> sp(vec.data(), vec.size());
    auto sub = sp.subspan(1, 2);
    fast_io::index_span<int, 2> isp(fast_io::freestanding::from_range, sub);

    fast_io::io::println(
        "title=", title, " vw=", vw, "\n",
        "vec=", fast_io::mnp::rgvw(vec, ", "), "\n",
        "arr=", fast_io::mnp::rgvw(arr, ", "), "\n",
        "deq=", fast_io::mnp::rgvw(deq, ", "), "\n",
        "lst=", fast_io::mnp::rgvw(lst, ", "), "\n",
        "span=", fast_io::mnp::rgvw(sp, "|"),
        " idx_span=", fast_io::mnp::rgvw(isp, "|"));
}
</script>
<p>Compiled with <code>g++ -std=c++26 -O2 -I include -pthread dsal_demo.cc</code> and executed locally:</p>
<pre><code>title=DSAL-2026 vw=DSAL-2026
vec=10, 20, 30, 40
arr=7, 8, 9
deq=1, 2, 3
lst=100, 200
span=10|20|30|40 idx_span=20|30</code></pre>

<h2 id="pitfalls">4. Common Pitfalls</h2>
<ul>
  <li><strong>Constructing <code>fast_io::string_view</code> from <code>fast_io::string</code></strong>: Pass <code>(str.data(), str.size())</code> or use <code>fast_io::freestanding::from_range</code> instead of brace-initializing <code>{str}</code> directly.</li>
  <li><strong>Include order when mixing STL strings</strong>: If a translation unit uses both <code>&lt;string&gt;</code>/<code>&lt;string_view&gt;</code> and <code>&lt;fast_io.h&gt;</code>, always place the STL string headers before <code>&lt;fast_io.h&gt;</code>.</li>
  <li><strong>Tagged construction of <code>index_span</code></strong>: Unlike <code>std::span</code>, <code>fast_io::index_span&lt;T, N&gt;</code> accepts either <code>(fast_io::freestanding::from_range, rng)</code> (checked) or <code>(fast_io::index_unchecked, ptr)</code> (unchecked).</li>
</ul>

<div class="callout note">
  <strong>Want to know how it works?</strong> Read <a href="#/to-concat">Conversion &amp; Concatenation</a> and <a href="#/architecture">Architecture Overview</a> to learn how DSAL avoids transitive STL dependencies.
</div>
`
});
