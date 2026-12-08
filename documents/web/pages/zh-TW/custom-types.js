FIO.page('zh-TW', 'custom-types', {
  title: '讓自訂型別與裝置滿足概念',
  lead: '說明使用者自訂值型別與客製 I/O 端點如何透過基於 ADL 的 *_define 客製化點函式加入 fast_io 零負擔編譯期派發網路。',
  badges: [
    { kind: 'accent', text: 'ADL 客製化點' },
    { kind: 'info', text: '值域與裝置域' },
    { kind: 'ok', text: '編譯期概念驗證' }
  ],
  html: String.raw`
<div class="callout note"><strong>多數應用程式開發者無須擴充 fast_io。</strong>若僅需輸出資料、格式化數字或組裝字串，請直接參閱 <a href="#/quickstart">快速開始</a>、<a href="#/tut-format">格式操縱器</a> 與 <a href="#/tut-strings">字串組合</a>。僅當需要替自訂程式庫型別或客製 I/O 裝置提供原生零負擔支援時，才需閱讀本頁。</div>

<p><strong>設計目標：</strong>假設你有自訂結構 <code>struct Point { int x, y; };</code>，並希望在不繼承任何基底類別的情況下，讓 <code>fast_io::io::println(out, Point{3, 4})</code>、<code>io::rprint</code> 與 <code>fast_io::concat_std</code> 以<strong>零堆積配置</strong>與放區融合方式運作：</p>
<script type="text/x-code" data-lang="cpp">
// 使用端呼叫方式與輸出內建整數完全相同：
fast_io::io::println(out, Point{3, 4});
</script>
<p><code>fast_io</code> 會於編譯期經由 ADL 檢測 <code>Point</code> 是否提供定長預留（<code>print_reserve_define</code>）、零拷貝分散切片或通用 <code>print_define</code>，自動挑選吞吐量最高的一級協定。</p>

<h2 id="overview">1. 雙域中的 ADL 擴充客製化點</h2>
<p>在概念導向實例化程式設計（CDP）中，無論是領域值物件還是自訂輸出端點，皆無需繼承抽象基底類別。相對地，<code>fast_io</code> 會在使用者型別所在的關聯命名空間中透過引數相依查詢（ADL）尋找帶有 <code>fast_io::io_reserve_type&lt;CharT, T&gt;</code>（值與掃描目標）或 <code>output_stream_ref_define</code> / <code>input_stream_ref_define</code>（裝置）標籤的自由函式。請優先選擇最上層的協定：</p>
<table>
  <thead><tr><th>協定概念</th><th>必備自由函式</th><th>配置與系統呼叫特性</th><th>標頭檔位置</th></tr></thead>
  <tbody>
    <tr><td><code>reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size</code>（編譯期常數）+ <code>print_reserve_define</code></td><td>零堆積配置，合併單次緩衝邊界檢查後指標直寫</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a></td></tr>
    <tr><td><code>dynamic_reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size(tag, val)</code> + <code>print_reserve_define</code></td><td>一次執行期上界查詢與連續指標寫入</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">operation.h</a></td></tr>
    <tr><td><code>scatter_printable&lt;CharT, T&gt;</code></td><td><code>print_scatter_define</code></td><td>零拷貝記憶體切片直接向量化送入 <code>writev</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h</a></td></tr>
    <tr><td><code>printable&lt;CharT, T&gt;</code></td><td><code>print_define(tag, out, val)</code></td><td>直接對裝置遞迴/串流輸出的通用備援路徑</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a></td></tr>
    <tr><td><code>context_scannable&lt;CharT, T&gt;</code></td><td><code>scan_context_type</code> + <code>scan_context_define</code> + <code>scan_context_eof_define</code></td><td>可跨越任意緩衝區重載斷點續掃的有限狀態機</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a></td></tr>
    <tr><td><code>stream_output_device&lt;Dev&gt;</code></td><td><code>output_char_type</code> + <code>output_stream_ref_define</code> + <code>write_all_overflow_define</code>（可選三指標緩衝）</td><td>向底層沉降器進行零負擔指標收斂</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h</a></td></tr>
  </tbody>
</table>

<h2 id="reserve-printable">2. 固定編譯期上界 <code>reserve_printable</code></h2>
<p>當自訂型別序列化字元數具有明確的編譯期上界 <code>N &gt; 0</code> 時（例如整數、二維座標、UUID 或短編碼），實作 <code>print_reserve_size</code> 與 <code>print_reserve_define</code> 可讓 <code>io::print</code> 將其上界與同列引數合併成單次緩衝區空間檢查。</p>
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
  <p>概念定義見 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a>。請確認 <code>print_reserve_size</code> 能作為編譯期 <code>integral_constant</code> 求值，且嚴格位於 <code>(0, PTRDIFF_MAX)</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MyType&gt;</code></td><td>承載字元寬度與去參考使用者型別的 ADL 派發標籤。</td><td>僅供多載決議與 ADL 檢索，無執行期資料。</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>可寫目的指標，至少保有 <code>print_reserve_size(...)</code> 個連續可寫元素。</td><td>不可對 <code>iter + print_reserve_size(...)</code> 及其後越界存取。</td></tr>
      <tr><td>val</td><td><code>MyType</code> / <code>MyType const&amp;</code></td><td>欲格式化至 <code>[iter, returned_end)</code> 的物件值。</td><td>實際寫出字數可小於預留上界。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>print_reserve_size</code> 傳回編譯期上界 <code>std::size_t</code>；<code>print_reserve_define</code> 傳回寫入終點指標 <code>char_type*</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>建議標示為 <code>noexcept</code> 以保有呼叫端無例外保證。</div>
</div>
</div>

<h2 id="scatter-printable">3. 零拷貝向量片 <code>scatter_printable</code></h2>
<p>若物件內部已擁有連續字元切片（如設定鍵名、協定標頭或常駐字串），可直接透過 <code>basic_io_scatter_t&lt;char_type&gt;</code> 暴露給散射寫入（<code>writev</code>），完全略過額外記憶體複製。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr fast_io::basic_io_scatter_t<char_type> print_scatter_define(
    fast_io::io_reserve_type_t<char_type, MySlice>, MySlice val) noexcept;
</script>
<div class="api-body">
  <p>對應概念 <code>scatter_printable&lt;char_type, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2266">operation.h</a>）。若切片壽命長於呼叫且重試結果不變，亦可加上 <code>print_borrowed_scatter_source</code> 啟用合併寫入最佳化。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySlice&gt;</code></td><td>標示字元型別與切片擁有者型別的編譯期標籤。</td><td>常以 <code>std::same_as&lt;char_type, char&gt;</code> 約束對應字元寬度。</td></tr>
      <tr><td>val</td><td><code>MySlice</code>（轉發表達式）</td><td>底層字元緩衝區於本次 <code>print</code> 呼叫期間必須維持有效。</td><td>不可傳回指向已銷毀區域變數的指標。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>basic_io_scatter_t&lt;char_type&gt;{base_ptr, element_count}</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>通常為 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="print-define">4. 通用直接輸出協定 <code>print_define</code></h2>
<p>面對長度無法預先估算的複合結構（如動態重複次數或巢狀節點串流輸出），可實作 <code>print_define</code> 直接向裝置輸出片段。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename Output>
inline constexpr void print_define(
    fast_io::io_reserve_type_t<char_type, MySeq>,
    Output &out, MySeq const &val);
</script>
<div class="api-body">
  <p>派發器在呼叫前會對實際目的地檢查 <code>direct_printable_to&lt;char_type, output, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a>），而公開概念 <code>printable</code> 則以虛擬緩衝流測試介面形狀。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySeq&gt;</code></td><td>字元型別與值型別編譯期標籤。</td><td>於 <code>MySeq</code> 關聯命名空間內透過 ADL 查找。</td></tr>
      <tr><td>out</td><td><code>Output&amp;</code></td><td>經過正規化收斂的輸出裝置參考。</td><td>可於內部繼續呼叫 <code>io::print(out, ...)</code> 或寫入原語。</td></tr>
      <tr><td>val</td><td><code>MySeq const&amp;</code></td><td>欲分步格式化的自訂物件值。</td><td>僅於無法採用預留上界或散射切片時作為通用備援。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>向上傳播寫入 <code>out</code> 時產生的任何 I/O 例外。</div>
</div>
</div>

<h2 id="context-scannable">5. 可斷點續掃狀態機 <code>context_scannable</code></h2>
<p>使用 <code>io::scan</code> 讀取檔案或網路串流時，單一權杖可能跨越系統緩衝區重新填滿（refill）邊界。實作小型值語意有限狀態機即可滿足 <code>context_scannable</code>。注意 <code>io::scan</code> 經 <code>io_scan_forward(io_scan_alias(t))</code> 正規化左值後會包裝為 <code>fast_io::parameter&lt;MyTarget&amp;&gt;</code>（或可額外實作 <code>scan_alias_define</code> 回傳輕量指標代理）。</p>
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
  <p>契約規範於 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a>，左值參數轉發機制見 <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2674">scan_freestanding.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>st</td><td><code>State&amp;</code>（非參考、非陣列之物件型別）</td><td><code>scan_context_type</code> 透過 <code>fast_io::io_type&lt;State&gt;</code> 宣告的狀態結構，暫存跨區段剖析進度。</td><td>每次掃描獨立建立並跨越緩衝重填維持。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>目前連續待掃描區間 <code>[first, last)</code>。</td><td>傳回迭代器必須始終落於閉區間 <code>[first, last]</code> 內。</td></tr>
      <tr><td>out</td><td><code>fast_io::parameter&lt;MyTarget&amp;&gt;</code></td><td>正規化目標參考包裝（透過 <code>out.reference</code> 寫回物件）。</td><td>建議僅於確定傳回 <code>parse_code::ok</code> 時才修改 <code>out.reference</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>scan_context_type</code> 傳回 <code>io_type_t&lt;State&gt;</code>；<code>scan_context_define</code> 傳回 <code>parse_result{next_ptr, parse_code}</code>（<code>ok</code> / <code>partial</code> / <code>invalid</code>）；<code>scan_context_eof_define</code> 傳回 <code>parse_code</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>慣例為 <code>noexcept</code>；當終止碼不為 <code>ok</code> 時 <code>io::scan</code> 將拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="custom-device">6. 極簡自訂輸出串流裝置</h2>
<p>若要讓自訂容器、日誌介面卡或網路通道滿足 <code>fast_io::stream_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="449">region_io.h</a>）並承接所有 <code>io::print</code> / <code>io::println</code> 多載，只需定義 <code>output_char_type</code>、<code>output_stream_ref_define</code> 與 <code>write_all_overflow_define</code>（另可加上 <code>obuffer_begin/curr/end/set_curr</code> 啟用緩衝三指標熱路徑，範本見 <a class="src" data-src="tests/0002.printscan/context_printable_state.cc" data-line="19">context_printable_state.cc</a>）。</p>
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
  <p>契約驗證見 <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>s</td><td><code>string_sink</code>（輕量非擁有觀測指標）</td><td>由 <code>output_stream_ref_define</code> 收斂產生的裝置控制代碼複本。</td><td>必須宣告相符的 <code>using output_char_type</code>。</td></tr>
      <tr><td>first, last</td><td><code>char const*</code></td><td>應完整寫入目的端的半開位元組區間 <code>[first, last)</code>。</td><td>若遇寫入失敗應拋出 <code>fast_io::error</code>，不可靜默丟棄位元組。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>output_stream_ref_define</code> 傳回已收斂控制代碼；<code>write_all_overflow_define</code> 傳回 <code>void</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>底層配置或系統寫入失敗時可拋出例外。</div>
</div>
</div>

<h2 id="compiled-example">7. 實測編譯與執行的五合一完整範例</h2>
<p>以下獨立程式以 <code>static_assert</code> 靜態檢查前述全部 5 種協定，並於 <code>g++ -std=c++26 -O2 -I include -pthread</code> 下實際編譯執行通過：</p>
<script type="text/x-code" data-lang="cpp" data-title="五種自訂型別與串流裝置協定聯合驗證 (C++26)">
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
<script type="text/x-code" data-lang="sh" data-title="實測輸出 (g++ 15.2 -std=c++26 -O2)">
sink=PT=(-7,42) *** r1=2 r2=0 pi=1234 scan_pi2=-987
</script>
`
});
