FIO.page('de', 'print-dispatch', {
  title: 'Wie das optimale print gewählt wird',
  lead: 'Wie fast_io variadische io::print-Aufrufe zur Compile-Zeit durch Sicherheitsprüfungen, Konstantenfaltung, Single-Pass-Decay, Reserve-Fusion, Put-Area-Schreiben, Scatter-Koaleszenz und begrenzte Regionen routet.',
  badges: [
    { kind: 'info', text: 'Zero-Overhead Compile-Time-Dispatch' },
    { kind: 'ok', text: 'Fusionierte Put-Area- & Scatter-Pläne' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie möchten lediglich Werte und Zahlen ausgeben?</strong> Schlagen Sie zuerst im Anwender-Leitfaden (<a href="#/tut-output">Grundlegende Ausgabe</a>, <a href="#/tut-format">Formatierung</a>) nach. Diese Seite erklärt den internen Compile-Time-Dispatcher für Pufferfusion und Sicherheitschecks.</div>

<p><strong>Warum benötigt dieser gemischte Aufruf weder Heap-Speicher noch vier einzelne Systemaufrufe?</strong></p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("trace.log");
fast_io::io::println(out, "id=", 42, " flags=", fast_io::mnp::hex(0xffu), TagId{7});
</script>
<p>Der Compiler addiert die statischen Obergrenzen von <code>"id="</code> (3B), <code>int</code> (max. 11B), <code>mnp::hex</code> (max. 8B) und <code>TagId</code> (max. 16B) zu 38B, prüft per einer Zeigersubtraktion auf Platz in der Put-Area und weist rohe <code>char const*</code> bereits vorab per <code>static_assert</code> ab.</p>

<h2 id="safety-gate">1. Sicherheitsprüfung &amp; Single-Pass-Alias-Decay</h2>
<p>Noch bevor ein Gerätepuffer berührt wird, erzwingt <a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="70">io_print_source.h</a> (Zeilen <code>70</code> und <code>124</code>) per <code>has_raw_print_arg</code> ein <code>static_assert</code> gegen rohe <code>char</code>-, <code>char const*</code>- und Zeigertypen. So werden versehentliche numerische Zeichenausgaben oder Zeiger-C-String-Verwechslungen ausgeschlossen; explizite Absicht wird über <code>mnp::chvw</code>, <code>mnp::os_c_str</code> oder <code>mnp::pointervw</code> ausgedrückt (siehe <a href="#/manipulators">Manipulator-Algebra</a>).</p>

<p>Anschließend prüft <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26762">print_freestanding.h:26762</a> die schnelle Ganzzahl-Eingangstür (<code>print_freestanding_fixed_integral_manip_entry_available</code> für bis zu 32 Ganzzahl-Manipulatoren auf <code>direct_obuffer_copy_safe</code>-Zielen). Reguläre Aufrufe erhalten einen <code>basic_output_operation_guard</code> (L26789), durchlaufen das Compile-Zeit-Konstanten-Gate (<code>L26040–26329</code>) und erreichen <code>print_freestanding_decay_unforwarded</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="20435">L20435</a>):</p>

<script type="text/x-code" data-lang="cpp">
// Einmalige Normalisierung in print_freestanding_decay_unforwarded (L20435, L20470):
//   io_print_forward<char_type>(io_print_alias(arg))
//   "hello"          -> static_scatter_t<char, 5>   (reserve_printable = 5B, static_scatter = true)
//   42 (int)         -> scalar_manip_t<..., int>    (reserve_printable = 11B, precise = true)
//   3.14 (double)    -> scalar_manip_t<..., double> (reserve_printable = 27B, precise = true)
//   std::string_view -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::os_c_str(p) -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::chvw('a')   -> chvw_t<char>                (reserve_printable = 1B, static_precise = true)
</script>

<h2 id="priority-ladder">2. Compile-Time-Prioritätsleiter des Dispatches</h2>
<p>Nach dem Decay übernimmt <code>print_freestanding_decay_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18702">print_freestanding.h:18702</a>) und wählt jeden Pfad per <code>if constexpr</code> ohne virtuelle Aufrufe.</p>

<h3 id="record-level">2.1 Schnelleingänge auf Datensatzebene (Zeilen 18702–18914)</h3>
<table>
  <thead><tr><th>Rang</th><th>Prädikat / Einstieg</th><th>Gewählte Aktion</th><th>Quelle</th></tr></thead>
  <tbody>
    <tr><td>1</td><td><code>!line &amp;&amp; sizeof...(Args) == 0</code></td><td>Sofortige Rückkehr ohne Arbeit (<code>print_freestanding_empty_run</code>).</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18704">L18704</a></td></tr>
    <tr><td>2</td><td><code>has_output_or_io_stream_mutex_ref_define</code></td><td>Einmaliges Sperren des Mutex für den gesamten Datensatz und Weiterleitung auf entsperrten Stream.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18710">L18710</a></td></tr>
    <tr><td>3</td><td><code>status_print_define&lt;line&gt;</code></td><td>Übergabe des gesamten Datensatzes an einen gerätespezifischen Hook.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18755">L18755</a></td></tr>
    <tr><td>4</td><td><code>sizeof...(Args) == 0</code> (Zeilenmodus)</td><td>Einzelnes <code>'\n'</code> über <code>char_put_decay_dispatch</code>.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18760">L18760</a></td></tr>
    <tr><td>5</td><td>Semantische Knoten (<code>pack</code> / <code>cond</code> / <code>width</code>)</td><td>Ausführung über linearen Emitter (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_semantic_linear.h" data-line="994">print_semantic_linear.h:994</a>).</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18770">L18770</a></td></tr>
    <tr><td>6</td><td>Gestufte / statische Reserve- / Laufzeit-Scatter-Pläne</td><td>Prüft <code>curr + static_bound &lt;= end</code> oder vorgefertigte Fast-Entries.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18777">L18777–18900</a></td></tr>
    <tr><td>7</td><td>Fallback zu <code>print_freestanding_decay_no_pack</code></td><td>Erkennt heiße Einzel-Dezimalwerte (L12569) und verzweigt auf gepuffert vs. ungepuffert.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12513">L12513</a></td></tr>
  </tbody>
</table>

<h3 id="single-leaf">2.2 Blatt-Priorität für Einzelargumente (Zeilen 4351–4939)</h3>
<p>In <code>print_control_single</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4351">print_freestanding.h:4351</a>) gelten folgende Prüfungen strikt von oben nach unten:</p>
<ol>
  <li><code>!line &amp;&amp; print_output_retains_static_scatter</code> (<code>L4362</code>): unveränderliche Rodata-Slices direkt per <code>write_all_decay_dispatch</code>.</li>
  <li><code>scatter_printable_for</code> (<code>L4381</code>): <code>print_scatter_define</code> liefert <code>{base, len}</code> ohne Kopie.</li>
  <li><code>reserve_printable</code> (<code>L4492</code>): addiert Compile-Zeit-Grenzen <code>print_reserve_size</code>; schreibt in <code>[curr, end)</code> oder Stackpuffer + <code>write_all</code>.</li>
  <li><code>direct_printable_to</code> + Puffer-Präferenz (<code>L4650</code>) und Fast-Entries (<code>L4668, L4677</code>).</li>
  <li><code>dynamic_reserve_printable</code> (<code>L4703</code>): ermittelt Laufzeit-Obergrenze <code>print_reserve_size(tag, val)</code>.</li>
  <li><code>reserve_scatters_printable</code> (<code>L4756</code>): begrenzte Deskriptor-Arrays plus kleiner Reservepuffer (<code>L3786</code>).</li>
  <li><code>context_printable</code> (<code>L4761</code>): schleift <code>print_context_define</code> über Pufferfenster bis <code>done == true</code>.</li>
  <li><code>single_pass_staging_printable</code> (<code>L4901</code>) &rarr; <code>print_define</code> (<code>L4914</code>) &rarr; <code>io_null_t</code> (<code>L4924</code>) &rarr; <code>static_assert</code> (<code>L4932</code>).</li>
</ol>

<h2 id="buffered-vs-unbuffered">3. Gepufferte Put-Area vs. Ungepufferte Scatter-Koaleszenz</h2>
<p>In <code>print_freestanding_decay_no_pack</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12578">L12578</a>) gelangen gepufferte Streams mit <code>has_obuffer_basic_operations</code> (<code>obuf_file_ref</code>, <code>obuffer_view</code>, <code>c_file_unlocked</code>) in <code>print_controls_buffer_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="9011">L9011</a>), während ungepufferte Handles (<code>native_file</code>, <code>posix_file</code>) zu <code>print_controls_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="8536">L8536</a>) gehen:</p>
<ul>
  <li><strong>Gepuffert (<code>obuf_file</code> / <code>obuffer_view</code>)</strong>: <code>find_continuous_scatters_n</code> und <code>print_buffered_mixed_put_area_try</code> (<code>L9082, L7077</code>) prüfen <code>reserveBound + scatter.len &lt;= end - curr</code>. Bei Treffer schreiben alle Argumente direkt in den Rohpuffer <code>CharT*</code> mit nur einem <code>curr</code>-Commit (<strong>0 Syscalls</strong>). Reicht der Platz bei reinen Reserve-Läufen nicht, flusht <code>obuffer_minimum_size_flush_prepare_define</code> (<code>L766, L9160</code>) einmalig und schreibt dann in-place.</li>
  <li><strong>Ungepuffert (<code>native_file</code> / <code>posix_file</code>)</strong>: Reine Reserve-Läufe formatieren alle Argumente in einen gemeinsamen Stackpuffer und setzen genau ein <code>write_all</code> ab (<code>L8741</code>). Gemischte Literale/<code>string_view</code> + Zahlen rufen <code>print_controls_scatters_reserve</code> (<code>L8136</code>) auf: sie bauen ein <code>io_scatter_t[]</code> auf dem Stack und koaleszieren Gesamtdaten &le; 512 Bytes nach Satz 11 (<a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/scatter.h" data-line="207">writeimpl/scatter.h:207</a>) in ein einziges <code>write</code>, sonst in ein vektorisiertes <code>writev</code>.</li>
</ul>

<h3 id="api-print-freestanding">API: <code>operations::print_freestanding</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool line, typename output, typename... Args>
inline constexpr void print_freestanding(output outstm, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26758">print_freestanding.h:26758</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>line</td><td><code>bool</code></td><td>Fügt bei <code>true</code> atomar ein Zeilenende im Zeichentyp des Streams am Ende des Blocks an.</td><td><code>false</code> für <code>print</code>, <code>true</code> für <code>println</code>.</td></tr>
      <tr><td>outstm</td><td><code>output</code></td><td>Zerfallener Stream-Observer oder Puffer-Handle mit <code>output_device</code> / <code>has_output_or_io_stream_ref_define</code>.</td><td>Durch <code>basic_output_operation_guard</code> geschützt.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Druckbare Werte/Manipulatoren nach <code>!has_raw_print_arg</code> und <code>io_print_alias</code> + <code>io_print_forward</code>.</td><td>Ohne Heap-Allokation auf Fast Paths.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>void</code>. Alle Puffer-Commits bzw. OS-Schreibvorgänge sind bei Rückkehr abgeschlossen.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Fehlern des zugrunde liegenden Schreib- oder Flush-Aufrufs.</div>
</div>
</div>

<h2 id="region-and-to">4. Kontiguierliche Regionen (<code>oregion_view</code>) &amp; <code>io::to&lt;std::string&gt;</code></h2>
<p>Speicherregionen besitzen keinen internen Schreibzeiger; Aufrufer übergeben <code>fast_io::io::rprint</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>) entweder eine Koordinate <code>pos</code> (Index, <code>fast_io::fpos</code> oder <code>mnp::beg</code> / <code>mnp::end</code>; <code>mnp::cur</code> wird zur Compile-Zeit abgelehnt) oder <code>(off, sdir)</code>. <code>rprint_region_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2926">L2926</a>) löst sie per <code>resolve_region_offset</code> auf, prüft <code>offset &lt;= rsize</code> und versucht <code>try_rprint_direct_contiguous</code> (<code>L2652</code>): passt die Worst-Case-Grenze, wird direkt nach <code>raw_base + offset</code> geschrieben. Ist die statische Obergrenze größer als der Restplatz (z. B. 11B-Grenze bei <code>int</code> gegen 6B Rest, Ausgabe <code>"42"</code> = 2B), springt der kalte Pfad <code>rprint_bounded_contiguous_cold_impl</code> (<code>L2909</code>) ein und wirft erst bei echtem Überlauf <code>parse_code::overflow</code>.</p>

<p>Zudem leitet <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2716">to.h:2716</a> einzelne leerzeichenfreie Fragmente für <code>std::string</code> direkt an <code>concat</code> weiter; mehrere Argumente oder Whitespace durchlaufen die Pipeline <code>inplace_to_decay</code> (<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2642">to.h:2642,2664</a>).</p>

<h3 id="api-rprint">API: <code>io::rprint</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, typename Off, typename Anchor, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code></td><td>Begrenztes Regions-Ausgabeziel (z. B. <code>fast_io::basic_oregion_view&lt;char&gt;</code>, <code>fast_io::oregion_view</code>).</td><td>Zustandsloser View ohne internen Cursor.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> / <code>(Off, Anchor)</code></td><td>Startkoordinate in <code>reg</code> (Ganzzahl, <code>fpos</code>, <code>mnp::beg</code> oder nicht-positives <code>mnp::end</code>).</td><td><code>seek_cur</code> ist ungültig; negative oder überlaufende Koordinaten werfen.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Druckbare Werte oder Manipulatoren.</td><td>Passende Reserve-Summe nutzt direktes Schreiben ohne Syscall.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>std::size_t</code> — aufgelöster Endindex (<code>resolved_offset + written</code>) in Elementen.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> (<code>parse_code::overflow</code> / <code>parse_code::invalid</code>) bei Verlassen von <code>[0, size]</code>.</div>
</div>
</div>

<h2 id="interactive">5. Interaktiver Print-Dispatch-Simulator</h2>
<p>Nachdem Sicherheitsprüfung, Prioritätsleiter und Pufferfusion eingeführt sind, können Sie unten Argumente kombinieren, Zielgeräte (<code>obuf_file</code>, <code>native_file</code>, <code>oregion_view</code>, <code>io::to&lt;std::string&gt;</code>) wechseln und den freien Pufferplatz direkt variieren:</p>

<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="compiled-example">6. Verifiziertes C++26-Beispiel: Eigene Printable-Protokolle</h2>
<p>Dieses eigenständige Programm implementiert <code>reserve_printable</code> (<code>TagId</code>), <code>scatter_printable</code> (<code>SliceView</code>) sowie <code>print_define</code> (<code>Point2D</code>) und schreibt in ein <code>basic_oregion_view&lt;char&gt;</code>, ein <code>obuffer_view</code> und per <code>io::to&lt;std::string&gt;</code> (getestet mit <code>g++ -std=c++26 -O2 -I include -pthread</code>):</p>

<script type="text/x-code" data-lang="cpp">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

struct TagId { int code{}; };
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, TagId>) noexcept {
  return 16;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, TagId>, char* iter, TagId v) noexcept {
  *iter++ = '#';
  return fast_io::print_reserve_define(fast_io::io_reserve_type<char, int>, iter, v.code);
}

struct SliceView { std::string_view text{}; };
inline constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(
    fast_io::io_reserve_type_t<char, SliceView>, SliceView v) noexcept {
  return {v.text.data(), v.text.size()};
}

struct Point2D { int x{}; int y{}; };
template <typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char, Point2D>, Output out, Point2D p) {
  fast_io::operations::print_freestanding<false>(out, "(", p.x, ",", p.y, ")");
}

int main() {
  std::array<char, 64> reg_buf{};
  fast_io::basic_oregion_view<char> reg{reg_buf.data(), reg_buf.data() + reg_buf.size()};
  std::size_t written = fast_io::io::rprint(reg, 0, "hello", 42, fast_io::mnp::hex(255u), TagId{7});
  std::string_view reg_sv{reg_buf.data(), written};

  std::array<char, 64> obuf_backing{};
  fast_io::obuffer_view obuf{obuf_backing.data(), obuf_backing.data() + obuf_backing.size()};
  fast_io::io::print(obuf, SliceView{"[vec]"}, Point2D{3, 4});
  std::string_view obuf_sv{obuf.begin_ptr, static_cast<std::size_t>(obuf.curr_ptr - obuf.begin_ptr)};

  auto hex_str = fast_io::io::to<std::string>(fast_io::mnp::hex(0x2aU));
  fast_io::io::println("region(", written, ")=", reg_sv, " obuf=", obuf_sv, " to=", hex_str);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
region(11)=hello42ff#7 obuf=[vec](3,4) to=2a
</script>

<p>Weiterführend: <a href="#/custom-types">Objekte konzeptkonform machen</a> und <a href="#/cpo-network">CPO-Netz &amp; Zeigerkonvergenz</a>.</p>
`
});
