FIO.page('de', 'memory-file-anim', {
  title: 'Speicher-, Datei- & Puffer-Animation',
  lead: 'Verfolgen Sie Byte für Byte die RAM-Lese-/Schreibzeiger von fast_io (obuffer_begin / obuffer_curr / obuffer_end sowie ibuffer_*) zusammen mit Datei- und Regionsspeicher — inklusive Flush-Schwellenwerten, Cursor-Invarianz bei pprint, atomaren Regionsschranken und exaktem Scan-Verbrauch.',
  badges: [
    { kind: 'info', text: 'RAM-Zeiger × Datei-Bytes' },
    { kind: 'ok', text: 'Interaktives Byte-Labor' }
  ],
  html: String.raw`
<h2 id="buffer-pointers">1. Interne Pufferzeiger (<code>begin</code> / <code>curr</code> / <code>end</code>) &amp; Lazy Allocation</h2>
<p>Gepufferte Stream-Wrapper in <code>fast_io</code> wie <code>obuf_file</code>, <code>ibuf_file</code> und <code>iobuf_file</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>) verwalten drei zusammenhängende Zeiger in <code>basic_io_buffer_pointers&lt;Char&gt;</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/mode.h" data-line="65">mode.h</a>):</p>
<ul>
  <li><strong>Verzögerte Null-Initialisierung</strong>: Nach der Konstruktion gilt <code>buffer_begin == buffer_curr == buffer_end == nullptr</code> (<code>cap = 0</code>). Findet kein Zugriff statt, wird kein Heap-Puffer allokiert.</li>
  <li><strong>Ausgabe-Put-Bereich (<code>obuffer_begin</code> / <code>obuffer_curr</code> / <code>obuffer_end</code>)</strong>: Über ADL auf <code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h</a>) und <code>obuffer_view</code> (<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="269">buffer_view.h</a>) verfügbar. Solange <code>end - curr</code> ausreicht, schreibt die Formatierung direkt nach <code>*curr++</code> im RAM — mit <code>0</code> Syscalls bis zum Flush.</li>
  <li><strong>Flush-Schwellenwert</strong>: Übersteigt eine Ausgabe den freien Rest <code>obuffer_end - obuffer_curr</code> (oder gilt <code>curr == end</code>), schreibt <code>write_all_overflow_define</code> / <code>obuffer_minimum_size_flush_prepare_impl</code> den Bereich <code>[begin, curr)</code> via <code>write</code> / <code>writev</code> (<code>scatter_write_all_bytes_decay_dispatch</code>) auf das Medium, rückt den Datei-Cursor <span class="math">σ</span> vor und setzt <code>curr = begin</code> zurück.</li>
  <li><strong>Ungepufferter Vergleich (<code>print-unbuffered</code>)</strong>: Ein rohes <code>native_file</code> erfüllt <code>writable</code> ohne <code>obuffer</code>. <code>print_freestanding</code> formatiert mittels <code>print_reserve_define</code> in einen kleinen Stack-Puffer <code>stack_buf</code> und setzt sofort einen <code>write</code>-Syscall ab.</li>
</ul>

<h2 id="anim-buffered">2. Labor 1: Gepufferter RAM-Ausgabepuffer &amp; Flush-Schwelle</h2>
<p>Beobachten Sie, wie jedes Byte <code>obuffer_curr - obuffer_begin</code> im 8-Byte-RAM-Puffer erhöht und erst bei vollem Puffer per Syscall <span class="math">σ</span> vorrückt. Vergleichen Sie auch den Regler für die <strong>Puffergröße</strong> oder schalten Sie auf <code>print (ungepuffert)</code> um:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="anim-positioned">3. Labor 2: Positionierte Cursor-Invarianz &amp; Anker (<code>pprint</code>)</h2>
<p>Im Gegensatz zu sequenziellen Streams übergeben <a href="#/positioned">Positioned (P)</a>-Aufrufe (<code>io::pprint</code>, <code>io::pscan</code>) eine Byte-Koordinate <code>Pos</code> (Ganzzahl, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>) oder <code>(off, sdir)</code> über <code>emit_pprint_static_stack_fast_path</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2691">region/impl.h</a>) direkt an <code>pwrite</code>. Der Stream-Cursor <span class="math">σ = 4</span> bleibt strikt unverändert, während am aufgelösten Anker (z. B. <code>beg + 10</code>, <code>cur + 2</code>, <code>end - 6</code>) geschrieben wird; ungültige Offsets wie <code>beg - 1</code> werden vor jedem Syscall abgefangen:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"PATCH","offset":10,"anchor":"beg","bufSize":16}'></div>

<h2 id="anim-region-scan">4. Labore 3 &amp; 4: Regionsgrenzen (<code>rprint</code>) &amp; Eingabe-Scan (<code>scan</code>)</h2>
<p>Ein <a href="#/region">Region (R)</a>-Endpunkt (<code>oregion_view</code>, <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="358">region_view.h</a>) besitzt <strong>keinen</strong> <code>curr_ptr</code> und prüft mit <code>mnp::beg</code> / <code>mnp::end</code> (<code>cur</code> wird zur Compile-Zeit abgelehnt) streng gegen <code>[0, region_size)</code>. Schalten Sie bei Überlauf (oder positivem <code>end</code>-Offset) <code>mnp::tx::atomic_record</code> um und vergleichen Sie die gekappte Teilausgabe in <code>bounded_region_output_sink</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="1111">impl.h</a>) mit der 0-Dirty-Byte-Garantie von <code>rprint_tx_endpoint_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>):</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"DATA=98765","offset":8,"anchor":"beg","bufSize":16,"atomicRecord":true}'></div>

<p>Auf Eingabeseite überspringt <code>io::scan</code> führenden Leerraum innerhalb <code>[ibuffer_begin, ibuffer_curr, ibuffer_end)</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">input.h</a>), parst Ziffern zeichenweise und hält exakt <strong>vor</strong> dem Trennzeichen an. Wechseln Sie im Scan-Modell auf <code>P &middot; pscan</code> (mit <code>beg</code>/<code>cur</code>/<code>end</code>) oder <code>R &middot; rscan</code>, um zu prüfen, wie <code>positioned_scan_stream::exact_cursor_offset()</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="983">region/impl.h</a>) nur verbrauchte Bytes zurückgibt:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"scan","value":"  429 next","bufSize":16,"offset":0,"anchor":"beg"}'></div>

<h2 id="api-reference">5. Puffer-CPO-APIs &amp; Widget-Konfigurationsreferenz</h2>

<h3 id="api-buffer-cpos">5.1 Ausgabe- &amp; Eingabepuffer-CPOs (<code>obuffer_*</code>, <code>ibuffer_*</code>, <code>output_stream_buffer_flush</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Per ADL auf dem von output_stream_ref / input_stream_ref gelieferten Observer aufgelöst
Char       *obuffer_begin(Ref out) noexcept;
Char       *obuffer_curr(Ref out) noexcept;
Char       *obuffer_end(Ref out) noexcept;
void        obuffer_set_curr(Ref out, Char *ptr) noexcept;

Char const *ibuffer_begin(Ref in) noexcept;
Char const *ibuffer_curr(Ref in) noexcept;
Char const *ibuffer_end(Ref in) noexcept;
void        ibuffer_set_curr(Ref in, Char const *ptr) noexcept;

// Expliziter Flush in fast_io::operations (include/fast_io_core_impl/operations/seek.h L982)
template <typename T>
inline constexpr void fast_io::operations::output_stream_buffer_flush(T &&t);
</script>
<div class="api-body">
  <p>Header: <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">io_buffer/output.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">io_buffer/input.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="982">seek.h</a>. Verwendet von <code>print_freestanding</code>, <code>scan_explicit</code> und Diagnosen für <code>curr - begin</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td>Normalisierter Stream-Observer (<code>basic_io_buffer_ref</code>, <code>basic_*buffer_view_ref</code>)</td><td>Erzeugt durch <code>fast_io::operations::output_stream_ref(dev)</code> bzw. <code>input_stream_ref(dev)</code>.</td><td>Vor der ersten Operation sind bei <code>basic_io_buffer</code> alle drei Zeiger <code>nullptr</code>.</td></tr>
      <tr><td>ptr</td><td><code>Char*</code> / <code>Char const*</code></td><td>Neue Cursor-Position mit <code>begin &le; ptr &le; end</code>.</td><td><code>obuffer_set_curr</code> / <code>ibuffer_set_curr</code> verbuchen Fortschritt in O(1).</td></tr>
      <tr><td>t (flush)</td><td><code>output_device</code></td><td>Gepufferter Stream, dessen ausstehende Bytes <code>[obuffer_begin, obuffer_curr)</code> geschrieben werden.</td><td>No-Op falls <code>begin == curr</code>; setzt danach <code>curr = begin</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Zeigerabfragen liefern <code>Char*</code> / <code>Char const*</code> (<code>noexcept</code>); Setter und <code>output_stream_buffer_flush</code> liefern <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Zeiger-CPOs sind <code>noexcept</code>; <code>output_stream_buffer_flush</code> wirft <code>fast_io::error</code> bei Schreibfehlern.</div>
</div>
</div>

<h3 id="api-memory-anim-config">5.2 <code>memory-anim</code> <code>data-config</code> &amp; <code>FIO_MEMORY_ANIM_PURE</code></h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "mode": "print-buffered",
  "value": "FAST_IO=12345",
  "bufSize": 8,
  "offset": 0,
  "anchor": "beg",
  "atomicRecord": true
}
</script>
<div class="api-body">
  <p>Widget: <code>memory-anim</code> (<a class="src" data-src="documents/web/assets/js/widgets/memory-anim.js" data-line="1">memory-anim.js</a>). Reine Schrittberechnung exportiert auf <code>window.FIO_MEMORY_ANIM_PURE.buildMemoryAnimSteps(config)</code>.</p>
  <table class="params">
    <thead><tr><th>Schlüssel</th><th>Zulässige Werte</th><th>Beschreibung</th><th>Standard</th></tr></thead>
    <tbody>
      <tr><td>mode</td><td><code>"print-buffered"</code> | <code>"print-unbuffered"</code> | <code>"pprint"</code> | <code>"rprint"</code> | <code>"scan"</code></td><td>Wählt den Animationsmodus für Puffer, Position, Region oder Scan.</td><td><code>"print-buffered"</code></td></tr>
      <tr><td>value</td><td>String</td><td>Auszugebende Nutzlast (bzw. Eingabetext im <code>scan</code>-Modus).</td><td>Modusabhängig</td></tr>
      <tr><td>bufSize</td><td>Ganzzahl <code>4..32</code></td><td>RAM-Puffergröße, Stack-Limit, <code>region_size</code> oder Scan-Fensterbreite.</td><td><code>8</code> oder <code>16</code></td></tr>
      <tr><td>offset / anchor</td><td>Vorzeichenbehaftete Ganzzahl + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>Expliziter Offset &amp; Basisanker für <code>pprint</code>, <code>rprint</code> und <code>pscan</code>/<code>rscan</code> (<code>cur</code> in Region deaktiviert).</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>atomicRecord</td><td>Boolesch</td><td>Aktiviert <code>mnp::tx::atomic_record</code> (0 schmutzige Bytes bei Überlauf) in <code>rprint</code>.</td><td><code>true</code></td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe (Pure-Modell):</strong> <code>{ steps, summary: { ok, error, flushes, syscalls, sigmaInitial, sigmaFinal, endOffset, dirtyBytes, consumed, parsedValue, finalCurrDelta } }</code>.</div>
  <div class="throws"><strong>Simulierte Fallen:</strong> Negative <code>pprint</code>/<code>pscan</code>-Offsets melden <code>neg_offset</code>; <code>rprint</code>-Überläufe melden <code>overflow</code>; fehlerhafte Scans melden <code>invalid</code> / <code>end_of_file</code>.</div>
</div>
</div>

<h2 id="verified-cpp26">6. Kompiliertes &amp; verifiziertes C++26-Programm (reale Zeigerdifferenzen &amp; Dateipositionen)</h2>
<p>Dieses Programm wurde mit <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> übersetzt und ausgeführt. Es verwendet einen echten 8-Byte-<code>basic_io_buffer</code> und gibt reale <code>obuffer_curr - obuffer_begin</code>-Deltas, Dateipositionen (<code>io_stream_seek_bytes</code>), <code>pprint</code>-Cursor-Invarianz, <code>rprint</code>-Überläufe sowie <code>scan</code>/<code>pscan</code>-Fortschritte aus:</p>
<script type="text/x-code" data-lang="cpp" data-title="Verifizierte Pufferzeiger, pprint-Invarianz, rprint-Falle & Scan-Verbrauch (C++26)">
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;
namespace mnp = fast_io::mnp;

using tiny_obuf_traits = fast_io::basic_io_buffer_traits<
    fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_obuf_traits>;

static std::ptrdiff_t obuf_used(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_curr(ref) - fast_io::obuffer_begin(ref);
}

static std::ptrdiff_t obuf_cap(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_end(ref) - fast_io::obuffer_begin(ref);
}

int main()
{
    fast_io::native_file backing{fast_io::io_temp};
    {
        tiny_obuf ob{backing};
        io::println("init: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "ABC");
        io::println("after ABC: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "DEFG");
        io::println("after DEFG: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "HIJ");
        io::println("after HIJ (overflow flush): used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        ops::output_stream_buffer_flush(ob);
        io::println("after flush: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
    }

    char readback[16]{};
    ops::pread_all(backing, 0, readback, 10);
    io::println("disk_bytes=", std::string_view{readback, 10});

    fast_io::native_file pos_file{fast_io::io_temp};
    io::print(pos_file, "0123456789abcdef");
    ops::io_stream_seek_bytes(pos_file, 4, fast_io::seekdir::beg);
    auto sigma_before = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    auto end_off = io::pprint(pos_file, 10, "PATCH");
    auto sigma_after = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    char pos_buf[16]{};
    ops::pread_all(pos_file, 0, pos_buf, 16);
    io::println("pprint: sigma_before=", sigma_before, " sigma_after=", sigma_after,
                " end_off=", end_off, " file=", std::string_view{pos_buf, 16});

    char rbuf[12]{'#','#','#','#','#','#','#','#','#','#','#','#'};
    fast_io::oregion_view reg{rbuf, 12};
    auto r_ok = io::rprint(mnp::tx::atomic_record(reg), 2u, "OK=", 42);
    io::println("rprint ok: end=", r_ok, " mem=", std::string_view{rbuf, 12});
    bool atomic_threw = false;
    try { (void)io::rprint(mnp::tx::atomic_record(reg), 8u, "TOOLONG"); } catch (...) { atomic_threw = true; }
    io::println("rprint atomic overflow: threw=", atomic_threw, " mem=", std::string_view{rbuf, 12});
    bool raw_threw = false;
    try { (void)io::rprint(reg, 8u, "TOOLONG"); } catch (...) { raw_threw = true; }
    io::println("rprint raw overflow: threw=", raw_threw, " mem=", std::string_view{rbuf, 12});

    char const input_txt[] = "  429 next";
    fast_io::ibuffer_view ibv{input_txt, input_txt + 10};
    int parsed{};
    io::scan(ibv, parsed);
    auto ib_ref = ops::input_stream_ref(ibv);
    io::println("ibuffer scan: val=", parsed,
                " curr-begin=", fast_io::ibuffer_curr(ib_ref) - fast_io::ibuffer_begin(ib_ref),
                " rem=", std::string_view{fast_io::ibuffer_curr(ib_ref), fast_io::ibuffer_end(ib_ref)});

    fast_io::native_file scan_file{fast_io::io_temp};
    io::print(scan_file, std::string_view{input_txt, 10});
    ops::io_stream_seek_bytes(scan_file, 2, fast_io::seekdir::beg);
    int pval{};
    auto pend = io::pscan(scan_file, 0, pval);
    io::println("pscan: val=", pval, " next_off=", pend,
                " sigma_unchanged=", ops::io_stream_seek_bytes(scan_file, 0, fast_io::seekdir::cur));
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Gemessenes stdout (g++ 15.2 -std=c++26 -O2)">
init: used=0 cap=0 disk_pos=0
after ABC: used=3 cap=8 disk_pos=0
after DEFG: used=7 cap=8 disk_pos=0
after HIJ (overflow flush): used=3 cap=8 disk_pos=7
after flush: used=0 cap=8 disk_pos=10
disk_bytes=ABCDEFGHIJ
pprint: sigma_before=4 sigma_after=4 end_off=15 file=0123456789PATCHf
rprint ok: end=7 mem=##OK=42#####
rprint atomic overflow: threw=1 mem=##OK=42#####
rprint raw overflow: threw=1 mem=##OK=42#TOOL
ibuffer scan: val=429 curr-begin=5 rem= next
pscan: val=429 next_off=5 sigma_unchanged=2
</script>
`
});
