FIO.page('de', 'tut-copy', {
  title: 'Schnelles Kopieren (transmit)',
  lead: 'Übertragen Sie Bytes ohne Zwischenpuffer direkt zwischen Strömen, positionierten Dateioffsets und begrenzten Speicherregionen mithilfe von io::transmit, transmit_some, transmit_all und der S/P/R-übergreifenden transmit-Familie.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Interaktive Spielwiese', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-transmit">1. Kopieren zwischen Strömen: <code>transmit</code>, <code>transmit_some</code> &amp; <code>transmit_all</code></h2>
<p>Statt eigene Lese-/Schreibschleifen und Hilfsarrays anzulegen, rufen Sie einfach <code>fast_io::io::transmit</code> auf. Unterstützt das Betriebssystem zwischen zwei Geräten einen Zero-Copy-Pfad (wie <code>sendfile</code>, <code>splice</code> oder <code>copy_file_range</code> bei Dateien oder Pipes), werden die Daten direkt im Kernelraum kopiert, ohne überhaupt den Userspace zu berühren.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::transmit_result fast_io::io::transmit(InStream &&in, OutStream &&out);
fast_io::transmit_result fast_io::io::transmit_some(InStream &&in, OutStream &&out, std::size_t max_bytes);
fast_io::transmit_result fast_io::io::transmit_all(InStream &&in, OutStream &&out, std::size_t exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>Lesbarer Strom</td><td>Eingabequelle wie <code>ibuf_file</code>, <code>native_file</code>, <code>ibuffer_view</code> oder <code>make_itranscoder(...)</code>.</td><td>Der sequentielle Lesecursor rückt entsprechend der gelesenen Bytes vor.</td></tr>
      <tr><td><code>out</code></td><td>Beschreibbarer Strom</td><td>Ausgabeziel wie <code>obuf_file</code>, <code>native_file</code>, <code>obuffer_view</code> oder <code>fast_io::out()</code>.</td><td>Der sequentielle Schreibcursor rückt entsprechend der geschriebenen Bytes vor.</td></tr>
      <tr><td><code>max_bytes</code></td><td><code>std::size_t</code></td><td>Obergrenze an Bytes für <code>transmit_some</code>.</td><td>Stoppt sauber bei EOF, falls weniger als <code>max_bytes</code> verfügbar sind.</td></tr>
      <tr><td><code>exact_bytes</code></td><td><code>std::size_t</code></td><td>Exakt erwartete Byteanzahl bei <code>transmit_all</code>.</td><td>Wirft <code>fast_io::error</code> (<code>end_of_file</code>), falls <code>in</code> vor Erreichen von <code>exact_bytes</code> endet.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::transmit_result</code> mit <code>res.transmitted</code> (Gesamtzahl übertragener Bytes). Unbegrenztes <code>transmit(in, out)</code> kopiert bis EOF.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei OS-Fehlern, Pufferüberlauf am Ziel oder zu kurzem Datenstrom in <code>transmit_all</code>.</div>
</div>
</div>

<h2 id="cross-model-matrix">2. Die richtige S/P/R-übergreifende Funktion wählen</h2>
<p>Jeder Endpunkt gehört zu genau einem der drei Modelle: <strong>S</strong> (sequentieller Strom), <strong>P</strong> (positioniertes Dateioffset) oder <strong>R</strong> (begrenzte Speicher-/Dateiregion). Übergreifende Funktionen heißen stets <code>&lt;Quelle&gt;&lt;Ziel&gt;transmit</code> (inklusive der Varianten <code>_some</code> und <code>_all</code>):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Funktionspräfix</th><th>Quellmodell</th><th>Zielmodell</th><th>Koordinatenargumente</th></tr></thead>
  <tbody>
    <tr><td><code>io::transmit</code></td><td>Strom (S)</td><td>Strom (S)</td><td>Keine (nutzt beide sequentiellen Cursor)</td></tr>
    <tr><td><code>io::sptransmit</code></td><td>Strom (S)</td><td>Positioniert (P)</td><td>Zielkoordinate: <code>dst_pos</code> oder <code>(dst_off, dst_anchor)</code></td></tr>
    <tr><td><code>io::srtransmit</code></td><td>Strom (S)</td><td>Region (R)</td><td>Zielregions-Koordinate: <code>dst_reg_pos</code> oder <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::pstransmit</code></td><td>Positioniert (P)</td><td>Strom (S)</td><td>Quellkoordinate: <code>src_pos</code> oder <code>(src_off, src_anchor)</code></td></tr>
    <tr><td><code>io::pptransmit</code></td><td>Positioniert (P)</td><td>Positioniert (P)</td><td><code>(src, src_pos, dst, dst_pos)</code> bzw. <code>(off, anchor)</code> auf jeder Seite</td></tr>
    <tr><td><code>io::prtransmit</code></td><td>Positioniert (P)</td><td>Region (R)</td><td><code>src_pos</code> / <code>(src_off, anchor)</code> und <code>dst_reg_pos</code> / <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rstransmit</code></td><td>Region (R)</td><td>Strom (S)</td><td>Quellregions-Koordinate: <code>src_reg_pos</code> oder <code>(src_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rptransmit</code></td><td>Region (R)</td><td>Positioniert (P)</td><td><code>src_reg_pos</code> / <code>(src_off, seek_beg|seek_end)</code> und <code>dst_pos</code> / <code>(dst_off, anchor)</code></td></tr>
    <tr><td><code>io::rrtransmit</code></td><td>Region (R)</td><td>Region (R)</td><td><code>src_reg_pos</code> und <code>dst_reg_pos</code> (jeweils nur <code>beg &ge; 0</code> oder <code>end &le; 0</code>)</td></tr>
  </tbody>
</table>
</div>

<h2 id="cross-model-api">3. Übergreifende Signaturen &amp; Ankerformen</h2>
<p>Auf jeder <strong>P</strong>-Seite können Sie <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code>, <code>mnp::end(n)</code>, <code>fast_io::fpos(off, anchor)</code>, eine nichtnegative Ganzzahl oder <code>(off, seek_beg|seek_cur|seek_end)</code> übergeben, ohne sequentielle Dateicursor zu verändern. Auf jeder <strong>R</strong>-Seite sind ausschließlich <code>beg &ge; 0</code> und <code>end &le; 0</code> (niemals <code>cur</code>) zulässig; Schreibzugriffe bleiben strikt auf die Regionskapazität begrenzt oder brechen mit <code>mnp::tx::atomic_record(reg)</code> vorzeitig ab.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Strom <-> Positioniert / Region
auto r_sp = fast_io::io::sptransmit(src_stream, dst_pos_dev, dst_pos);
auto r_sr = fast_io::io::srtransmit(src_stream, dst_region, dst_reg_pos);
auto r_ps = fast_io::io::pstransmit_all(src_pos_dev, src_pos, dst_stream, exact_bytes);
auto r_rs = fast_io::io::rstransmit_all(src_region, src_reg_pos, dst_stream, exact_bytes);

// Positioniert / Region <-> Positioniert / Region (einzelnes Pos oder (off, anchor) auf beiden Seiten)
auto r_pp = fast_io::io::pptransmit_some(src_p, src_off, src_anchor, dst_p, dst_off, dst_anchor, max_bytes);
auto r_pr = fast_io::io::prtransmit_all(src_p, src_pos, dst_r, dst_reg_pos, exact_bytes);
auto r_rp = fast_io::io::rptransmit_all(src_r, src_reg_pos, dst_p, dst_pos, exact_bytes);
auto r_rr = fast_io::io::rrtransmit_all(src_r, src_reg_pos, dst_r, dst_reg_pos, exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>src_stream</code> / <code>dst_stream</code></td><td>Sequentielles Gerät</td><td>Stromquelle/-ziel (<code>ibuf_file</code>, <code>obuf_file</code>, <code>ibuffer_view</code>, <code>obuffer_view</code>).</td><td>Nutzt und bewegt den sequentiellen Strom-Cursor.</td></tr>
      <tr><td><code>src_p</code> / <code>dst_pos_dev</code></td><td>Positioniertes Gerät</td><td>Suchfähiges Datei-Handle wie <code>native_file</code>.</td><td>Lässt den sequentiellen Cursor unberührt; akzeptiert <code>beg</code>, <code>cur</code> und <code>end</code>.</td></tr>
      <tr><td><code>src_r</code> / <code>dst_region</code></td><td>Begrenzte Region</td><td><code>iregion_view</code>, <code>oregion_view</code>, <code>ioregion_view</code>, Dateiregion oder <code>mnp::tx::atomic_record(reg)</code>.</td><td>Lehnt <code>cur</code> und positives <code>end(+n)</code> ab; überschreitet nie die feste Regionsgröße.</td></tr>
      <tr><td><code>src_pos</code> / <code>dst_pos</code> / <code>*_reg_pos</code></td><td>Koordinate</td><td>Einzelne Koordinate (<code>0</code>, <code>mnp::beg</code>/<code>end</code>, <code>fpos</code> bzw. <code>mnp::cur</code> auf P) oder Paar <code>(off, anchor)</code>.</td><td>Wird einmal vor Beginn der Byte-Übertragung aufgelöst.</td></tr>
      <tr><td><code>max_bytes</code> / <code>exact_bytes</code></td><td><code>std::size_t</code></td><td>Optionales Limit (<code>*_some</code>) oder Pflichtanzahl (<code>*_all</code>).</td><td>Ohne Zusatz wird bis zum EOF der Quelle bzw. Regionsende übertragen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::transmit_result</code>, dessen Feld <code>.transmitted</code> die exakt kopierte Byteanzahl enthält.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei ungültigen Koordinaten, OS-Fehlern, Platzmangel unter <code>atomic_record</code> oder vorzeitigem EOF bei <code>*_all</code>.</div>
</div>
</div>

<h2 id="interactive-playground">4. Interaktive S/P/R-Spielwiese</h2>
<p>Testen Sie das Kopieren aus einem Strom in eine begrenzte Region (<code>srtransmit</code>) mit verschiedenen Voreinstellungen:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"transmit-sr"}'></div>

<h2 id="compiled-example">5. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_copy_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. S -> S: transmit, transmit_some, transmit_all
	char const src_txt[] = "0123456789ABCDEF";
	fast_io::ibuffer_view s_in(src_txt, src_txt + 16);
	fast_io::native_file p_file(fast_io::io_temp);
	auto r_ss = io::transmit(s_in, p_file); // copies all 16 bytes
	io::println("S->S transmit: ", r_ss.transmitted);

	fast_io::ibuffer_view s_part(src_txt, src_txt + 16);
	char dst_arr[16]{};
	fast_io::obuffer_view s_out(dst_arr, dst_arr + sizeof(dst_arr));
	auto r_some = io::transmit_some(s_part, s_out, 6u);
	auto r_all  = io::transmit_all(s_part, s_out, 4u);
	io::println("S->S some/all: ", r_some.transmitted, "+", r_all.transmitted,
		" out=", std::string_view(s_out.data(), s_out.size()));

	// 2. S -> P and S -> R with coordinate anchors
	std::string_view tail_sv("!!");
	fast_io::ibuffer_view s_tail(tail_sv);
	auto r_sp = io::sptransmit(s_tail, p_file, mnp::end(0)); // append at end without moving cursor
	char r_buf[20]{};
	std::fill(std::begin(r_buf), std::end(r_buf), '_');
	fast_io::ioregion_view reg(r_buf, sizeof(r_buf));
	std::string_view reg_sv("STREAM");
	fast_io::ibuffer_view s_reg(reg_sv);
	auto r_sr = io::srtransmit(s_reg, mnp::tx::atomic_record(reg), 2u);
	io::println("S->P=", r_sp.transmitted, " S->R=", r_sr.transmitted,
		" reg=", std::string_view(r_buf, 12));

	// 3. P -> S, P -> P, P -> R
	char p2s_buf[8]{};
	fast_io::obuffer_view p2s_out(p2s_buf, p2s_buf + sizeof(p2s_buf));
	auto r_ps = io::pstransmit_all(p_file, mnp::beg(10), p2s_out, 6u);
	fast_io::native_file p_copy(fast_io::io_temp);
	auto r_pp = io::pptransmit_some(p_file, -8, fast_io::seek_end, p_copy, 0, fast_io::seek_beg, 8u);
	auto r_pr = io::prtransmit_all(p_file, mnp::end(-2), reg, mnp::end(-2), 2u);
	io::println("P->S=", r_ps.transmitted, " (", std::string_view(p2s_buf, 6), ")",
		" P->P=", r_pp.transmitted, " P->R=", r_pr.transmitted);

	// 4. R -> S, R -> P, R -> R
	char r2s_buf[8]{};
	fast_io::obuffer_view r2s_out(r2s_buf, r2s_buf + sizeof(r2s_buf));
	auto r_rs = io::rstransmit_all(reg, 2u, r2s_out, 6u);
	auto r_rp = io::rptransmit_all(reg, mnp::end(-2), p_copy, mnp::end(0), 2u);
	char reg2_buf[10]{};
	fast_io::ioregion_view reg2(reg2_buf, sizeof(reg2_buf));
	auto r_rr = io::rrtransmit_all(reg, 2u, reg2, mnp::beg(0), 6u);
	io::println("R->S=", r_rs.transmitted, " R->P=", r_rp.transmitted,
		" R->R=", r_rr.transmitted, " reg2=", std::string_view(reg2_buf, 6));
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
S->S transmit: 16
S->S some/all: 6+4 out=0123456789
S->P=2 S->R=6 reg=__STREAM____
P->S=6 (ABCDEF) P->P=8 P->R=2
R->S=6 R->P=2 R->R=6 reg2=STREAM
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/buffers">Gepufferte Dateien &amp; Ströme</a> zur Puffersteuerung und Thread-Sicherheit. Wie Kernel-Zero-Copy-Pfade (<code>sendfile</code>, <code>splice</code>, <code>copy_file_range</code>) und die komplette 3×3-Transfermatrix aufgebaut sind, lesen Sie in <a href="#/transmit">Transmit 3×3 Transfermatrix</a>.</p>
</div>
`
});
