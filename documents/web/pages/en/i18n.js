FIO.page('en', 'i18n', {
  title: 'Internationalization & Locale',
  lead: 'Format locale-aware numbers, booleans, currency symbols, and localized timestamps cleanly per stream call using fast_io::native_l10n and fast_io::imbue.',
  badges: [
    { text: '<fast_io_i18n.h>', kind: 'info' },
    { text: 'Explicit Per-Stream Imbue', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Opt-In Per-Stream Localization</h2>
<p>Unlike C++ <code>std::locale</code> global state or heavyweight <code>&lt;iostream&gt;</code> facets, <code>fast_io</code> keeps ordinary <code>io::println</code> and <code>concat_std</code> completely locale-independent and lightweight by default. Localization only activates when you include <code>&lt;fast_io_i18n.h&gt;</code>, load a <code>fast_io::native_l10n</code> object, and wrap a destination stream with <code>fast_io::imbue(loc, stream)</code>.</p>
<p>Because the locale object is attached directly to an expression via <code>imbue(loc, stream)</code>, different threads or subsystems can emit machine-readable C-locale JSON on one file while formatting German decimal commas or translated weekday names on a user-facing report without global mutex contention.</p>

<h2 id="loading-locales">2. Loading &amp; Building Locale Data</h2>
<p>Constructing <code>fast_io::native_l10n</code> picks the source locale using two conventions:</p>
<ul>
  <li><strong>Default constructor <code>fast_io::native_l10n loc;</code> or <code>""</code></strong>: Inspects <code>L10N</code>, <code>LC_ALL</code>, <code>LC_MESSAGES</code>, and <code>LANG</code> environment variables on POSIX, or the active user locale on Windows, falling back cleanly to built-in <code>"C"</code> rules if unset or unavailable.</li>
  <li><strong>Explicit tag constructor <code>fast_io::native_l10n loc("de_DE.UTF-8");</code></strong>: Loads that specific locale table. On Windows this queries Win32 NLS directly with no extra files. On POSIX/Linux, it searches <code>LD_LIBRARY_PATH</code> (and the CMake locale library directory) for a matching shared object named <code>fast_io_i18n.locale.&lt;name&gt;.UTF-8.so</code> compiled from <code>src/i18n_data/locale/*.cc</code>, and links with <code>-ldl</code>.</li>
</ul>
<p>If your Linux distribution does not pre-install <code>fast_io</code> locale shared objects, compile any needed locale directly from the repository sources in <code>src/i18n_data/locale/</code>:</p>
<pre><code>g++ -std=c++26 -O2 -I include -fPIC -shared src/i18n_data/locale/de_DE.cc \
  -DFAST_IO_LOCALE_ENCODING='"UTF-8"' \
  -DFAST_IO_LOCALE_u8ENCODING='u8"UTF-8"' \
  -DFAST_IO_LOCALE_LENCODING='L"UTF-8"' \
  -DFAST_IO_LOCALE_uENCODING='u"UTF-8"' \
  -DFAST_IO_LOCALE_UENCODING='U"UTF-8"' \
  -o fast_io_i18n.locale.de_DE.UTF-8.so</code></pre>

<h2 id="formatting-calls">3. Localized Numbers, Booleans &amp; Timestamps</h2>
<p>Passing <code>fast_io::imbue(loc, out)</code> as the first argument to <code>fast_io::io::print</code> or <code>fast_io::io::println</code> automatically formats integers, floating-point values, <code>fast_io::mnp::boolalpha(flag)</code>, and POSIX/GNU <code>strftime</code>-style date/time manipulators around <code>fast_io::iso8601_timestamp</code> according to the loaded <code>loc</code>:</p>
<ul>
  <li><strong>Numbers &amp; grouping</strong>: Plain integer arguments receive locale thousands separators (such as <code>.</code> in <code>de_DE</code>), and floating-point values use the locale decimal point (such as <code>,</code>).</li>
  <li><strong>Localized booleans</strong>: <code>fast_io::mnp::boolalpha(true)</code> emits <code>"true"</code> on a plain stream, or the locale's positive/negative message word (for example <code>"ja"</code> / <code>"nein"</code> in German) on an imbued stream.</li>
  <li><strong>Timestamps</strong>: Manipulators <code>mnp::d_fmt(ts)</code> (date), <code>mnp::t_fmt(ts)</code> (24-hour time), <code>mnp::t_fmt_ampm(ts)</code> (12-hour clock), <code>mnp::d_t_fmt(ts)</code>, <code>mnp::date_fmt(ts)</code>, plus era variants <code>mnp::era_d_fmt(ts)</code>, <code>mnp::era_t_fmt(ts)</code>, and <code>mnp::era_d_t_fmt(ts)</code> honor localized weekday/month tables and field ordering.</li>
</ul>

<h3 id="api-i18n">API &amp; Parameters</h3>
<table class="params">
  <thead><tr><th>Call / Expression</th><th>Parameter</th><th>Meaning &amp; Caller Rules</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::native_l10n(name)</code></td>
      <td><code>name</code></td>
      <td>Optional locale identifier string (e.g., <code>"de_DE.UTF-8"</code>, <code>"en_US.UTF-8"</code>, or <code>"C"</code>). Empty defaults to environment / system locale.</td>
    </tr>
    <tr>
      <td><code>fast_io::imbue(loc, stream)</code></td>
      <td><code>loc, stream</code></td>
      <td>Lvalue reference to <code>native_l10n</code> and destination output stream (such as <code>fast_io::out()</code>, <code>fast_io::c_stdout()</code>, or an <code>obuf_file</code>). Keep <code>loc</code> alive through formatting.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::boolalpha(v)</code></td>
      <td><code>v</code></td>
      <td>Boolean value formatted as <code>"true"</code>/<code>"false"</code> normally or the locale's affirmative/negative string under <code>imbue</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::d_fmt(ts)</code> / <code>t_fmt(ts)</code> / <code>date_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td><code>fast_io::iso8601_timestamp</code> value rendered using the locale's date, time, or full date-time template.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">4. Complete Compiled Example</h2>
<p>This example contrasts plain locale-neutral output against a German (<code>de_DE.UTF-8</code>) imbued output stream for negative integers, decimals, booleans, and timestamps:</p>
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
<p>Compiled with <code>g++ -std=c++26 -O2 -I include -pthread i18n_demo.cc -ldl</code> and executed with <code>LD_LIBRARY_PATH</code> pointing at the compiled <code>fast_io_i18n.locale.de_DE.UTF-8.so</code>:</p>
<pre><code>Plain: int=-1234567 flt=12345.67 bool=true
de_DE: int=-1.234.567 flt=12.345,67 bool=ja date=07.12.2026 time=10:30:45 full=Mo 7. Dez 10:30:45 +00:00 2026</code></pre>

<h2 id="pitfalls">5. Common Pitfalls</h2>
<ul>
  <li><strong>One POSIX locale DSO per process</strong>: Compiled locale shared objects export identical descriptor symbol names; opening two distinct locale <code>.so</code> files simultaneously on POSIX can collide on dynamic symbol resolution. Select one active <code>native_l10n</code> per process on Linux.</li>
  <li><strong>Remember <code>-ldl</code> when linking on Linux</strong>: <code>native_l10n</code> uses <code>dlopen</code> internally on POSIX. Missing <code>-ldl</code> on older glibc toolchains triggers undefined symbol errors.</li>
  <li><strong>Missing DSO falls back silently or throws</strong>: Verify <code>LD_LIBRARY_PATH</code> contains <code>fast_io_i18n.locale.&lt;tag&gt;.UTF-8.so</code> whenever localized numbers keep printing ASCII dots.</li>
</ul>

<div class="callout note">
  <strong>Want to know how it works?</strong> Read <a href="#/architecture">Architecture Overview</a> and <a href="#/numeric">Fast Numeric Formatting</a> for deeper design notes on locale isolation and numeric tables.
</div>
`
});
