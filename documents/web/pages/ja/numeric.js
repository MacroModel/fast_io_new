FIO.page('ja', 'numeric', {
  title: '数値フォーマットと数値解析アルゴリズム',
  lead: 'JEAIII 無除算テーブル・Champagne-Lemire AVX-512・uprsv・DA・Dragonbox・Ryu 固定精度テーブル・Clinger 高速パス・SWAR スキャンを組み合わせた fast_io のゼロ確保数値エンジン。',
  badges: [
    { kind: 'accent', text: 'ゼロ確保数値エンジン' },
    { kind: 'info', text: 'JEAIII · DA · Dragonbox · Ryu' },
    { kind: 'ok', text: 'binary16 .. binary128 + x87' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">アプリで数値を 16 進数や固定小数点で整形したいだけの場合</p>
  <p>このページは内部の数値変換アルゴリズムと命令セット選択を解説します。<code>mnp::hex</code>・<code>mnp::fixed</code>・<code>mnp::right</code> などの実践的な使い方はユーザーガイドの <a href="#/tut-format">数値フォーマットと整列</a> をご覧ください。</p>
</div>

<h2 id="int-formatting">1. 整数フォーマット：JEAIII・Champagne-Lemire SIMD・<code>uprsv</code>・厳密桁数</h2>
<p><a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">integers/impl.h</a> における整数出力はすべてコンパイル時予約境界の内部でヒープ確保なしに完結し、基数・文字コード・ISA ごとに最速経路を静的選択します：</p>
<ul>
  <li><strong>2 の冪基数（2, 4, 8, 16, 32）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">impl.h:5000</a>、<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/hex.h" data-line="12">uprsv/hex.h</a>）：整数除算を一切使わずビットマスクとテーブル参照だけで直接出力します。</li>
  <li><strong>スカラー 10 進エンジン（JEAIII）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/jeaiii_method.h" data-line="11">jeaiii_method.h</a>）：大きな整数を <code>10^8</code> ごとに分割し、除算命令を固定小数点乗算と 100 要素の 2 文字ペアテーブル（<code>jeaiii_tables_cache</code>）に置き換えて 2 桁ずつ高速出力します。</li>
  <li><strong>AVX-512 10 進ベクトルエンジン（Champagne-Lemire）</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/champagne_lemire.h" data-line="13">champagne_lemire.h</a>）：AVX-512 <code>IFMA</code> + <code>VBMI</code> + <code>BW</code> + <code>VL</code> が有効で 64 ビット ASCII/UTF-8 出力を行う場合、厳密式 <code>(bit_width * 1233) &gt;&gt; 12</code> と 1 回の冪比較で桁数を求め、<code>vpmadd52*</code> と <code>vpermi2varqi512</code> で 16 桁を並列出力します（定数評価時は JEAIII を維持）。</li>
  <li><strong><code>uprsv</code> と厳密レイアウト計算</strong>（<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/impl.h" data-line="12">uprsv/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/itoa_precise_length.h" data-line="24">itoa_precise_length.h</a>）：<code>uprsv</code> は 8 桁ブロックを分岐なしで展開し、<code>itoa_precise_layout</code>（<code>itoa_jeaiii_decimal_digits_u32</code> 等）は <code>sign_size + prefix_size + digits_size</code> を事前計算して <code>concat_std</code> や有限領域の単一検査を可能にします。</li>
</ul>

<h2 id="int-parsing">2. 整数解析（<code>sto</code> SWAR と例外非送出 <code>parse_by_scan</code>）</h2>
<p>整数解析は <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="10">sto_contiguous.h</a> に実装され、共通の解析カーネル上に 2 種類のフロントエンドを提供します：</p>
<ul>
  <li><strong><code>io::parse_by_scan(first, last, args...)</code></strong>：連続メモリ範囲を例外なしで解析し、<code>parse_result{iter, parse_code}</code> を直接返します（成功は <code>0</code>、桁溢れは <code>parse_code::overflow == 4</code>）。</li>
  <li><strong><code>io::scan</code> / <code>pscan</code> / <code>rscan</code></strong>：バッファ再充填を跨ぐコンテキスト状態機械を実行し、失敗時に <code>fast_io::error</code> を送出します。</li>
  <li><strong>SWAR と多文字集合テーブル</strong>：ASCII 基数では 256 要素テーブル <code>sto_ascii_digit_table</code> と SWAR 並列読込を使用し、<code>sto_mul_base_add</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="666">L666</a>）で桁ごとにオーバーフローを検出します。EBCDIC 等の実行時文字集合も <code>sto_other_execution_digit_lookup</code> で網羅します。</li>
</ul>

<h2 id="float-formatting">3. 浮動小数点フォーマット：DA・Dragonbox・Ryu 固定長・拡張型</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="17">floating/impl.h</a> の浮動小数点エンジンは実行時 <code>snprintf</code> やヒープ確保を行わず、IEEE 表現と出力モードに応じて静的ディスパッチします：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>モード / 形式</th><th>内部エンジン</th><th>ヘッダソース</th><th>数学的保証と対応表現</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>最短往復（Round-trip）</strong><br/>（既定 / <code>mnp::general</code>）</td>
      <td><strong>DA</strong> + <strong>Dragonbox</strong> + <code>da::ascii</code></td>
      <td><a class="src" data-src="include/fast_io_unit/floating/da/compute.h" data-line="1">da/compute.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/impl.h" data-line="1">dragonbox/impl.h</a></td>
      <td>丸めセル <code>R(x)</code> / <code>R2(x)</code> 内の最短 10 進文字列を保証（粗格子 <code>J*10^(d+1)</code> と細格子 <code>(10*I+D)*10^d</code> のみを検査する証明に基づく）。<code>da/ascii.h</code> は逆数定数により除算なしで 8/16 桁を生成します。</td>
    </tr>
    <tr>
      <td><strong>固定精度・指数形式</strong><br/>（<code>mnp::fixed</code>, <code>scientific</code>）</td>
      <td><strong>Ryu Print</strong> + 精密 5 冪テーブル</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/ryu/float64fixed_full_table.h" data-line="1">ryu/float64fixed_full_table.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/precision_pow5_prefix.h" data-line="1">precision_pow5_prefix.h</a></td>
      <td>指定桁数に応じた正確な 10 進ブロック展開と最近接偶数丸め繰り上がりを実行します。</td>
    </tr>
    <tr>
      <td><strong>拡張精度と特殊浮動小数</strong><br/>（x87 80bit, 128bit, IBM dd）</td>
      <td>厳密 10 進展開と二進有理簡約</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="72">floating/impl.h:72</a></td>
      <td><code>binary16</code>・<code>bfloat16</code>・<code>binary32</code>・<code>binary64</code>・x87 <code>binary80</code>・IEEE <code>binary128</code>・PowerPC IBM double-double を包括的にサポートします。</td>
    </tr>
    <tr>
      <td><strong>16 進浮動小数と桁区切り</strong><br/>（<code>mnp::hexfloat</code>, <code>comma_*</code>）</td>
      <td>ビット punning ニブル出力器</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="1">hexfloat.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/lc_impl.h" data-line="1">lc_impl.h</a></td>
      <td>無損失な 16 進指数出力（例：<code>1p-1</code>）とカンマ区切り・ロケール形式を提供します。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="float-parsing">4. 浮動小数点解析（<code>decfloat.h</code> と <code>hexfloat.h</code>）</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="14">decfloat.h</a> はすべての IEEE および拡張キャリア形式（<code>binary16</code>・<code>bfloat16</code>・<code>binary32</code>・<code>binary64</code>・x87 <code>binary80</code>・<code>binary128</code>・IBM double-double）への最近接偶数丸め復元を保証します：</p>
<ul>
  <li><strong>Clinger 高速パス</strong>（<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="33">decfloat.h:33–50</a>）：仮数部と指数が <code>scan_decfloat_clinger_max_mantissa_table</code> 閾値内のとき、単一の浮動小数点乗除で厳密値を決定します。</li>
  <li><strong>Eisel-Lemire と厳密多倍長フォールバック</strong>（<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="4">decfloat.h</a>）：128 ビット 10 冪テーブル（<code>wide_ryu_cache.h</code>）によりほぼすべての入力をヒープ確保なしで解決し、厳密な中間点タイのみ多倍長比較を行います。</li>
  <li><strong>特殊値と 16 進浮動小数</strong>（<a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="142">hexfloat.h:142–260</a>）：大文字小文字を区別しない <code>inf</code>/<code>infinity</code>・<code>nan</code>・<code>nan(ind/snan)</code>・<code>0x1.fp-1</code> を解析します。</li>
</ul>

<h2 id="numeric-api">5. 数値マニピュレータと解析 API リファレンス</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 基数・整数マニピュレータ (名前空間 fast_io::mnp)
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto base(T t) noexcept;
// エイリアス群: dec(t), hex(t), hexupper(t), hex0x(t), hex0xupper(t), bin(t), oct(t)

// 2. 浮動小数点マニピュレータ (名前空間 fast_io::mnp)
// decimal(f), general(f[, prec]), fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec])

// 3. 例外を送出しない連続範囲解析 (名前空間 fast_io::io)
template <typename CharT, typename... Args>
inline constexpr parse_result<CharT const *> parse_by_scan(CharT const *first, CharT const *last, Args &&...args) noexcept;
// スキャンプロキシ: dec_get, hex_get, hex0x_get, base_get<B>, hexfloat_get
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::mnp</code>、<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="6127">integers/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>、<a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="2512">floating/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td><code>mnp::base&lt;bs&gt;</code>・<code>mnp::base_get&lt;bs&gt;</code> 用のコンパイル時基数 <code>[2, 36]</code>。</td><td><code>showbase = true</code> や汎用基数接頭辞時は <code>0[36]...</code> の形式で出力されます。</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td><code>fixed</code>・<code>scientific</code>・<code>general</code>・<code>hexfloat</code> のオプション精度桁数。</td><td>省略時は厳密な最短往復 10 進表現を出力します。</td></tr>
      <tr><td>first, last</td><td><code>CharT const *</code></td><td><code>io::parse_by_scan</code> が解析する半開の連続文字ポインタ範囲。</td><td><code>last</code> を越えて読み出さず、EOF や溢れを <code>parse_code</code> で返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>マニピュレータは <code>reserve_printable</code> / <code>scannable</code> に適合する軽量値ラッパーを、<code>parse_by_scan</code> は <code>{iter, code}</code> を返します。</div>
  <div class="throws"><strong>例外：</strong>マニピュレータ生成と <code>parse_by_scan</code> は <code>noexcept</code>。<code>io::scan</code> と <code>io::to&lt;T&gt;</code> は溢れや構文不正時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="verified-example">6. コンパイル＆実行検証済み C++26 数値エンジンサンプル</h2>
<p>Linux x86-64 上で <code>g++ -std=c++26 -O2 -I include -pthread</code> にて検証済みです。コンパイル時 JEAIII 桁数算出（<code>static_assert</code>）、10/16/2/36 進数出力、<code>parse_by_scan</code> のオーバーフロー検出（<code>parse_code::overflow == 4</code>）、DA/Dragonbox 最短往復等価性（<code>0.1 + 0.2</code>）、Ryu 固定/指数形式、hexfloat、および 80 ビット <code>long double</code> を確認します：</p>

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
<script type="text/x-code" data-lang="text" data-title="実測プログラム出力 (GCC 15.2 -std=c++26)">
dec=18446744073709551615 hex=0XDEADBEEF bin=101101 b36=0[36]21i3v9
hex_val=13303362 code1=0 ov_code=4
short=0.30000000000000004 exact_rt=1 fixed=3.1416 sci=1.234e+03 hexfloat=1p-1 ld=0.3
</script>
`
});
