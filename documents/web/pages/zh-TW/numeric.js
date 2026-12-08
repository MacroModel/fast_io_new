FIO.page('zh-TW', 'numeric', {
  title: '數值格式化與剖析核心演算法',
  lead: '深入解析 fast_io 零堆積配置的整數與 IEEE/擴展精度浮點轉換引擎：JEAIII 無除法查表、Champagne-Lemire AVX-512 向量化、uprsv、DA、Dragonbox、Ryu 固定精度表、Clinger 快路徑與 SWAR 掃描。',
  badges: [
    { kind: 'accent', text: '零配置數值引擎' },
    { kind: 'info', text: 'JEAIII · DA · Dragonbox · Ryu' },
    { kind: 'ok', text: '支援 binary16..128 與 x87' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">只想在應用程式裡格式化整數、十六進位或小數位數？</p>
  <p>本開發者文件深入解說底層數值轉換演算法與指令集分派策略。日常格式化用法、進位前綴與對齊參數請先閱讀使用者指南 <a href="#/tut-format">數字格式化與對齊</a>。</p>
</div>

<h2 id="int-formatting">1. 整數格式化：JEAIII、Champagne-Lemire SIMD、<code>uprsv</code> 與精確長度</h2>
<p><a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">integers/impl.h</a> 中的整數輸出完全執行於編譯期預留邊界內，零堆積記憶體配置，並依底數、字元集與指令集靜態選擇最佳路徑：</p>
<ul>
  <li><strong>2 的冪次進位（2、4、8、16、32）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">impl.h:5000</a>、<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/hex.h" data-line="12">uprsv/hex.h</a>）：直接透過位元遮罩與雙字元查表輸出，全程零整數除法。</li>
  <li><strong>純量十進位引擎（JEAIII）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/jeaiii_method.h" data-line="11">jeaiii_method.h</a>）：以 <code>10^8</code> 區段切分高位寬整數，運用定點數乘法取代硬體除法指令，並由 100 項編譯期雙字元表（<code>jeaiii_tables_cache</code>）一次複製兩位數字。</li>
  <li><strong>AVX-512 十進位向量引擎（Champagne-Lemire）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/champagne_lemire.h" data-line="13">champagne_lemire.h</a>）：當目標啟用 AVX-512 <code>IFMA</code> + <code>VBMI</code> + <code>BW</code> + <code>VL</code> 且寫入 64 位元 ASCII/UTF-8 目的地時，以精確公式 <code>(bit_width * 1233) &gt;&gt; 12</code> 搭配單次閥值比較求得位數，並以 <code>vpmadd52*</code> 與 <code>vpermi2varqi512</code> 並行輸出 16 位數字；常數求值路徑則維持 JEAIII。</li>
  <li><strong><code>uprsv</code> 與精確長度計算</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/impl.h" data-line="12">uprsv/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/itoa_precise_length.h" data-line="24">itoa_precise_length.h</a>）：<code>uprsv</code> 實作無分支 8 位數區塊展開；<code>itoa_precise_layout</code> 事前精確算出 <code>sign_size + prefix_size + digits_size</code>（例如 <code>itoa_jeaiii_decimal_digits_u32</code>），讓 <code>concat_std</code> 與有界區域能單次完成容量校驗。</li>
</ul>

<h2 id="int-parsing">2. 整數剖析（<code>sto</code> SWAR 批次掃描與非拋出例外 <code>parse_by_scan</code>）</h2>
<p>數字剖析位於 <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="10">sto_contiguous.h</a>，於同一組剖析核心之上提供兩類公開入口：</p>
<ul>
  <li><strong><code>io::parse_by_scan(first, last, args...)</code></strong>：掃描連續記憶體指標區間且全程不拋出例外，直接回傳 <code>parse_result{iter, parse_code}</code>（正常為 <code>0</code>，整數溢位為 <code>parse_code::overflow == 4</code>）。</li>
  <li><strong><code>io::scan</code> / <code>pscan</code> / <code>rscan</code></strong>：透過可恢復狀態機跨越任意緩衝重填邊界進行剖析，並將失敗轉換為 <code>fast_io::error</code>。</li>
  <li><strong>SWAR 與跨字元集查表</strong>：ASCII 底數使用 256 項編譯期查表 <code>sto_ascii_digit_table</code>，於連續數字串展開 SWAR 批次累加，並於 <code>sto_mul_base_add</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="666">L666</a>）逐位偵測乘法與加法溢位，亦透過 <code>sto_other_execution_digit_lookup</code> 支援 EBCDIC 等執行字元集。</li>
</ul>

<h2 id="float-formatting">3. 浮點數格式化：DA、Dragonbox、Ryu 固定表與寬精度型別</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="17">floating/impl.h</a> 依二進位表示法與輸出模式靜態分派，完全不呼叫執行期 <code>snprintf</code> 或配置堆積記憶體：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>模式 / 格式</th><th>核心演算法引擎</th><th>標頭檔原始碼</th><th>數學保證與格式覆蓋範圍</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>最短往返格式</strong><br/>（預設 / <code>mnp::general</code>）</td>
      <td><strong>DA</strong> + <strong>Dragonbox</strong> + <code>da::ascii</code></td>
      <td><a class="src" data-src="include/fast_io_unit/floating/da/compute.h" data-line="1">da/compute.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/impl.h" data-line="1">dragonbox/impl.h</a></td>
      <td>於精確捨入區間 <code>R(x)</code> / <code>R2(x)</code> 內保證最短十進位表示（證明僅需粗網格 <code>J*10^(d+1)</code> 或細網格 <code>(10*I+D)*10^d</code>）；<code>da/ascii.h</code> 使用倒數常數無除法打包 8/16 位 ASCII 數字。</td>
    </tr>
    <tr>
      <td><strong>固定小數與科學記號</strong><br/>（<code>mnp::fixed</code>、<code>scientific</code>）</td>
      <td><strong>Ryu Print</strong> + 精確 5 冪前綴表</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/ryu/float64fixed_full_table.h" data-line="1">ryu/float64fixed_full_table.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/precision_pow5_prefix.h" data-line="1">precision_pow5_prefix.h</a></td>
      <td>針對指定小數位數或有效位數精確提取十進位區塊並執行正確的就近捨入偶進位。</td>
    </tr>
    <tr>
      <td><strong>擴展精度與特殊編碼</strong><br/>（x87 80 位元、128 位元、IBM dd）</td>
      <td>精確十進位展開與二進有理化簡</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="72">floating/impl.h:72</a></td>
      <td>涵蓋 <code>binary16</code>、<code>bfloat16</code>、<code>binary32</code>、<code>binary64</code>、小端序 x87 <code>binary80</code>、IEEE <code>binary128</code> 及 PowerPC IBM double-double。</td>
    </tr>
    <tr>
      <td><strong>十六進位浮點與千分位</strong><br/>（<code>mnp::hexfloat</code>、<code>comma_*</code>）</td>
      <td>精確位元欄位半位元組發射器</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="1">hexfloat.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/lc_impl.h" data-line="1">lc_impl.h</a></td>
      <td>無損十六進位指數格式（如 <code>1p-1</code>）以及千分位分隔 / 在地化格式變體。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="float-parsing">4. 浮點數剖析（<code>decfloat.h</code> 與 <code>hexfloat.h</code>）</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="14">decfloat.h</a> 保證將十進位文字依就近捨入偶原則精確還原回全部支援的 IEEE 與擴展浮點編碼（<code>binary16</code>、<code>bfloat16</code>、<code>binary32</code>、<code>binary64</code>、x87 <code>binary80</code>、<code>binary128</code>、IBM double-double）：</p>
<ul>
  <li><strong>Clinger 快路徑</strong>（<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="33">decfloat.h:33–50</a>）：有效位數與指數落在編譯期表 <code>scan_decfloat_clinger_max_mantissa_table</code> 閥值內時，單次浮點乘除即得精確值。</li>
  <li><strong>Eisel-Lemire 與精確回退</strong>（<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="4">decfloat.h</a>）：利用 128 位元 10 的冪表（<code>wide_ryu_cache.h</code>）於零堆積配置下解碼絕大多數 64/80/128 位元輸入，僅於嚴格半路平手處進入大整數精確判定。</li>
  <li><strong>特殊值與十六進位字面量</strong>（<a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="142">hexfloat.h:142–260</a>）：支援大小寫不敏感的 <code>inf</code>/<code>infinity</code>、<code>nan</code>、<code>nan(ind)</code>/<code>nan(snan)</code> 與 <code>0x1.fp-1</code>。</li>
</ul>

<h2 id="numeric-api">5. 數值操縱器與剖析 API 參考</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 進位與整數操縱器 (命名空間 fast_io::mnp)
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto base(T t) noexcept;
// 具體別名: dec(t), hex(t), hexupper(t), hex0x(t), hex0xupper(t), bin(t), oct(t)

// 2. 浮點數格式化操縱器 (命名空間 fast_io::mnp)
// decimal(f), general(f[, prec]), fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec])

// 3. 不拋出例外的連續區間剖析 (命名空間 fast_io::io)
template <typename CharT, typename... Args>
inline constexpr parse_result<CharT const *> parse_by_scan(CharT const *first, CharT const *last, Args &&...args) noexcept;
// 搭配掃描代理: dec_get, hex_get, hex0x_get, base_get<B>, hexfloat_get
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::mnp</code>、<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="6127">integers/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>、<a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="2512">floating/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td>用於 <code>mnp::base&lt;bs&gt;</code> 與 <code>mnp::base_get&lt;bs&gt;</code> 的編譯期進位 <code>[2, 36]</code>。</td><td>啟用顯示前綴時通用進位輸出如 <code>0[36]...</code>。</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td><code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>hexfloat</code> 之可選精確位數。</td><td>省略精確度時輸出嚴格最短可往返十進位表示。</td></tr>
      <tr><td>first, last</td><td><code>CharT const *</code></td><td>供 <code>io::parse_by_scan</code> 剖析的半開連續來源字元指標區間。</td><td>絕不越過 <code>last</code> 讀取，並透過 <code>parse_code</code> 回報 EOF 與溢位。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>操縱器回傳輕量純值包裝（符合 <code>reserve_printable</code> / <code>scannable</code>）；<code>parse_by_scan</code> 回傳 <code>{iter, code}</code>。</div>
  <div class="throws"><strong>例外：</strong>操縱器建構函式與 <code>parse_by_scan</code> 皆為 <code>noexcept</code>；<code>io::scan</code> 與 <code>io::to&lt;T&gt;</code> 於溢位或語法不符時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="verified-example">6. 實測編譯執行的 C++26 數值引擎範例</h2>
<p>經 <code>g++ -std=c++26 -O2 -I include -pthread</code> 於 Linux x86-64 實測：驗證 JEAIII 編譯期位數計算（<code>static_assert</code>）、10/16/2/36 進位格式化、<code>parse_by_scan</code> 溢位偵測（<code>parse_code::overflow == 4</code>）、DA/Dragonbox 最短往返等價性（<code>0.1 + 0.2</code>）、Ryu 固定/科學記號輸出、hexfloat 與 80 位元 <code>long double</code>：</p>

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
<script type="text/x-code" data-lang="text" data-title="實測程式輸出 (GCC 15.2 -std=c++26)">
dec=18446744073709551615 hex=0XDEADBEEF bin=101101 b36=0[36]21i3v9
hex_val=13303362 code1=0 ov_code=4
short=0.30000000000000004 exact_rt=1 fixed=3.1416 sci=1.234e+03 hexfloat=1p-1 ld=0.3
</script>
`
});
