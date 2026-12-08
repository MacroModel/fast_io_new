FIO.page('de', 'manipulators', {
  title: 'Manipulator-Algebra (fast_io::mnp)',
  lead: 'Zustandslose Format-Wrapper, Scan-Proxies, Range-/Codecvt-Views und semantische Kombinatoren in fast_io::manipulators (Alias fast_io::mnp) sowie Links zu Ausführungsindikatoren.',
  badges: [
    { kind: 'accent', text: 'Reine Wert-Algebra' },
    { kind: 'info', text: 'Kein klebriger Zustand' },
    { kind: 'ok', text: 'Header-Autoritativ' }
  ],
  html: String.raw`
<div class="callout note"><strong>Suchen Sie alltägliche Formatierungsbeispiele?</strong> Nutzen Sie zuerst den Leitfaden unter <a href="#/tut-format">Formatierung &amp; Manipulatoren</a>. Diese Referenz katalogisiert die dahinterliegende Manipulator-Algebra und Proxy-Typen.</div>

<p><strong>Der klassische Stream-Bug:</strong> <code>std::cout &lt;&lt; std::hex &lt;&lt; x;</code> verändert den Stream-Zustand dauerhaft — jede nachfolgende Zahl auf demselben Stream erscheint versehentlich hexadezimal. In <code>fast_io</code> gilt die Formatierung ausschließlich für genau ein eingewickeltes Argument:</p>
<script type="text/x-code" data-lang="cpp">
// x wird groß mit 0X-Präfix hexadezimal formatiert, y direkt daneben bleibt dezimal:
fast_io::io::println("hex=", fast_io::mnp::hex0xupper(255u), " dec=", 42);
// Ausgabe: hex=0XFF dec=42
</script>
<p>Jeder <code>fast_io::mnp</code>-Wrapper kodiert Flags direkt in seinem Typ (<code>scalar_manip_t</code>) statt im Stream-Objekt und verzweigt ohne Laufzeit-Abfragen zum Ziffern-Emitter.</p>

<h2 id="overview">1. Reine Wert-Wrapper statt persistentem Stream-Zustand</h2>
<p>Im Gegensatz zu <code>std::ios_base::fmtflags</code>, das Stream-Zustand über unzusammenhängende Aufrufe hinweg mutiert und Threadsicherheit untergräbt, ist jeder Manipulator in <code>fast_io::manipulators</code> (Alias <code>fast_io::mnp</code>; Exportliste in <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="252">core.inc</a>) ein reiner Wert-Wrapper mit Gültigkeit für genau ein Argument. <code>mnp::hex(x)</code> verändert niemals nachfolgende Zahlen.</p>

<h2 id="numeric">2. Zahlenbasen, Gleitkommaformate &amp; Binärcodes</h2>
<p>Basis- und Float-Manipulatoren kodieren Compile-Zeit-<code>scalar_flags</code> in <code>scalar_manip_t&lt;Flags, Value&gt;</code> und verzweigen ohne Laufzeit-Flags direkt zu optimierten Ziffern-Emittern (<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1659">integers/impl.h</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto mnp::base(T t) noexcept;

// Basis-Aliase: dec(t), bin(t), bin0b(t), oct(t), oct0(t), oct0o(t),
//               hex(t), hexupper(t), hex0x(t), hex0xupper(t)
// Bool & Float: boolalpha<upper = false>(b), decimal(f), general(f[, prec]),
//               fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec]), hexfloat0x(f[, prec])
</script>
<div class="api-body">
  <p>Komma-Varianten (<code>comma_decimal</code>, <code>comma_fixed</code> usw.) sowie LEB128-Codecs (<code>leb128_put</code>, <code>leb128_get</code>) nutzen dasselbe Protokoll. Für <code>scan</code> stehen <code>dec_get</code>, <code>hex_get</code>, <code>hex0x_get</code>, <code>oct_get</code>, <code>oct0_get</code>, <code>oct0o_get</code>, <code>bin_get</code>, <code>bin0b_get</code>, <code>base_get&lt;B&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>) und <code>hexfloat_get</code> / <code>hexfloat0x_get</code> bereit.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td>Zahlenbasis in <code>[2, 36]</code> für <code>mnp::base&lt;bs&gt;</code> und <code>mnp::base_get&lt;bs&gt;</code>.</td><td>Statisch geprüft; Ziffern <code>0-9a-z</code> / <code>A-Z</code>.</td></tr>
      <tr><td>uppercase</td><td><code>bool</code></td><td>Großbuchstaben für Hex-Ziffern (<code>A-F</code>, <code>0X</code>) bzw. <code>TRUE</code>/<code>FALSE</code> bei <code>boolalpha</code>.</td><td>Standard <code>false</code>.</td></tr>
      <tr><td>showbase</td><td><code>bool</code></td><td>Stellt Präfixe (<code>0x</code>, <code>0b</code>, <code>0o</code>, <code>0</code>) voran.</td><td><code>false</code>; in <code>hex0x</code>/<code>bin0b</code>/<code>oct0o</code> aktiv.</td></tr>
      <tr><td>t / f / b</td><td>Skalarwert / Lvalue-Ref</td><td>Wert beim Drucken bzw. veränderliche Zielreferenz <code>Scalar&amp;</code> bei <code>*_get</code>.</td><td>Allokationsfreie Wertübergabe beim Drucken.</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td>Nachkomma-/Signifikanzstellen für <code>fixed</code>, <code>scientific</code>, <code>general</code>, <code>hexfloat</code>.</td><td>Ohne Angabe: kürzeste exakte Round-Trip-Darstellung (Ryu).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>scalar_manip_t&lt;Flags, T&gt;</code> (<code>reserve_printable</code> bzw. <code>context_scannable</code>).</div>
  <div class="throws"><strong>Exceptions:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h2 id="width">3. Feldbreite, Füllzeichen &amp; Ausrichtung</h2>
<p>Breitenmanipulatoren (<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="147">width.h</a>) füllen kürzere Ausgaben bis <code>n</code> Code-Units auf und kürzen längere Werte niemals. <code>scalar_placement</code> bietet <code>left</code>, <code>middle</code>, <code>right</code>, <code>internal</code> und <code>none</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr auto mnp::left(T &&t, std::size_t n);
template <typename T, std::integral char_type>
inline constexpr auto mnp::left(T &&t, std::size_t n, char_type ch);
// Analog: middle(...), right(...), internal(...), und width(scalar_placement, t, n[, ch])
</script>
<div class="api-body">
  <p><code>middle</code> teilt <code>floor(padding/2)</code> links und den Rest rechts auf; <code>internal</code> füllt zwischen Vorzeichen/Präfix und Ziffern.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>placement</td><td><code>mnp::scalar_placement</code></td><td>Laufzeit-Platzierung für generisches <code>mnp::width(placement, ...)</code>.</td><td><code>none</code> deaktiviert Padding.</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>width_storable</code>)</td><td>Normalisiertes Druckobjekt via <code>width_store</code>.</td><td>Kombinierbar z. B. als <code>mnp::right(mnp::hex(v), 8, '0')</code>.</td></tr>
      <tr><td>n</td><td><code>std::size_t</code></td><td>Mindestbreite in Code-Units; breitere Werte werden vollständig ausgegeben.</td><td>Pflichtparameter.</td></tr>
      <tr><td>ch</td><td><code>char_type</code></td><td>Füllzeichen passend zum Ziel-Zeichentyp.</td><td>Standard: ASCII-Leerzeichen (<code>' '</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>width_t&lt;Placement, Storage&gt;</code>, <code>width_runtime_t</code> oder <code>width_runtime_ch_t</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Bedingt <code>noexcept</code> entsprechend dem Kind-Objekt <code>t</code>.</div>
</div>
</div>

<h2 id="views">4. Eindeutige Zeichen-, Zeiger-, String- &amp; Range-Views</h2>
<p><code>fast_io</code> unterbindet per <code>static_assert</code> (<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="81">io_print_source.h</a>) das mehrdeutige Drucken roher <code>char const*</code> (C-String vs. Adresse) und roher Zeichenzahlen zugunsten expliziter Views:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T> inline constexpr chvw_t<T> mnp::chvw(T ch) noexcept;
template <std::integral char_type>
inline constexpr basic_os_str<char_type> mnp::os_c_str(char_type const *cstr) noexcept;
template <std::integral char_type>
inline constexpr auto mnp::os_c_str_with_known_size(char_type const *cstr, std::size_t n) noexcept;
template <typename scalar_type> inline constexpr auto mnp::pointervw(scalar_type p) noexcept;
template <typename rg, typename Sep> inline constexpr auto mnp::rgvw(rg &&r, Sep &&sep);
</script>
<div class="api-body">
  <p>Weitere Helfer in <a class="src" data-src="include/fast_io_core_impl/integers/pointer.h" data-line="109">pointer.h</a>, <a class="src" data-src="include/fast_io_core_impl/range_view.h" data-line="1343">range_view.h</a> und <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1815">integers/impl.h</a>: <code>os_c_str_or_nullptr</code>, <code>os_c_str_null_terminated</code>, <code>os_c_str_carr</code>, <code>strvw</code>, <code>addrvw</code>, <code>handlevw</code>, <code>fieldptrvw</code>, <code>methodvw</code>, <code>bitfieldvw</code>, <code>cur_src_loc</code>, <code>line_get</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>ch</td><td>Zeichencode</td><td>Explizite Textzeichen-Ausgabe statt numerischer Darstellung.</td><td>Zero-Cost-Wertübergabe.</td></tr>
      <tr><td>cstr / n</td><td><code>char_type const*</code>, <code>std::size_t</code></td><td>Nicht-null NUL-terminierter C-String (<code>nullptr</code> ist <code>= delete</code>; für nullable nutzen Sie <code>os_c_str_or_nullptr</code>) bzw. begrenztes Lesen bis <code>n</code>.</td><td>Verhindert unbegrenztes <code>strlen</code>.</td></tr>
      <tr><td>p</td><td>Zeiger / OS-Handle</td><td>Deterministische Hex-Adresse via <code>pointervw</code> / <code>addrvw</code>.</td><td>Rohe Zeiger kompilieren absichtlich nicht.</td></tr>
      <tr><td>r, sep</td><td><code>std::ranges::input_range</code>, Trenner</td><td>Gibt Elemente aus <code>r</code> getrennt durch <code>sep</code> ohne temporäre Allokation aus.</td><td>Elemente dürfen selbst Manipulatoren sein.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Leichter View-Adapter für den Scatter-/Reserve-Pfad.</div>
  <div class="throws"><strong>Exceptions:</strong> Konstruktion ist <code>noexcept</code> (bei <code>rgvw</code> abhängig vom Iterator/Trenner).</div>
</div>
</div>

<h2 id="combinators">5. Bedingte &amp; gebündelte semantische Kombinatoren</h2>
<p>Für laufzeitabhängige Ausgaben oder Scan-Ziele verhindern <code>cond</code>, <code>scan_pack</code> und <code>scan_cond</code> redundante Funktionsinstanziierungen (<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="192">cond.h</a>, <a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T1, typename T2>
inline constexpr auto mnp::cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
template <typename T1>
inline constexpr auto mnp::cond(bool pred, T1 &&t1) noexcept(...);

template <typename... Args>
inline constexpr auto mnp::scan_pack(Args &&...args) noexcept(...);
template <typename T1, typename T2>
inline constexpr auto mnp::scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>pred</td><td><code>bool</code></td><td>Laufzeitauswahl (<code>pred ? t1 : t2</code>; 1-Arm-Überladung nutzt <code>io_null</code>).</td><td>Beide Zweige normalisieren auf einen gemeinsamen Layouttyp.</td></tr>
      <tr><td>t1, t2</td><td><code>cond_alias_storable</code> / <code>scan_pack_alias_storable</code></td><td>Bedingte Druckquelle oder Scan-Zielreferenz.</td><td>Mit <code>io_null</code> über <code>[[no_unique_address]]</code> speicherfrei.</td></tr>
      <tr><td>args...</td><td><code>scan_pack_alias_storable...</code></td><td>Kette beliebig vieler Scan-Ziele mit Kleisli-Abbruch beim ersten Fehler.</td><td>Verschachtelbar mit <code>scan_cond</code> und <code>io_null</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>condition&lt;...&gt;</code>, <code>scan_condition&lt;...&gt;</code> oder <code>scan_pack_t&lt;...&gt;</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> <code>noexcept</code> bei no-throw-Teiltypen.</div>
</div>
</div>

<h2 id="codecvt">6. Code-Unit-Transcodierungs-Views (<code>code_cvt</code>)</h2>
<p>Wandelt UTF-8 / UTF-16 / UTF-32 / UTF-EBCDIC / GB18030 während <code>print</code>, <code>concat_std</code> oder <code>to</code> direkt im Ausgabestrom um (<a class="src" data-src="include/fast_io_core_impl/codecvt/general.h" data-line="671">general.h</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          typename T>
inline constexpr auto mnp::code_cvt(T const &t) noexcept;

template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          std::integral char_type>
inline constexpr auto mnp::code_cvt_os_c_str(char_type const *cstr) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>src_scheme, dst_scheme</td><td><code>fast_io::encoding_scheme</code></td><td><code>execution_charset</code>, <code>utf_le</code>, <code>utf_be</code>, <code>utf</code>, <code>utf_ebcdic</code>, <code>gb18030</code>.</td><td>Standard <code>execution_charset</code> leitet sich aus dem Zeichentyp ab.</td></tr>
      <tr><td>t / cstr</td><td><code>T const&amp;</code> / <code>char_type const*</code></td><td>Quellsequenz, deren Code-Units ins Zielformat konvertiert werden.</td><td>Ungültige Sequenzen werden zu U+FFFD ersetzt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Verzögert transcodierender Adapter-Wrapper.</div>
  <div class="throws"><strong>Exceptions:</strong> Konstruktion ist <code>noexcept</code>.</div>
</div>
</div>

<h2 id="indicators-link">7. Ausführungsindikatoren in <code>fast_io::mnp</code></h2>
<p>Neben Format-Manipulatoren beherbergt <code>fast_io::mnp</code> alle drei Ausführungsindikatoren aus Phase 1: Asynchronität (<code>mnp::async</code> &rarr; <a href="#/sync-async">Sync &amp; Async</a>), Multithreading-Hinweise &amp; Deskriptoren (<code>mnp::parallel*</code>, <code>parallel_range</code>, <code>parallel_lines</code>, <code>parallel_pipeline</code> &rarr; <a href="#/parallel">Multithreading</a> &amp; <a href="#/parallel-algorithms">Parallele Algorithmen</a>) sowie Transaktionen (<code>mnp::tx::{atomic_record, torn_safe, durable, dsync, fsync, fullfsync, persist}</code> &rarr; <a href="#/transactional">Transaktionale I/O</a> &amp; <a href="#/composition">Komposition</a>).</p>

<h2 id="compiled-example">8. Kompiliertes &amp; verifiziertes 15+-Manipulator-Programm</h2>
<p>Getestet auf HEAD <code>8eb2fcdc</code> mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="Einsatz von 15+ Manipulatoren beim Formatieren und Scannen (C++26)">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
    int x{42};
    double pi{3.14159265};
    std::array<int, 3> arr{10, 20, 30};
    char const *raw_ptr = "fast_io";

    auto line1 = fast_io::concat_std(
        "dec=", mnp::dec(x), " hex=", mnp::hex(x),
        " HEX0X=", mnp::hex0xupper(x), " bin=", mnp::bin0b(x),
        " b36=", mnp::base<36>(1295), " flag=", mnp::boolalpha(true));

    auto line2 = fast_io::concat_std(
        "ch=", mnp::chvw('Z'), " cstr=", mnp::os_c_str(raw_ptr),
        " known=", mnp::os_c_str_with_known_size(raw_ptr, 4),
        " strvw=", mnp::strvw(std::string_view{"view"}),
        " fix=", mnp::fixed(pi, 3), " sci=", mnp::scientific(pi, 2),
        " hflt=", mnp::hexfloat0x(0.5));

    auto line3 = fast_io::concat_std(
        "left=[", mnp::left(42, 5, '.'), "]",
        " mid=[", mnp::middle(42, 5, '_'), "]",
        " right=[", mnp::right(42, 5, '0'), "]",
        " cond=", mnp::cond(false, "NO", "YES"),
        " arr=", mnp::rgvw(arr, ", "));

    auto u8_text = fast_io::u8concat_std(mnp::code_cvt(std::string_view{"UTF"}));

    int a{}, b{}, opt{99};
    unsigned h{};
    std::uint_least32_t b5{};
    std::string_view in_sv{"10 ff 244 -7"};
    fast_io::ibuffer_view ibv{in_sv};
    io::scan(ibv, mnp::scan_pack(a, mnp::hex_get(h), mnp::base_get<5>(b5), mnp::scan_cond(true, b, opt)));

    io::println(line1);
    io::println(line2);
    io::println(line3);
    io::println("code_cvt_bytes=", u8_text.size(), " scan=", a, ",", h, ",", b5, ",", b);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Beobachtetes stdout (g++ 15.2 -std=c++26 -O2)">
dec=42 hex=2a HEX0X=0X2A bin=0b101010 b36=zz flag=true
ch=Z cstr=fast_io known=fast strvw=view fix=3.142 sci=3.14e+00 hflt=0x1p-1
left=[42...] mid=[_42__] right=[00042] cond=YES arr=10, 20, 30
code_cvt_bytes=3 scan=10,255,74,-7
</script>
`
});
