FIO.page('zh-CN', 'api-index', {
  title: '完整公开 API 索引',
  lead: '汇总并支持实时检索从 fast_io 模块分区导出清单自动提取的 1,399 个公开函数、操纵器、执行指示器、概念、CPO 定制点与类型定义。',
  badges: [
    { kind: 'accent', text: '1,399 个公开符号' },
    { kind: 'info', text: '23 个 .inc 导出分区' },
    { kind: 'ok', text: '源码自动提取' }
  ],
  html: String.raw`
<h2 id="interactive-explorer">1. 全量可检索 API 浏览器</h2>
<p>下方交互检索表加载了 <a class="src" data-src="documents/web/tools/gen-api-index.mjs" data-line="1">gen-api-index.mjs</a> 从 <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">share/fast_io/fast_io_inc/</a> 全部 C++20 模块导出分区自动提取的 <code>1,399</code> 条公开符号记录。可按关键字、类别（<code>function</code>、<code>manip</code>、<code>concept</code>、<code>cpo</code>、<code>type</code>、<code>alias</code>）或完整命名空间实时筛选，并一键跳转到所属文档章节：</p>
<div class="fio-widget" data-widget="api-index" data-config='{}'></div>

<h2 id="pre-filtered-print">2. 预设筛选视图：<code>print</code> / 定位 / 区域输出系列</h2>
<p>通过向 <code>api-index</code> 传入 <code>data-config='{"q":"print"}'</code>（以及可选的 <code>kind</code> 或 <code>ns</code>），可在页面内预设聚焦到特定操作家族，例如下方的 <code>print</code>、<code>pprint</code>、<code>rprint</code>、<code>print_reserve_size</code> 与 <code>parallel_feeder_print</code>：</p>
<div class="fio-widget" data-widget="api-index" data-config='{"q":"print"}'></div>

<h2 id="generation-pipeline">3. 索引提取与自动分类流程</h2>
<ol class="steps">
  <li><strong>扫描模块分区</strong>：<code>gen-api-index.mjs</code> 遍历 <code>share/fast_io/fast_io_inc/</code> 下全部 <code>23</code> 个 <code>.inc</code> 文件，解析每一条 <code>using ::fast_io::...</code> 导出声明及其精确文件名与行号。</li>
  <li><strong>概念与 CPO 交叉对照</strong>：脚本先加载 <code>data/concepts.js</code>，借此把概念（146 项）和 ADL 定制点（83 项）与普通函数（247 项）、操纵器/指示器（151 项）、类型/模板（767 项）及命名空间别名（5 项）精准区分开来。</li>
  <li><strong>文档页映射</strong>：每条导出符号均绑定至 48 篇文档中的对应章节，最终打包为完全离线的 <code>data/api.js</code>（零未映射符号）。</li>
</ol>

<h2 id="module-partitions">4. 模块分区 <code>.inc</code> 导出分组全览</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>模块分区</th><th>对应文件</th><th>导出能力与核心符号</th><th>关联章节</th></tr></thead>
  <tbody>
    <tr><td><code>core</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">core.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/core/allocation.inc" data-line="1">allocation.inc</a></td><td>独立位/字节原语、<code>io_reserve_type</code>、<code>mnp::*</code> 格式化代数、<code>parallel::*</code>、<code>mnp::tx::*</code>、分配器与 <code>parse_code</code>。</td><td><a href="#/manipulators">操纵器代数</a>、<a href="#/custom-types">自定义类型</a>、<a href="#/parallel">多线程</a></td></tr>
    <tr><td><code>freestanding</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/freestanding.inc" data-line="1">freestanding.inc</a></td><td>缓冲视图（<code>ibuffer_view</code>、<code>obuffer_view</code>）、区域视图（<code>basic_*region_view</code>）、转码器、序列化及 <code>fast_io::tx::write_batch</code>。</td><td><a href="#/region">Region (R)</a>、<a href="#/tx-batch">WAL 批次日志</a>、<a href="#/transcode">编码转换</a></td></tr>
    <tr><td><code>io</code> 与 <code>io_buffer</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="1">io.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/io_buffer.inc" data-line="1">io_buffer.inc</a></td><td>高层统一外观（<code>print</code>、<code>pprint</code>、<code>rprint</code>、<code>scan</code>、<code>to</code>、<code>concat_fast_io</code>、<code>transmit</code>）、<code>mnp::async</code>、<code>basic_io_buffer</code>、<code>ibuf_file</code>、<code>obuf_file</code>。</td><td><a href="#/print">print</a>、<a href="#/scan">scan</a>、<a href="#/to-concat">to 与 concat</a>、<a href="#/transmit">transmit</a>、<a href="#/buffers">缓冲区</a></td></tr>
    <tr><td><code>hosted</code> 与 <code>host/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/hosted.inc" data-line="1">hosted.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/posix.inc" data-line="1">posix.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/win32.inc" data-line="1">win32.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/nt.inc" data-line="1">nt.inc</a></td><td>操作系统句柄、POSIX/Win32/NT 观察器、目录项、文件加载器、<code>establish_file_region</code>、并行流水线描述子与异步调度器。</td><td><a href="#/device-layers">设备分层</a>、<a href="#/tut-files">文件系统</a>、<a href="#/async-backends">异步后端</a></td></tr>
    <tr><td><code>device</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/device.inc" data-line="1">device.inc</a></td><td>宿主具体设备句柄：<code>native_file</code>、<code>native_pipe</code>、<code>native_socket_file</code>、<code>dir_file</code> 与标准流封装。</td><td><a href="#/tut-files">文件与目录</a>、<a href="#/net-ipc">网络与 IPC</a></td></tr>
    <tr><td><code>crypto</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/crypto.inc" data-line="1">crypto.inc</a></td><td><code>sha1</code>、<code>sha256</code>、<code>sha512</code>、<code>md5</code>、<code>blake3</code>、<code>hmac</code>、AES-GCM/CTR、<code>hash_digest</code> 操纵器与 <code>native_hash_file</code>。</td><td><a href="#/crypto">密码散列</a></td></tr>
    <tr><td><code>dsal/*</code></td><td><code>array</code>、<code>list</code>、<code>queue</code>、<code>stack</code>、<code>string</code>、<code>string_view</code>、<code>tuple</code>、<code>vector</code> <code>.inc</code></td><td>独立数据结构抽象层容器（<code>fast_io::vector</code>、<code>fast_io::string</code>、<code>fast_io::deque</code>）与 <code>concat_fast_io</code>。</td><td><a href="#/dsal">DSAL 容器</a></td></tr>
    <tr><td><code>legacy/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/legacy/c.inc" data-line="1">c.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/legacy/filebuf.inc" data-line="1">filebuf.inc</a></td><td><code>c_file</code>、<code>c_io_observer</code>、<code>filebuf_file</code>、<code>filebuf_io_observer</code> 与传统流 <code>operator&lt;&lt;</code> 互操作。</td><td><a href="#/legacy">传统流互操作</a>、<a href="#/migrating">迁移指南</a></td></tr>
    <tr><td><code>detail</code> 与 <code>intrinsics</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/detail.inc" data-line="1">detail.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/intrinsics.inc" data-line="1">intrinsics.inc</a></td><td>编译器内建原语（<code>byte_swap</code>、字节序助手）、系统调用封装与独立数值数学基元。</td><td><a href="#/numeric">数值算法</a>、<a href="#/header-map">头文件地图</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="config-reference">5. 小部件 <code>data-config</code> 参数说明</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 页面嵌入属性签名：
// <div class="fio-widget" data-widget="api-index" data-config='{"q":"...","kind":"...","ns":"..."}'></div>
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数名</th><th>类型</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td><code>q</code></td><td><code>string</code></td><td>初始筛选关键字，不区分大小写匹配符号名 <code>n</code>、命名空间 <code>ns</code> 或所属 <code>.inc</code> 文件。</td><td><code>""</code>（默认展示前 180 条并提供一键显示全部按钮）。</td></tr>
      <tr><td><code>kind</code></td><td><code>string</code></td><td>可选 <code>"all"</code>、<code>"function"</code>、<code>"manip"</code>、<code>"concept"</code>、<code>"cpo"</code>、<code>"type"</code>、<code>"alias"</code>。</td><td><code>"all"</code>。</td></tr>
      <tr><td><code>ns</code></td><td><code>string</code></td><td>精确限定命名空间（如 <code>"fast_io::io"</code>、<code>"fast_io::manipulators"</code>、<code>"fast_io::parallel"</code>）或 <code>"all"</code>。</td><td><code>"all"</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>输出：</strong>完全基于本地离线 <code>data/api.js</code> 渲染的交互过滤表（零网络请求）。</div>
  <div class="throws"><strong>维护提示：</strong>每当 <code>share/fast_io/fast_io_inc/</code> 新增导出符号时，重新运行 <code>node documents/web/tools/gen-api-index.mjs</code> 即可刷新索引。</div>
</div>
</div>
`
});
