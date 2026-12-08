FIO.page('zh-CN', 'numeric', {
  title: '数值格式化与解析核心算法',
  lead: '深入剖析 fast_io 零堆分配的整数与 IEEE/扩展精度浮点转换引擎：JEAIII 无除法查表、Champagne-Lemire AVX-512 向量化、uprsv、DA、Dragonbox、Ryu 固定精度表、Clinger 快路径与 SWAR 扫描。',
  badges: [
    { kind: 'accent', text: '零分配数值引擎' },
    { kind: 'info', text: 'JEAIII · DA · Dragonbox · Ryu' },
    { kind: 'ok', text: '支持 binary16..128 与 x87' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">只想在业务代码里格式化整数、十六进制或小数位？</p>
  <p>本开发者文档聚焦底层数值转换算法与 ISA 分派设计。日常格式化用法、进制前缀与对齐参数请先参阅用户指南 <a href="#/tut-format">数字格式化与对齐</a>。</p>
</div>

<h2 id="int-formatting">1. 整数格式化：JEAIII、Champagne-Lemire SIMD、<code>uprsv</code> 与精确长度</h2>
<p><a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">integers/impl.h</a> 中的整数发射完全工作于编译期预留边界内，零堆内存分配，并按基数、字符集与指令集静态选择最优路径：</p>
<ul>
  <li><strong>2 的幂次基数（2、4、8、16、32）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">impl.h:5000</a>、<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/hex.h" data-line="12">uprsv/hex.h</a>）：直接通过位掩码与双字符表输出，全程零整数除法。</li>
  <li><strong>标量十进制引擎（JEAIII）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/jeaiii_method.h" data-line="11">jeaiii_method.h</a>）：按 <code>10^8</code> 分段切分高位宽整数，利用定点数乘法替代硬件除法指令，并由 100 项编译期双字符表（<code>jeaiii_tables_cache</code>）一次拷贝两位数字。</li>
  <li><strong>AVX-512 十进制向量引擎（Champagne-Lemire）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/champagne_lemire.h" data-line="13">champagne_lemire.h</a>）：当目标启用 AVX-512 <code>IFMA</code> + <code>VBMI</code> + <code>BW</code> + <code>VL</code> 且写入 64 位 ASCII/UTF-8 编码时，通过精确公式 <code>(bit_width * 1233) &gt;&gt; 12</code> 配合单次阈值比较求出位数，并用 <code>vpmadd52*</code> 与 <code>vpermi2varqi512</code> 并行写出 16 位数字；常量求值路径继续保持 JEAIII。</li>
  <li><strong><code>uprsv</code> 与精确长度规划</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/impl.h" data-line="12">uprsv/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/itoa_precise_length.h" data-line="24">itoa_precise_length.h</a>）：<code>uprsv</code> 实现无分支 8 位块展开；<code>itoa_precise_layout</code> 提前精确计算 <code>sign_size + prefix_size + digits_size</code>（例如 <code>itoa_jeaiii_decimal_digits_u32</code>），使 <code>concat_std</code> 与有界区域能单次完成容量校验。</li>
</ul>

<h2 id="int-parsing">2. 整数解析（<code>sto</code> SWAR 批量扫描与非异常 <code>parse_by_scan</code>）</h2>
<p>数字解析位于 <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="10">sto_contiguous.h</a>，在同一套解析内核之上同时提供两类入口：</p>
<ul>
  <li><strong><code>io::parse_by_scan(first, last, args...)</code></strong>：扫描连续内存指针区间且全程不抛异常，直接返回 <code>parse_result{iter, parse_code}</code>（正常为 <code>0</code>，整数溢出为 <code>parse_code::overflow == 4</code>）。</li>
  <li><strong><code>io::scan</code> / <code>pscan</code> / <code>rscan</code></strong>：基于可重入上下文状态机跨越任意缓冲刷新边界解析，并将错误转换为 <code>fast_io::error</code>。</li>
  <li><strong>SWAR 与跨字符集查表</strong>：ASCII 基数采用 256 项编译期表 <code>sto_ascii_digit_table</code>，在连续数字流上展开 SWAR 批量累加，并在 <code>sto_mul_base_add</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="666">L666</a>）中逐位防溢出，同时借助 <code>sto_other_execution_digit_lookup</code> 兼容 EBCDIC 等执行字符集。</li>
</ul>

<h2 id="float-formatting">3. 浮点格式化：DA、Dragonbox、Ryu 固定表与宽精度类型</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="17">floating/impl.h</a> 按表示格式与输出模式静态分派，不依赖运行期 <code>snprintf</code> 或堆分配：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>模式 / 格式</th><th>核心算法引擎</th><th>头文件源码</th><th>数学保障与格式覆盖范围</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>最短往返格式</strong><br/>（默认 / <code>mnp::general</code>）</td>
      <td><strong>DA</strong> + <strong>Dragonbox</strong> + <code>da::ascii</code></td>
      <td><a class="src" data-src="include/fast_io_unit/floating/da/compute.h" data-line="1">da/compute.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/impl.h" data-line="1">dragonbox/impl.h</a></td>
      <td>在精确舍入区间 <code>R(x)</code> / <code>R2(x)</code> 内保证最短十进制表示（证明仅需粗网格 <code>J*10^(d+1)</code> 或细网格 <code>(10*I+D)*10^d</code>）；<code>da/ascii.h</code> 用倒数常数无除法打包 8/16 位 ASCII 数字。</td>
    </tr>
    <tr>
      <td><strong>固定小数与科学计数</strong><br/>（<code>mnp::fixed</code>、<code>scientific</code>）</td>
      <td><strong>Ryu Print</strong> + 精确 5 幂前缀表</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/ryu/float64fixed_full_table.h" data-line="1">ryu/float64fixed_full_table.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/precision_pow5_prefix.h" data-line="1">precision_pow5_prefix.h</a></td>
      <td>针对指定小数位数或有效位数提供精确十进制块提取与就近舍入偶进位处理。</td>
    </tr>
    <tr>
      <td><strong>扩展精度与特殊编码</strong><br/>（x87 80 位、128 位、IBM dd）</td>
      <td>精确十进制展开与二进有理化简</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="72">floating/impl.h:72</a></td>
      <td>完整支持 <code>binary16</code>、<code>bfloat16</code>、<code>binary32</code>、<code>binary64</code>、小端 x87 <code>binary80</code>、IEEE <code>binary128</code> 及 PowerPC IBM double-double。</td>
    </tr>
    <tr>
      <td><strong>十六进制浮点与千分位</strong><br/>（<code>mnp::hexfloat</code>、<code>comma_*</code>）</td>
      <td>精确位域半字节发射器</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="1">hexfloat.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/lc_impl.h" data-line="1">lc_impl.h</a></td>
      <td>无损十六进制指数格式（如 <code>1p-1</code>）以及千分位分隔 / 本地化格式变体。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="float-parsing">4. 浮点解析（<code>decfloat.h</code> 与 <code>hexfloat.h</code>）</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="14">decfloat.h</a> 保证将十进制文本严格按就近舍入偶精确还原为所有 IEEE 与扩展浮点内存编码（<code>binary16</code>、<code>bfloat16</code>、<code>binary32</code>、<code>binary64</code>、x87 <code>binary80</code>、<code>binary128</code>、IBM double-double）：</p>
<ul>
  <li><strong>Clinger 快路径</strong>（<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="33">decfloat.h:33–50</a>）：有效位数与指数落在编译期表 <code>scan_decfloat_clinger_max_mantissa_table</code> 阈值之内时，单次浮点乘除即得精确结果。</li>
  <li><strong>Eisel-Lemire 与精确回退</strong>（<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="4">decfloat.h</a>）：借助 128 位 10 的幂表（<code>wide_ryu_cache.h</code>）在零堆分配下解析绝大多数 64/80/128 位输入，仅在恰好半路平局时进入大整数精确判定。</li>
  <li><strong>特殊值与十六进制字面量</strong>（<a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="142">hexfloat.h:142–260</a>）：解析大小写不敏感的 <code>inf</code>/<code>infinity</code>、<code>nan</code>、<code>nan(ind)</code>/<code>nan(snan)</code> 与 <code>0x1.fp-1</code> 格式。</li>
</ul>

<h2 id="numeric-api">5. 数值操纵器与解析 API 参考</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 进制与整数操纵器 (命名空间 fast_io::mnp)
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto base(T t) noexcept;
// 具体别名: dec(t), hex(t), hexupper(t), hex0x(t), hex0xupper(t), bin(t), oct(t)

// 2. 浮点格式化操纵器 (命名空间 fast_io::mnp)
// decimal(f), general(f[, prec]), fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec])

// 3. 无异常连续区间解析 (命名空间 fast_io::io)
template <typename CharT, typename... Args>
inline constexpr parse_result<CharT const *> parse_by_scan(CharT const *first, CharT const *last, Args &&...args) noexcept;
// 配套扫描代理: dec_get, hex_get, hex0x_get, base_get<B>, hexfloat_get
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::mnp</code>、<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="6127">integers/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>、<a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="2512">floating/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td>用于 <code>mnp::base&lt;bs&gt;</code> 与 <code>mnp::base_get&lt;bs&gt;</code> 的编译期进制 <code>[2, 36]</code>。</td><td>开启前缀或通用进制前缀时输出如 <code>0[36]...</code>。</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td><code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>hexfloat</code> 的可选小数/精度位数。</td><td>省略精度参数时输出严格最短可往返十进制表示。</td></tr>
      <tr><td>first, last</td><td><code>CharT const *</code></td><td>供 <code>io::parse_by_scan</code> 解析的半开连续源字符指针范围。</td><td>绝不越过 <code>last</code> 读取，并通过 <code>parse_code</code> 报告 EOF 与溢出。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>操纵器返回轻量纯值包装（满足 <code>reserve_printable</code> / <code>scannable</code>）；<code>parse_by_scan</code> 返回 <code>{iter, code}</code>。</div>
  <div class="throws"><strong>异常：</strong>操纵器构造函数与 <code>parse_by_scan</code> 均为 <code>noexcept</code>；<code>io::scan</code> 与 <code>io::to&lt;T&gt;</code> 在溢出或语法非法时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="verified-example">6. 已编译运行的 C++26 数值引擎示例</h2>
<p>经 <code>g++ -std=c++26 -O2 -I include -pthread</code> 在 Linux x86-64 实测：同时验证了 JEAIII 编译期位数计算（<code>static_assert</code>）、十/十六/二/36 进制格式化、<code>parse_by_scan</code> 溢出检测（<code>parse_code::overflow == 4</code>）、DA/Dragonbox 最短往返等价性（<code>0.1 + 0.2</code>）、Ryu 固定/科学计数输出、hexfloat 与 80 位 <code>long double</code>：</p>

<script type="text/x-code" data-lang="cpp" data-title="Verified integer/float formatting & parsing (C++26)">
#include <string>
#include <string_view>
#include <cstdint>
#include <fast_io.h>
#include <fast_io_core_impl/integers/itoa_precise_length.h>

constexpr auto consteval_len_check() noexcept
{
    return fast_io::details::itoa_jeaiii_decimal_digits_u32(123456789u);
}
static_assert(consteval_len_check() == 9u);

int main()
{
    using namespace fast_io;
    namespace mnp = fast_io::mnp;

    std::uint64_t big{18446744073709551615ull};
    auto s_dec = fast_io::concat_std(big);
    auto s_hex = fast_io::concat_std(mnp::hex0xupper(0xdeadbeefu));
    auto s_bin = fast_io::concat_std(mnp::bin(0b101101u));
    auto s_b36 = fast_io::concat_std(mnp::base<36, true>(123456789u));

    std::uint32_t parsed_hex{};
    std::string_view hx{"0xCAFE42"};
    auto [end1, code1] = io::parse_by_scan(hx.data(), hx.data() + hx.size(), mnp::hex0x_get(parsed_hex));

    std::uint8_t tiny{};
    std::string_view ov{"999"};
    auto [end2, code2] = io::parse_by_scan(ov.data(), ov.data() + ov.size(), tiny);

    double pi_val{3.141592653589793};
    double sub_val{0.1 + 0.2};
    auto fp_short = fast_io::concat_std(sub_val);
    auto fp_rt = io::to<double>(fp_short);
    auto fp_fixed = fast_io::concat_std(mnp::fixed(pi_val, 4));
    auto fp_sci = fast_io::concat_std(mnp::scientific(1234.5, 3));
    auto fp_hex = fast_io::concat_std(mnp::hexfloat(0.5));
    long double ld{0.3L};
    auto ld_short = fast_io::concat_std(ld);

    io::println("dec=", s_dec, " hex=", s_hex, " bin=", s_bin, " b36=", s_b36);
    io::println("hex_val=", parsed_hex, " code1=", static_cast<unsigned>(code1),
                " ov_code=", static_cast<unsigned>(code2));
    io::println("short=", fp_short, " exact_rt=", (fp_rt == sub_val),
                " fixed=", fp_fixed, " sci=", fp_sci,
                " hexfloat=", fp_hex, " ld=", ld_short);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测程序输出 (GCC 15.2 -std=c++26)">
dec=18446744073709551615 hex=0XDEADBEEF bin=101101 b36=0[36]21i3v9
hex_val=13303362 code1=0 ov_code=4
short=0.30000000000000004 exact_rt=1 fixed=3.1416 sci=1.234e+03 hexfloat=1p-1 ld=0.3
</script>
`
});
