FIO.page('ja', 'cdp-intro', {
  title: 'CDP（コンセプト駆動実体化プログラミング）とは',
  lead: 'fast_io が値ドメイン (V) とデバイスドメイン (D) の 2 つの直交コンセプト領域上に構築され、コンパイル時 ADL カスタマイゼーション（CPO）を経て生ポインタとシステムコールへ直接収束する仕組みを解説します。',
  badges: [
    { kind: 'accent', text: 'CDP != COP/OOP' },
    { kind: 'info', text: '2 ドメイン：V × D' },
    { kind: 'ok', text: '仮想関数ディスパッチ無し' }
  ],
  html: String.raw`
<div class="callout note"><strong>fast_io を使い始めるだけですか？</strong>まずユーザーガイドの <a href="#/quickstart">クイックスタート</a>・<a href="#/tut-output">基本出力</a>・<a href="#/tut-files">ファイル入出力</a> をご覧ください。利用に際してコンセプト理論を知る必要はありません。本ページはライブラリ内部構造を知りたい開発者・コントリビュータ向けです。</div>

<p><strong>なぜ単一ヘッダでファイル・バッファ・メモリ領域・文字列へ <code>memcpy</code> 並みの速度で出力できるのか？</strong>次の日常的な 2 行の呼び出しから始めましょう：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file log("run.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(log, "id=", 42, " hex=", fast_io::mnp::hex(0xffu)); // Stream (S)
fast_io::io::pprint(data, 128, "hdr=", 1);                               // Positioned (P)
</script>
<p>コンパイル時に <code>fast_io</code> は ADL を通じて「値がどのようなプロトコル（固定長予約またはゼロコピースライス）を提供するか」と「出力先が生バッファポインタと OS システムコールのどちらを公開するか」だけを判定し、最速の実装パスのみを実体化します。</p>

<h2 id="cdp-vs-cop">1. なぜ COP や仮想ストリームではなく CDP なのか</h2>
<p><code>&lt;iostream&gt;</code>（<code>std::basic_streambuf</code> の仮想継承とグローバル可変な <code>fmtflags</code>）やオブジェクト中心ラッパ（COP）は、仮想関数テーブル参照・項目ごとの排他ロック・粘着フォーマットフラグ検査を強います。<code>fast_io</code> は <strong>CDP（Concept-Driven Instantiation Programming）</strong> を採用しています（<a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>）：</p>
<ul>
  <li><strong>コンセプト述語 &rarr; CPO 解決 &rarr; 最適実体化</strong>：C++20/26 コンセプトにより関連名前空間内の合法な ADL カスタマイゼーション式（<code>print_reserve_define</code>、<code>write_all_overflow_define</code> 等）のみで型を分類し、最高スループットの実装経路だけを実体化します。</li>
  <li><strong>ポインタ収束（往指针靠拢的模板）</strong>：各デバイスのラッパは <code>*_ref_define</code> と階層キャストを通じて生の <code>[begin, curr, end)</code> ポインタまたは OS ハンドル（fd / <code>HANDLE</code>）へ畳み込まれ、ホットループから抽象化オーバーヘッドを完全に排除します。</li>
  <li><strong>ステートレスな純粋値書式</strong>：<code>fast_io::mnp</code> のラッパは引数式スコープでのみ有効であり、ストリーム側に持続フラグを持ちません。</li>
</ul>

<h2 id="two-domains">2. 2 つの直交ドメイン：値 (V) とデバイス (D)</h2>
<p><code>fast_io</code> の各高水準操作は、<strong>値ドメイン（V）</strong>の引数タプルと<strong>デバイスドメイン（D）</strong>の端点を結び付けます（<code>io::to</code> / <code>concat_std</code> では値コドメインへ直接生成します）：</p>
<table>
  <thead><tr><th>ドメイン</th><th>サブ系統</th><th>代表コンセプト</th><th>主な役割</th></tr></thead>
  <tbody>
    <tr><td><strong>値ドメイン（<code>V</code>）</strong></td><td><code>V_out</code>, <code>V_in</code>, <code>V_str</code></td><td><code>reserve_printable</code>, <code>scatter_printable</code>, <code>context_scannable</code>, <code>strlike</code></td><td>値型をアロケーション無しで文字列化したり、リフィル境界を跨いでスキャンする手順を規定します。</td></tr>
    <tr><td><strong>デバイスドメイン（<code>D</code>）</strong></td><td><code>S</code> (Stream), <code>P</code> (Positioned), <code>R</code> (Region)</td><td><code>stream_output_device</code>, <code>positioned_byte_output_device</code>, <code>region_byte_output_device</code></td><td>カーソル状態（暗黙カーソル / 明示オフセット / 有界領域）と物理転送プリミティブを規定します。</td></tr>
  </tbody>
</table>

<h2 id="srp-four-ops">3. 全体設計：SRP &times; 4 基本操作 &times; 3 指示子</h2>
<p>3 つの独立軸が直交合成されるため <code>O(N&sup2;)</code> の組み合わせ爆発が起きません（<a href="#/architecture">全体設計</a>）：</p>
<ol>
  <li><strong>SRP 3 モデル</strong>：<a href="#/stream">Stream（<code>S</code>）</a>は可変共有カーソル、<a href="#/positioned">Positioned（<code>P</code>）</a>はカーソル不変の明示 <code>intfpos_t</code> オフセット、<a href="#/region">Region（<code>R</code>）</a>は <code>[0, size)</code> 範囲内の事前境界保護を提供します。</li>
  <li><strong>4 つの基本操作</strong>：<a href="#/print">print</a>（<code>print</code>/<code>pprint</code>/<code>rprint</code>）、<a href="#/scan">scan</a>（<code>scan</code>/<code>pscan</code>/<code>rscan</code>）、<a href="#/to-concat">to &amp; concat</a>（<code>io::to</code>・<code>concat_std</code>・<code>concat_fast_io</code>）、<a href="#/transmit">transmit</a>（9 通り <code>xytransmit</code>）。</li>
  <li><strong>3 つの実行指示子</strong>：<a href="#/sync-async"><code>mnp::async</code></a>（観測点半順序 DAG と完了リング）、<a href="#/parallel"><code>mnp::parallel*</code></a>（ワークスティール・アフィニティ分散）、<a href="#/transactional"><code>mnp::tx::*</code></a>（原子的境界・引き裂き保護・永続化バリア）は <a href="#/composition">合成ページ</a> の通り自由に重ねられます。</li>
</ol>

<h2 id="interactive-concept-tree">4. インタラクティブ探索：コンセプト継承フォレスト</h2>
<p>ルートハブ（<code>hub:V</code>・<code>hub:S</code>・<code>hub:P</code>・<code>hub:R</code>）から派生するコンセプト階層を展開し、任意のノードをクリックして <code>requires</code> 条件・ソース位置・適合 C++ 型を確認できます：</p>
<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:V","expandDepth":1,"publicOnly":true}'></div>

<h2 id="interactive-network-slice">5. <code>print</code> 周辺の CPO 依存グラフ</h2>
<p>導入ページを軽快に保つため、全 1500+ ノードの対話型グラフエクスプローラは専用ページ <a href="#/cpo-network">CPO ネットワークとポインタ収束</a> に配置しています。値ドメインコンセプトと SRP デバイス・ADL フックの接続をそこで詳しく追えます。</p>

<h2 id="interactive-print-dispatch">6. インタラクティブ実演：最適 <code>print</code> 戦略のコンパイル時選択</h2>
<p>引数の追加・並べ替えを行い、<code>reserve_printable</code> の上限サイズ合算による単一バッファ検査の挙動を確認してください（詳細：<a href="#/print-dispatch">最適 print 選択</a>）：</p>
<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="entry-api">7. CDP 中核エントリシグネチャとパラメータ仕様</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 公開エントリ群:
// fast_io::io::print(dev, args...) -> void | task<void>
// fast_io::io::pprint(pos_dev, pos /* or off, sdir */, args...) -> intfpos_t | task<intfpos_t>
// fast_io::io::rprint(reg_dev, pos /* or off, sdir */, args...) -> std::size_t | task<std::size_t>
// fast_io::io::to<T>(args...) -> T
</script>
<div class="api-body">
  <p>統合エントリはまず指示子を正規化し、次に各引数を <code>io_print_alias</code> / <code>io_print_forward</code>（<a class="src" data-src="include/fast_io_core_impl/alias.h" data-line="742">alias.h</a>）で変換した上でコンセプト優先順位に従いディスパッチします。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>OutDev&amp;&amp;</code>（<code>stream_output_device</code> / <code>positioned_*</code> / <code>region_*</code>）</td><td>ドメイン D の出力端点。任意で <code>mnp::async</code> / <code>mnp::parallel*</code> / <code>mnp::tx::*</code> でラップ可能。</td><td>値生成 <code>io::to&lt;T&gt;</code> では指定不要。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>開始座標（整数・<code>mnp::fpos</code>・<code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> は <code>beg</code>/<code>end</code> のみ）。解決後の無効座標は例外を送出。</td><td>ストリーム版 <code>io::print</code> には存在しません。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（ドメイン <code>V</code> の印字可能コンセプト）</td><td>リテラル、スカラー、<code>mnp::*</code>、または <code>reserve_printable</code> / <code>scatter_printable</code> / <code>printable</code> 適合型。</td><td>空パックは無出力（<code>println</code> は改行のみ）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>Stream は <code>void</code>、<code>pprint</code> / <code>rprint</code> は書き込み終端オフセット、<code>io::to&lt;T&gt;</code> は生成された <code>T</code>、<code>mnp::async</code> 併用時は <code>task&lt;R&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>OS I/O エラー・負オフセット・領域超過では <code>fast_io::error</code>、<code>io::to</code> の確保失敗時はアロケータ例外を送出。</div>
</div>
</div>

<h2 id="compiled-example">8. 検証済み 2 ドメイン統合サンプル</h2>
<p>値ドメイン <code>V</code> 上のユーザー型 <code>demo::vec2i</code> を変更なしで <code>fast_io::concat_std</code>（値コドメイン）・Region <code>io::rprint</code>・Positioned <code>io::pprint</code> に適用し、<code>static_assert</code> でコンセプト適合を証明した実行例です。なお <code>io::to&lt;int&gt;(mnp::dec(-42))</code> は <code>to&lt;T&gt;</code> が引数を書式化したうえで <code>T</code> へ<em>スキャン</em>する仕組みを示しています（<code>io::to&lt;std::string&gt;</code> は最初の空白でスキャンを終了するため、空白を含む文字列連結には <code>concat_std</code> / <code>concat_fast_io</code> を使用してください &rarr; <a href="#/to-concat">to &amp; concat</a>）：</p>
<script type="text/x-code" data-lang="cpp" data-title="同一ドメイン V 型を V->T・R・P で共通利用 (C++26)">
#include <concepts>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace demo
{
struct vec2i
{
    int x{};
    int y{};
};

template <std::integral CharT>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<CharT, vec2i>) noexcept
{
    return 4 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<CharT, int>);
}

template <std::integral CharT>
inline constexpr CharT *print_reserve_define(fast_io::io_reserve_type_t<CharT, vec2i>,
                                             CharT *p, vec2i v) noexcept
{
    *p++ = '[';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.x);
    *p++ = ':';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.y);
    *p++ = ']';
    return p;
}

using sv_forwarded_t = decltype(fast_io::io_print_forward<char>(
    fast_io::io_print_alias(std::declval<std::string_view>())));

static_assert(fast_io::reserve_printable<char, vec2i>);
static_assert(fast_io::reserve_printable<char, std::uint_least32_t>);
static_assert(fast_io::scatter_printable<char, sv_forwarded_t>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::region_byte_output_device<fast_io::oregion_view>);
} // namespace demo

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    demo::vec2i pos{3, -9};
    std::uint_least32_t tag{0xCAFEu};

    auto str_out = fast_io::concat_std("V=", pos, " hex=", mnp::hex0x(tag));
    auto parsed = io::to<int>(mnp::dec(-42));

    alignas(16) char reg_buf[48]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto reg_end = io::rprint(reg, 0u, "R=", pos, " hex=", mnp::hex0x(tag));

    fast_io::native_file pf{fast_io::io_temp};
    auto p_end = io::pprint(pf, 0, "P=", pos, " hex=", mnp::hex0x(tag));

    io::println("str_out=", str_out, " parsed=", parsed, " reg_end=", reg_end, " p_end=", p_end);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="実測出力 (g++ 15.2 -std=c++26 -O2)">
str_out=V=[3:-9] hex=0xcafe parsed=-42 reg_end=19 p_end=19
</script>
`
});
