FIO.page('de', 'stream', {
  title: 'S · Stream-Semantik (Stream-E/A)',
  lead: 'Zustandsbehaftete sequenzielle E/A mit implizitem Cursor σ: Jeder Lese- oder Schreibaufruf rückt die geteilte Position weiter und normalisiert einmalig an der öffentlichen Schnittstelle in gepufferte, zusammenhängende, Scatter- oder Mutex-geschützte Beobachter.',
  badges: [
    { kind: 'layer-stream', text: 'S · Stream' },
    { kind: 'info', text: 'Impliziter Cursor σ' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-output">Ausgabe mit io::print</a> &middot; <a href="#/tut-files">Dateien öffnen &amp; verwalten</a></div>
<h2 id="cursor-state">1. Impliziter Cursor-Zustand (σ) &amp; Nicht-Kommutativität</h2>
<p>Im Zugriffsmodell <strong>Stream (S)</strong> übergeben Aufrufer keinen Byte-Offset. Stattdessen führt jeder Endpunkt einen impliziten sequenziellen Positionszustand <span class="math">σ</span> — entweder als explizite Zeiger im Benutzerspeicher (<code>begin_ptr</code> / <code>curr_ptr</code> / <code>end_ptr</code> in <a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>) oder als vom Betriebssystem verwalteter Datei-, Pipe- oder Socket-Cursor.</p>
<ul>
  <li><strong>Zustandsübergangsgesetz</strong>: Jeder Stream-Aufruf überführt <span class="math">(device, σ) → (result, σ + Δ)</span>. Nachfolgende Aufrufe setzen automatisch bei <span class="math">σ + Δ</span> fort.</li>
  <li><strong>Nicht-Kommutativität &amp; Datenwettläufe</strong>: Da <span class="math">σ</span> durch jede Operation verändert wird, konkurrieren zwei unsynchronisierte Threads beim Lesen oder Schreiben desselben Streams um <span class="math">σ</span> und können Teilbytes ineinander verschachteln. Für sperrfreien Parallelzugriff wechseln Sie zu expliziten <a href="#/positioned">Positioned (P)</a>-Offsets oder disjunkten <a href="#/region">Region (R)</a>-Ausschnitten.</li>
  <li><strong>Mutex-Serialisierung</strong>: Muss ein sequenzieller Stream gemeinsam genutzt werden (etwa ein geteiltes Protokoll), umhüllen Sie ihn mit <code>fast_io::basic_general_io_lockable_nonmovable</code> / <code>fast_io::basic_io_lockable</code> (z. B. <code>obuf_file_lockable</code>, <a class="src" data-src="include/fast_io_hosted/threads/mutex/impl.h" data-line="51">mutex/impl.h</a>). Jedes <code>io::print</code>, <code>io::scan</code> und <code>io::transmit</code> hält <code>stream_ref_decay_lock_guard</code> über den gesamten Datensatz.</li>
  <li><strong>Amortisation von Systemaufrufen durch Pufferung</strong>: Das Einwickeln eines OS-Handles in <code>fast_io::basic_io_buffer</code> (<code>ibuf_file</code>, <code>obuf_file</code>, <code>iobuf_file</code> in <a class="src" data-src="include/fast_io_device.h" data-line="62">fast_io_device.h</a>) erfüllt <code>has_obuffer_basic_operations</code> / <code>has_ibuffer_basic_operations</code>, verarbeitet kleine formatierte Felder direkt zwischen <code>curr_ptr</code> und <code>end_ptr</code> im Benutzerspeicher und leert den Puffer gebündelt.</li>
</ul>

<h2 id="stream-concepts">2. Stream-Konzepthierarchie &amp; Grenznormalisierung</h2>
<p>Jede Stream-Operation führt an der öffentlichen Grenze <strong>genau einmal</strong> eine Normalisierung über <code>operations::input_stream_ref</code>, <code>output_stream_ref</code> oder <code>io_stream_ref</code> (<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="390">refs/base.h</a>) durch, entleiht veränderliche Lvalues oder materialisiert Proxy-Prvalues einmalig und verteilt dann entlang des Fähigkeitsverbands:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Konzept</th><th>Header</th><th>Erforderliche Ausdrücke / Bedeutung</th></tr></thead>
  <tbody>
    <tr><td><code>io::input_device</code> / <code>output_device</code> / <code>device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="35">operation.h</a></td><td>Unterstützt <code>input_stream_ref_define(v)</code>, <code>output_stream_ref_define(v)</code> oder <code>io_stream_ref_define(v)</code> und liefert einen typisierten Beobachter mit <code>input_char_type</code> / <code>output_char_type</code>.</td></tr>
    <tr><td><code>io::stream_input_device</code> / <code>stream_output_device</code> / <code>stream_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a></td><td>Strikte S-Domänen-Prädikate, die prüfen, ob der normalisierte Beobachter ADL-Stream-Lese-/Schreiboperationen oder ibuffer-/obuffer-Basishooks anbietet.</td></tr>
    <tr><td><code>io::buffered_stream_input_device</code> / <code>buffered_stream_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="570">region_io.h</a></td><td>Verifiziert vollständige ADL-Cursor- plus Überlauf-/Unterlauf-Hooks (<code>ibuffer_begin/curr/end/set_curr/underflow</code> oder <code>obuffer_* + obuffer_overflow</code>, z. B. <code>ibuffer_view</code>, <code>obuffer_view</code>).</td></tr>
    <tr><td><code>borrowed_terminal_input</code> / <code>terminal_put_area</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="57">operation.h</a></td><td>Bescheinigt eine exakte terminale Speicherspanne ohne verstecktes Nachfüllen oder behebbaren Überlauf (z. B. <code>basic_ibuffer_view_ref</code>, <code>basic_obuffer_view_ref</code>).</td></tr>
    <tr><td><code>has_ibuffer_basic_operations</code> / <code>has_obuffer_basic_operations</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/input_stream.h" data-line="27">input_stream.h</a></td><td>CPO-seitige Lese-/Schreibbereichs-Cursor für <code>print_freestanding</code>, <code>scan_explicit</code> und <code>basic_io_buffer</code> (<code>obuf_file</code>, <code>ibuf_file</code>).</td></tr>
    <tr><td><code>readable</code> / <code>writable</code> / Scatter-CPOs</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="240">output_stream.h</a></td><td>Deckt typisierte und Byte-Primitive ab (<code>read_some_*</code>, <code>write_all_*</code>, <code>scatter_read_some_bytes_*</code>, <code>scatter_write_some_bytes_*</code>).</td></tr>
    <tr><td><code>has_complete_*_stream_mutex_protocol</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/mutex.h" data-line="437">mutex.h</a></td><td>Azyklischer Nachweis, dass <code>*_stream_mutex_ref_define</code> und <code>*_stream_unlocked_ref_define</code> paarweise zusammenpassen und den Zeichentyp bis zum entsperrten Endpunkt bewahren.</td></tr>
  </tbody>
</table>
</div>
<div class="callout note">
  <p class="callout-title">Hinweis zu <code>basic_io_buffer</code> vs. <code>buffered_stream_output_device</code></p>
  <p><code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="266">io_buffer/output.h</a>) stellt <code>obuffer_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code> zusammen mit <code>obuffer_minimum_size_flush_prepare_define</code> und <code>write_all_overflow_define</code> bereit — nicht aber zeichenweises <code>obuffer_overflow(o, ch)</code>. Daher erfüllt <code>obuf_file</code> <code>stream_output_device</code> und <code>has_obuffer_basic_operations</code>, während <code>obuffer_view</code> sowohl <code>stream_output_device</code> als auch <code>buffered_stream_output_device</code> erfüllt.</p>
</div>

<h2 id="interactive-spr">3. Interaktiver S · P · R-Explorer</h2>
<p>Wechseln Sie Operationen, aktivieren Sie <code>mnp::async</code> oder <code>mnp::tx::*</code> und beobachten Sie, wie der Cursor <span class="math">σ</span> bei aufeinanderfolgenden Stream-Aufrufen vorrückt:</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"println"}'></div>

<h2 id="api-reference">4. Vollständige Stream-API &amp; Parameterreferenz</h2>

<h3 id="api-print-scan">4.1 Hochsprachen-Stream-Fassaden (<code>io::print</code>, <code>io::println</code>, <code>io::perr</code>, <code>io::perrln</code>, <code>io::scan</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void println(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>. Formatiert und schreibt alle Argumente nacheinander und rückt den Ausgabecursor <span class="math">σ</span> weiter. <code>println</code> / <code>perrln</code> hängen innerhalb desselben Datensatzes bzw. derselben Sperre atomar einen Zeilenumbruch an.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>output_device</code> oder druckbare Nutzlast)</td><td>Expliziter Ausgabestream (z. B. <code>obuf_file&amp;</code>, <code>obuffer_view&amp;</code>, <code>obuf_file_lockable&amp;</code>). In Hosted-Builds schreiben <code>print</code>/<code>println</code> ohne Gerät auf <code>c_stdout()</code> und <code>perr</code>/<code>perrln</code> auf den nativen Standardfehlerstrom.</td><td>Durch <code>basic_output_operation_guard</code> geschützt; Abschlussmarkierung erst bei Erfolg.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (<code>printable</code>)</td><td>Null oder mehr formatierbare Werte oder Manipulatoren (<code>mnp::hex</code>, <code>mnp::width</code> usw.). Rohe Zeiger/C-Arrays ohne <code>mnp::os_c_str</code> werden zur Kompilierzeit abgelehnt.</td><td>Ein leeres Parameterpaket bei <code>println</code> gibt nur <code>'\n'</code> aus.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Synchron <code>void</code>; mit <code>mnp::async</code>-Wrapper <code>fast_io::async::task&lt;void&gt;</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft bei Schreibfehler des OS/Geräts <code>fast_io::error</code> (bzw. <code>std::error</code> unter <code>-fherbceptions</code>); bei Überschreiten einer <code>terminal_put_area</code>-Kapazität (wie <code>obuffer_view</code>) wird abgebrochen.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>. Parst Felder sequenziell ab dem aktuellen Eingabecursor <span class="math">σ</span> und rückt <span class="math">σ</span> genau um die verbrauchten Zeichen vor.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code> (<code>input_device</code> oder einlesbares Ziel)</td><td>Eingabestream-Objekt (<code>ibuffer_view&amp;</code>, <code>ibuf_file&amp;</code>, <code>iobuf_file&amp;</code>, <code>basic_itranscoder</code>). Wird in Hosted-Builds kein Gerät angegeben, liest <code>scan</code> von <code>c_stdin()</code>.</td><td>Cursor <span class="math">σ</span> rückt ausschließlich um vom Scanner konsumierte Zeichen vor.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (einlesbare Ziele / Manipulatoren)</td><td>Veränderliche Zielreferenzen (Ganzzahlen, Gleitkommazahlen, Zeichenketten, <code>mnp::line_get</code>, <code>mnp::skip</code> usw.).</td><td>Jedes Feld wird von links nach rechts geparst.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> (nicht <code>bool</code>). Mit <code>mnp::async</code> wird <code>fast_io::async::task&lt;void&gt;</code> zurückgegeben.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft <code>fast_io::parse_code::end_of_file</code> bei vorzeitigem Dateiende, <code>parse_code::invalid</code> bei Syntaxfehler oder <code>parse_code::overflow</code> bei Zahlenüberlauf (unter <code>-fherbceptions</code> als <code>std::parse_errc</code>).</div>
</div>
</div>

<h3 id="api-primitives">4.2 Primitive, Stream-Transfer &amp; Cursor-Steuerung</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename instmtype, std::integral char_type>
inline constexpr char_type *read_some(instmtype &&instm, char_type *first, char_type *last);
template <typename instmtype, std::integral char_type>
inline constexpr void read_all(instmtype &&instm, char_type *first, char_type *last);

template <typename outstmtype, std::integral char_type>
inline constexpr char_type const *write_some(outstmtype &&outstm, char_type const *first, char_type const *last);
template <typename outstmtype, std::integral char_type>
inline constexpr void write_all(outstmtype &&outstm, char_type const *first, char_type const *last);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/readimpl/ptrops.h" data-line="31">readimpl/ptrops.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/ptrops.h" data-line="31">writeimpl/ptrops.h</a>. Unformatierte typisierte, Byte- und Scatter-Primitive (<code>*_bytes</code>- und <code>scatter_*</code>-Varianten folgen demselben Muster).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>instm / outstm</td><td><code>input_device</code> / <code>output_device</code></td><td>Stream-Handle, das pro Aufruf einmal normalisiert wird; Mutex-Wrapper halten die Sperre für die gesamte Übertragung.</td><td>Es existieren ebenfalls <code>read_*_span</code> / <code>write_*_span</code>.</td></tr>
      <tr><td>first, last</td><td><code>char_type*</code> / <code>char_type const*</code> (oder <code>std::byte</code>)</td><td>Halboffener Speicherbereich <code>[first, last)</code> zum sequenziellen Lesen oder Schreiben ab Cursor <span class="math">σ</span>.</td><td>Bei <code>first == last</code> sofortige Rückkehr.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>*_some</code> liefert den Zeiger hinter das zuletzt übertragene Element (<code>first</code> signalisiert beim Lesen EOF); <code>*_all</code> liefert <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>read_all</code> wirft bei vorzeitigem EOF oder E/A-Fehler; <code>write_all</code> wirft bei Schreibfehler des Geräts.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> S-Transfers in fast_io::io
template <typename I, typename O>
inline constexpr auto transmit(I &&in, O &&out);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quellen: <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">async/operations.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>. Überträgt Rohbytes oder Elemente direkt vom Eingabe- in den Ausgabestream ohne Zwischenformatierung und nutzt bei Unterstützung Zero-Copy-Syscalls (<code>sendfile</code>, <code>splice</code>, <code>copy_file_range</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>in / in_s</td><td><code>stream_input_device</code></td><td>Quellstream, dessen Cursor <span class="math">σ_in</span> um die übertragenen Bytes vorrückt.</td><td>In <code>fast_io::io</code> gilt stets <strong>Eingabe zuerst</strong>.</td></tr>
      <tr><td>out / out_s</td><td><code>stream_output_device</code></td><td>Zielstream, dessen Cursor <span class="math">σ_out</span> um die übertragenen Bytes vorrückt.</td><td>Unterstützt <code>mnp::async</code> und <code>mnp::parallel</code>.</td></tr>
      <tr><td>bytes</td><td><code>std::uint_least64_t</code></td><td>Maximale Byteanzahl (<code>transmit_some</code>) oder exakt geforderte Byteanzahl (<code>transmit_all</code>).</td><td><code>transmit</code> liest bis zum logischen EOF.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::transmit_result{ .transmitted = count }</code> (asynchron <code>task&lt;transmit_result&gt;</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>transmit_all</code> wirft, wenn die Quelle vor Erreichen von <code>bytes</code> das EOF erreicht; E/A-Fehler werden als <code>fast_io::error</code> weitergereicht.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr void output_stream_buffer_flush(T &&t);

template <typename T>
inline constexpr fast_io::intfpos_t io_stream_seek_bytes(T &&t, fast_io::intfpos_t off, fast_io::seekdir skd);

template <typename T>
inline constexpr void io_stream_rewind_bytes(T &&t);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="850">seek.h</a>. Schreibt gepufferte Ausgaben in den darunterliegenden OS-Stream oder setzt den Stream-Cursor <span class="math">σ</span> explizit neu.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>output_stream_buffer_flush_dispatchable</code> / <code>io_stream_seek_bytes_dispatchable</code></td><td>Gepufferter Stream (<code>obuf_file</code>, <code>iobuf_file</code>, Lockable-Wrapper) für Flush; OS-Datei oder Beobachter für Byte-Seek.</td><td>Vor dem Wechsel von gepuffertem Schreiben auf Lesen zuerst flushen und dann <code>bf.handle</code> positionieren.</td></tr>
      <tr><td>off</td><td><code>fast_io::intfpos_t</code></td><td>Vorzeichenbehafteter Byte-Offset relativ zu <code>skd</code>.</td><td><code>0</code> mit <code>seekdir::cur</code> fragt das aktuelle <span class="math">σ</span> ab.</td></tr>
      <tr><td>skd</td><td><code>fast_io::seekdir</code></td><td>Bezugspunkt: <code>seekdir::beg</code>, <code>seekdir::cur</code> oder <code>seekdir::end</code>.</td><td><code>io_stream_rewind_bytes(t)</code> springt zu <code>0, seekdir::beg</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> bei Flush/Rewind; neue absolute Byteposition <code>intfpos_t</code> bei <code>io_stream_seek_bytes</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>fast_io::error</code>, falls der zugrundeliegende Flush oder <code>lseek</code> / <code>SetFilePointerEx</code> fehlschlägt (z. B. nicht-positionierbare Pipe).</div>
</div>
</div>

<h3 id="api-wrappers">4.3 Speicheransichten, gepufferte Streams, Dekoratoren &amp; Mutex-Wrapper</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral ch_type> struct basic_ibuffer_view;
template <std::integral ch_type> struct basic_obuffer_view;
template <typename handletype, typename iobuffertraits> class basic_io_buffer;
template <typename handletype, typename iobuffertraits, typename decoratorstp> class basic_io_deco_filter;
template <typename T, typename Mutex> struct basic_general_io_lockable_nonmovable; // Alias: basic_io_lockable<T>
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_deco_filter/io_deco_filter.h" data-line="7">io_deco_filter.h</a>, <a class="src" data-src="include/fast_io_core_impl/io_lockable.h" data-line="11">io_lockable.h</a>.</p>
  <table class="params">
    <thead><tr><th>Typ / Parameter</th><th>Aufbau / Konzept</th><th>Aufgabe &amp; Lebensdauervertrag</th><th>Übliche Aliase</th></tr></thead>
    <tbody>
      <tr><td><code>basic_ibuffer_view</code> / <code>basic_obuffer_view</code></td><td><code>{begin_ptr, curr_ptr, end_ptr}</code></td><td>Nicht-besitzender Cursor über Aufruferspeicher; null Allokationen, null Systemaufrufe. <code>obuffer_view::size()</code> liefert <code>curr_ptr - begin_ptr</code>.</td><td><code>ibuffer_view</code>, <code>obuffer_view</code>, <code>u8obuffer_view</code>, <code>padded_ibuffer_view</code>.</td></tr>
      <tr><td><code>basic_io_buffer</code></td><td>Besitzendes <code>handle</code> + Heap-Puffer</td><td>Ergänzt ein unteres Gerät um Benutzerraum-Ein-/Ausgabepuffer (Standard 128 KiB), bündelt kleine Zugriffe und leert beim Zerstören automatisch.</td><td><code>ibuf_file</code>, <code>obuf_file</code>, <code>iobuf_file</code>, <code>iobuf_pipe</code>.</td></tr>
      <tr><td><code>basic_io_deco_filter</code></td><td>Puffer + <code>decorators</code></td><td>Wendet Stream-Dekoratoren (z. B. Zeilenende-Konvertierung, Codecvt) direkt beim Nachfüllen/Leeren an.</td><td>Direkt konstruiert oder über <code>make_itranscoder</code> / <code>make_otranscoder</code>.</td></tr>
      <tr><td><code>basic_io_lockable&lt;T&gt;</code></td><td><code>T handle</code> + <code>native_mutex_movable mutex</code></td><td>Nicht-verschiebbarer Thread-synchronisierter Wrapper; über <code>io_stream_mutex_ref_define</code> &amp; <code>io_stream_unlocked_ref_define</code> laufen Operationen atomar ab.</td><td><code>obuf_file_lockable</code>, <code>ibuf_file_lockable</code>, <code>iobuf_file_lockable</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Wert- oder RAII-Handles, die <code>input_device</code> / <code>output_device</code> erfüllen.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Pufferallokation sowie Konstruktions- oder Flush-Fehler des Handles werfen <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="verified-example">5. Kompiliertes &amp; verifiziertes C++26-Beispiel</h2>
<p>Das folgende Programm wurde mit <code>g++ -std=c++26 -O2 -I include -pthread</code> kompiliert und ausgeführt. Es verifiziert das Cursor-Verhalten auf Speicheransichten, die EOF-Ausnahme von <code>io::scan</code>, gepuffertes S&rarr;S-<code>transmit</code> sowie die threadsichere Datensatz-Serialisierung über <code>obuf_file_lockable</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="stream_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_io_device<fast_io::native_file>);
static_assert(fast_io::buffered_stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::buffered_stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::input_device<fast_io::iobuf_file_lockable>);
static_assert(fast_io::io::output_device<fast_io::iobuf_file_lockable>);
static_assert(!fast_io::positioned_output_device<fast_io::obuffer_view>);
static_assert(!fast_io::region_output_device<fast_io::obuffer_view>);

int main()
{
    /* 1. Cursor-behaftete obuffer_view & ibuffer_view */
    char mem[64]{};
    fast_io::obuffer_view ob{mem, mem + sizeof(mem)};
    io::print(ob, "id=", 101);
    auto const sigma_after_1{ob.size()};
    io::println(ob, " ok=", 1);
    auto const sigma_after_2{ob.size()};

    char scan_buf[]{"101 202"};
    fast_io::ibuffer_view ib_nums{scan_buf, scan_buf + 7};
    std::uint_least64_t v1{}, v2{};
    io::scan(ib_nums, v1);
    auto const cursor_after_first{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};
    io::scan(ib_nums, v2);
    auto const cursor_after_second{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};

    bool caught_eof{};
    try
    {
        std::uint_least64_t extra{};
        io::scan(ib_nums, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
    }

    /* 2. Gepufferter Stream (iobuf_file) + S->S-transmit */
    fast_io::iobuf_file bf{fast_io::io_temp};
    io::print(bf, "alpha ");
    io::println(bf, 42);
    ops::output_stream_buffer_flush(bf);
    ops::io_stream_rewind_bytes(bf.handle);

    char out_mem[32]{};
    fast_io::obuffer_view tx_out{out_mem, out_mem + sizeof(out_mem)};
    auto const tx_res{io::transmit(bf, tx_out)};

    /* 3. Mutex-geschützter Stream für parallele Schreiber */
    fast_io::obuf_file_lockable locked_log{fast_io::io_temp};
    {
        std::jthread t1([&] { io::println(locked_log, "worker:", 111); });
        std::jthread t2([&] { io::println(locked_log, "worker:", 222); });
    }
    ops::output_stream_buffer_flush(locked_log);
    ops::io_stream_rewind_bytes(locked_log.handle.handle);
    char log_buf[64]{};
    fast_io::obuffer_view log_view{log_buf, log_buf + sizeof(log_buf)};
    auto const log_tx{io::transmit(locked_log.handle.handle, log_view)};

    io::println("sigma_1=", sigma_after_1, " sigma_2=", sigma_after_2,
                " text=", std::string_view(ob.cbegin(), ob.size() - 1));
    io::println("scan_v1=", v1, " cur1=", cursor_after_first,
                " scan_v2=", v2, " cur2=", cursor_after_second,
                " eof_thrown=", caught_eof);
    io::println("transmit_bytes=", tx_res.transmitted,
                " payload=", std::string_view(tx_out.cbegin(), tx_out.size() - 1));
    io::println("lockable_bytes=", log_tx.transmitted,
                " first_prefix=", std::string_view(log_view.cbegin(), 7));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ 15.2.0 -std=c++26 -O2)">
sigma_1=6 sigma_2=12 text=id=101 ok=1
scan_v1=101 cur1=3 scan_v2=202 cur2=7 eof_thrown=1
transmit_bytes=9 payload=alpha 42
lockable_bytes=22 first_prefix=worker:
</script>
`
});
