FIO.page('de', 'cdp-intro', {
  title: 'Was ist Concept-Driven Instantiation Programming (CDP)?',
  lead: 'Wie fast_io Ein- und Ausgabe über zwei orthogonale Konzeptdomänen (Wert V und Gerät D) modelliert, per ADL-CPO-Auflösung optimal instanziiert und direkt auf Rohzeiger sowie Syscalls konvergiert.',
  badges: [
    { kind: 'accent', text: 'CDP != COP/OOP' },
    { kind: 'info', text: 'Zwei Domänen: V × D' },
    { kind: 'ok', text: 'Kein Virtual Dispatch' }
  ],
  html: String.raw`
<div class="callout note"><strong>Möchten Sie fast_io zunächst nur anwenden?</strong> Starten Sie im Leitfaden mit <a href="#/quickstart">Schnellstart</a>, <a href="#/tut-output">Grundlegende Ausgabe</a> und <a href="#/tut-files">Dateien</a>. Für alltägliche Programme ist kein Konzeptwissen nötig — dieser Abschnitt erklärt das interne Design für Bibliotheksentwickler.</div>

<p><strong>Warum formatiert ein einziger Header beliebige Werte nahezu mit <code>memcpy</code>-Tempo in Dateien, Puffer, Speicherregionen und Strings?</strong> Betrachten Sie diesen simplen Alltagscode:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file log("run.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(log, "id=", 42, " hex=", fast_io::mnp::hex(0xffu)); // Stream (S)
fast_io::io::pprint(data, 128, "hdr=", 1);                               // Positioned (P)
</script>
<p>Zur Übersetzungszeit prüft <code>fast_io</code> per ADL lediglich zwei Fragen: Wie serialisiert jeder Wert (feste Reserve oder Zero-Copy-Slice) und was bietet das Ziel (rohe Pufferzeiger oder OS-Syscalls)? Nur exakt dieser schnellste Pfad wird instanziiert — ganz ohne Vtable.</p>

<h2 id="cdp-vs-cop">1. Warum CDP statt COP oder virtueller Streams?</h2>
<p>Klassische I/O-Bibliotheken basieren auf Vererbung (<code>std::basic_streambuf</code>, <code>std::ios_base</code>) oder objektorientierten Wrapper-Hierarchien (COP) und zahlen bei jedem Aufruf mit Vtable-Sprüngen, virtuellen Pro-Element-Aufrufen sowie global veränderlichen Format-Flags. <code>fast_io</code> setzt auf <strong>Concept-Driven Instantiation Programming (CDP)</strong> (<a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>):</p>
<ul>
  <li><strong>Konzeptprädikat &rarr; CPO-Auflösung &rarr; Optimale Instanziierung</strong>: C++20/26-Konzepte prüfen zur Compile-Zeit rein anhand gültiger ADL-Anpassungspunkte (<code>print_reserve_define</code>, <code>write_all_overflow_define</code>, <code>pread_all_bytes_define</code>), welche Fähigkeiten vorliegen, und instanziieren exakt den schnellsten Pfad.</li>
  <li><strong>Zeigerkonvergenz („往指针靠拢的模板“)</strong>: Geräte-Wrapper reduzieren sich via <code>*_ref_define</code> und Schicht-<code>static_cast</code> direkt auf Pufferzeiger <code>[begin, curr, end)</code> oder OS-Handles (fd / <code>HANDLE</code>) ohne Overhead in der heißen Schleife.</li>
  <li><strong>Zustandslose Wert-Formatierung</strong>: Formatoptionen stecken als reine Wert-Wrapper in <code>fast_io::mnp</code>, wodurch nebenläufige Ströme niemals über Format-Flags konkurrieren.</li>
</ul>

<h2 id="two-domains">2. Die zwei orthogonalen Domänen: Wert (V) vs. Gerät (D)</h2>
<p>Jede High-Level-Operation in <code>fast_io</code> verbindet Argumente der <strong>Wertdomäne (V)</strong> mit einem Endpunkt der <strong>Gerätedomäne (D)</strong> (oder erzeugt über <code>io::to</code> / <code>concat_std</code> direkt einen Zielwert):</p>
<table>
  <thead><tr><th>Domäne</th><th>Teilfamilien</th><th>Kernkonzepte</th><th>Aufgabe</th></tr></thead>
  <tbody>
    <tr><td><strong>Wertdomäne (<code>V</code>)</strong></td><td><code>V_out</code>, <code>V_in</code>, <code>V_str</code></td><td><code>reserve_printable</code>, <code>scatter_printable</code>, <code>context_scannable</code>, <code>strlike</code></td><td>Beschreibt allokationsfreies Serialisieren in Zeichenbereiche und zustandsbehaftetes Scannen über Puffer-Refills.</td></tr>
    <tr><td><strong>Gerätedomäne (<code>D</code>)</strong></td><td><code>S</code> (Stream), <code>P</code> (Positioned), <code>R</code> (Region)</td><td><code>stream_output_device</code>, <code>positioned_byte_output_device</code>, <code>region_byte_output_device</code></td><td>Definiert Cursor-Semantik (impliziter Cursor vs. expliziter Offset vs. begrenzter Bereich) und Transferprimitive.</td></tr>
  </tbody>
</table>

<h2 id="srp-four-ops">3. Architektur-Überblick: SRP &times; Vier Operationen &times; Drei Indikatoren</h2>
<p>Drei orthogonale Achsen kombinieren ohne <code>O(N&sup2;)</code>-Adapterexplosion (<a href="#/architecture">Architektur</a>):</p>
<ol>
  <li><strong>Drei Gerätesemantiken (SRP)</strong>: <a href="#/stream">Stream (<code>S</code>)</a> pflegt einen Cursor; <a href="#/positioned">Positioned (<code>P</code>)</a> nutzt einen expliziten <code>intfpos_t</code>-Byte-Offset; <a href="#/region">Region (<code>R</code>)</a> arbeitet strikt innerhalb <code>[0, size)</code> mit Vorab-Überlaufschutz.</li>
  <li><strong>Vier Kernoperationen</strong>: <a href="#/print">print</a> (<code>print</code>/<code>pprint</code>/<code>rprint</code>), <a href="#/scan">scan</a> (<code>scan</code>/<code>pscan</code>/<code>rscan</code>), <a href="#/to-concat">to &amp; concat</a> (<code>io::to</code>, <code>concat_std</code>, <code>concat_fast_io</code>) und <a href="#/transmit">transmit</a> (9-Wege-<code>xytransmit</code>-Matrix).</li>
  <li><strong>Drei Ausführungsindikatoren</strong>: <a href="#/sync-async"><code>mnp::async</code></a> (Beobachtungspunkt-DAG &amp; Completion Rings), <a href="#/parallel"><code>mnp::parallel*</code></a> (Work-Stealing-Pool &amp; Affinität) und <a href="#/transactional"><code>mnp::tx::*</code></a> (Atomarität, Torn-Safe, Flush-Barrieren) — frei kombinierbar unter <a href="#/composition">Komposition</a>.</li>
</ol>

<h2 id="interactive-concept-tree">4. Interaktiver Explorer: Konzept-Vererbungswald</h2>
<p>Erkunden Sie den Verfeinerungsbaum ausgehend von den zentralen Hubs (<code>hub:V</code>, <code>hub:S</code>, <code>hub:P</code>, <code>hub:R</code>). Klicken Sie auf beliebige Knoten für Template-Parameter, <code>requires</code>-Körper, Header-Quelle und erfüllende C++-Typen:</p>
<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:V","expandDepth":1,"publicOnly":true}'></div>

<h2 id="interactive-network-slice">5. 2-Hop-CPO-Nachbarschaft rund um <code>print</code></h2>
<p>Um diese Einführung schlank und reaktionsschnell zu halten, befindet sich der interaktive 1500+-Knoten-Graph auf der eigenen Seite <a href="#/cpo-network">CPO-Netz &amp; Zeigerkonvergenz</a>. Dort lassen sich alle Abhängigkeiten zwischen Wertkonzepten, SRP-Geräten und ADL-Hooks direkt durchklicken.</p>

<h2 id="interactive-print-dispatch">6. Interaktive Simulation: Optimale <code>print</code>-Strategiewahl</h2>
<p>Kombinieren und sortieren Sie Argumente, um live zu beobachten, wie CDP konstante <code>reserve_printable</code>-Obergrenzen in eine einzige Pufferprüfung verschmilzt (<a href="#/print-dispatch">Dispatch-Details</a>):</p>
<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="entry-api">7. CDP-Einstiegssignaturen &amp; Parameter-Vertrag</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Zentrale Einstiegspunkte:
// fast_io::io::print(dev, args...) -> void | task<void>
// fast_io::io::pprint(pos_dev, pos /* or off, sdir */, args...) -> intfpos_t | task<intfpos_t>
// fast_io::io::rprint(reg_dev, pos /* or off, sdir */, args...) -> std::size_t | task<std::size_t>
// fast_io::io::to<T>(args...) -> T
</script>
<div class="api-body">
  <p>Alle Einstiegspunkte normalisieren zuerst Indikatoren, überführen dann jeden Wert per <code>io_print_alias</code> / <code>io_print_forward</code> (<a class="src" data-src="include/fast_io_core_impl/alias.h" data-line="742">alias.h</a>) und wählen nach Konzept-Priorität die optimale Strategie.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>OutDev&amp;&amp;</code> (<code>stream_output_device</code> / <code>positioned_*</code> / <code>region_*</code>)</td><td>Ziel-Endpunkt aus Domäne D, optional umhüllt von <code>mnp::async</code> / <code>mnp::parallel*</code> / <code>mnp::tx::*</code>.</td><td>Entfällt beim reinen Wertkonstruktor <code>io::to&lt;T&gt;</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Startkoordinate (Ganzzahl, <code>mnp::fpos</code>, <code>beg</code>/<code>cur</code>/<code>end</code>; nur <code>beg</code>/<code>end</code> für <code>R</code>); ungültige aufgelöste Werte werfen sofort.</td><td>Bei cursorbehaftetem Stream <code>io::print</code> nicht vorhanden.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (druckbare Konzepte aus <code>V</code>)</td><td>Literale, Skalare, <code>mnp::*</code>-Views oder eigene Typen mit <code>reserve_printable</code> / <code>scatter_printable</code> / <code>printable</code>.</td><td>Leeres Pack erzeugt keine Bytes (<code>println</code> schreibt Newline).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> (Stream), End-Offset (<code>intfpos_t</code> bzw. <code>std::size_t</code>), erzeugtes <code>T</code> bei <code>io::to&lt;T&gt;</code> oder <code>task&lt;R&gt;</code> bei <code>mnp::async</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> <code>fast_io::error</code> bei OS-Fehlern oder Bereichsverletzung; Allokationsfehler bei <code>io::to</code>.</div>
</div>
</div>

<h2 id="compiled-example">8. Kompiliertes &amp; verifiziertes Zwei-Domänen-Beispiel</h2>
<p>Derselbe benutzerdefinierte Werttyp <code>demo::vec2i</code> aus Domäne <code>V</code> bedient unverändert <code>fast_io::concat_std</code> (Wert-Ziel), Region <code>io::rprint</code> und Positioned <code>io::pprint</code> inklusive <code>static_assert</code>-Nachweis. Zudem zeigt <code>io::to&lt;int&gt;(mnp::dec(-42))</code>, dass <code>to&lt;T&gt;</code> zunächst formatiert und anschließend in <code>T</code> <em>scannt</em> (da <code>io::to&lt;std::string&gt;</code> beim ersten Leerzeichen stoppt, nutzen Sie für ganze Strings mit Leerzeichen <code>concat_std</code> / <code>concat_fast_io</code> — siehe <a href="#/to-concat">to &amp; concat</a>):</p>
<script type="text/x-code" data-lang="cpp" data-title="Ein Typ aus Domäne V für V->T, R und P (C++26)">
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
<script type="text/x-code" data-lang="sh" data-title="Beobachtetes stdout (g++ 15.2 -std=c++26 -O2)">
str_out=V=[3:-9] hex=0xcafe parsed=-42 reg_end=19 p_end=19
</script>
`
});
