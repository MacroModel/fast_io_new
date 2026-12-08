FIO.page('de', 'architecture', {
  title: 'Architektur: SRP × Vier Operationen × Indikatoren',
  lead: 'Wie fast_io zwei disjunkte Domänen (Werte vs. Geräte), drei Zugriffssemantiken (Stream, Positioned, Region), vier Grundoperationen (print, scan, to, transmit) und drei orthogonale Ausführungsindikatoren (async, parallel, tx) verbindet.',
  badges: [
    { kind: 'info', text: 'SRP-Dreisemantik' },
    { kind: 'ok', text: 'Orthogonale Algebra' }
  ],
  html: String.raw`
<div class="callout note"><strong>Möchten Sie fast_io nur anwenden?</strong> Lesen Sie zuerst die Anwender-Tutorials (<a href="#/quickstart">Schnellstart</a>, <a href="#/tut-output">Grundlegende Ausgabe</a>, <a href="#/tut-positioned">Positionierter Zugriff</a>, <a href="#/tut-combining">Kombinationen</a>). Diese Seite dokumentiert die interne orthogonale Architektur für Bibliotheksentwickler.</div>

<p><strong>Das Problem:</strong> Klassische C++-I/O-Systeme erzeugen eine <code>O(N&sup2;)</code>-Explosion an Adapterklassen, sobald Zugriffsmodelle (gepufferte Datei, Pread-Datei, Speicherbereich) mit Async, Threadpools oder atomaren Commits kombiniert werden. Auf Anwendungsebene bleibt jeder Aufruf dennoch minimal:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("app.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(out, "stream row=", 1);                             // Stream (S)
fast_io::io::pprint(data, 64, "offset row=", 2);                         // Positioned (P)
fast_io::io::print(fast_io::mnp::tx::atomic_record(out), "committed\n"); // Stream + TX-Indikator
</script>
<p>Hinter dieser schlanken Oberfläche vermeidet <code>fast_io</code> Adapter-Kombinationen durch die Zerlegung in zwei disjunkte Domänen, drei Zugriffssemantiken (S&middot;P&middot;R), vier Operationen und drei Ausführungsindikatoren.</p>

<h2 id="two-domains">1. Fundamentschicht: Zwei orthogonale Domänen</h2>
<p>In der konzeptgetriebenen Instanziierungsprogrammierung (CDP) gehört jede Entität in <code>fast_io</code> zu genau einer von zwei disjunkten Domänen über dem Zeichentyp <code>Char</code> (siehe <a class="src" data-src="include/fast_io_concept.h" data-line="9">fast_io_concept.h</a>):</p>
<ul>
  <li><strong>Werte- / Operandendomäne (<span class="math">V</span>)</strong>: Formatierbare Produzenten <code>V_out(C)</code>, lesbare Konsumenten <code>V_in(C)</code> sowie zusammenhängende Zielcontainer <code>V_str(C)</code> für <code>concat</code> / <code>to</code>.</li>
  <li><strong>Geräte- / Zugriffsdomäne (<span class="math">D = S ∪ P ∪ R</span>)</strong>: Endpunkte, strikt gegliedert nach ihrer Adressierungssemantik — <strong>Stream (S)</strong>, <strong>Positioned (P)</strong> und <strong>Region (R)</strong>.</li>
</ul>

<figure class="diagram">
<svg viewBox="0 0 820 280" width="820" height="280" role="img" aria-label="SRP mal vier Operationen mal drei Indikatoren">
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1L10 5L0 9z" fill="var(--fg-muted)"/>
    </marker>
  </defs>
  <rect x="14" y="16" width="230" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="129" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">Wertedomäne (V)</text>
  <rect x="30" y="58" width="198" height="52" rx="8" fill="var(--accent-soft)" stroke="var(--accent)"/>
  <text x="129" y="80" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--accent)">V_out(C) · printable</text>
  <text x="129" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">reserve · scatter · context</text>
  <rect x="30" y="122" width="198" height="52" rx="8" fill="var(--info-soft)" stroke="var(--info)"/>
  <text x="129" y="144" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--info)">V_in(C) · scannable</text>
  <text x="129" y="162" text-anchor="middle" font-size="11" fill="var(--fg-muted)">contiguous · padding · context</text>
  <rect x="30" y="186" width="198" height="52" rx="8" fill="var(--ok-soft)" stroke="var(--ok)"/>
  <text x="129" y="208" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--ok)">V_str(C) · strlike</text>
  <text x="129" y="226" text-anchor="middle" font-size="11" fill="var(--fg-muted)">to&lt;T&gt; · concat_std / fast_io</text>

  <rect x="274" y="16" width="244" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="396" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">Drei Zugriffsmodelle (SRP)</text>
  <rect x="290" y="58" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-stream) 12%, var(--bg-elev))" stroke="var(--l-stream)"/>
  <text x="396" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-stream)">S · Stream (impliziter Cursor σ)</text>
  <text x="396" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">print · println · scan · transmit</text>
  <rect x="290" y="124" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-positioned) 12%, var(--bg-elev))" stroke="var(--l-positioned)"/>
  <text x="396" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-positioned)">P · Positioned (expliziter Offset)</text>
  <text x="396" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">pprint · pprintln · pscan · pread</text>
  <rect x="290" y="190" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-region) 12%, var(--bg-elev))" stroke="var(--l-region)"/>
  <text x="396" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-region)">R · Region (begrenzt [0, size))</text>
  <text x="396" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">rprint · rprintln · rscan · subregion</text>

  <rect x="548" y="16" width="258" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="677" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">Orthogonale Indikatoren (mnp)</text>
  <rect x="564" y="58" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-async) 12%, var(--bg-elev))" stroke="var(--l-async)"/>
  <text x="677" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-async)">mnp::async(ep)</text>
  <text x="677" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">OS-Ring / Pool → task&lt;R&gt;</text>
  <rect x="564" y="124" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-parallel) 14%, var(--bg-elev))" stroke="var(--l-parallel)"/>
  <text x="677" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-parallel)">mnp::parallel*(pool, ep)</text>
  <text x="677" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">Work Stealing · NUMA · Präfixsumme</text>
  <rect x="564" y="190" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-tx) 12%, var(--bg-elev))" stroke="var(--l-tx)"/>
  <text x="677" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-tx)">mnp::tx::*(ep)</text>
  <text x="677" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">atomic_record · torn_safe · dsync</text>

  <line x1="230" y1="84" x2="288" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="230" y1="150" x2="288" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="84" x2="562" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="150" x2="562" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="216" x2="562" y2="216" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
</svg>
<figcaption>Zwei Domänen, drei SRP-Zugriffssemantiken, vier Kernmorphismen und drei kommutierende Indikatoren.</figcaption>
</figure>

<h2 id="srp-models">2. Drei Zugriffssemantiken: Stream (S), Positioned (P), Region (R)</h2>
<p>Klassische E/A-Bibliotheken vermischen sequentielle Ströme, Datei-Offsets und Speicherfenster hinter einem einzigen Suchzeiger. In <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a> trennt <code>fast_io</code> die drei Modelle sauber auf Konzeptebene und stellt sie über <code>fast_io::io</code> bereit:</p>
<table>
  <thead><tr><th>Modell</th><th>Adressierung</th><th>Gerätekonzepte</th><th><code>fast_io::io</code>-Fassaden</th><th>Parallelität &amp; Grenzen</th></tr></thead>
  <tbody>
    <tr>
      <td><span class="badge layer-stream">S · Stream</span></td>
      <td>Impliziter Cursor <span class="math">σ</span>, bei jedem Zugriff fortgeschaltet</td>
      <td><code>stream_input_device</code>, <code>stream_output_device</code>, <code>stream_io_device</code></td>
      <td><code>print</code>, <code>println</code>, <code>perr</code>, <code>scan</code>, <code>transmit</code></td>
      <td>Nicht kommutativ; parallele Schreiber erfordern Mutex oder Staging</td>
    </tr>
    <tr>
      <td><span class="badge layer-positioned">P · Positioned</span></td>
      <td>Explizite Koordinate <code>Pos</code> (<code>intfpos_t</code>, <code>fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>) oder <code>(Off, Anchor)</code> (<code>pread</code>/<code>pwrite</code>)</td>
      <td><code>positioned_input_device</code>, <code>positioned_output_device</code>, <code>positioned_io_device</code></td>
      <td><code>pprint</code>, <code>pprintln</code>, <code>pscan</code>, <code>pfill</code>, <code>ptranscode</code></td>
      <td>Cursorfrei; sicher für disjunkte Offsets &amp; fusionierte <code>pwritev2</code>-Flags</td>
    </tr>
    <tr>
      <td><span class="badge layer-region">R · Region</span></td>
      <td>Begrenzte Koordinate <code>Pos</code> oder <code>(Off, Anchor)</code> (nur <code>beg</code>/<code>end</code>; <code>cur</code> ungültig) innerhalb <code>[0, size)</code></td>
      <td><code>region_input_device</code>, <code>region_output_device</code>, <code>contiguous_*_region</code></td>
      <td><code>rprint</code>, <code>rprintln</code>, <code>rscan</code>, <code>subregion</code>, <code>commit</code></td>
      <td>Syscall-freie Teilbereiche, Lock-free-Parallelität, NT-Stores oberhalb L3</td>
    </tr>
  </tbody>
</table>

<h2 id="four-ops">3. Die vier Grundoperationen über SRP</h2>
<p>Jede High-Level-Operation bildet auf genau einen von vier kanonischen Morphismen zwischen <span class="math">V</span> und <span class="math">D</span> ab:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Operation</th><th>Morphismus</th><th>Stream (S)</th><th>Positioned (P)</th><th>Region (R)</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>print</strong></td>
      <td><span class="math">V_out(C)* → D</span></td>
      <td><code>io::print(out, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pprint(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rprint(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>scan</strong></td>
      <td><span class="math">D → V_in(C)*</span></td>
      <td><code>io::scan(in, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pscan(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rscan(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>to / concat</strong></td>
      <td><span class="math">V_out(C)* → V_in / V_str</span></td>
      <td colspan="3">Reine Wertedomäne: <code>io::to&lt;T&gt;(args...)</code>, <code>io::inplace_to(t, args...)</code>, <code>concat_std</code> / <code>concat_fast_io</code></td>
    </tr>
    <tr>
      <td><strong>transmit</strong></td>
      <td><span class="math">D_src → D_dst</span></td>
      <td colspan="3">9-Wege-Transfer: <code>transmit</code> (S&rarr;S), <code>sptransmit</code>, <code>srtransmit</code>, <code>pstransmit</code>, <code>pptransmit</code>, <code>prtransmit</code>, <code>rstransmit</code>, <code>rptransmit</code>, <code>rrtransmit</code> (inkl. <code>_some</code>/<code>_all</code>)</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="three-indicators">4. Drei orthogonale Ausführungsindikatoren</h2>
<p>Leichtgewichtige Wrapper in <code>fast_io::manipulators</code> (<code>mnp</code>) legen Ausführungssemantik direkt auf den Endpunkt und <strong>kommutieren auf C++-Typebene</strong>:</p>
<div class="grid-3">
  <div class="card layer-card async">
    <h4><code>mnp::async</code> (Synchron &amp; Asynchron)</h4>
    <p>Hebt synchrone Endpunkte in eine lazy Koroutine <code>fast_io::async::task&lt;R&gt;</code>, ausgeführt über OS-Ringe (<code>io_uring</code>, <code>IoRing</code>, <code>kqueue</code>) oder den Parallel-Thread-Pool; Abschluss per <code>.get()</code> oder <code>co_await</code>.</p>
    <p><a href="#/sync-async">Sync &amp; Async im Detail &rarr;</a></p>
  </div>
  <div class="card layer-card parallel">
    <h4><code>mnp::parallel*</code> (Multithreading)</h4>
    <p>Verteilt Bereichsformatierung (<code>mnp::parallel_range</code>), Transkodierung und Region-Füllung über den Work-Stealing-Pool mit Zwei-Pass-Präfixsummen. Bietet <code>parallel</code>, <code>parallel_static</code>, <code>parallel_affinity</code>, <code>parallel_numa</code>, <code>parallel_streaming</code> und <code>parallel_grained</code>.</p>
    <p><a href="#/parallel">Parallel-Indikatoren im Detail &rarr;</a></p>
  </div>
  <div class="card layer-card tx">
    <h4><code>mnp::tx::*</code> (Transaktionale E/A)</h4>
    <p>Verankert Compile-Zeit-<code>tx_spec</code>-Verträge: <code>atomic_record</code> (Alles-oder-nichts), <code>torn_safe</code> (<code>RWF_ATOMIC</code>), Dauerhaftigkeitsbarrieren (<code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>) sowie CRC32C-geschützte <code>tx::write_batch</code>-WALs.</p>
    <p><a href="#/transactional">Tx-Indikatoren im Detail &rarr;</a></p>
  </div>
</div>

<h2 id="interactive-composer">5. Interaktiver SRP × Indikatoren-Baukasten</h2>
<p>Wählen Sie Zugriffsmodell, Grundoperation und beliebige Indikatoren. Ändern Sie Eingaben oder rotieren Sie die Wrapper-Schachtelung, um Typinvarianz und simulierten Byte-Puffer live zu beobachten.</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","async":true,"tx":["dsync"]}'></div>

<h2 id="verified-walkthrough">6. Verifiziertes Gesamtbeispiel (S · P · R + Indikatoren)</h2>
<p>Dieses Beispiel aus <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a> nutzt alle drei Modelle, modellübergreifendes <code>transmit</code> und die orthogonale Kombination <code>mnp::async</code> &times; <code>mnp::parallel</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/stream_positioned_region_models.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char stream_storage[64]{};
    fast_io::obuffer_view stream_out{stream_storage, stream_storage + sizeof(stream_storage)};
    io::print(stream_out, "stream:", 42);

    fast_io::native_file pos_file{fast_io::io_temp};
    auto const p1{io::pprint(pos_file, 16, "alpha ", 123)};
    std::uint_least64_t parsed_u{};
    auto const p2{io::pscan(pos_file, 22, parsed_u)};

    std::array<char, 64> raw_region{};
    fast_io::ioregion_view mem_reg{raw_region.data(), raw_region.size()};
    auto header_sub{fast_io::operations::subregion(mem_reg, 0u, 16u)};
    auto body_sub{fast_io::operations::subregion(mem_reg, 16u, 32u)};
    (void)io::rprint(header_sub, 0u, "HDR=01");
    (void)io::rprint(body_sub, 0u, "BODY=", 777u);

    fast_io::ibuffer_view stream_in{stream_storage, stream_storage + stream_out.size()};
    auto const sp{io::sptransmit(stream_in, pos_file, 100)};
    auto const pr{io::prtransmit_all(pos_file, 16, mem_reg, 48u, 9u)};

    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::byte, 4096> par_src{}, par_dst{};
    par_src.fill(std::byte{0x3Cu});
    fast_io::byte_iregion_view src_reg{par_src.data(), par_src.size()};
    fast_io::byte_ioregion_view dst_reg{par_dst.data(), par_dst.size()};
    auto const tx{io::rrtransmit(mnp::async(src_reg), mnp::parallel(pool, dst_reg)).get()};
    return (tx.transmitted == par_src.size()) ? 0 : 1;
}
</script>
`
});
