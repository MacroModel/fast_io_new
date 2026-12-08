FIO.page('zh-CN', 'glossary', {
  title: '术语表',
  lead: '按字母与拼音排序的 100 个 fast_io 核心术语索引：涵盖日常输入输出、文件设备、操纵器、格式化与解析、字符串拼接、定位/区域 I/O 及简明 [Dev] 底层概念指针。',
  badges: [
    { text: '用户指南', kind: 'ok' },
    { text: '100 项术语', kind: 'info' }
  ],
  html: String.raw`
<h2 id="quick-jump">1. 常用入门术语速查</h2>
<div class="callout tip">
  <p class="callout-title">词条分类说明</p>
  <p>标有<strong>指南</strong>徽章的词条面向日常用户开发，直接链接到对应教程页面；标有 <strong>[Dev]</strong> 徽章的词条用通俗语言概述底层实现概念，并链接到开发者文档。所有词条均按当前语言的本地排序规则排列。</p>
</div>
<p>刚开始使用 <code>fast_io</code>？可以先点阅以下最常用的核心词条，再浏览下方的完整列表：</p>
<p style="display:flex;flex-wrap:wrap;gap:8px;line-height:1.9"><a class="badge ok" href="#/glossary/term-print">io::print / println</a> <a class="badge ok" href="#/glossary/term-scan">io::scan</a> <a class="badge ok" href="#/glossary/term-manipulator">mnp::*</a> <a class="badge ok" href="#/glossary/term-obuf-file">obuf_file / ibuf_file</a> <a class="badge ok" href="#/glossary/term-native-file">native_file</a> <a class="badge ok" href="#/glossary/term-open-mode">open_mode</a> <a class="badge ok" href="#/glossary/term-concat-std">concat_std / concat_fast_io</a> <a class="badge ok" href="#/glossary/term-to">io::to / inplace_to</a> <a class="badge ok" href="#/glossary/term-error">fast_io::error</a> <a class="badge ok" href="#/glossary/term-parse-by-scan">io::parse_by_scan</a> <a class="badge ok" href="#/glossary/term-positioned-io">pprint / pscan</a> <a class="badge ok" href="#/glossary/term-region-io">rprint / rscan</a> <a class="badge ok" href="#/glossary/term-anchor">seek_beg / cur / end</a> <a class="badge ok" href="#/glossary/term-transmit">io::transmit</a></p>

<h2 id="alphabetical-terms">2. 按本地排序的全部术语</h2>
<dl class="defs">
  <dt id="term-i18n">本地化与国际化（<code>&lt;fast_io_i18n.h&gt;</code>） <span class="badge ok">指南</span></dt>
  <dd>按需引入的显式本地化模块（<code>native_l10n</code>），避免全局 <code>std::locale</code> 锁拖慢默认核心 I/O。 <a href="#/i18n">相关页面： i18n</a></dd>
  <dt id="term-compile-time-fmt">编译期格式字符串（<code>fast_io::fmt::print</code>） <span class="badge ok">指南</span></dt>
  <dd>位于 <code>&lt;fast_io_format/format.h&gt;</code> 的可选前端，支持 <code>fmt::print&lt;"{}"&gt;</code>、<code>fmt::printf&lt;"%d"&gt;</code> 与 <code>fmt::concat_std</code>；运行期动态格式串会在编译期被拒绝。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-standard-streams">标准流访问器（<code>out()</code> / <code>err()</code> / <code>in()</code> / <code>u8out()</code>） <span class="badge ok">指南</span></dt>
  <dd>直接返回标准输入/输出/错误流的函数：<code>fast_io::out()</code>、<code>err()</code>、<code>in()</code> 与 <code>u8out()</code> 等。注意没有 <code>wout()</code>，宽字符请使用 <code>wc_stdout()</code> 或 <code>native_stdout&lt;wchar_t&gt;()</code>。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-async-parallel">并行分块 I/O <span class="badge ok">指南</span></dt>
  <dd>将文件划分为互不重叠的偏移区间，由多线程并发执行读写或传输（在 POSIX 上需链接 <code>-pthread</code>）。 <a href="#/tut-parallel">相关页面： tut-parallel</a></dd>
  <dt id="term-dev-parallel-algo">并行区域调度与切分 <span class="badge info">[Dev]</span></dt>
  <dd>并行文件拷贝与并发算法内部使用的分片粒度计算、线程任务划分及聚合同步机制。 <a href="#/parallel-algorithms">相关页面： parallel-algorithms</a></dd>
  <dt id="term-manipulator">操纵器（<code>fast_io::mnp::*</code>） <span class="badge ok">指南</span></dt>
  <dd>作用于单个参数的轻量无状态包装器，用于控制进制、精度、对齐、整行读取或位置坐标（如 <code>hex</code>、<code>fixed</code>、<code>width</code>、<code>line_get</code>、<code>beg</code>），不会污染流状态。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-dev-composition">层级组合与适配器叠加 <span class="badge info">[Dev]</span></dt>
  <dd>说明缓冲包装器、编码装饰器与汇总设备如何在任意嵌套组合下干净透传能力约束与零开销访问接口。 <a href="#/composition">相关页面： composition</a></dd>
  <dt id="term-cmake">纯头文件与 CMake 集成 <span class="badge ok">指南</span></dt>
  <dd><code>fast_io</code> 是纯头文件库，<code>CMakeLists.txt</code> 不导出预编译库目标：直接使用 <code>-I include</code>（C++20+）或在项目中定义一个指向 <code>include/</code> 的 <code>INTERFACE</code> 目标即可。 <a href="#/install">相关页面： install</a></dd>
  <dt id="term-buffered-device">带缓冲 I/O（<code>ibuf_file</code> / <code>obuf_file</code> / <code>iobuf_file</code>） <span class="badge ok">指南</span></dt>
  <dd>在无缓冲系统句柄外包一层内存缓冲区的设备类型，可将密集的小读写聚合成少量大系统调用。 <a href="#/buffers">相关页面： buffers</a></dd>
  <dt id="term-drivers">第三方库集成驱动（<code>&lt;fast_io_driver/*.h&gt;</code>） <span class="badge ok">指南</span></dt>
  <dd>将 Qt、Boost.Asio、OpenSSL、zlib、LLVM、Python 与 WinRT 等外部库流与对象直接接入 <code>fast_io</code> 读写生态的适配器头文件。 <a href="#/drivers">相关页面： drivers</a></dd>
  <dt id="term-positioned-io">定位 I/O（<code>pprint</code> / <code>pprintln</code> / <code>pscan</code>） <span class="badge ok">指南</span></dt>
  <dd>随机读写接口，接收 <code>Pos</code> 或 <code>(off, sdir)</code>（<code>mnp::beg</code>/<code>cur</code>/<code>end</code>、<code>fpos</code> 或 <code>seekdir</code>）并返回绝对结束偏移。注意 <code>mnp::cur(n)</code> 相对于当前流游标计算，但不会移动流游标。 <a href="#/tut-positioned">相关页面： tut-positioned</a></dd>
  <dt id="term-dev-positioned-impl">定位偏移解析与短写重试 <span class="badge info">[Dev]</span></dt>
  <dd><code>pread_all</code>/<code>pwrite_all</code> 将 <code>Pos</code> / <code>(off, sdir)</code> 转换为绝对偏移并在遇到 OS 部分传输时自动继续循环的底层机制。 <a href="#/positioned">相关页面： positioned</a></dd>
  <dt id="term-dev-status-define">动态输出定制点（<code>status_io_print_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>面向输出长度无法提前预知的复杂类型或诊断对象的定制点，直接向目标输出流分步打印内容。 <a href="#/custom-types">相关页面： custom-types</a></dd>
  <dt id="term-freestanding">独立模式（Freestanding） <span class="badge ok">指南</span></dt>
  <dd>在内核、嵌入式或启用 <code>-ffreestanding -fno-exceptions -fno-rtti</code> 的无宿主环境中仅包含 <code>&lt;fast_io_core.h&gt;</code> 或 <code>&lt;fast_io_freestanding.h&gt;</code> 进行编译。 <a href="#/install">相关页面： install</a></dd>
  <dt id="term-dev-print-dispatch">多参数打印编译期管线 <span class="badge info">[Dev]</span></dt>
  <dd>在编译期把连续多个支持预留大小的参数融合进单次缓冲区检查或聚合描述符数组的调度管线。 <a href="#/print-dispatch">相关页面： print-dispatch</a></dd>
  <dt id="term-dev-io-scatter">分散/聚集系统调用（<code>io_scatter_t</code>） <span class="badge info">[Dev]</span></dt>
  <dd>向量化描述符数组，使无缓冲设备可在单次 <code>writev</code> 或 <code>WSASend</code> 系统调用中合并发送多段非连续内存片段。 <a href="#/stream">相关页面： stream</a></dd>
  <dt id="term-fixed-sci">浮点格式化操纵器（<code>mnp::fixed</code> / <code>scientific</code> / <code>general</code> / <code>hexfloat</code>） <span class="badge ok">指南</span></dt>
  <dd>最短精确十进制与十六进制浮点格式化工具。注意 <code>mnp::fixed(x, prec)</code> 默认会裁剪末尾多余的 0，若需保留尾零请传入 <code>mnp::floating_precision::fractional_preserve_trailing_zero</code>。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-dev-cdp">概念驱动多态（CDP） <span class="badge info">[Dev]</span></dt>
  <dd>以 C++20 Concepts 取代传统虚函数表的静态多态架构，使各类文件、缓冲区与装饰器在编译期直接内联展开到底层系统调用。 <a href="#/cdp-intro">相关页面： cdp-intro</a></dd>
  <dt id="term-char-arrays">固定字符数组与字符串字面量打印行为 <span class="badge ok">指南</span></dt>
  <dd>字符串字面量会安全输出文本内容；对于非字面量 <code>char[N]</code> 缓冲区或 <code>char const*</code> 指针，请显式包装为 <code>mnp::os_c_str</code> 或 <code>mnp::strvw</code> 以避免歧义与越界。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-observer">观察者句柄（<code>io_observer</code>） <span class="badge ok">指南</span></dt>
  <dd>对已打开句柄、文件描述符或 <code>FILE*</code> 的非拥有视图（如 <code>native_io_observer</code>、<code>c_io_observer</code>），用于在函数间传递读写能力而不接管关闭责任。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-ipc-socket">管道与网络套接字（<code>native_pipe</code> / <code>native_socket_file</code>） <span class="badge ok">指南</span></dt>
  <dd>原生管道、TCP/UDP 套接字与子进程流，可直接作为普通设备搭配 <code>io::print</code>、<code>io::scan</code> 和缓冲包装器使用。 <a href="#/net-ipc">相关页面： net-ipc</a></dd>
  <dt id="term-zlib-crypto">哈希与压缩输出设备（<code>sha256</code> / <code>zlib</code>） <span class="badge ok">指南</span></dt>
  <dd>可将密码学摘要器（<code>sha1</code>、<code>sha256</code>、<code>sha512</code>、<code>hmac</code>）与压缩流直接作为普通输出设备接受 <code>io::print</code> 与 <code>io::transmit</code>。 <a href="#/crypto">相关页面： crypto</a></dd>
  <dt id="term-playground">交互式演练场 <span class="badge ok">指南</span></dt>
  <dd>本文档内置的浏览器交互模拟器，可直观对比流输出、定位偏移、区域边界、解析状态码、字符串转换与设备传输效果。 <a href="#/playground">相关页面： playground</a></dd>
  <dt id="term-dev-to-concat-impl">精准两遍式字符串构造内核 <span class="badge info">[Dev]</span></dt>
  <dd>剖析 <code>concat_std</code> 如何先累计精确总长度再通过单次分配写入完成构造，以及 <code>io::to</code> 如何在 <code>constexpr</code> 中运行。 <a href="#/to-concat">相关页面： to-concat</a></dd>
  <dt id="term-dev-scan-ctx">可恢复扫描状态机 <span class="badge info">[Dev]</span></dt>
  <dd>支持跨越底层读缓冲区边界暂停与恢复的双层扫描协议（连续块快路径与带上下文状态机）。 <a href="#/scan">相关页面： scan</a></dd>
  <dt id="term-ws-skip">空白跳过与精确读取 <span class="badge ok">指南</span></dt>
  <dd><code>io::scan</code> 默认在读取数字与单词前跳过空白符；若必须保留空格或读取单个字符，请改用 <code>mnp::line_get</code>、<code>mnp::whole_get</code> 或 <code>mnp::ch_get</code>。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-width">宽度与对齐（<code>mnp::left</code> / <code>right</code> / <code>middle</code> / <code>internal</code>） <span class="badge ok">指南</span></dt>
  <dd>字段宽度、对齐方式与填充字符操纵器（例如 <code>mnp::right(42, 6, '0')</code> 输出 <code>000042</code>；<code>internal</code> 将正负号置于填充字符之前）。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-dev-transmit-impl">零拷贝传输调度（<code>sendfile</code> / <code>copy_file_range</code>） <span class="badge info">[Dev]</span></dt>
  <dd>依据源与目标双方设备的底层描述符能力，在编译期自动选取 <code>copy_file_range</code>、<code>sendfile</code> 或零拷贝缓冲直传通道。 <a href="#/transmit">相关页面： transmit</a></dd>
  <dt id="term-stream-io">流式 I/O <span class="badge ok">指南</span></dt>
  <dd>顺序推进游标的读写模型（<code>io::print</code>、<code>io::scan</code>），每次操作从当前游标位置开始并自动向前移动游标。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-dev-concept-tree">流与设备概念层级树 <span class="badge info">[Dev]</span></dt>
  <dd>将设备能力按输入/输出流、缓冲区流、定位设备、有界区域与异步能力分类编译期约束的体系结构。 <a href="#/concept-tree">相关页面： concept-tree</a></dd>
  <dt id="term-layer-cast">六层文件模型 <span class="badge ok">指南</span></dt>
  <dd><code>wine_file</code> → <code>nt_file</code> → <code>win32_file</code> → <code>posix_file</code> → <code>c_file</code> → <code>filebuf_file</code> 六层结构：向上通过移动构造转移所有权，向下通过 <code>static_cast</code> 到低层 <code>*_io_observer</code> 获取底层句柄。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-anchor">锚点（<code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code>） <span class="badge ok">指南</span></dt>
  <dd>定位 I/O 与区域 I/O 中与偏移量配对的参考基点（<code>seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code> 及操纵器 <code>mnp::beg</code>、<code>mnp::cur</code>、<code>mnp::end</code>）。在定位 I/O（<code>pprint</code>/<code>pscan</code>）中，<code>mnp::cur(n)</code> 相对于当前流游标计算且不会移动该游标；区域 I/O（<code>rprint</code>/<code>rscan</code>）仅接受 <code>beg</code> 与 <code>end</code>，拒绝 <code>cur</code>。 <a href="#/tut-positioned">相关页面： tut-positioned</a></dd>
  <dt id="term-dir-file">目录句柄（<code>dir_file</code> / <code>at()</code>） <span class="badge ok">指南</span></dt>
  <dd>安全目录句柄，支持基于目录描述符的相对路径打开（<code>at(dir)</code>），避免当前工作目录竞态与路径穿越漏洞。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-memory-file">内存缓冲与视图（<code>ibuffer_view</code> / <code>obuffer_view</code>） <span class="badge ok">指南</span></dt>
  <dd>直接基于内存区间或字符串引用的无堆分配流设备（<code>ibuffer_view</code>、<code>obuffer_view</code>、<code>ostring_ref</code>），可在内存中高速执行 <code>print</code> 与 <code>scan</code>。 <a href="#/tut-memory">相关页面： tut-memory</a></dd>
  <dt id="term-mmap-file">内存映射文件（<code>memory_map_file</code>） <span class="badge ok">指南</span></dt>
  <dd>将磁盘文件页直接映射到进程虚拟地址空间（<code>native_memory_map_file</code>），适用于大文件的零拷贝扫描与读取。 <a href="#/tut-memory">相关页面： tut-memory</a></dd>
  <dt id="term-dev-tx-batch">批量提交调度（<code>pcommit_batch</code>） <span class="badge info">[Dev]</span></dt>
  <dd>将多组定位或区域分散写请求合并在同一持久化屏障下提交，大幅降低频繁 <code>fsync</code> 带来的延迟放大。 <a href="#/tx-batch">相关页面： tx-batch</a></dd>
  <dt id="term-region-io">区域 I/O（<code>rprint</code> / <code>rprintln</code> / <code>rscan</code> / <code>subregion</code>） <span class="badge ok">指南</span></dt>
  <dd>有界区间 I/O，只接受 <code>region_coordinate</code> 或以 <code>beg</code>/<code>end</code> 为锚点的 <code>(off, anchor)</code>。无论静态还是运行期 <code>cur</code>，以及正末尾偏移（如 <code>mnp::end(+n)</code> 抛出 <code>fast_io::error</code> Invalid argument）均会被拒绝。 <a href="#/tut-positioned">相关页面： tut-positioned</a></dd>
  <dt id="term-dev-region-impl">区域坐标边界校验机制 <span class="badge info">[Dev]</span></dt>
  <dd>保护有界区域安全的双层校验：编译期拒绝静态 <code>cur</code>、负常量及正 <code>end</code>；运行期对负偏移与 <code>seekdir::cur</code> 报 <code>parse_code::invalid</code>，对 <code>mnp::end(+n)</code> 抛出 <code>fast_io::error</code>（Invalid argument）。 <a href="#/region">相关页面： region</a></dd>
  <dt id="term-dev-transactional">事务持久化与原子替换协议 <span class="badge info">[Dev]</span></dt>
  <dd>临时暂存写入、内核页缓存屏障（<code>fsync</code>/<code>FlushFileBuffers</code>）与目录项原子替换之间的严格顺序保障。 <a href="#/transactional">相关页面： transactional</a></dd>
  <dt id="term-dev-numeric">数值查表与 Dragonbox/Ryū 核心 <span class="badge info">[Dev]</span></dt>
  <dd>驱动高吞吐整数与浮点格式化的多位数字查找表、SIMD 拆位及 IEEE-754 最短精确转换核心算法。 <a href="#/numeric">相关页面： numeric</a></dd>
  <dt id="term-hosted">宿主模式（Hosted） <span class="badge ok">指南</span></dt>
  <dd>包含 <code>&lt;fast_io.h&gt;</code> 或 <code>&lt;fast_io_hosted.h&gt;</code> 后启用的完整操作系统支持模式，涵盖文件、目录、控制台、网络套接字、进程与内存映射。 <a href="#/install">相关页面： install</a></dd>
  <dt id="term-header-order">头文件包含顺序 <span class="badge ok">指南</span></dt>
  <dd>必须将 <code>&lt;string&gt;</code>、<code>&lt;string_view&gt;</code> 等标准库头文件放在 <code>&lt;fast_io.h&gt;</code> <strong>之前</strong>包含，<code>concat_std</code> 等功能才能被正确启用。 <a href="#/install">相关页面： install</a></dd>
  <dt id="term-dev-overflow-guard">无溢出数字累积检查 <span class="badge info">[Dev]</span></dt>
  <dd>解析整数时执行的预判阈值检查，可安全捕获并报告 <code>parse_code::overflow</code> 而绝不触发有符号溢出未定义行为。 <a href="#/scan">相关页面： scan</a></dd>
  <dt id="term-sync-async">协程异步 I/O（<code>async_print</code> / <code>task</code>） <span class="badge ok">指南</span></dt>
  <dd>基于 OS 完成队列（<code>io_uring</code>、IOCP、kqueue）的 C++20 协程非阻塞 I/O，可使用 <code>co_await</code> 统一编写异步文件与网络逻辑。 <a href="#/tut-async">相关页面： tut-async</a></dd>
  <dt id="term-dev-async-backend">异步完成队列后端（<code>io_uring</code> / IOCP / kqueue） <span class="badge info">[Dev]</span></dt>
  <dd>向内核环形队列提交异步请求并在完成事件到来时恢复对应协程句柄的底层后端实现。 <a href="#/async-backends">相关页面： async-backends</a></dd>
  <dt id="term-dev-contiguous">预留上限直写机制（<code>print_reserve_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>令具有已知最大字节上限的类型（整数、浮点、指针等）能够直接一步写入输出缓冲区，全程零堆分配。 <a href="#/print">相关页面： print</a></dd>
  <dt id="term-file-loader">整文件加载（<code>native_file_loader</code> / <code>whole_get</code>） <span class="badge ok">指南</span></dt>
  <dd>将整份文件一次性载入连续内存（<code>native_file_loader</code> 或 <code>mnp::whole_get(str)</code>），便于后续在内存中高速扫描解析。 <a href="#/tut-memory">相关页面： tut-memory</a></dd>
  <dt id="term-dev-decay">转发与值退化规则（<code>io_print_forward</code>） <span class="badge info">[Dev]</span></dt>
  <dd>在进入实际格式化分发前统一规范化引用、数组与包装类型，减少不必要的多份模板实例化膨胀。 <a href="#/print-dispatch">相关页面： print-dispatch</a></dd>
  <dt id="term-decorator">装饰器设备 <span class="badge ok">指南</span></dt>
  <dd>包在基础流或文件外层的可组合转换层，用于在读写期间透明执行编码转换或摘要计算等处理。 <a href="#/tut-combining">相关页面： tut-combining</a></dd>
  <dt id="term-codecvt">字符编码转换（<code>mnp::code_cvt</code>） <span class="badge ok">指南</span></dt>
  <dd>在 UTF-8、UTF-16、UTF-32、<code>wchar_t</code> 与 GB18030 之间进行流式即时转码，无需分配临时字符串。 <a href="#/transcode">相关页面： transcode</a></dd>
  <dt id="term-custom-type-user">自定义可打印类型 <span class="badge ok">指南</span></dt>
  <dd>用户自定义结构体无需编写 <code>std::ostream&amp; operator&lt;&lt;</code> 即可直接配合 <code>io::print</code> 和 <code>concat_std</code> 使用；具体扩展写法请参考对应的 <code>[Dev]</code> 词条。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-dev-adl">ADL 扩展定制点（<code>print_define</code> / <code>scan_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>用户类型如何通过实参依赖查找（ADL）在自身命名空间中注册打印或解析逻辑，而无需修改库头文件。 <a href="#/custom-types">相关页面： custom-types</a></dd>
  <dt id="term-c-stdin">C 标准流包装（<code>c_stdin</code> / <code>wc_stdout</code>） <span class="badge ok">指南</span></dt>
  <dd>对 C 标准库 <code>stdin</code>、<code>stdout</code> 与 <code>stderr</code> 的零开销观察者封装，提供窄字符、宽字符（<code>wc_stdout()</code>）与 UTF-8 版本。 <a href="#/legacy">相关页面： legacy</a></dd>
  <dt id="term-modules">C++20 模块支持（<code>share/fast_io/</code>） <span class="badge ok">指南</span></dt>
  <dd>位于 <code>share/fast_io/</code> 下的 C++20 模块接口文件，导出 <code>fast_io::fpos</code>、<code>seek_beg</code>/<code>cur</code>/<code>end</code> 及核心操作接口。 <a href="#/install">相关页面： install</a></dd>
  <dt id="term-dev-cpo-network">CPO 回退与分发网络 <span class="badge info">[Dev]</span></dt>
  <dd>将高层调用自动降级匹配到目标设备所支持的最优底层原语（直接写入缓冲区、聚合写或字节写）的分发有向图。 <a href="#/cpo-network">相关页面： cpo-network</a></dd>
  <dt id="term-dsal">DSAL（<code>fast_io::dsal</code>） <span class="badge ok">指南</span></dt>
  <dd>数据结构抽象层（<code>&lt;fast_io_dsal/*.h&gt;</code>），提供兼容独立模式的 <code>fast_io::vector</code>、<code>fast_io::string</code> 与 <code>fast_io::deque</code> 等容器。 <a href="#/dsal">相关页面： dsal</a></dd>
  <dt id="term-c-file"><code>fast_io::c_file</code> <span class="badge ok">指南</span></dt>
  <dd>封装 C 标准库 <code>FILE*</code> 的所有权类型，提供对内部缓冲区的直接高速访问，并配套 <code>c_file_unlocked</code> 与 <code>c_io_observer</code>。 <a href="#/legacy">相关页面： legacy</a></dd>
  <dt id="term-concat-fast-io"><code>fast_io::concat_fast_io</code> <span class="badge ok">指南</span></dt>
  <dd>在 <code>&lt;fast_io_dsal/string.h&gt;</code> 中精确预计算容量并构造 <code>fast_io::string</code>，完整保留空白符。请始终显式使用 <code>concat_fast_io</code> 或 <code>concat_std</code>，避免已废弃的 <code>concat</code>。 <a href="#/tut-strings">相关页面： tut-strings</a></dd>
  <dt id="term-concat-std"><code>fast_io::concat_std</code> / <code>concatln_std</code> <span class="badge ok">指南</span></dt>
  <dd>构建 <code>std::string</code>（需在 <code>&lt;fast_io.h&gt;</code> 之前包含 <code>&lt;string&gt;</code>），一次性确定内存大小并完整保留空格与换行；同时提供 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 变体。 <a href="#/tut-strings">相关页面： tut-strings</a></dd>
  <dt id="term-error"><code>fast_io::error</code> <span class="badge ok">指南</span></dt>
  <dd>I/O 或解析失败时抛出的轻量级异常对象；无需动态字符串即可直接通过 <code>io::perrln(e)</code> 打印，并能直接与 <code>fast_io::parse_code</code> 枚举比较。 <a href="#/quickstart">相关页面： quickstart</a></dd>
  <dt id="term-fpos"><code>fast_io::fpos</code> / <code>mnp::fpos</code> <span class="badge ok">指南</span></dt>
  <dd>将偏移量与 <code>seekdir</code> 锚点组合在一起的坐标类型，可用于 <code>pprint</code> 和 <code>pscan</code> 等定位操作。 <a href="#/tut-positioned">相关页面： tut-positioned</a></dd>
  <dt id="term-ibuf-file"><code>fast_io::ibuf_file</code> <span class="badge ok">指南</span></dt>
  <dd>为 <code>native_file</code> 配备自动读缓冲区的输入文件类型，是使用 <code>io::scan</code> 顺序读取文本或配置文件的首选。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-io-temp"><code>fast_io::io_temp</code> <span class="badge ok">指南</span></dt>
  <dd>创建由操作系统托管的匿名临时文件（通过 <code>io_temp()</code>），支持双向读写并在析构关闭时自动清理回收。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-inplace-to"><code>fast_io::io::inplace_to</code> <span class="badge ok">指南</span></dt>
  <dd>就地覆盖已有变量或解析代理（如预先 <code>reserve</code> 过的 <code>std::string</code>），避免在循环中反复堆分配。 <a href="#/tut-strings">相关页面： tut-strings</a></dd>
  <dt id="term-to"><code>fast_io::io::to&lt;T&gt;</code> <span class="badge ok">指南</span></dt>
  <dd>支持 <code>constexpr</code> 的格式化并解析转换函数（含 <code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code>）。注意：<code>io::to&lt;std::string&gt;</code> 会在空白符处截断，拼接完整字符串请用 <code>concat_std</code>。 <a href="#/tut-strings">相关页面： tut-strings</a></dd>
  <dt id="term-iobuf-file"><code>fast_io::iobuf_file</code> <span class="badge ok">指南</span></dt>
  <dd>同时具备读缓冲区和写缓冲区的双向缓冲文件包装器。 <a href="#/buffers">相关页面： buffers</a></dd>
  <dt id="term-native-file"><code>fast_io::native_file</code> <span class="badge ok">指南</span></dt>
  <dd>无缓冲原生操作系统文件句柄（POSIX 下为 <code>posix_file</code>，Windows 下为 <code>win32_file</code>/<code>nt_file</code>），直接发起系统调用而无 C <code>FILE*</code> 锁开销。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-obuf-file"><code>fast_io::obuf_file</code> <span class="badge ok">指南</span></dt>
  <dd>带输出缓冲区的写文件类型，将多次 <code>io::print</code> 聚合到缓冲区，并在写满、调用 <code>io::flush</code> 或析构时自动落盘。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-open-mode"><code>fast_io::open_mode</code> <span class="badge ok">指南</span></dt>
  <dd>强类型位掩码枚举（<code>in</code>、<code>out</code>、<code>app</code>、<code>trunc</code>、<code>creat</code>、<code>excl</code>、<code>sync</code>、<code>direct</code>、<code>noreplace</code>），精确控制文件读写权限、截断与落盘行为。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-parse-code"><code>fast_io::parse_code</code> <span class="badge ok">指南</span></dt>
  <dd>解析状态枚举（<code>ok</code>、<code>end_of_file</code>、<code>invalid</code>、<code>overflow</code>、<code>partial</code>），既由 <code>parse_by_scan</code> 返回，也可直接与捕获到的 <code>fast_io::error</code> 比较。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-posix-file"><code>fast_io::posix_file</code> <span class="badge ok">指南</span></dt>
  <dd>封装 POSIX 文件描述符（<code>int fd</code>）的文件类型，在 Linux/BSD/macOS 上直接调用 <code>read</code>、<code>write</code>、<code>pread</code> 与 <code>pwrite</code>。 <a href="#/tut-files">相关页面： tut-files</a></dd>
  <dt id="term-debug-print"><code>io::debug_print</code> / <code>io::debug_println</code> <span class="badge ok">指南</span></dt>
  <dd>调试诊断打印函数；在定义 <code>FAST_IO_DISABLE_DEBUG_PRINT</code> 或相关构建模式下会完全消除为空操作。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-flush"><code>io::flush</code> <span class="badge ok">指南</span></dt>
  <dd>将用户态输出缓冲区（如 <code>obuf_file</code>）中尚未写出的数据立即刷写到底层系统设备，但保持设备打开。 <a href="#/buffers">相关页面： buffers</a></dd>
  <dt id="term-panic"><code>io::panic</code> / <code>io::panicln</code> <span class="badge ok">指南</span></dt>
  <dd>向标准错误直接写出无缓冲致命错误信息并立即中止进程，永不返回。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-parse-by-scan"><code>io::parse_by_scan</code> <span class="badge ok">指南</span></dt>
  <dd>不抛出异常的连续内存解析函数，返回 <code>{iter, code}</code>（包含当前迭代位置与 <code>fast_io::parse_code</code>），适合在常规输入校验中避免异常开销。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-perr"><code>io::perr</code> / <code>io::perrln</code> <span class="badge ok">指南</span></dt>
  <dd>直接无缓冲地写出诊断信息到标准错误 <code>fast_io::err()</code>，避免崩溃时日志滞留在缓冲区中。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-pfill-rfill"><code>io::pfill</code> / <code>io::rfill</code> <span class="badge ok">指南</span></dt>
  <dd>在指定位置（<code>pfill</code>）或有界区域（<code>rfill</code>）内用 <code>Pos</code> / <code>(off, anchor)</code> 坐标填充重复字节模式。 <a href="#/tut-positioned">相关页面： tut-positioned</a></dd>
  <dt id="term-print"><code>io::print</code> / <code>io::println</code> <span class="badge ok">指南</span></dt>
  <dd><code>fast_io</code> 的主力类型安全变参输出函数，默认输出至 <code>fast_io::out()</code>，也可将目标设备作为首参数传入；<code>println</code> 会在末尾追加换行符。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-ptranscode-rtranscode"><code>io::ptranscode</code> / <code>io::rtranscode</code> <span class="badge ok">指南</span></dt>
  <dd>定位与区域版字符编码转换函数，在输入与输出两端均可指定 <code>Pos</code> 或区域坐标直接转码。 <a href="#/transcode">相关页面： transcode</a></dd>
  <dt id="term-scan"><code>io::scan</code> <span class="badge ok">指南</span></dt>
  <dd>主力类型安全输入解析函数，在读取数值或单词令牌前自动跳过空白符，并在遇到文件尾或格式错误时抛出 <code>fast_io::error</code>。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-transmit"><code>io::transmit</code> / <code>sptransmit</code> / <code>srtransmit</code> <span class="badge ok">指南</span></dt>
  <dd>设备到设备的直接数据传输接口（含流式、定位与区域传输变体），支持时自动启用内核零拷贝路径。 <a href="#/tut-copy">相关页面： tut-copy</a></dd>
  <dt id="term-dev-formal">Lean 4 形式化验证 <span class="badge info">[Dev]</span></dt>
  <dd>使用 Lean 4 编写的机器验证数学证明，覆盖缓冲区不变量、数值编解码边界与能力分发图正确性。 <a href="#/formal-overview">相关页面： formal-overview</a></dd>
  <dt id="term-bin"><code>mnp::bin</code> / <code>mnp::bin0b</code> <span class="badge ok">指南</span></dt>
  <dd>二进制整数格式化操纵器：<code>mnp::bin(n)</code> 输出纯二进制数字，<code>mnp::bin0b(n)</code> 自动带 <code>0b</code> 前缀。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-boolalpha"><code>mnp::boolalpha</code> <span class="badge ok">指南</span></dt>
  <dd>将布尔值格式化为可读单词 <code>true</code> 或 <code>false</code>，而非默认的 <code>1</code> / <code>0</code>。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-chvw"><code>mnp::chvw</code> <span class="badge ok">指南</span></dt>
  <dd>字符视图操纵器，确保字符或整数以单个字符形式输出，而不是被打印为十进制数字。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-cond"><code>mnp::cond</code> <span class="badge ok">指南</span></dt>
  <dd>内联条件格式化操纵器：<code>mnp::cond(flag, a, b)</code> 允许左右分支类型不同而直接内联打印。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-hex"><code>mnp::hex</code> / <code>hex0x</code> / <code>hexupper</code> <span class="badge ok">指南</span></dt>
  <dd>十六进制与任意进制（2–36）格式化操纵器，包括 <code>hex</code>、<code>hex0x</code>、<code>hexupper</code>、<code>hex0xupper</code> 与 <code>base&lt;bs, shbase&gt;</code> / <code>baseupper</code>。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-hex-get"><code>mnp::hex_get</code> / <code>mnp::hex0x_get</code> <span class="badge ok">指南</span></dt>
  <dd>搭配 <code>io::scan</code> 与 <code>io::inplace_to</code> 使用的十六进制输入操纵器，分别解析无前缀十六进制（<code>hex_get</code>）或带 <code>0x</code> 前缀的数字（<code>hex0x_get</code>）。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-line-get"><code>mnp::line_get</code> / <code>mnp::whole_get</code> <span class="badge ok">指南</span></dt>
  <dd>保留空白符的读取操纵器：<code>line_get(str)</code> 读取完整一行直至换行符，<code>whole_get(str)</code> 读取从当前位置到文件末尾的全部内容。 <a href="#/tut-input">相关页面： tut-input</a></dd>
  <dt id="term-oct"><code>mnp::oct</code> / <code>mnp::oct0o</code> / <code>mnp::oct0</code> <span class="badge ok">指南</span></dt>
  <dd>八进制格式化操纵器：无前缀（<code>oct</code>）、带 <code>0o</code> 前缀（<code>oct0o</code>）或传统前导 <code>0</code>（<code>oct0</code>）。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-strvw"><code>mnp::os_c_str</code> / <code>mnp::strvw</code> <span class="badge ok">指南</span></dt>
  <dd>显式字符串包装操纵器，将 C 空结尾指针（<code>os_c_str(ptr)</code>）或迭代器区间（<code>strvw(beg, end)</code>）打印为文本，区别于定长字符数组字面内容。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-pointervw"><code>mnp::pointervw</code> / <code>mnp::addrvw</code> <span class="badge ok">指南</span></dt>
  <dd>将指针（<code>pointervw(p)</code>）或整数地址（<code>addrvw(val)</code>）格式化为定宽 <code>0x...</code> 十六进制地址，避免将 <code>char const*</code> 误作字符串打印。 <a href="#/tut-format">相关页面： tut-format</a></dd>
  <dt id="term-barriers"><code>pcommit_batch</code> / <code>rcommit_batch</code> <span class="badge ok">指南</span></dt>
  <dd>接收定位或区域坐标的批量写入并提交接口，可将多段修改合并刷新。 <a href="#/tut-transactions">相关页面： tut-transactions</a></dd>
  <dt id="term-persist-region"><code>persist_region</code> / <code>tx::sync_range</code> <span class="badge ok">指南</span></dt>
  <dd>区间级持久化原语，将指定位置或区域范围内的脏页精确刷新至非易失存储介质。 <a href="#/tut-transactions">相关页面： tut-transactions</a></dd>
  <dt id="term-posix-error">POSIX 与 Win32 错误码映射 <span class="badge ok">指南</span></dt>
  <dd><code>fast_io::error</code> 内部紧凑存储原生 POSIX <code>errno</code> 或 Win32/NT 错误码，无需 <code>std::system_error</code> 即可直接输出可读诊断。 <a href="#/quickstart">相关页面： quickstart</a></dd>
  <dt id="term-cxx-stream-interop"><code>std::streambuf</code> 互操作（<code>filebuf_file</code>） <span class="badge ok">指南</span></dt>
  <dd>六层文件模型最顶层，支持与传统 C++ <code>&lt;iostream&gt;</code> 和 <code>std::filebuf</code> 之间无重开句柄的互操作。 <a href="#/legacy">相关页面： legacy</a></dd>
  <dt id="term-subregion"><code>subregion</code> <span class="badge ok">指南</span></dt>
  <dd>在现有区域设备上划出受限子区域窗口的成员函数，支持 <code>subregion(pos, len)</code>、<code>subregion(off, anchor, len)</code> 与 <code>subregion(off, len, anchor)</code>。 <a href="#/tut-positioned">相关页面： tut-positioned</a></dd>
  <dt id="term-atomic-pwrite"><code>tx::atomic_pwrite_all_bytes</code> / <code>tx::atomic_rwrite_all_bytes</code> <span class="badge ok">指南</span></dt>
  <dd>事务性定位/区域字节写入辅助函数，接收 <code>Pos</code> 或 <code>(off, anchor)</code>（<code>rwrite</code> 遵循有限区域语义）以实现更可靠的持久化提交。 <a href="#/tut-transactions">相关页面： tut-transactions</a></dd>
  <dt id="term-utf-streams">UTF-8 / 宽字符 / UTF-16 / UTF-32 函数族 <span class="badge ok">指南</span></dt>
  <dd>贯穿字符串与流接口的统一字符编码前缀规范：无前缀（<code>char</code>）、<code>w</code>（<code>wchar_t</code>）、<code>u8</code>（<code>char8_t</code>）、<code>u16</code>、<code>u32</code>。 <a href="#/tut-output">相关页面： tut-output</a></dd>
  <dt id="term-win32-nt-file"><code>win32_file</code> 与 <code>nt_file</code> <span class="badge ok">指南</span></dt>
  <dd>Windows 平台底层文件类型：<code>win32_file</code> 基于 Win32 HANDLE API，<code>nt_file</code> 更进一步直接调用原生 NT 系统服务。 <a href="#/tut-files">相关页面： tut-files</a></dd>
</dl>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>你可以继续查阅 <a href="#/api-index">API 总索引</a> 与 <a href="#/header-map">头文件映射</a>，或直接前往开发者文档的 <a href="#/cdp-intro">概念驱动多态（CDP）</a> 与 <a href="#/architecture">架构总览</a>。</p>
</div>
`
});
