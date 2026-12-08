FIO.page('de', 'playground', {
  title: 'SRP- & Konzept-Spielwiese',
  lead: 'Kombinieren Sie eigene Operanden, Format-Manipulatoren (mnp::hex, mnp::fixed, mnp::left), Stream-/Positioned-/Region-Endpunkte sowie Async-/Parallel-/Transaktionsindikatoren und beobachten Sie CDP-Konzeptprüfung, C++26-Codegen, Ausführungsspur, Bytegitter und exakte Rückgabewerte live.',
  badges: [
    { kind: 'info', text: 'Full-Stack CDP + SRP' },
    { kind: 'ok', text: '5 synchronisierte Panels' }
  ],
  html: String.raw`
<h2 id="interactive-sandbox">1. Interaktive Full-Stack CDP- &amp; SRP-Spielwiese</h2>
<p>Diese interaktive Spielwiese bildet die gesamte Kette aus <a href="#/architecture">Concept-Driven Instantiation Programming (CDP)</a> und der <strong>S &middot; P &middot; R</strong>-Zugriffssemantik ab. Wählen Sie eine Voreinstellung oder bearbeiten Sie Argumente, Formatierer, Gerätetypen, Puffer-/Regionskapazität, Offsets und orthogonale <a href="#/composition">Ausführungsindikatoren</a> (<code>mnp::async</code>, <code>mnp::parallel</code>, <code>mnp::tx::*</code>), um fünf synchronisierte Ausgabebereiche in Echtzeit zu verfolgen:</p>
<ul>
  <li><strong>Panel 1 &mdash; CDP-Konzeptklassifikation</strong>: bestimmt die Operandenkonzepte (<code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>scatter_printable</code>, <code>contiguous_scannable</code>), Endpunktkonzepte (<code>stream_output_device</code>, <code>positioned_byte_output_device</code>, <code>region_byte_output_device</code>) sowie kanonisierte Wrapper-Typen und meldet Inkompatibilitäten sofort.</li>
  <li><strong>Panel 2 &mdash; Live C++26-Codegenerierung</strong>: erzeugt gültigen C++26-Code auf Basis von <code>fast_io::io</code>, <code>fast_io::mnp</code>, <code>fast_io::parallel</code> und <code>fast_io::async</code> inklusive Zeilenhervorhebung.</li>
  <li><strong>Panel 3 &mdash; Schrittweise Ausführungsspur</strong>: zeigt Normalisierung, Work-Stealing-Shards und Präfixsummen, Bereichs- und Ausrichtungsprüfungen, Async-Beobachtungspunkte <span class="math">(P, &lt;)</span> und Sync-Barrieren.</li>
  <li><strong>Panel 4 &mdash; Speicher- &amp; Datei-Bytegitter</strong>: visualisiert reale formatierte UTF-8/ASCII-Bytes an ihren exakten Offsets und stellt den 0-Byte-Rollback von <code>mnp::tx::atomic_record</code> dem ungeschützten Grenzabbruch gegenüber.</li>
  <li><strong>Panel 5 &mdash; Exakter C++-Rückgabewert</strong>: zeigt den exakten statischen Rückgabetyp (<code>void</code>, <code>intfpos_t</code>, <code>std::size_t</code>, <code>std::string</code>, <code>fast_io::transmit_result</code> oder <code>async::task&lt;R&gt;</code>) sowie den Laufzeitwert oder die ausgelöste Ausnahme.</li>
</ul>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"region-parallel-atomic"}'></div>

<h2 id="guided-scenarios">2. Geführte Szenarien über S / P / R &amp; Indikatoren</h2>
<p>Testen Sie alle Dimensionen der <code>fast_io</code>-Architekturmatrix über die sechs Preset-Schaltflächen oder per eigener Parameterwahl:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Preset-Schlüssel</th><th>Modell &amp; Operation</th><th>Endpunkt &amp; Formatierer</th><th>Indikatoren</th><th>Beobachtete Eigenschaft</th></tr></thead>
  <tbody>
    <tr><td><code>stream-print</code></td><td><code>S</code> &middot; <code>print</code></td><td><code>obuf_file</code>, <code>"id="</code> + <code>mnp::hex(255)</code></td><td>Keine (synchroner Fast-Path)</td><td><code>reserve_printable</code> schreibt <code>"id=ff"</code> in den RAM-<code>obuffer</code>; Cursor <span class="math">σ = 5</span>, Rückgabe <code>void</code>.</td></tr>
    <tr><td><code>positioned-async-dsync</code></td><td><code>P</code> &middot; <code>print</code></td><td><code>native_file</code>, <code>offset = 4</code>, <code>"WAL="</code> + <code>mnp::hexupper(4096)</code></td><td><code>mnp::async</code> + <code>mnp::tx::dsync</code></td><td>Liefert <code>async::task&lt;intfpos_t&gt;</code>; nach <span class="math">(P, &lt;)</span>-Ring-Submit mit <code>RWF_DSYNC</code> liefert <code>.get()</code> <code>12</code> bei unverändertem <span class="math">σ</span>.</td></tr>
    <tr><td><code>region-parallel-atomic</code></td><td><code>R</code> &middot; <code>print</code></td><td><code>oregion_view</code> (24 B), <code>mnp::left("NODE=", 8, '_')</code> + <code>mnp::fixed(3.14159, 2)</code></td><td><code>mnp::parallel(pool)</code> + <code>mnp::tx::atomic_record</code></td><td><code>dynamic_reserve_printable</code>-Operanden werden parallel formatiert, per Präfixsumme in <code>[0..12)</code> platziert und atomar gegen Überlauf geschützt.</td></tr>
    <tr><td><code>scan-parse</code></td><td><code>P</code> &middot; <code>scan</code></td><td><code>native_file</code>, <code>offset = 2</code>, <code>mnp::hex0x_get(val)</code> auf <code>"  0x2a next"</code></td><td>Synchroner <code>positioned_scan_stream</code></td><td>Trotz Vorab-Fenster wird exakt der verbrauchte Endoffset <code>6</code> (<code>val = 42</code>) gemeldet, ohne <span class="math">σ</span> zu verändern.</td></tr>
    <tr><td><code>to-string</code></td><td>Wert &middot; <code>to</code></td><td><code>std::string</code>-Ziel, <code>"0x"</code> + <code>mnp::hexupper(255)</code></td><td>Keine (reiner Wert-Morphismus)</td><td>Erzeugt direkt <code>"0xFF"</code>; mit Leerzeichen wird der Unterschied zwischen <code>io::to&lt;std::string&gt;</code> (Tokenisierung) und <code>concat_std</code> sichtbar.</td></tr>
    <tr><td><code>transmit-sr</code></td><td><code>S &rarr; R</code> &middot; <code>transmit</code></td><td><code>ibuffer_view</code> &rarr; <code>oregion_view</code> (24 B) ab <code>offset = 4</code></td><td><code>mnp::tx::atomic_record</code></td><td><code>io::srtransmit</code> kopiert 16 Bytes nach <code>[4, 20)</code> und liefert <code>transmit_result{16}</code>; unter 20 B Kapazität erfolgt atomarer Abbruch.</td></tr>
  </tbody>
</table>
</div>

<h2 id="concept-manipulators">3. Konzeptklassifikation der Argumente &amp; Manipulatoren</h2>
<p>Jedes Argument an <code>io::print</code>, <code>io::pprint</code>, <code>io::rprint</code>, <code>io::to</code> oder <code>concat_std</code> wird zur Compile-Zeit über die Konzepte in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> klassifiziert:</p>
<ul>
  <li><strong><code>reserve_printable&lt;Char, T&gt;</code></strong>: liefert eine statische Compile-Zeit-Obergrenze via <code>print_reserve_size(io_reserve_type&lt;Char, T&gt;)</code> (Ganzzahlen, <code>mnp::hex</code>, <code>mnp::hexupper</code>, einparametriges <code>mnp::fixed(x)</code>) und ermöglicht Stack-Fast-Paths in <code>pprint</code> sowie Zero-Copy in <code>rprint</code>.</li>
  <li><strong><code>dynamic_reserve_printable&lt;Char, T&gt;</code></strong>: berechnet die Obergrenze laufzeitabhängig über <code>print_reserve_size(tag, val)</code> — eingesetzt bei <code>mnp::left(s, width, fill)</code> (<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="1548">width.h</a>) und <code>mnp::fixed(x, prec)</code> (<a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="3340">floating/impl.h</a>).</li>
  <li><strong><code>scatter_printable&lt;Char, T&gt;</code> &amp; <code>compiler_constant_printable</code></strong>: exponieren direkte Zeiger-Längen-Deskriptoren (<code>std::string_view</code>, Stringliterale) ohne Zwischenpuffer.</li>
  <li><strong><code>contiguous_scannable</code> &amp; <code>context_scannable</code></strong>: treiben <code>io::scan</code>, <code>io::pscan</code>, <code>io::rscan</code> sowie <code>io::to&lt;T&gt;</code> an (inklusive <code>int</code>, <code>mnp::hex_get</code>, <code>mnp::hex0x_get</code> in <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6155">sto_contiguous.h</a> und <code>std::string</code>).</li>
</ul>

<h2 id="api-reference">4. API-, Parameter- &amp; Widget-Referenz</h2>

<h3 id="api-facade-matrix">4.1 Zentrale SRP-Fassaden (<code>print</code> / <code>scan</code> / <code>to</code> / <code>transmit</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Stream (S), Positioned (P), Region (R), Value (V), and Cross-Model Transfer
void               fast_io::io::print(OutS &&out, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(OutP &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);
std::size_t        fast_io::io::rprint(OutR &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);

void               fast_io::io::scan(InS &&in, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(InP &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);
std::size_t        fast_io::io::rscan(InR &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);

T                  fast_io::io::to<T>(Args &&...args);
std::string        fast_io::concat_std(Args &&...args);
transmit_result    fast_io::io::srtransmit(InS &&in, OutR &&out, Pos out_pos = 0u /* or Off, Anchor */);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code> (<code>concat_std</code> in <code>fast_io</code>). Quellen: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a>. Mit <code>mnp::async</code> wird der Rückgabetyp zu <code>fast_io::async::task&lt;R&gt;</code> gehoben.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td><code>stream_*</code> / <code>positioned_byte_*</code> / <code>region_byte_*</code></td><td>Endpunkt passend zu S/P/R, optional dekoriert mit <code>mnp::async</code>, <code>mnp::parallel</code> und <code>mnp::tx::*</code>.</td><td>Konzeptfehler werden bereits zur Compile-Zeit abgewiesen.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Koordinate &amp; Anker für Positioned (<code>beg</code>/<code>cur</code>/<code>end</code>; aufgelöst &ge; 0) oder Region (nur <code>beg</code>/<code>end</code>; <code>mnp::cur</code> abgelehnt).</td><td>Lässt jeden Stream-Cursor <span class="math">σ</span> unberührt.</td></tr>
      <tr><td>args... / targets...</td><td><code>printable</code> / <code>scannable</code></td><td>Werte oder Manipulatoren (<code>mnp::hex</code>, <code>mnp::hexupper</code>, <code>mnp::fixed</code>, <code>mnp::left</code>, <code>mnp::hex_get</code>, <code>mnp::hex0x_get</code>).</td><td>Strikte Auswertung von links nach rechts in allen Modellen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> (S), <code>fast_io::intfpos_t</code> (P), <code>std::size_t</code> (R), <code>T</code> / <code>std::string</code> (<code>to</code>/<code>concat_std</code>) oder <code>fast_io::transmit_result</code> (<code>*transmit</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>parse_code::invalid</code> (negative aufgelöste Koordinate oder Scan-Syntaxfehler), <code>parse_code::overflow</code> (R-Überlauf oder Zahlenüberlauf), <code>parse_code::end_of_file</code> (EOF beim Scan) oder <code>fast_io::error</code> (z. B. <code>R end(+n)</code>).</div>
</div>
</div>

<h3 id="api-widget-config">4.2 Playground <code>data-config</code> &amp; Preset-Referenz</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "preset": "region-parallel-atomic",
  "model": "region",
  "op": "print",
  "device": "oregion_view",
  "bufCap": 24,
  "offset": 0,
  "anchor": "beg",
  "parallel": true,
  "poolSize": 4,
  "txAtomic": true
}
</script>
<div class="api-body">
  <p>Widget: <code>playground</code> (<a class="src" data-src="documents/web/assets/js/widgets/playground.js" data-line="1">playground.js</a>). Reine Kernfunktionen sind unter <code>window.FIO_PLAYGROUND_PURE</code> exportiert (<code>classify</code>, <code>codegen</code>, <code>simulate</code>, <code>formatArgValue</code>).</p>
  <table class="params">
    <thead><tr><th>Konfig-Schlüssel</th><th>Zulässige Werte</th><th>Beschreibung</th><th>Standard</th></tr></thead>
    <tbody>
      <tr><td>preset</td><td><code>stream-print</code>, <code>positioned-async-dsync</code>, <code>region-parallel-atomic</code>, <code>scan-parse</code>, <code>to-string</code>, <code>transmit-sr</code></td><td>Lädt eine vollständige Preset-Konfiguration in alle fünf Panels.</td><td><code>"region-parallel-atomic"</code></td></tr>
      <tr><td>model / dstModel</td><td><code>"stream"</code> | <code>"positioned"</code> | <code>"region"</code></td><td>Zugriffssemantik (sowie Zielmodell bei <code>transmit</code>).</td><td><code>"region"</code></td></tr>
      <tr><td>op</td><td><code>"print"</code> | <code>"scan"</code> | <code>"to"</code> | <code>"transmit"</code></td><td>Wählt eine der vier Grundoperationen.</td><td><code>"print"</code></td></tr>
      <tr><td>device</td><td><code>"obuf_file"</code> | <code>"native_file"</code> | <code>"oregion_view"</code> | <code>"std::string"</code></td><td>Geräte- oder Werttyp für den CDP-Konzeptklassifizierer.</td><td><code>"oregion_view"</code></td></tr>
      <tr><td>offset / anchor</td><td>Vorzeichenbehaftete Ganzzahl + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>Offset &amp; Anker über <code>mnp::beg</code>/<code>cur</code>/<code>end</code> (<code>cur</code> für Region deaktiviert).</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>async / parallel / tx*</td><td>Boolesche Flags + <code>poolSize</code> (1..16) + <code>txDurability</code></td><td>Schaltet <code>mnp::async</code>, <code>mnp::parallel</code>, <code>tx::atomic_record</code>, <code>tx::torn_safe</code> und Sync-Modi.</td><td>Preset-abhängig</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Pure Exports:</strong> <code>FIO_PLAYGROUND_PURE.classify(cfg)</code>, <code>codegen(cfg)</code> und <code>simulate(cfg)</code> arbeiten deterministisch in der Node-VM wie im Browser.</div>
  <div class="throws"><strong>Diagnose:</strong> Inkompatible Geräte/Modell-Kombinationen oder ungültige Formatierer-Eingaben melden explizit <code>compatible = false</code> mit der verletzten Konzeptursache.</div>
</div>
</div>

<h2 id="verified-cpp26">5. Kompiliertes &amp; verifiziertes C++26-Mehr-Szenarien-Programm</h2>
<p>Alle Szenario-Presets kompilieren fehlerfrei mit <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> und liefern exakt die von der Spielwiese berechneten Offsets, Strings und Übertragungsgrößen:</p>
<script type="text/x-code" data-lang="cpp" data-title="Verifizierte Playground-Presets (g++ 15.2 -std=c++26)">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
    fast_io::native_file nf{fast_io::io_temp};
    auto p2 = io::pprint(mnp::async(mnp::tx::dsync(nf)), 4, "WAL=", mnp::hexupper(4096)).get();
    io::println("p2 end_off=", p2);

    par::work_stealing_pool pool{4};
    char buf[24]{};
    fast_io::oregion_view reg{buf, sizeof(buf)};
    auto p3 = io::rprint(mnp::parallel(pool, mnp::tx::atomic_record(reg)), 0u,
                         mnp::left("NODE=", 8, '_'), mnp::fixed(3.14159, 2));
    io::println("p3 end_off=", p3, " data=", std::string_view{buf, p3});

    fast_io::native_file sf{fast_io::io_temp};
    io::print(sf, "  0x2a next");
    std::uint_least32_t x{};
    auto p4 = io::pscan(sf, 2, mnp::hex0x_get(x));
    io::println("p4 x=", x, " next_off=", p4);

    auto p5 = io::to<std::string>("0x", mnp::hexupper(255));
    io::println("p5 s=", p5);

    char const src[] = "STREAM_TO_REGION";
    fast_io::ibuffer_view in_s{src, src + 16};
    char dst[24]{};
    fast_io::oregion_view out_r{dst, sizeof(dst)};
    auto p6 = io::srtransmit(in_s, mnp::tx::atomic_record(out_r), 4u);
    io::println("p6 transmitted=", p6.transmitted);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Gemessenes stdout (g++ 15.2 -std=c++26 -O2)">
p2 end_off=12
p3 end_off=12 data=NODE=___3.14
p4 x=42 next_off=6
p5 s=0xFF
p6 transmitted=16
</script>
<p>Weiter geht es im <a href="#/memory-file-anim">Speicher-, Datei- &amp; Puffer-Animationslabor</a> mit der Byte-für-Byte-Verfolgung von Pufferzeigern und Datei-/Regionsmutationen.</p>
`
});
