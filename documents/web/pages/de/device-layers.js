FIO.page('de', 'device-layers', {
  title: 'Die sechs Dateischichten & Layer-Interoperabilität',
  lead: 'Wie fast_io sechs Betriebssystem- und Bibliotheks-Dateiebenen vom rohen Host-Deskriptor bis std::basic_filebuf schichtet: Besitzübergabe strikt von unten nach oben per std::move, Abwärtsleihe per Zero-Cost-static_cast auf io_observer.',
  badges: [
    { kind: 'info', text: '6 Dateischichten' },
    { kind: 'accent', text: 'Aufwärts Move · Abwärts Cast' },
    { kind: 'ok', text: 'Zero-Cost Observer-Leihe' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">Alltägliches Öffnen, Lesen und Schreiben von Dateien gesucht?</p>
  <p>Dieses Entwicklerdokument behandelt die sechsstufige Dateihierarchie und die Eigentümer-Interoperabilität zwischen den Ebenen. Für reguläre Anwendungs-E/A mit <code>native_file</code>, <code>obuf_file</code> und <code>ibuf_file</code> lesen Sie zuerst <a href="#/tut-files">Dateien &amp; Pfade</a> im Benutzerhandbuch.</p>
</div>

<h2 id="layer-hierarchy">1. Die sechsstufige Dateihierarchie (unten &rarr; oben)</h2>
<p>Jede gehostete Dateiklasse in <code>fast_io</code> besetzt einen festen Rang in einer sechsstufigen Pyramide vom rohen Host-Deskriptor bis zum C++-Streampuffer. Plattformabhängig setzt <a class="src" data-src="include/fast_io_hosted/platforms/native_base.h" data-line="40">native_base.h</a> den Alias <code>fast_io::native_file</code> automatisch auf die niedrigste allgemeine Kernelschicht des Zielsystems (<code>basic_posix_file&lt;char&gt;</code> unter POSIX/Linux/macOS, <code>basic_nt_file&lt;char&gt;</code> unter NT/Windows bzw. <code>basic_win32_file&lt;char&gt;</code> unter Win9x):</p>

<div class="table-wrap">
<table>
  <thead><tr><th>Rang (unten &rarr; oben)</th><th>Besitzender Typ / Nicht-besitzender Observer</th><th>Natives Handle</th><th>Header-Quelle</th><th>Aufgabe &amp; Pufferebene</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>1 (Unterste) · Wine</strong></td>
      <td><code>wine_file</code> / <code>wine_io_observer</code><br/>(<code>basic_wine_family_*</code>)</td>
      <td><code>wine_host_fd_t</code></td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="14">wine/wine.h</a></td>
      <td>Host-Deskriptor innerhalb der Wine-Unix-Schnittstelle (<code>host_fd</code> mit +1-Bias auf Unix-Hosts).</td>
    </tr>
    <tr>
      <td><strong>2 · NT Native</strong></td>
      <td><code>nt_file</code>, <code>zw_file</code> / <code>nt_io_observer</code><br/>(<code>basic_nt_family_*</code>)</td>
      <td><code>void *</code> (NT <code>HANDLE</code>)</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="661">platforms/nt.h</a></td>
      <td>Direkte <code>NtReadFile</code> / <code>NtWriteFile</code> / <code>Zw*</code>-Syscalls; unterstützt Groß-/Kleinschreibung und <code>io_kernel</code>.</td>
    </tr>
    <tr>
      <td><strong>3 · Win32 API</strong></td>
      <td><code>win32_file</code> / <code>win32_io_observer</code><br/>(<code>basic_win32_family_*</code>)</td>
      <td><code>void *</code> (<code>HANDLE</code>)</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="573">platforms/win32.h</a></td>
      <td>Kernel32-Wrapper (<code>ReadFile</code> / <code>WriteFile</code> / <code>CreateFileW</code>); teilt die <code>HANDLE</code>-Repräsentation mit NT.</td>
    </tr>
    <tr>
      <td><strong>4 · POSIX</strong></td>
      <td><code>posix_file</code>, <code>dos_file</code> / <code>posix_io_observer</code><br/>(<code>basic_posix_family_*</code>)</td>
      <td><code>int</code> (<code>fd</code>)</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="483">platforms/posix.h</a></td>
      <td>Ungepufferte <code>read</code>/<code>write</code>/<code>pread</code>/<code>pwrite</code>-Syscalls auf Dateideskriptoren (und CRT-fd-Brücke unter Windows/Cygwin).</td>
    </tr>
    <tr>
      <td><strong>5 · C stdio</strong></td>
      <td><code>c_file</code>, <code>c_file_unlocked</code> / <code>c_io_observer</code><br/>(<code>basic_c_family_*</code>)</td>
      <td><code>std::FILE *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="679">c/impl.h</a></td>
      <td>Direkter Zugriff auf interne libc-Pufferzeiger (<code>FILE*</code> für glibc, MSVCRT, UCRT, musl, BSD).</td>
    </tr>
    <tr>
      <td><strong>6 (Oberste) · C++ iostream</strong></td>
      <td><code>filebuf_file</code> / <code>filebuf_io_observer</code><br/>(<code>basic_filebuf_file</code>, <code>basic_general_streambuf_io_observer</code>)</td>
      <td><code>std::basic_filebuf&lt;CharT&gt; *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="7">filebuf_file.h</a><br/><a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="13">streambuf_io_observer.h</a></td>
      <td>Erzeugt und adaptiert <code>std::basic_filebuf</code> (libstdc++, libc++, MSVC STL) über <code>c_file</code> für iostream-Interoperabilität.</td>
    </tr>
  </tbody>
</table>
</div>

<div class="callout info">
  <p class="callout-title">Die zentrale Schichtregel: Nach oben verschieben (Move), nach unten casten (Observer)</p>
  <p>Besitzübergänge verlaufen streng monoton: <strong>Von unten nach oben führt man ein <code>std::move</code> aus</strong>, damit der niedrigere Halter geleert wird und nur der oberste Eigentümer schließt; <strong>von oben nach unten nutzt man einen expliziten <code>static_cast</code> auf den niedrigeren <code>io_observer</code></strong>, um ohne Allokation oder Syscall auf Kernel-Handles zuzugreifen.</p>
</div>

<h2 id="upward-move">2. Aufwärts gerichtete Besitzübergabe (<code>std::move</code> &amp; <code>io_construct_t</code>)</h2>
<p>Höhere Schichten legen Benutzerraum-Tabellen, Puffer oder STL-Vtables um ein Kernel-Handle. Durch Move-Konstruktion aus einem tiefer liegenden Rvalue-Besitzer geht die alleinige Freigabepflicht sauber über:</p>
<ul>
  <li><strong>POSIX &rarr; C stdio</strong> (<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1018">c/impl.h:1018</a>): <code>c_file cf{std::move(pf), open_mode::in | open_mode::out}</code> öffnet <code>FILE*</code> über <code>my_c_file_open_impl</code> (<code>fdopen</code>/<code>_fdopen</code>) und setzt <code>phd.fd = -1</code>.</li>
  <li><strong>C stdio / POSIX &rarr; <code>filebuf_file</code></strong> (<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="34">filebuf_file.h:34–56</a>): Übernimmt <code>chd.fp</code> (und setzt <code>chd.fp = nullptr</code>) in den STL-<code>basic_filebuf</code> bzw. leitet Rvalue-<code>posix_file</code> erst durch <code>basic_c_file_unlocked</code>.</li>
  <li><strong>NT / Win32 &rarr; POSIX / C / filebuf (Windows &amp; Cygwin)</strong> (<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1783">posix.h:1783</a>, <a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1031">c/impl.h:1031</a>): Konsumiert Win32/NT-Handles und leert sie per <code>release()</code>.</li>
  <li><strong><code>io_construct_t</code> &amp; <code>io_dup_t</code></strong>: Für fremdverwaltete Handles konstruiert <code>fast_io::io_construct</code> aus einem unteren Observer; für unabhängige Eigentümer dupliziert <code>fast_io::io_dup</code> via <code>dup</code> / <code>DuplicateHandle</code>.</li>
</ul>

<h2 id="downward-cast">3. Abwärts gerichtete Null-Kosten-Leihe (<code>static_cast</code> auf <code>io_observer</code>)</h2>
<p>Jeder obere Observer definiert <code>explicit operator basic_&lt;lower&gt;_io_observer&lt;...&gt;() const noexcept</code>. Damit greift man aus jedem <code>filebuf_file</code> oder <code>c_file</code> direkt auf positionierte Syscalls (<code>io::pprint</code>/<code>io::pscan</code>), <code>mmap</code> oder Prozess-Redirektion zu:</p>
<ul>
  <li><strong><code>basic_general_streambuf_io_observer</code></strong> (<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39–60</a>) castet via <code>fp_hack</code> hinab auf <code>c_io_observer</code>, <code>posix_io_observer</code>, <code>win32_io_observer</code> und <code>nt_io_observer</code>.</li>
  <li><strong><code>basic_c_family_io_observer</code></strong> (<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h:703–717</a>) projiziert via <code>my_fileno_impl</code> auf <code>posix_io_observer</code> / <code>win32_io_observer</code> / <code>nt_io_observer</code> und bietet <code>unlocked_handle()</code>.</li>
  <li><strong><code>basic_posix_family_io_observer</code></strong> (<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501–509</a>) konvertiert unter Windows/Cygwin per <code>my_get_osfile_handle(fd)</code> zu <code>win32_io_observer</code> / <code>nt_io_observer</code>.</li>
  <li><strong><code>basic_win32_family_io_observer</code></strong> (<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>) konvertiert verlustfrei mit demselben <code>HANDLE</code> nach <code>nt_io_observer</code>.</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Obere Benutzerpuffer vor direktem Low-Level-Zugriff leeren</p>
  <p>Ein Cast auf <code>posix_io_observer</code> oder <code>nt_io_observer</code> umgeht die Puffer von <code>FILE*</code> und <code>std::basic_filebuf</code>. Rufen Sie vor direkten Syscalls über einen geliehenen Observer stets <code>fb.fb-&gt;pubsync()</code>, <code>fflush</code> oder <code>io_stream_buffer_flush</code> auf und speichern Sie Observer nicht über die Lebensdauer des Besitzers hinaus.</p>
</div>

<h2 id="observer-api">4. Layer-Move- &amp; Observer-Cast-API-Referenz</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. Move von unten nach oben (überträgt Besitz, leert Quelle)
basic_c_family_file(basic_posix_family_file<pfamily, ch_type> &&phd, open_mode om);
basic_filebuf_file(basic_c_family_file<family, char_type> &&chd, open_mode mode);
basic_filebuf_file(basic_posix_family_file<family, char_type> &&piohd, open_mode mode);

// 2. Konstruktion aus Observer (io_construct_t) oder Duplizierung (io_dup_t)
explicit constexpr basic_c_family_file(io_construct_t, basic_posix_family_io_observer<pfamily, ch_type> piob, open_mode om) noexcept;
basic_filebuf_file(io_construct_t, basic_c_family_io_observer<family, char_type> ciob, open_mode mode);
basic_posix_family_file(io_dup_t, basic_posix_family_io_observer<family, ch_type> piob);

// 3. Cast von oben nach unten (explizite Operatoren auf nicht-besitzende Observer)
explicit operator basic_c_family_io_observer<family, char_type>() const noexcept;
explicit operator basic_posix_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_win32_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_nt_family_io_observer<fam, char_type>() const noexcept;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quellen: <a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h</a>, <a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h</a>, <a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="27">filebuf_file.h</a>, <a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Besitz &amp; Hinweise</th></tr></thead>
    <tbody>
      <tr><td>phd / chd / piohd</td><td>Rvalue einer tieferen Besitzdatei (<code>&&</code>)</td><td>Zu übernehmende <code>posix_file</code>-, <code>c_file</code>- oder Windows/NT-Instanz.</td><td>Quellobjekt wird geleert (<code>fd = -1</code>, <code>fp = nullptr</code>, <code>handle = nullptr</code>).</td></tr>
      <tr><td>om / mode</td><td><code>fast_io::open_mode</code></td><td>Öffnungsmodus zum Einbetten in CRT- / <code>FILE*</code>- / <code>streambuf</code>-Strukturen.</td><td>Muss zu den Rechten des Deskriptors passen (z. B. <code>in | out</code>).</td></tr>
      <tr><td>io_construct / io_dup</td><td>Tag-Konstanten (<code>io_construct_t</code>, <code>io_dup_t</code>)</td><td><code>io_construct</code> wrappt einen Observer; <code>io_dup</code> dupliziert per <code>dup</code> / <code>DuplicateHandle</code>.</td><td>Für Besitzübertragungen innerhalb von fast_io <code>std::move</code> bevorzugen.</td></tr>
      <tr><td>static_cast&lt;*observer&gt;</td><td>Nicht-besitzender <code>*_io_observer</code></td><td>Projektion auf niedrigere Syscalls, positionierte E/A, <code>mmap</code> oder <code>native_handle()</code>.</td><td>Per Wert sicher kopierbar (<code>stream_ref_value_transport_safe_define</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Aufwärts-Moves erzeugen den neuen Eigentümer; Abwärts-Casts liefern triviale Observer (<code>noexcept</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> Aufwärtskonstruktion (<code>fdopen</code> / Streambuf) und <code>io_dup</code> werfen <code>fast_io::error</code>; Abwärts-Casts und <code>release()</code> sind <code>noexcept</code>.</div>
</div>
</div>

<h2 id="verified-example">5. Kompiliertes &amp; verifiziertes C++26-Schichtbeispiel</h2>
<p>Getestet unter Linux x86-64 mit <code>g++ -std=c++26 -O2 -I include -pthread</code>: öffnet ein unteres <code>posix_file(io_temp)</code>, verschiebt den Besitz über <code>c_file</code> nach <code>filebuf_file</code>, castet zurück auf nicht-besitzende <code>c_io_observer</code>- und <code>posix_io_observer</code>-Sichten, leert den C++-Puffer und prüft anschließend positionierte Syscalls auf dem unteren Deskriptor:</p>

<script type="text/x-code" data-lang="cpp" data-title="Verified bottom-up move & top-down observer cast (C++26)">
#include <string>
#include <utility>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_legacy.h>

int main()
{
    using namespace fast_io;
    namespace mnp = fast_io::mnp;

    // 1. Unterste Ebene öffnen (unter Linux: native_file == posix_file)
    posix_file pf{io_temp};
    int const orig_fd{pf.fd};

    // 2. Move von unten nach oben: posix_file -> c_file -> filebuf_file
    c_file cf{std::move(pf), open_mode::in | open_mode::out};
    bool const pf_moved_empty{!static_cast<bool>(pf)};

    filebuf_file fb{std::move(cf), open_mode::in | open_mode::out};
    bool const cf_moved_empty{!static_cast<bool>(cf)};

    // 3. Cast von oben nach unten auf nicht-besitzende Observer (kein Duplikat)
    auto c_obs = static_cast<c_io_observer>(fb);
    auto p_obs = static_cast<posix_io_observer>(fb);
    bool const same_fd{p_obs.fd == orig_fd};

    // 4. Oben schreiben, Streampuffer leeren, danach unten positioniert lesen/schreiben
    io::print(fb, "LAYER=6 ");
    fb.fb->pubsync();
    auto end_off = io::pprint(p_obs, 8, "FD=", p_obs.fd);

    std::string tok1, tok2;
    auto scan_end = io::pscan(p_obs, 0, tok1, tok2);
    io::println("orig_fd=", orig_fd,
                " pf_empty=", pf_moved_empty,
                " cf_empty=", cf_moved_empty,
                " same_fd=", same_fd,
                " c_nonnull=", static_cast<bool>(c_obs),
                " end_off=", end_off,
                " tok1=", tok1,
                " tok2=", tok2,
                " scan_end=", scan_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Tatsächliche Programmausgabe (GCC 15.2 -std=c++26)">
orig_fd=10 pf_empty=1 cf_empty=1 same_fd=1 c_nonnull=1 end_off=13 tok1=LAYER=6 tok2=FD=10 scan_end=13
</script>
`
});
