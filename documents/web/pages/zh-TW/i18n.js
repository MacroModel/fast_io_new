FIO.page('zh-TW', 'i18n', {
  title: '國際化與在地化輸出',
  lead: '透過 fast_io::native_l10n 與 fast_io::imbue 針對單一串流按需套用在地化格式，輸出符合地區規範的千分位、小數點、布林詞與日期時間。',
  badges: [
    { text: '<fast_io_i18n.h>', kind: 'info' },
    { text: '單一串流顯式套用 Locale', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 按串流選擇性啟用的輕量在地化</h2>
<p>不同於維護全域狀態的 <code>std::locale</code> 或肥大的 <code>&lt;iostream&gt;</code> facet 架構，<code>fast_io</code> 預設的 <code>io::println</code> 與 <code>concat_std</code> 完全不依賴語系設定且執行極快。唯有當你明確引入 <code>&lt;fast_io_i18n.h&gt;</code>、載入 <code>fast_io::native_l10n</code> 物件，並用 <code>fast_io::imbue(loc, stream)</code> 包裝目的端串流時，才會套用在地化格式。</p>
<p>因為語系設定只綁定在單次 <code>imbue(loc, stream)</code> 運算式上，同一支程式裡的不同執行緒可一邊寫出標準 C 語系小數點的機器讀取日誌／JSON，一邊向使用者報表輸出德語逗號小數點與在地星期名稱，全程沒有任何全域互斥鎖競爭。</p>

<h2 id="loading-locales">2. 載入與編譯 Locale 資料</h2>
<p>建構 <code>fast_io::native_l10n</code> 支援兩種方式：</p>
<ul>
  <li><strong>預設建構 <code>fast_io::native_l10n loc;</code> 或空字串 <code>""</code></strong>：在 POSIX 平台上依序讀取 <code>L10N</code>、<code>LC_ALL</code>、<code>LC_MESSAGES</code> 與 <code>LANG</code> 環境變數，於 Windows 上則查詢目前使用者語系設定；若未設定或載入失敗則平順回退為內建 <code>"C"</code> 規則。</li>
  <li><strong>指定標籤建構 <code>fast_io::native_l10n loc("de_DE.UTF-8");</code></strong>：明確載入該語系資料表。Windows 會直接呼叫 Win32 NLS 系統介面而無須額外檔案；POSIX／Linux 則會沿著 <code>LD_LIBRARY_PATH</code>（以及 CMake 安裝的 locale 函式庫目錄）尋找由 <code>src/i18n_data/locale/*.cc</code> 編譯產生的 <code>fast_io_i18n.locale.&lt;name&gt;.UTF-8.so</code> 動態共用程式庫，並於連結時加上 <code>-ldl</code>。</li>
</ul>
<p>若您的 Linux 環境尚未安裝現成的 <code>fast_io</code> locale 共用程式庫，可直接由原始碼套件中的 <code>src/i18n_data/locale/</code> 目錄編譯所需語系：</p>
<pre><code>g++ -std=c++26 -O2 -I include -fPIC -shared src/i18n_data/locale/de_DE.cc \
  -DFAST_IO_LOCALE_ENCODING='"UTF-8"' \
  -DFAST_IO_LOCALE_u8ENCODING='u8"UTF-8"' \
  -DFAST_IO_LOCALE_LENCODING='L"UTF-8"' \
  -DFAST_IO_LOCALE_uENCODING='u"UTF-8"' \
  -DFAST_IO_LOCALE_UENCODING='U"UTF-8"' \
  -o fast_io_i18n.locale.de_DE.UTF-8.so</code></pre>

<h2 id="formatting-calls">3. 格式化在地化數字、布林值與時間戳記</h2>
<p>把 <code>fast_io::imbue(loc, out)</code> 作為 <code>fast_io::io::print</code> 或 <code>fast_io::io::println</code> 的第一個引數時，整數群組分隔字元、浮點數小數點、<code>fast_io::mnp::boolalpha(flag)</code>，以及搭配 <code>fast_io::iso8601_timestamp</code> 的日期時間操控子皆會自動套用 <code>loc</code> 規則：</p>
<ul>
  <li><strong>數字與千分位分組</strong>：整數引數會自動加上當地千分位分隔符（例如 <code>de_DE</code> 使用 <code>.</code>），浮點數則改用當地小數點符號（例如 <code>,</code>）。</li>
  <li><strong>在地化布林字串</strong>：<code>fast_io::mnp::boolalpha(true)</code> 於一般串流輸出 <code>"true"</code>，而在綁定 <code>loc</code> 的串流上輸出該語系的肯定或否定字串（例如德語中的 <code>"ja"</code> / <code>"nein"</code>）。</li>
  <li><strong>時間與日期</strong>：<code>mnp::d_fmt(ts)</code>（日期）、<code>mnp::t_fmt(ts)</code>（24 小時制）、<code>mnp::t_fmt_ampm(ts)</code>（12 小時制）、<code>mnp::d_t_fmt(ts)</code>、<code>mnp::date_fmt(ts)</code> 與紀元變體 <code>mnp::era_d_fmt(ts)</code>、<code>mnp::era_t_fmt(ts)</code>、<code>mnp::era_d_t_fmt(ts)</code> 會依據載入的星期／月份名稱表與順序正確排版。</li>
</ul>

<h3 id="api-i18n">API 與參數說明</h3>
<table class="params">
  <thead><tr><th>呼叫 / 運算式</th><th>參數</th><th>意義與呼叫規則</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::native_l10n(name)</code></td>
      <td><code>name</code></td>
      <td>選用的語系識別字串（如 <code>"de_DE.UTF-8"</code>、<code>"en_US.UTF-8"</code> 或 <code>"C"</code>）。留空表示採用環境變數／系統預設值。</td>
    </tr>
    <tr>
      <td><code>fast_io::imbue(loc, stream)</code></td>
      <td><code>loc, stream</code></td>
      <td><code>native_l10n</code> 左值參考以及目標輸出串流（如 <code>fast_io::out()</code>、<code>fast_io::c_stdout()</code> 或 <code>obuf_file</code>）。在格式化期間須維持 <code>loc</code> 存活。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::boolalpha(v)</code></td>
      <td><code>v</code></td>
      <td>布林值；一般串流輸出 <code>"true"</code>/<code>"false"</code>，套用 <code>imbue</code> 後則輸出該語系對應文字。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::d_fmt(ts)</code> / <code>t_fmt(ts)</code> / <code>date_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td><code>fast_io::iso8601_timestamp</code> 結構值，依當地日期、時間或完整日期時間樣式輸出。</td>
    </tr>
    <tr>
      <td><code>mnp::t_fmt_ampm(ts)</code> / <code>mnp::d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>依該 locale 的 12 小時制 AM/PM 樣式與標準日期時間組合格式輸出 <code>ts</code>。</td>
    </tr>
    <tr>
      <td><code>mnp::era_d_fmt(ts)</code> / <code>era_t_fmt(ts)</code> / <code>era_d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>於定義了紀年表示的語系中輸出紀元日期、紀元時間與組合格式。</td>
    </tr>
  </tbody>
</table>
<p><strong>多字元寬度與 UTF-8 / UTF-16 串流皆可開箱即用：</strong> 每一份編譯產生的 <code>.so</code> 或 Windows NLS 查詢皆同時內建 <code>char</code>、<code>char8_t</code>、<code>wchar_t</code>、<code>char16_t</code> 與 <code>char32_t</code> 五種字元編碼表；因此可將 <code>fast_io::imbue(loc, fast_io::u8out())</code> 或 <code>fast_io::imbue(loc, fast_io::u16out())</code> 直接傳給 <code>io::println</code>，免除額外轉碼步驟。</p>

<h2 id="verified-example">4. 完整可編譯範例（C++26）</h2>
<p>下方程式比較語系無關輸出與綁定德語（<code>de_DE.UTF-8</code>）後在負整數、浮點數、布林值與時間戳記上的差異：</p>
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
<p>以 <code>g++ -std=c++26 -O2 -I include -pthread i18n_demo.cc -ldl</code> 編譯，並將 <code>LD_LIBRARY_PATH</code> 指向已編譯之 <code>fast_io_i18n.locale.de_DE.UTF-8.so</code> 後執行輸出：</p>
<pre><code>Plain: int=-1234567 flt=12345.67 bool=true
de_DE: int=-1.234.567 flt=12.345,67 bool=ja date=07.12.2026 time=10:30:45 full=Mo 7. Dez 10:30:45 +00:00 2026</code></pre>

<h2 id="pitfalls">5. 常見陷阱</h2>
<ul>
  <li><strong>單一 POSIX 行程僅載入一個 locale 共用程式庫</strong>：各個編譯後的語系 <code>.so</code> 匯出相同的描述元符號名稱，在 Linux 上同時開啟兩個不同語系的共用程式庫可能發生動態符號衝突。請於單一 POSIX 行程中維持單一啟用中的 <code>native_l10n</code>。</li>
  <li><strong>Linux 連結別忘了加上 <code>-ldl</code></strong>：POSIX 版 <code>native_l10n</code> 內部透過 <code>dlopen</code> 載入動態程式庫，較舊的 glibc 工具鏈漏加 <code>-ldl</code> 會產生未定義符號錯誤。</li>
  <li><strong>缺少 <code>.so</code> 時會回退預設規則或擲出例外</strong>：若數字仍印出標準 ASCII 小數點，請檢查 <code>LD_LIBRARY_PATH</code> 是否已包含對應的 <code>fast_io_i18n.locale.&lt;tag&gt;.UTF-8.so</code>。</li>
  <li><strong>機器讀取的設定檔與協定串流勿使用 <code>imbue</code></strong>：輸出 JSON、CSV 或系統日誌檔案時請保持使用無包裝的 <code>io::println</code> 與 <code>concat_std</code>，僅針對使用者介面與人類閱讀報表包裹 <code>fast_io::imbue(loc, out)</code>，以免千分位或逗號小數點破壞下游解析程式。</li>
</ul>

<div class="callout note">
  <strong>想了解底層運作原理？</strong> 請參閱 <a href="#/architecture">架構總覽</a> 與 <a href="#/numeric">高效能數字格式化</a>，瞭解 <code>fast_io</code> 如何徹底隔離在地化邏輯與核心數字格式化實作。
</div>
`
});
