FIO.page('zh-CN', 'i18n', {
  title: '国际化与本地化输出',
  lead: '借助 fast_io::native_l10n 与 fast_io::imbue 按流按需启用本地化格式，输出符合区域习惯的数字分隔符、布尔词和日期时间。',
  badges: [
    { text: '<fast_io_i18n.h>', kind: 'info' },
    { text: '按流显式绑定 Locale', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 按流启用的轻量级本地化</h2>
<p>与维护全局 <code>std::locale</code> 状态或引入庞大 <code>&lt;iostream&gt;</code> facet 机制不同，<code>fast_io</code> 的普通 <code>io::println</code> 与 <code>concat_std</code> 默认完全保持区域无关、高速且无全局状态依赖。只有当你包含 <code>&lt;fast_io_i18n.h&gt;</code>、加载 <code>fast_io::native_l10n</code> 对象并用 <code>fast_io::imbue(loc, stream)</code> 包装输出流时，本地化规则才会生效。</p>
<p>由于 locale 实例仅附着于本次 <code>imbue(loc, stream)</code> 表达式，同一个进程可以一边在日志或 API 文件里写出标准的 C 区域小数点与 JSON，一边在用户报表流里按德语逗号小数点与本地星期名称输出，完全不存在全局互斥锁争用。</p>

<h2 id="loading-locales">2. 加载与构建 Locale 数据</h2>
<p>构造 <code>fast_io::native_l10n</code> 支持两种方式：</p>
<ul>
  <li><strong>默认构造 <code>fast_io::native_l10n loc;</code> 或空串 <code>""</code></strong>：在 POSIX 平台上按顺序读取 <code>L10N</code>、<code>LC_ALL</code>、<code>LC_MESSAGES</code> 和 <code>LANG</code> 环境变量，在 Windows 上读取当前用户区域设置；若未设置或不可用，则安全回退到内置 <code>"C"</code> 规则。</li>
  <li><strong>显式名称构造 <code>fast_io::native_l10n loc("de_DE.UTF-8");</code></strong>：按指定名称加载区域数据。在 Windows 上直接调用 Win32 NLS 系统接口，无需额外动态库；在 POSIX/Linux 上则会沿 <code>LD_LIBRARY_PATH</code> 查找名为 <code>fast_io_i18n.locale.&lt;name&gt;.UTF-8.so</code> 的共享库（由 <code>src/i18n_data/locale/*.cc</code> 编译而来），链接时需加上 <code>-ldl</code>。</li>
</ul>
<p>若当前 Linux 环境尚未预装 <code>fast_io</code> 的 locale 共享库，可直接从仓库的 <code>src/i18n_data/locale/</code> 目录按需编译：</p>
<pre><code>g++ -std=c++26 -O2 -I include -fPIC -shared src/i18n_data/locale/de_DE.cc \
  -DFAST_IO_LOCALE_ENCODING='"UTF-8"' \
  -DFAST_IO_LOCALE_u8ENCODING='u8"UTF-8"' \
  -DFAST_IO_LOCALE_LENCODING='L"UTF-8"' \
  -DFAST_IO_LOCALE_uENCODING='u"UTF-8"' \
  -DFAST_IO_LOCALE_UENCODING='U"UTF-8"' \
  -o fast_io_i18n.locale.de_DE.UTF-8.so</code></pre>

<h2 id="formatting-calls">3. 格式化本地化数字、布尔词与时间戳</h2>
<p>将 <code>fast_io::imbue(loc, out)</code> 作为 <code>fast_io::io::print</code> 或 <code>fast_io::io::println</code> 的第一个参数时，整数分组分隔符、浮点数小数点、<code>fast_io::mnp::boolalpha(flag)</code> 以及围绕 <code>fast_io::iso8601_timestamp</code> 的日期时间操纵符都会自动套用 <code>loc</code> 中的规则：</p>
<ul>
  <li><strong>数字与分组</strong>：整数自动带入当前 locale 的千分位分组字符（如 <code>de_DE</code> 中的 <code>.</code>），浮点数采用当地小数点符号（如 <code>,</code>）。</li>
  <li><strong>本地化布尔值</strong>：<code>fast_io::mnp::boolalpha(true)</code> 在普通流上输出 <code>"true"</code>，而在绑定了 <code>loc</code> 的流上输出对应语言的肯定/否定词（如德语下的 <code>"ja"</code> / <code>"nein"</code>）。</li>
  <li><strong>日期与时间</strong>：操纵符 <code>mnp::d_fmt(ts)</code>（日期）、<code>mnp::t_fmt(ts)</code>（24 小时时间）、<code>mnp::t_fmt_ampm(ts)</code>（12 小时制）、<code>mnp::d_t_fmt(ts)</code>、<code>mnp::date_fmt(ts)</code> 以及纪元格式 <code>mnp::era_d_fmt(ts)</code>、<code>mnp::era_t_fmt(ts)</code> 与 <code>mnp::era_d_t_fmt(ts)</code> 均按本地星期、月份名称及字段顺序输出。</li>
</ul>

<h3 id="api-i18n">接口与参数说明</h3>
<table class="params">
  <thead><tr><th>调用 / 表达式</th><th>参数</th><th>含义与调用规则</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::native_l10n(name)</code></td>
      <td><code>name</code></td>
      <td>可选的区域标识字符串（例如 <code>"de_DE.UTF-8"</code>、<code>"en_US.UTF-8"</code> 或 <code>"C"</code>）。传空则读取环境变量 / 系统默认区域。</td>
    </tr>
    <tr>
      <td><code>fast_io::imbue(loc, stream)</code></td>
      <td><code>loc, stream</code></td>
      <td><code>native_l10n</code> 左值引用以及目标输出流（如 <code>fast_io::out()</code>、<code>fast_io::c_stdout()</code> 或 <code>obuf_file</code>）。需保证格式化期间 <code>loc</code> 保持存活。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::boolalpha(v)</code></td>
      <td><code>v</code></td>
      <td>布尔值；普通流输出 <code>"true"</code>/<code>"false"</code>，在 <code>imbue</code> 流上按区域表输出肯定或否定字符串。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::d_fmt(ts)</code> / <code>t_fmt(ts)</code> / <code>date_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td><code>fast_io::iso8601_timestamp</code> 结构体，按当前区域的日期、时间或完整日期时间模板格式化。</td>
    </tr>
    <tr>
      <td><code>mnp::t_fmt_ampm(ts)</code> / <code>mnp::d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>按 locale 的 12 小时制 AM/PM 模板与完整日期时间模板格式化 <code>ts</code>。</td>
    </tr>
    <tr>
      <td><code>mnp::era_d_fmt(ts)</code> / <code>era_t_fmt(ts)</code> / <code>era_d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>在包含纪年格式的区域（如东亚年号语系）中输出纪元日期、时间或组合日期时间。</td>
    </tr>
  </tbody>
</table>
<p><strong>宽字符与 UTF-8/UTF-16 输出流同样适用：</strong> 编译出的每一个 <code>.so</code> 或 Windows NLS 查表都会同时提供 <code>char</code>、<code>char8_t</code>、<code>wchar_t</code>、<code>char16_t</code> 与 <code>char32_t</code> 五种字符宽度的数据；因此你可以直接把 <code>fast_io::imbue(loc, fast_io::u8out())</code> 或 <code>fast_io::imbue(loc, fast_io::u16out())</code> 传入 <code>io::println</code>，无需自己做二次转码。</p>

<h2 id="verified-example">4. 完整可编译示例（C++26）</h2>
<p>下方代码对比了普通区域无关输出与绑定德语（<code>de_DE.UTF-8</code>）后在负数、浮点数、布尔值和时间戳上的输出效果：</p>
<script type="text/x-code">
#include <string_view>
#include <fast_io.h>
#include <fast_io_i18n.h>

int main() {
    fast_io::native_l10n loc("de_DE.UTF-8");
    fast_io::iso8601_timestamp ts{
        .year = 2026, .month = 12, .day = 7,
        .hours = 10, .minutes = 30, .seconds = 45};

    fast_io::io::println(
        "Plain: int=", -1234567,
        " flt=", 12345.67,
        " bool=", fast_io::mnp::boolalpha(true));

    fast_io::io::println(
        fast_io::imbue(loc, fast_io::out()),
        "de_DE: int=", -1234567,
        " flt=", 12345.67,
        " bool=", fast_io::mnp::boolalpha(true),
        " date=", fast_io::mnp::d_fmt(ts),
        " time=", fast_io::mnp::t_fmt(ts),
        " full=", fast_io::mnp::date_fmt(ts));
}
</script>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread i18n_demo.cc -ldl</code> 编译，并通过 <code>LD_LIBRARY_PATH</code> 指向已编译的 <code>fast_io_i18n.locale.de_DE.UTF-8.so</code> 运行输出：</p>
<pre><code>Plain: int=-1234567 flt=12345.67 bool=true
de_DE: int=-1.234.567 flt=12.345,67 bool=ja date=07.12.2026 time=10:30:45 full=Mo 7. Dez 10:30:45 +00:00 2026</code></pre>

<h2 id="pitfalls">5. 常见陷阱</h2>
<ul>
  <li><strong>同一 POSIX 进程只加载一个 locale 共享库</strong>：各 locale 共享库导出了相同的符号名，若在 Linux 上同时打开两个不同区域的 <code>.so</code> 可能产生符号冲突。请在 POSIX 进程中选择单一激活的 <code>native_l10n</code>。</li>
  <li><strong>Linux 链接别忘了 <code>-ldl</code></strong>：POSIX 版 <code>native_l10n</code> 内部通过 <code>dlopen</code> 动态载入区域库，较旧的 glibc 工具链未带 <code>-ldl</code> 会报未定义符号错误。</li>
  <li><strong>找不到 <code>.so</code> 时会回退为默认规则或抛出异常</strong>：若数字依然输出 ASCII 小数点，请核实 <code>LD_LIBRARY_PATH</code> 中存在对应标签的 <code>fast_io_i18n.locale.&lt;tag&gt;.UTF-8.so</code>。</li>
  <li><strong>生产环境机器读日志不要套用 <code>imbue</code></strong>：CSV、JSON、Prometheus 指标或配置文件序列化应继续使用裸 <code>io::println</code> 或 <code>concat_std</code>，只在终端界面与人类可读报表流上使用 <code>fast_io::imbue(loc, out)</code>，避免小数点被本地化成逗号而破坏下游解析器。</li>
</ul>

<div class="callout note">
  <strong>想了解底层实现原理？</strong> 请阅读 <a href="#/architecture">架构总览</a> 与 <a href="#/numeric">高性能数字格式化</a>，了解 <code>fast_io</code> 如何彻底隔离本地化逻辑与核心数字格式化代码。
</div>
`
});
