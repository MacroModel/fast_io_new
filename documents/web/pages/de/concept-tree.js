FIO.page('de', 'concept-tree', {
  title: 'Der Konzeptbaum',
  lead: 'Interaktiver Explorer und formale Aufschlüsselung der fast_io-Konzepte über Werte- (V) und Geräte-Domänen (D = S, P, R), Verfeinerungshierarchien und reale C++26-Zufriedenheitsprüfungen.',
  badges: [
    { kind: 'info', text: 'C++20 Konzeptverband' },
    { kind: 'ok', text: '36×36 Geprüfte Probe-Matrix' }
  ],
  html: String.raw`
<div class="callout note"><strong>Möchten Sie <code>io::print</code> / <code>io::scan</code> lediglich anwenden?</strong> Dann müssen Sie diesen Konzeptverband nicht vorab studieren — lesen Sie den Anwender-Leitfaden (<a href="#/quickstart">Schnellstart</a>, <a href="#/tut-output">Grundlegende Ausgabe</a>, <a href="#/tut-files">Dateien</a>). Diese Seite dient Bibliotheksautoren als Typklassifikations-Referenz.</div>

<p><strong>Warum wählt derselbe Aufruf <code>fast_io::io::println(dev, 42)</code> je nach Gerät völlig verschiedene Zero-Overhead-Pfade?</strong> Betrachten Sie zwei gewöhnliche Zeilen:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file buffered("a.txt");
fast_io::native_file raw("b.txt");
fast_io::io::println(buffered, 42); // Put-Area-Direktschreiben: 0 Syscalls
fast_io::io::println(raw, 42);      // Ungepuffert: Stack-Formatierung + 1 write-Syscall
</script>
<p><code>fast_io</code> prüft zur Übersetzungszeit ohne Vererbung oder Vtables per C++20-Konzepten (wie <code>buffered_stream_output_device</code> und <code>reserve_printable</code>), welche Fähigkeiten vorliegen, und instanziiert exakt diesen schnellsten Zweig.</p>

<h2 id="architecture-spec">1. Architektur von <code>fast_io_concept.h</code> (§1–§9)</h2>
<p>Anders als starre Klassenvererbung (<code>std::ios_base</code> &rarr; <code>std::basic_istream</code>) zerlegt <code>fast_io</code> E/A in <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a> (§1–§9) in zwei orthogonale Konzeptdomänen: Wertkonzepte (<code>V</code>) und Gerätekonzepte (<code>D</code>), verbunden über Customization Point Objects (CPOs) ohne virtuelle Tabellen.</p>

<h3 id="v-vs-d">1.1 Wert-Domäne (<code>V</code>) vs. Geräte-Domäne (<code>D</code>)</h3>
<ul>
  <li><strong>Wert-Domäne (<code>V</code>)</strong>: Beschreibt, wie Skalare, Strings, Manipulatoren und eigene Typen serialisieren (<code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>precise_reserve_printable</code>, <code>scatter_printable</code>, <code>context_printable</code>, <code>printable</code>), parsen (<code>contiguous_scannable</code>, <code>context_scannable</code>, <code>terminal_scannable</code>) oder als String-Ziel dienen (<code>strlike</code>).</li>
  <li><strong>Geräte-Domäne (<code>D</code>)</strong>: Klassifiziert Endpunkte nach Handle-/Observer-Semantik (<code>stream_output_device</code>, <code>positioned_output_device</code>, <code>region_output_device</code>), Pufferzugriff (<code>buffered_stream_output_device</code>, <code>has_obuffer_basic_operations</code>), Sperren (<code>has_output_or_io_stream_mutex_ref_define</code>) sowie orthogonalen Erweiterungen (<code>async</code>, <code>parallel</code>, <code>tx</code>).</li>
</ul>

<h3 id="spr-families">1.2 Zugriffssemantiken: Stream (<code>S</code>), Positioned (<code>P</code>) &amp; Region (<code>R</code>)</h3>
<p>Gemäß <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h:160–720</a> gliedern sich Gerätekonzepte sauber in drei Familien:</p>
<table>
  <thead><tr><th>Hub</th><th>Zugriffsmodell</th><th>Cursor-Modell</th><th>Typische Konzepte</th><th>Geprüfte Typen</th></tr></thead>
  <tbody>
    <tr><td><code>hub:S</code></td><td>Stream (<code>S</code>)</td><td>Zustandsbehafteter sequenzieller Strom / Put-Area <code>[curr, end)</code></td><td><code>io::stream_input_device</code>, <code>io::stream_output_device</code>, <code>io::buffered_stream_output_device</code></td><td><code>native_file</code>, <code>obuf_file</code>, <code>c_file_unlocked</code>, <code>obuffer_view</code></td></tr>
    <tr><td><code>hub:P</code></td><td>Positioned (<code>P</code>)</td><td>Expliziter Datei-Offset pro Aufruf (<code>pread</code>/<code>pwrite</code>)</td><td><code>io::positioned_input_device</code>, <code>io::positioned_output_device</code>, <code>io::vectored_positioned_output_device</code></td><td><code>native_file</code>, <code>posix_file</code>, <code>c_file</code>, <code>c_file_unlocked</code></td></tr>
    <tr><td><code>hub:R</code></td><td>Region (<code>R</code>)</td><td>Zustandslose begrenzte Spanne; Aufrufer gibt Element-Offset an</td><td><code>io::region_size_measurable</code>, <code>io::contiguous_output_region</code>, <code>io::sliceable_output_region</code></td><td><code>oregion_view</code>, <code>iregion_view</code>, <code>ioregion_view</code></td></tr>
  </tbody>
</table>

<h2 id="value-concepts">2. Prädikate für Wertserialisierung &amp; Parsing</h2>
<p>Die Wertkonzepte in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> bilden ein Kostenmodell ab: der Print-Dispatcher wählt stets das stärkste Protokoll mit der engsten Puffergarantie. Typen wie <code>double</code> und Stringliterale <code>"hello"</code> erfüllen zuerst <code>alias_printable</code> und nach <code>io_print_alias</code>-Decay <code>reserve_printable</code>.</p>

<h3 id="api-reserve-printable"><code>reserve_printable</code> &amp; <code>dynamic_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept reserve_printable = std::integral<char_type> && requires(T t, char_type *ptr) {
    { print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>) } -> std::same_as<std::size_t>;
    typename std::integral_constant<std::size_t, print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>)>;
    { print_reserve_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, t) } -> std::same_as<char_type *>;
};
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h:511</a> (<code>reserve_printable</code>) und <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">L552</a> (<code>dynamic_reserve_printable</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter / CPO</th><th>Signatur / Constraint</th><th>Vertrag</th><th>Geprüfte Beispiele</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral&lt;char_type&gt;</code></td><td>Zeicheneinheit (<code>char</code>, <code>char8_t</code>, <code>wchar_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td><code>char</code> bei Standardströmen.</td></tr>
      <tr><td>T</td><td>Wert / Manipulator</td><td>Obergrenze &gt; 0 und &lt; <code>PTRDIFF_MAX</code>; konstant bei <code>reserve_printable</code>, laufzeitabhängig bei <code>dynamic_reserve_printable</code>.</td><td><code>int</code> (11B), <code>mnp::hex</code> (9B), <code>fast_io::string</code> (dynamisch).</td></tr>
      <tr><td>print_reserve_define</td><td><code>(tag, char_type* iter, T) -&gt; char_type*</code></td><td>Schreibt ab <code>iter</code> innerhalb der Grenze und liefert den Endzeiger zurück.</td><td>Ermöglicht direktes In-Place-Schreiben in <code>obuf_file</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Konzept-Ergebnis:</strong> Wird <code>true</code>, wenn Konstant-Beweis (<code>integral_constant</code>) und Endzeiger-Rückgabe erfüllt sind.</div>
  <div class="throws"><strong>Fehlerverhalten:</strong> Nicht-constexpr-Größen oder 0 liefern SFINAE-freundlich <code>false</code> ohne harten Instanziierungsfehler.</div>
</div>
</div>

<h3 id="api-scatter-printable"><code>scatter_printable</code> &amp; <code>precise_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept scatter_printable = scatter_printable_for<char_type, T &&>;

template <typename char_type, typename T>
concept precise_reserve_printable =
    std::integral<char_type> && (reserve_printable<char_type, T> || dynamic_reserve_printable<char_type, T>) &&
    requires(T t, char_type *ptr, std::size_t n) {
        { print_reserve_precise_size(io_reserve_type<char_type, std::remove_cvref_t<T>>, t) } -> std::same_as<std::size_t>;
        print_reserve_precise_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, n, t);
    };
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h:2278</a> (<code>scatter_printable</code>) und <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1597">L1597</a> (<code>precise_reserve_printable</code>).</p>
  <table class="params">
    <thead><tr><th>Konzept</th><th>Primäres CPO</th><th>Speicher- / Lebensdauergarantie</th><th>Verwandte Verfeinerung</th></tr></thead>
    <tbody>
      <tr><td><code>scatter_printable</code></td><td><code>print_scatter_define</code></td><td>Liefert <code>basic_io_scatter_t&lt;char_type&gt;{base, len}</code> ohne Kopie in fremden Speicher.</td><td><code>borrowed_scatter_source</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2292">L2292</a>) garantiert Gültigkeit über den gesamten Print-Plan.</td></tr>
      <tr><td><code>precise_reserve_printable</code></td><td><code>print_reserve_precise_size</code></td><td>Meldet vorab die exakte Länge, sodass <code>concat</code> / <code>to&lt;std::string&gt;</code> exakt einmal allokiert.</td><td><code>static_precise_reserve_printable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1738">L1738</a>) macht diese Länge selbst constexpr.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Konzept-Ergebnis:</strong> Schaltet kopierfreies <code>writev</code>-Scatter-Coalescing und exakte <code>concat</code>-Allokationen frei.</div>
  <div class="throws"><strong>Hinweis:</strong> <code>scatter_printable</code> ohne <code>borrowed_scatter_source</code> wird sofort konsumiert und nicht über Nachbarn hinweg gepuffert.</div>
</div>
</div>

<h2 id="device-concepts">3. Geräteprädikate &amp; Verfeinerungsgraph</h2>
<p>Die Probe-Matrix oben zeigt wichtige Unterschiede zwischen besitzenden Handles und zerfallenen Observern:</p>
<ul>
  <li><strong>Put-Area-Zugriff</strong>: <code>fast_io::obuf_file</code> erfüllt <code>io::stream_output_device</code> und <code>io::positioned_output_device</code>, während der über <code>operations::output_stream_ref(obuf)</code> gewonnene Observer <code>obuf_file_ref</code> sowie <code>c_file_unlocked</code> das Konzept <code>has_obuffer_basic_operations</code> erfüllen.</li>
  <li><strong>Mutex-Schutz</strong>: <code>fast_io::c_file</code> kapselt stdio-Locking und erfüllt <code>has_output_or_io_stream_mutex_ref_define</code>, sodass <code>io::print</code> einmal pro Datensatz sperrt.</li>
  <li><strong>Regionale Typsicherheit</strong>: <code>oregion_view</code> erfüllt <code>region_size_measurable</code>, <code>region_output_device</code>, <code>contiguous_output_region</code> und <code>sliceable_output_region</code>, lehnt aber <code>contiguous_input_region</code> ab.</li>
</ul>

<h3 id="api-device-predicates"><code>io::stream_output_device</code>, <code>io::positioned_output_device</code> &amp; <code>io::contiguous_output_region</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::io {
  template <typename T> concept stream_output_device = ...;
  template <typename T> concept positioned_output_device = ...;
  template <typename R> concept contiguous_output_region = region_size_measurable<R> && ...;
}
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="250">region_io.h</a>.</p>
  <table class="params">
    <thead><tr><th>Konzept</th><th>Template-Parameter</th><th>Geforderte Operationen</th><th>Negativ-Beispiel</th></tr></thead>
    <tbody>
      <tr><td><code>stream_output_device</code></td><td><code>T</code></td><td>Sequenzieller Ausgabe-Observer per <code>output_stream_ref</code> + Schreib-CPOs.</td><td><code>ibuf_file</code>, <code>oregion_view</code> liefern <code>false</code>.</td></tr>
      <tr><td><code>positioned_output_device</code></td><td><code>T</code></td><td>Zustandsloses wahlfreies <code>pwrite_some_bytes</code> / <code>pwrite_all_bytes</code>.</td><td><code>obuffer_view</code> liefert <code>false</code> (reiner Strompuffer).</td></tr>
      <tr><td><code>contiguous_output_region</code></td><td><code>R</code></td><td>Verfeinert <code>region_size_measurable&lt;R&gt;</code>; stellt beschreibbaren Speicherbereich + Größe bereit.</td><td><code>iregion_view</code> liefert <code>false</code> (nur lesbar).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Konzept-Ergebnis:</strong> Trennt <code>io::print</code> (<code>S</code>), <code>io::pprint</code> (<code>P</code>) und <code>io::rprint</code> (<code>R</code>) sauber bei der Überladungsauflösung.</div>
  <div class="throws"><strong>Verhalten:</strong> Unpassende Geräte scheitern sofort an der Konzept-Subsumtion mit klarer Diagnose.</div>
</div>
</div>

<h2 id="interactive">4. Interaktiver Konzeptbaum &amp; Erfüllungsmatrix</h2>
<p>Mit dem Wissen über die Domänen <code>V</code> und <code>D = S, P, R</code> können Sie im folgenden Explorer alle 955 aus <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>, <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1">operation.h</a> und <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h</a> extrahierten Konzepte durchsuchen und im rechten Tab die unter <code>g++ -std=c++26</code> ermittelte 36&times;36-Matrix abfragen:</p>

<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:S","expandDepth":2,"publicOnly":true}'></div>

<h2 id="compiled-asserts">5. Geprüfte C++26-<code>static_assert</code>-Verifikation</h2>
<p>Dieses Programm prüft repräsentative Konzepte aller vier Hubs (<code>V</code>, <code>S</code>, <code>P</code>, <code>R</code>) zur Übersetzungszeit unter <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>

<script type="text/x-code" data-lang="cpp">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

// V-domain (Value print/scan/string concepts)
static_assert(fast_io::reserve_printable<char, int>);
static_assert(fast_io::dynamic_reserve_printable<char, fast_io::string>);
static_assert(fast_io::precise_reserve_printable<char, decltype(fast_io::mnp::hex(0u))>);
static_assert(fast_io::scatter_printable<char, fast_io::basic_io_scatter_t<char>>);
static_assert(fast_io::borrowed_scatter_source<char, std::string_view>);
static_assert(fast_io::strlike<char, std::string>);

// S-domain (Stream & Buffered Stream devices)
static_assert(fast_io::io::stream_output_device<fast_io::native_file>);
static_assert(fast_io::io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>);
static_assert(!fast_io::io::buffered_stream_output_device<fast_io::native_file>);

// P-domain (Positioned devices)
static_assert(fast_io::io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::io::positioned_io_device<fast_io::posix_file>);
static_assert(!fast_io::io::positioned_output_device<fast_io::obuffer_view>);

// R-domain (Region views)
static_assert(fast_io::io::region_size_measurable<fast_io::oregion_view>);
static_assert(fast_io::io::contiguous_output_region<fast_io::oregion_view>);
static_assert(fast_io::io::region_io_device<fast_io::ioregion_view>);
static_assert(!fast_io::io::contiguous_input_region<fast_io::oregion_view>);

int main() {
  fast_io::io::println(
      "static_assert ok: reserve(int)=", fast_io::reserve_printable<char, int>,
      " buffered(c_unlocked)=", fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>,
      " region(oregion)=", fast_io::io::contiguous_output_region<fast_io::oregion_view>);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
static_assert ok: reserve(int)=1 buffered(c_unlocked)=1 region(oregion)=1
</script>

<p>Nächster Schritt: <a href="#/print-dispatch">Wie das optimale print gewählt wird</a> sowie <a href="#/stream">Stream</a>, <a href="#/positioned">Positioned</a> und <a href="#/region">Region</a>.</p>
`
});
