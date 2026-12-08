FIO.page('zh-CN', 'dsal', {
  title: '自带零依赖容器 (DSAL)',
  lead: '在独立（freestanding）与宿主环境中直接使用 fast_io::vector、string、array、deque、list、span 与 index_span，彻底摆脱繁重 STL 头文件。',
  badges: [
    { text: '<fast_io_dsal/*.h>', kind: 'info' },
    { text: '支持独立环境 (Freestanding)', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 可用 DSAL 容器头文件</h2>
<p><code>fast_io</code> 的数据结构抽象层（DSAL）在 <code>&lt;fast_io_dsal/*.h&gt;</code> 下提供了一整套编译极快、轻量级的容器与视图，在内核独立环境、嵌入式目标与宿主 C++20/26 应用中表现一致。不同于标准库容器会间接拉入成千上万行本地化、迭代器调试和异常机制代码，每个 DSAL 头文件只包含该容器真正所需的最小实现：</p>
<ul>
  <li><strong>字符串与视图</strong>：<code>&lt;fast_io_dsal/string.h&gt;</code>（<code>fast_io::string</code>、<code>u8string</code>、<code>u16string</code>、<code>u32string</code>、<code>wstring</code>）以及 <code>&lt;fast_io_dsal/string_view.h&gt;</code>（<code>fast_io::string_view</code>、<code>fast_io::cstring_view</code>）。</li>
  <li><strong>序列容器</strong>：<code>&lt;fast_io_dsal/vector.h&gt;</code>（<code>fast_io::vector&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/array.h&gt;</code>（<code>fast_io::array&lt;T, N&gt;</code>）、<code>&lt;fast_io_dsal/deque.h&gt;</code>（<code>fast_io::deque&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/list.h&gt;</code>（<code>fast_io::list&lt;T&gt;</code>）与 <code>&lt;fast_io_dsal/forward_list.h&gt;</code>。</li>
  <li><strong>非持有切片视图</strong>：<code>&lt;fast_io_dsal/span.h&gt;</code>（<code>fast_io::span&lt;T&gt;</code>）以及用于定长边界校验的 <code>&lt;fast_io_dsal/index_span.h&gt;</code>（<code>fast_io::index_span&lt;T, N&gt;</code>）。</li>
  <li><strong>容器适配器与工具</strong>：<code>&lt;fast_io_dsal/stack.h&gt;</code>、<code>&lt;fast_io_dsal/queue.h&gt;</code>、<code>&lt;fast_io_dsal/priority_queue.h&gt;</code>、<code>&lt;fast_io_dsal/bitvec.h&gt;</code>、<code>&lt;fast_io_dsal/tuple.h&gt;</code> 与 <code>&lt;fast_io_dsal/str_btree_set.h&gt;</code>。</li>
</ul>
<p>此外，每个需要动态内存分配的容器均在 <code>fast_io::tlc::*</code> 下提供线程本地缓存分配器版本（如 <code>fast_io::tlc::vector</code>、<code>fast_io::tlc::string</code>），可在高并发多线程场景中显著降低全局锁竞争。</p>

<h2 id="construction-printing">2. 构造与直接配合 fast_io 打印</h2>
<p><code>fast_io::string</code>、<code>fast_io::string_view</code> 和 <code>fast_io::cstring_view</code> 可直接传给 <code>fast_io::io::print</code> / <code>io::println</code> 输出；通过 <code>fast_io::concat_fast_io(args...)</code> 还能在完全不引入 <code>&lt;string&gt;</code> 的情况下按预计算总长度一次性分配并拼接为 <code>fast_io::string</code>。</p>
<p>对于序列容器与切片（<code>vector</code>、<code>array</code>、<code>deque</code>、<code>list</code>、<code>span</code>、<code>index_span</code>），直接使用范围视图操纵符 <code>fast_io::mnp::rgvw(container, separator)</code> 即可一次完成遍历与分隔输出。</p>

<h3 id="api-dsal">常用类型与参数说明</h3>
<table class="params">
  <thead><tr><th>类型 / 辅助函数</th><th>参数</th><th>含义与调用规则</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::concat_fast_io(args...)</code></td>
      <td><code>args...</code></td>
      <td>将任意可打印参数单次分配拼接成 <code>fast_io::string</code>；请使用 <code>concat_fast_io</code> 或 <code>concat_std</code> 替代已弃用的 <code>concat</code>。</td>
    </tr>
    <tr>
      <td><code>fast_io::string_view(ptr, len)</code></td>
      <td><code>ptr, len</code></td>
      <td>字符指针与长度（切片 <code>fast_io::string</code> 时请显式传入 <code>str.data(), str.size()</code>）。</td>
    </tr>
    <tr>
      <td><code>fast_io::span&lt;T&gt;(ptr, count)</code></td>
      <td><code>ptr, count</code></td>
      <td>指向连续元素的指针与元素数量，支持 <code>.subspan(offset, count)</code> 切片。</td>
    </tr>
    <tr>
      <td><code>fast_io::index_span&lt;T, N&gt;(from_range, rng)</code></td>
      <td><code>fast_io::freestanding::from_range, rng</code></td>
      <td>源连续区间，构造时检查长度至少为 <code>N</code>；长度不足将触发异常或中断。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::rgvw(rng, sep)</code></td>
      <td><code>rng, sep</code></td>
      <td>任意可迭代容器或 span 及其元素间的分隔字符串（末尾不追加多余分隔符）。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. 完整可编译示例（C++26）</h2>
<p>本程序使用 <code>concat_fast_io</code> 生成字符串，操作 <code>vector</code>、<code>array</code>、<code>deque</code> 与 <code>list</code>，通过 <code>span</code> 与 <code>index_span</code> 提取子视图，并直接通过 <code>io::println</code> 输出全部结果：</p>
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
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread dsal_demo.cc</code> 编译并在本地运行输出：</p>
<pre><code>title=DSAL-2026 vw=DSAL-2026
vec=10, 20, 30, 40
arr=7, 8, 9
deq=1, 2, 3
lst=100, 200
span=10|20|30|40 idx_span=20|30</code></pre>

<h2 id="pitfalls">4. 常见陷阱</h2>
<ul>
  <li><strong>用 <code>fast_io::string</code> 构造 <code>fast_io::string_view</code></strong>：请显式传入 <code>(str.data(), str.size())</code> 或使用 <code>fast_io::freestanding::from_range</code> 标记，不要直接写 <code>{str}</code>。</li>
  <li><strong>混用 STL 字符串头文件时的包含顺序</strong>：如果同一源文件既包含 <code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> 又包含 <code>&lt;fast_io.h&gt;</code>，务必先把 STL 字符串头文件写在最前面。</li>
  <li><strong><code>index_span</code> 需带标记构造</strong>：与 <code>std::span</code> 不同，<code>fast_io::index_span&lt;T, N&gt;</code> 需显式传 <code>(fast_io::freestanding::from_range, rng)</code>（带边界校验）或 <code>(fast_io::index_unchecked, ptr)</code>（无检查指针版本）。</li>
  <li><strong>根据线程模型选择默认命名空间或 <code>fast_io::tlc::*</code></strong>：单线程或低频分配场景直接使用 <code>fast_io::vector</code> / <code>fast_io::string</code>；如果多个工作线程频繁扩容/释放小字符串或临时数组，请切换为 <code>fast_io::tlc::vector</code> 与 <code>fast_io::tlc::string</code>，它们与主容器拥有完全一致的成员接口，同时把堆分配分散到线程本地自由链表中。</li>
</ul>

<div class="callout note">
  <strong>想了解底层实现原理？</strong> 请阅读 <a href="#/to-concat">字符串转换与拼接</a> 与 <a href="#/architecture">架构总览</a>，了解 DSAL 如何避免间接拉入庞大标准库依赖。
</div>
`
});
