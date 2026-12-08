FIO.page('de', 'cpo-network', {
  title: 'CPO-Netz & Zeigerkonvergenz',
  lead: 'Wie fast_io 959 Konzepte und 524 ADL-Anpassungspunkte (CPOs) in einem einzigen Abhängigkeitsnetz verknüpft und wie zeigerkonvergierende Templates („往指针靠拢的模板“) Wrapper und sechs Dateischichten bis auf rohe char*- / std::byte*-Zeiger und einen einzelnen OS-Syscall reduzieren.',
  badges: [
    { kind: 'info', text: '1504 Knoten · 2313 Kanten' },
    { kind: 'ok', text: 'Zeigerkonvergenz' }
  ],
  html: String.raw`
<div class="callout note"><strong>Möchten Sie lediglich Dateien und Puffer nutzen?</strong> Schlagen Sie zuerst im Anwender-Leitfaden (<a href="#/quickstart">Schnellstart</a>, <a href="#/tut-output">Grundlegende Ausgabe</a>, <a href="#/buffers">Puffer &amp; Views</a>) nach. Diese Seite dokumentiert das interne CPO-Netz und die Zeigerkonvergenz für Bibliotheksentwickler.</div>

<p><strong>Das Problem:</strong> Wenn gepufferte Streams wie <code>obuf_file</code>, Observer-Views oder sechs Dateischichten übereinanderliegen, wie entgeht <code>fast_io</code> jeglichem Vtable-Overhead? Ein normaler Aufruf bleibt so kurz:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("x.log");
fast_io::io::println(out, "n=", 42);
</script>
<p>Der Compiler löst Wrapper entlang des ADL-CPO-Netzes Schicht für Schicht auf und kollabiert den Hot-Path direkt in rohe <code>[curr, end)</code>-Zeigerschreibvorgänge oder einen einzelnen Syscall.</p>

<h2 id="cpo-graph">1. Architektur des Konzept- und CPO-Netzes</h2>
<p>In <code>fast_io</code> erfolgt der Dispatch von Operationen (<code>print</code>, <code>scan</code>, <code>transmit</code>, <code>to</code>) weder über virtuelle Methodentabellen noch über monolithische Trait-Klassen. Stattdessen beschreibt jedes C++20-<code>concept</code> in seiner <code>requires</code>-Klausel freie Funktionen, die per Argument-Dependent Lookup (ADL) gefunden werden — sogenannte Customization Point Objects (CPOs). Ein vollständiger Scan über <a class="src" data-src="documents/web/tools/gen-concepts.mjs" data-line="1">gen-concepts.mjs</a> extrahiert <strong>1504 Knoten</strong> (959 Konzepte aus 961 Definitionen: 570 öffentlich, 389 interne <code>details</code>; 524 CPOs; 17 Domänen-/Schicht-Hubs; 4 Grundoperationen) und <strong>2313 gerichtete Kanten</strong>.</p>

<h3 id="cpo-kinds">1.1 CPO-Arten (<code>ck</code>) und Kantentypen</h3>
<p>Jeder CPO-Knoten besitzt eine Klassifikation <code>ck</code> sowie die aus den Headern ermittelte Definitionsanzahl <code>nd</code>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>CPO-Art (<code>ck</code>)</th><th>Namens- &amp; Lookup-Regel</th><th>Rolle im Konzeptnetz</th><th>Beispiele</th></tr></thead>
  <tbody>
    <tr>
      <td><code>define</code></td>
      <td><code>*_define</code>-Suffix, unqualifiziertes ADL</td>
      <td>Primäre Erweiterungs-Hooks für Nutzer- und Gerätetypen in Konzept-<code>requires</code>-Klauseln</td>
      <td><code>output_stream_ref_define</code>, <code>print_reserve_define</code>, <code>write_some_bytes_overflow_define</code></td>
    </tr>
    <tr>
      <td><code>adl</code></td>
      <td>Unqualifizierte ADL-Funktion ohne <code>_define</code></td>
      <td>Pufferzeiger-Zugriffe, Größenabfragen und Eigenschaftsmarker</td>
      <td><code>obuffer_begin</code>, <code>obuffer_curr</code>, <code>obuffer_end</code>, <code>obuffer_set_curr</code>, <code>print_reserve_size</code></td>
    </tr>
    <tr>
      <td><code>function</code></td>
      <td>Qualifizierter Hilfs- / Brückenaufruf</td>
      <td>Normalisierte Operationsbrücken in <code>fast_io::operations</code></td>
      <td><code>output_stream_ref</code>, <code>io_scan_alias</code></td>
    </tr>
  </tbody>
</table>
</div>
<p>Die 2313 Kanten gliedern sich in fünf Relationstypen: <code>refines</code> (390 Top-Level-Konjunktive), <code>uses</code> (853 interne Konzeptreferenzen), <code>requires_cpo</code> (679 Konzept-zu-CPO-Forderungen), <code>op_domain</code> (47 Hub-/Operationsbindungen) und <code>layer</code> (344 Schicht-Wurzelkanten). Siehe auch <a href="#/concept-tree">Der Konzeptbaum</a> und <a href="#/custom-types">Objekte konzeptkonform machen</a>.</p>

<h2 id="pointer-convergence">2. Zeigerkonvergenz („往指针靠拢的模板“)</h2>
<p>Die zentrale Performance-Invariante von <code>fast_io</code> ist <strong>Zeigerkonvergenz</strong>: Unabhängig von der Schachtelungstiefe hoher Wrapper baut der statische Dispatch alle Abstraktionsschichten in zwei Schritten ab, bis im Hot-Path nur noch rohe Zeiger (<code>char_type*</code> bzw. <code>::std::byte const*</code>) bewegt werden:</p>
<ol class="steps">
  <li><strong>Grenzprojektion (<code>output_stream_ref</code>):</strong> Am öffentlichen Einstieg <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h:26789</a> ruft <code>basic_output_operation_guard</code> genau einmal <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">operations::output_stream_ref</a> auf. Dateibesitzer oder Puffer-Wrapper zerfallen über <code>output_stream_ref_define</code> / <code>io_stream_ref_define</code> in einen nicht-besitzenden Observer oder <code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer_ref.h" data-line="112">io_buffer_ref.h:112</a>).</li>
  <li><strong>Zeigertripel-Put-Area (<code>has_obuffer_basic_operations</code>):</strong> In <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">operations/refs/output_stream.h:47</a> stellen gepufferte Streams vier Inline-CPOs für rohe Zeiger bereit: <code>obuffer_begin</code>, <code>obuffer_curr</code>, <code>obuffer_end</code> und <code>obuffer_set_curr</code>.</li>
  <li><strong>Fast-Path-Direktschreiben vs. Cold Overflow:</strong> Passt die Reservegröße in <code>end - curr</code>, schreibt <code>print_reserve_define</code> direkt an <code>curr</code> und setzt <code>obuffer_set_curr</code> ohne jeden Syscall (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4543">print_freestanding.h:4543</a>). Erst bei Überlauf verzweigt der Code in <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">write_all_overflow_define</a> und <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/basis.h" data-line="513">write_all_bytes_cold_impl</a>.</li>
  <li><strong>Unterstes Byte-Zeiger-Syscall-Blatt:</strong> Typisierte Zeichenbereiche werden zu <code>::std::byte const* [first, last)</code> umgedeutet und enden in <code>write_some_bytes_overflow_define</code> als direkter OS-Systemaufruf (<a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="31">posix/common.h:31</a>).</li>
</ol>

<script type="text/x-code" data-lang="cpp" data-title="Zeigerkonvergierender Fast-Path vs. Cold-Overflow">
// 1. Hot Path (include/fast_io_core_impl/operations/printimpl/print_freestanding.h:4543-4582)
char_type *bcurr{obuffer_curr(outstm)};
char_type *bend{obuffer_end(outstm)};
bool fits{size <= print_obuffer_remaining_size<char_type, output>(bcurr, bend)};
if (fits) [[likely]]
{
    bcurr = print_reserve_define(io_reserve_type<char_type, value_type>, bcurr, t);
    obuffer_set_curr(outstm, bcurr); // 0 Syscalls; reine Register-Zeigerarithmetik
}

// 2. Cold Overflow Path (include/fast_io_core_impl/operations/writeimpl/basis.h:526-547)
while ((first = write_some_bytes_overflow_define(outsm, first, last)) != last) { ... }
</script>

<h3 id="six-file-layers">2.1 Die sechs Dateischichten &amp; <code>static_cast</code> zum <code>io_observer</code></h3>
<p>Jedes gehostete Datei-Handle folgt einer klaren sechsstufigen Hierarchie: <code>filebuf_file</code> &rarr; <code>c_file</code> &rarr; <code>posix_file</code> &rarr; <code>win32_file</code> &rarr; <code>nt_file</code> &rarr; <code>wine_file</code> (siehe <a href="#/device-layers">Die sechs Dateischichten</a>). Besitz wird nach oben verschoben, während jede Schicht explizite <code>static_cast</code>-Operatoren abwärts in tiefere <code>*_io_observer</code> anbietet (<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39</a>, <a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="633">c/impl.h:633</a>, <a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501</a>, <a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>, <a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="678">nt.h:678</a>, <a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="15">wine.h:15</a>).</p>

<h3 id="fast-vs-overflow">2.2 Interaktive Animation der Zeigerkonvergenz</h3>
<p>Verfolgen Sie Schritt für Schritt alle fünf Szenarien — <code>obuf_file</code>, ungepuffertes <code>native_file</code>, <code>oregion_view</code> (0 Syscalls), <code>c_file</code> (<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>) und <code>io::to&lt;std::string&gt;</code> — und variieren Sie Nutzlast sowie Pufferfreiraum, um den Wechsel zwischen Fast-Path und Overflow live zu beobachten:</p>
<div class="fio-widget" data-widget="decay-flow" data-config='{"scenario":"obuf","bufferFree":16}'></div>

<h2 id="full-explorer">3. Interaktiver Gesamt-Explorer des Konzept-CPO-Netzes</h2>
<p>Der folgende Canvas2D-Explorer zeichnet <strong>alle 1504 Knoten und 2313 Kanten</strong> mittels deterministischem Barnes-Hut-Quadtree-Kraftlayout. Filtern Sie nach Schicht, Knotenart (<code>hub &gt; op &gt; concept &gt; cpo</code>), Sichtbarkeit (interne <code>details</code>-Knoten werden abgeblendet) oder Kantentyp; ein Klick hebt die k-hop-Nachbarschaft hervor und öffnet Template-Parameter, <code>requires</code>-Ausdruck, Header-Link und anklickbare Nachbarlisten.</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"height":580}'></div>

<h2 id="print-neighborhood">4. Fokussierte 2-Hop-Nachbarschaft von <code>op:print</code></h2>
<p>Dieselbe Gesamtstruktur, vorab auf <code>op:print</code> mit <code>hops: 2</code> fokussiert. Man erkennt unmittelbar, wie <code>op:print</code> die Wertkonzepte (<code>printable</code>, <code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>precise_reserve_printable</code>, <code>scatter_printable</code>, <code>context_printable</code>) über <code>op_domain</code> mit den SRP-Ausgabegeräten (<code>stream_output_device</code>, <code>positioned_output_device</code>, <code>region_output_device</code>) und ihren CPOs verbindet:</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"focus":"print","hops":2,"height":440}'></div>

<h2 id="cpo-reference">5. Vollständige CPO- &amp; <code>*_define</code>-Referenz</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
    requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<T>)
inline constexpr decltype(auto) output_stream_ref(T &&t);
// ADL-Hook auf T: output_stream_ref_define(T &&t) oder io_stream_ref_define(T &&t)
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">base.h:432</a>. Normalisiert beliebige Ausgabehandles genau einmal an der öffentlichen Schnittstelle.</p>
  <table class="params">
    <thead><tr><th>Parameter / Hook</th><th>Typ / Konzept</th><th>Bedeutung &amp; Vertrag</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>has_output_or_io_stream_ref_define</code>)</td><td>Zu projizierender Stream-Besitzer, Wrapper oder Observer.</td><td>Rückgabetyp muss <code>output_char_type</code> definieren.</td></tr>
      <tr><td>output_stream_ref_define</td><td>ADL-CPO (<code>ck=define</code>)</td><td>Liefert einen nicht-cv Lvalue-Observer (geborgt) oder einen Prvalue-Proxy (einmal materialisiert).</td><td>Muss <code>storable_output_stream_ref_result</code> erfüllen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Normalisierte Observer-Lvalue-Referenz oder einmalig erzeugter Proxy-Wert.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Bedingtes <code>noexcept(output_stream_ref_nothrow&lt;T&gt;)</code>; wirft nur bei werfendem Hook oder Proxy-Move.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
char_type *obuffer_begin(T out) noexcept;
char_type *obuffer_curr(T out) noexcept;
char_type *obuffer_end(T out) noexcept;
void obuffer_set_curr(T out, char_type *ptr) noexcept;
</script>
<div class="api-body">
  <p>Konzept: <code>fast_io::operations::decay::defines::has_obuffer_basic_operations</code> (<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h:47</a>). Implementiert von <code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h:274</a>), <code>c_io_observer_unlocked</code> (<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>) und <code>io_strlike_reference_wrapper</code> (<a class="src" data-src="include/fast_io_core_impl/operations/strlike_reference_wrapper.h" data-line="186">strlike_reference_wrapper.h:186</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter / CPO</th><th>Typ</th><th>Bedeutung &amp; Invariante</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>Normalisierter Observer <code>T</code></td><td>Observer mit zusammenhängender Put-Area <code>[begin, end)</code> und Cursor <code>curr</code>.</td><td>Garantiert <code>begin &lt;= curr &lt;= end</code>.</td></tr>
      <tr><td>ptr</td><td><code>output_char_type*</code></td><td>Aktualisierter Cursor für <code>obuffer_set_curr(out, ptr)</code> nach direktem Speicherschreiben.</td><td>Reine Zeigerzuweisung ohne jede E/A.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>begin/curr/end</code> liefern exakte <code>output_char_type*</code>-Zeiger; <code>obuffer_set_curr</code> gibt <code>void</code> zurück.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Bei allen eingebauten Puffer- und String-Adaptern <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void write_all_overflow_define(T out, char_type const *first, char_type const *last);
std::byte const *write_some_bytes_overflow_define(T out, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h:103-110</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">io_buffer/output.h:222</a> und <a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="98">posix/common.h:98</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Bedeutung &amp; gültiger Bereich</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>Normalisierter Observer <code>T</code></td><td>Gepufferter Observer (<code>write_all_overflow_define</code>) oder OS-Handle-Observer (<code>write_some_bytes_overflow_define</code>).</td><td>Nur bei Pufferüberlauf oder ungepuffertem Dispatch aufgerufen.</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code> / <code>std::byte const*</code></td><td>Halboffener Bereich <code>[first, last)</code> zum Schreiben nach dem Leeren gepufferter Daten.</td><td>Bei <code>first == last</code> werden 0 Bytes geschrieben.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>write_all_overflow_define</code> liefert <code>void</code>; <code>write_some_bytes_overflow_define</code> liefert den Zeiger hinter die geschriebenen Bytes.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft Plattformfehler (z. B. <code>fast_io::posix_error</code> / <code>win32_error</code>) bei OS-Schreibfehlern.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
constexpr std::size_t print_reserve_size(io_reserve_type_t<char_type, T>) noexcept;

template <std::integral char_type>
constexpr char_type *print_reserve_define(io_reserve_type_t<char_type, T>, char_type *iter, T val);
</script>
<div class="api-body">
  <p>Konzept: <code>fast_io::reserve_printable&lt;char_type, T&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="510">operation.h:510</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Bedeutung &amp; Vertrag</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>io_reserve_type&lt;C,T&gt;</td><td><code>io_reserve_type_t&lt;char_type, T&gt;</code></td><td>ADL-Tag zur Auswahl von Zeichen- und Werttyp.</td><td><code>print_reserve_size</code> muss konstant <code>&gt; 0</code> und <code>&lt; PTRDIFF_MAX</code> sein.</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>Zielzeiger mit mindestens <code>print_reserve_size</code> freien Elementen.</td><td>Zeigt oft direkt in einen <code>obuffer</code> oder <code>oregion_view</code>.</td></tr>
      <tr><td>val</td><td><code>T</code></td><td>Direkt nach <code>[iter, iter + size)</code> zu formatierender Wert.</td><td>Gibt den Endzeiger ohne Null-Terminator zurück.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>print_reserve_size</code> liefert statische Obergrenze <code>std::size_t</code>; <code>print_reserve_define</code> liefert den aktualisierten Zeiger.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Für Ganzzahlen, Zeiger und die meisten eigenen Typen <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
constexpr std::size_t region_size_define(basic_oregion_view<Val> v) noexcept;
constexpr Val *region_output_data_define(basic_oregion_view<Val> v) noexcept;
</script>
<div class="api-body">
  <p>Konzept: <code>fast_io::io::contiguous_output_region</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="476">region_io.h:476</a>, <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="456">region_view.h:456</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Bedeutung &amp; Invariante</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>v</td><td><code>basic_oregion_view&lt;Val&gt;</code></td><td>Nicht-besitzendes begrenztes Speicherfenster <code>[begin_ptr, end_ptr)</code>.</td><td>Kein Puffer, kein Heap, null OS-Syscalls.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>region_size_define</code> liefert die Bytekapazität (<code>std::size_t</code>); <code>region_output_data_define</code> den Basiszeiger <code>Val*</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Beide CPOs sind strikt <code>noexcept</code>; Bereichsüberschreitungen in <code>io::rprint</code> werfen vor dem Schreiben.</div>
</div>
</div>

<h2 id="verified-cpp">6. Kompiliertes &amp; verifiziertes C++26-CPO-Beispiel</h2>
<p>Das folgende eigenständige Programm implementiert einen benutzerdefinierten <code>reserve_printable</code>-Typ (<code>demo::cpo_point</code>) sowie ein eigenes gepuffertes Gerät (<code>demo::tiny_put_sink</code>) mit <code>output_stream_ref_define</code>, <code>obuffer_begin/curr/end/set_curr</code>, <code>obuffer_overflow</code> und <code>write_all_overflow_define</code> und testet Fast-Path, Overflow, <code>oregion_view</code> (0 Syscalls) sowie <code>io::to&lt;std::string&gt;</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="cpo_pointer_convergence_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace demo
{

struct cpo_point { int x{}; int y{}; };

template <::std::integral char_type>
inline constexpr ::std::size_t print_reserve_size(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>) noexcept
{
    constexpr ::std::size_t int_bound{
        ::fast_io::print_reserve_size(::fast_io::io_reserve_type<char_type, int>)};
    return 3u + 2u * int_bound;
}

template <::std::integral char_type>
inline constexpr char_type *print_reserve_define(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>,
    char_type *iter, cpo_point pt) noexcept
{
    *iter++ = static_cast<char_type>('(');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.x);
    *iter++ = static_cast<char_type>(',');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.y);
    *iter++ = static_cast<char_type>(')');
    return iter;
}

struct tiny_put_sink
{
    ::std::array<char, 8> buf{};
    char *curr{buf.data()};
    ::std::string committed;
    ::std::size_t overflow_flushes{};
};

struct tiny_put_sink_ref
{
    using output_char_type = char;
    tiny_put_sink *sink{};
};

inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink &s) noexcept { return {&s}; }
inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink_ref r) noexcept { return r; }
inline constexpr char *obuffer_begin(tiny_put_sink_ref r) noexcept { return r.sink->buf.data(); }
inline constexpr char *obuffer_curr(tiny_put_sink_ref r) noexcept { return r.sink->curr; }
inline constexpr char *obuffer_end(tiny_put_sink_ref r) noexcept { return r.sink->buf.data() + r.sink->buf.size(); }
inline constexpr void obuffer_set_curr(tiny_put_sink_ref r, char *p) noexcept { r.sink->curr = p; }

inline void write_all_overflow_define(tiny_put_sink_ref r, char const *first, char const *last)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
    if (first != last) s->committed.append(first, static_cast<::std::size_t>(last - first));
    ++s->overflow_flushes;
}

inline void obuffer_overflow(tiny_put_sink_ref r, char ch) { write_all_overflow_define(r, &ch, &ch + 1); }

inline void output_stream_buffer_flush_define(tiny_put_sink_ref r)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
}

} // namespace demo

static_assert(::fast_io::reserve_printable<char, demo::cpo_point>);
static_assert(::fast_io::io::buffered_stream_output_device<demo::tiny_put_sink>);

int main()
{
    demo::tiny_put_sink sink;
    ::fast_io::io::print(sink, demo::cpo_point{3, 4}); // Fast Path im 8-Byte-Puffer
    auto const buffered_after_fast{static_cast<::std::size_t>(sink.curr - sink.buf.data())};
    auto const flushes_after_fast{sink.overflow_flushes};

    ::fast_io::io::print(sink, demo::cpo_point{100, 200}); // Löst write_all_overflow_define aus
    ::fast_io::operations::output_stream_buffer_flush(sink);

    char reg_buf[24]{};
    ::fast_io::oregion_view reg{reg_buf};
    auto const reg_end{::fast_io::io::rprint(reg, 0u, "R:", demo::cpo_point{7, 9})};
    auto const str_val{::fast_io::io::to<::std::string>("TO:", demo::cpo_point{1, 2})};

    ::fast_io::io::println(
        "fast_buffered=", buffered_after_fast,
        " fast_flushes=", flushes_after_fast,
        " total_flushes=", sink.overflow_flushes,
        " sink=\"", sink.committed, "\"",
        " region_end=", reg_end,
        " region=\"", ::std::string_view(reg_buf, reg_end), "\"",
        " to=\"", str_val, "\"");
}
</script>
<script type="text/x-code" data-lang="text" data-title="Verifizierte Ausgabe (g++ -std=c++26 -O2 -I include -pthread)">
fast_buffered=5 fast_flushes=0 total_flushes=1 sink="(3,4)(100,200)" region_end=7 region="R:(7,9)" to="TO:(1,2)"
</script>
`
});
