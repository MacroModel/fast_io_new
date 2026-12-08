FIO.page('ja', 'i18n', {
  title: '国際化とロケール',
  lead: 'fast_io::native_l10n と fast_io::imbue を使い、ストリーム単位のオプトインでロケール依存の数値・真偽値・日時書式を出力します。',
  badges: [
    { text: '<fast_io_i18n.h>', kind: 'info' },
    { text: 'ストリーム単位 Imbue', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. ストリーム単位で有効化する軽量ローカライズ</h2>
<p>グローバル状態を持つ C++ <code>std::locale</code> や重量級の <code>&lt;iostream&gt;</code> ファセットと異なり、<code>fast_io</code> の通常の <code>io::println</code> や <code>concat_std</code> は既定で完全にロケール非依存・高速・ロックフリーのまま保たれます。ローカライズは <code>&lt;fast_io_i18n.h&gt;</code> をインクルードして <code>fast_io::native_l10n</code> を読み込み、出力先を <code>fast_io::imbue(loc, stream)</code> でラップした箇所にだけ適用されます。</p>
<p>ロケールは <code>imbue(loc, stream)</code> 式そのものに結び付くため、同一プロセス内で一方のログファイルへ C ロケール準拠の JSON を書き出しつつ、別スレッドのレポート出力にはドイツ語の小数点カンマや現地語の曜日名を使うといった処理がグローバルロック競合なしで共存できます。</p>

<h2 id="loading-locales">2. ロケールデータの読み込みとビルド</h2>
<p><code>fast_io::native_l10n</code> の構築方法は 2 通りあります:</p>
<ul>
  <li><strong>デフォルト構築 <code>fast_io::native_l10n loc;</code> または <code>""</code></strong>: POSIX 環境では <code>L10N</code>、<code>LC_ALL</code>、<code>LC_MESSAGES</code>、<code>LANG</code> 環境変数を、Windows 環境ではユーザーの現在のロケール設定を参照し、未設定や利用不可の場合は内蔵の <code>"C"</code> ルールへ安全にフォールバックします。</li>
  <li><strong>明示名指定 <code>fast_io::native_l10n loc("de_DE.UTF-8");</code></strong>: 指定したロケールテーブルを読み込みます。Windows では追加ファイルなしで Win32 NLS を直接参照します。POSIX / Linux では <code>LD_LIBRARY_PATH</code>（および CMake のロケールライブラリディレクトリ）から <code>src/i18n_data/locale/*.cc</code> よりビルドされた共有ライブラリ <code>fast_io_i18n.locale.&lt;name&gt;.UTF-8.so</code> を検索し、リンク時に <code>-ldl</code> を指定します。</li>
</ul>
<p>Linux 環境に <code>fast_io</code> のロケール共有ライブラリが事前導入されていない場合は、リポジトリ内の <code>src/i18n_data/locale/</code> から必要な言語を直接コンパイルできます:</p>
<pre><code>g++ -std=c++26 -O2 -I include -fPIC -shared src/i18n_data/locale/de_DE.cc \
  -DFAST_IO_LOCALE_ENCODING='"UTF-8"' \
  -DFAST_IO_LOCALE_u8ENCODING='u8"UTF-8"' \
  -DFAST_IO_LOCALE_LENCODING='L"UTF-8"' \
  -DFAST_IO_LOCALE_uENCODING='u"UTF-8"' \
  -DFAST_IO_LOCALE_UENCODING='U"UTF-8"' \
  -o fast_io_i18n.locale.de_DE.UTF-8.so</code></pre>

<h2 id="formatting-calls">3. 数値・真偽値・日時のローカライズ書式</h2>
<p><code>fast_io::io::print</code> または <code>fast_io::io::println</code> の第 1 引数に <code>fast_io::imbue(loc, out)</code> を渡すと、整数・浮動小数点数・<code>fast_io::mnp::boolalpha(flag)</code>・<code>fast_io::iso8601_timestamp</code> 用の日時マニピュレータすべてが <code>loc</code> の規則に従って整形されます:</p>
<ul>
  <li><strong>数値と桁区切り</strong>: 整数にはロケールの千位区切り記号（例: <code>de_DE</code> なら <code>.</code>）が入り、浮動小数点数にはロケールの小数点記号（例: <code>,</code>）が使われます。</li>
  <li><strong>ローカライズ真偽値</strong>: <code>fast_io::mnp::boolalpha(true)</code> は通常ストリームでは <code>"true"</code>、<code>imbue</code> ストリームではロケールの肯定/否定語（ドイツ語では <code>"ja"</code> / <code>"nein"</code>）を出力します。</li>
  <li><strong>タイムスタンプ</strong>: <code>mnp::d_fmt(ts)</code>（日付）、<code>mnp::t_fmt(ts)</code>（24 時間時刻）、<code>mnp::t_fmt_ampm(ts)</code>（12 時間表記）、<code>mnp::d_t_fmt(ts)</code>、<code>mnp::date_fmt(ts)</code>、さらに元号・時代表記用の <code>mnp::era_d_fmt(ts)</code>、<code>mnp::era_t_fmt(ts)</code>、<code>mnp::era_d_t_fmt(ts)</code> が現地の曜日・月名テーブルと語順に従って展開されます。</li>
</ul>

<h3 id="api-i18n">API とパラメータ</h3>
<table class="params">
  <thead><tr><th>呼び出し / 式</th><th>パラメータ</th><th>意味と利用ルール</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::native_l10n(name)</code></td>
      <td><code>name</code></td>
      <td>任意のロケール識別文字列（例: <code>"de_DE.UTF-8"</code>、<code>"en_US.UTF-8"</code>、<code>"C"</code>）。空の場合は環境変数またはシステム既定値を使用します。</td>
    </tr>
    <tr>
      <td><code>fast_io::imbue(loc, stream)</code></td>
      <td><code>loc, stream</code></td>
      <td><code>native_l10n</code> の左辺値参照と出力先ストリーム（<code>fast_io::out()</code>、<code>fast_io::c_stdout()</code>、<code>obuf_file</code> 等）。書式出力中 <code>loc</code> の生存期間を維持してください。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::boolalpha(v)</code></td>
      <td><code>v</code></td>
      <td>真偽値。通常は <code>"true"</code>/<code>"false"</code>、<code>imbue</code> 下ではロケール固有の肯定/否定文字列を出力します。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::d_fmt(ts)</code> / <code>t_fmt(ts)</code> / <code>date_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td><code>fast_io::iso8601_timestamp</code> 値。ロケールごとの日付・時刻・完全日時フォーマットに従ってレンダリングします。</td>
    </tr>
    <tr>
      <td><code>mnp::t_fmt_ampm(ts)</code> / <code>mnp::d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>ロケールの 12 時間 AM/PM 形式および標準日時テンプレートで <code>ts</code> を整形します。</td>
    </tr>
    <tr>
      <td><code>mnp::era_d_fmt(ts)</code> / <code>era_t_fmt(ts)</code> / <code>era_d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>和暦・元号など時代表記を持つロケール向けに、紀元付き日付・時刻・完全日時を展開します。</td>
    </tr>
  </tbody>
</table>
<p><strong>マルチ文字型と UTF-8 / UTF-16 ストリームにも対応:</strong> ビルドされた各 <code>.so</code> および Windows NLS テーブルには <code>char</code>・<code>char8_t</code>・<code>wchar_t</code>・<code>char16_t</code>・<code>char32_t</code> の 5 種類の文字幅データが最初から含まれています。追加変換なしで <code>fast_io::imbue(loc, fast_io::u8out())</code> や <code>fast_io::imbue(loc, fast_io::u16out())</code> を <code>io::println</code> へ渡せます。</p>

<h2 id="verified-example">4. コンパイル検証済み完全コード（C++26）</h2>
<p>次の例ではロケール非依存の標準出力とドイツ語ロケール（<code>de_DE.UTF-8</code>）を適用した出力を比較し、負の整数・小数・真偽値・日時表示の違いを確認します:</p>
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
<p><code>g++ -std=c++26 -O2 -I include -pthread i18n_demo.cc -ldl</code> でコンパイルし、ビルド済み <code>fast_io_i18n.locale.de_DE.UTF-8.so</code> のディレクトリを <code>LD_LIBRARY_PATH</code> に指定して実行した結果:</p>
<pre><code>Plain: int=-1234567 flt=12345.67 bool=true
de_DE: int=-1.234.567 flt=12.345,67 bool=ja date=07.12.2026 time=10:30:45 full=Mo 7. Dez 10:30:45 +00:00 2026</code></pre>

<h2 id="pitfalls">5. よくある落とし穴</h2>
<ul>
  <li><strong>POSIX では 1 プロセスにつき 1 つのロケール共有ライブラリを使う</strong>: コンパイル済みロケール <code>.so</code> 同士は共通のシンボル名をエクスポートするため、Linux 上で異なるロケール <code>.so</code> を同時に 2 つ開くと動的シンボル解決が衝突する可能性があります。POSIX プロセスでは有効な <code>native_l10n</code> を 1 つに絞ってください。</li>
  <li><strong>Linux ではリンク時に <code>-ldl</code> を忘れない</strong>: POSIX 版 <code>native_l10n</code> は内部で <code>dlopen</code> を使用するため、古い glibc ツールチェーンでは <code>-ldl</code> 不足により未定義シンボルエラーが出ます。</li>
  <li><strong><code>.so</code> が見つからない場合は既定ルールまたは例外となる</strong>: ローカライズ後の数値が ASCII ドットのままになる場合、<code>LD_LIBRARY_PATH</code> に該当する <code>fast_io_i18n.locale.&lt;tag&gt;.UTF-8.so</code> が含まれているか確認してください。</li>
</ul>

<div class="callout note">
  <strong>内部実装を知りたい方へ</strong> <a href="#/architecture">アーキテクチャ概要</a> と <a href="#/numeric">高速数値フォーマット</a> で、ロケール分離設計と数値テーブル構造を解説しています。
</div>
`
});
