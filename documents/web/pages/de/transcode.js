FIO.page('de', 'transcode', {
  title: 'Kodierung & Zeilenenden',
  lead: 'Konvertieren Sie nahtlos zwischen UTF-8, UTF-16, UTF-32 und GB18030, kodieren und dekodieren Sie Base64, übersetzen Sie LF/CRLF-Zeilenenden im Vorbeigehen und nutzen Sie mnp::code_cvt, fast_io::cond, make_otranscoder, make_itranscoder und rtranscode.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Text- & Binär-Codecs', kind: 'info' }
  ],
  html: String.raw`
<h2 id="inline-code-cvt">1. Direkte UTF-Konvertierung im Druckaufruf: <code>mnp::code_cvt</code></h2>
<p>Wenn Sie lediglich einen UTF-16- oder UTF-32-String in einen UTF-8-Ausgabestrom drucken möchten (oder umgekehrt), ohne vorab eine konvertierte Kopie anzulegen, verpacken Sie den String einfach in <code>fast_io::mnp::code_cvt(...)</code>. Außer <code>&lt;fast_io.h&gt;</code> sind dafür keine weiteren Header nötig.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::code_cvt(StrLike const &str) noexcept;
auto fast_io::mnp::code_cvt_os_c_str(Char const *c_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>str</code></td><td>String / string_view</td><td>Ein String oder View in <code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code> oder <code>char32_t</code>.</td><td>Wird beim Schreiben automatisch in die Zeichenbreite des Zielstroms übersetzt.</td></tr>
      <tr><td><code>c_str</code></td><td>Nullterminierter Zeiger</td><td>Nullterminierter C-String-Zeiger (z. B. für Plattformstrings wie <code>argv[0]</code> oder breite OS-Strings).</td><td>Stoppt sauber am Nullzeichen ohne Zwischenallokation.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Leichtgewichtiger Formatierungs-Wrapper zur direkten Verwendung mit <code>io::print</code> / <code>io::println</code> / <code>io::pprint</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Das Erstellen des Wrappers ist <code>noexcept</code>; ungültige Surrogatpaare oder OS-Schreibfehler werfen bei der Ausgabe <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="streaming-cond">2. Streaming-Kodierungsadapter: <code>fast_io::cond</code>, <code>make_otranscoder</code> &amp; <code>make_itranscoder</code></h2>
<p>Für große Dateien, Drahtformate, Base64 oder GB18030 binden Sie <code>&lt;fast_io_unit/encoding.h&gt;</code> ein und umschließen das Quell- bzw. Zielgerät mit einem Streaming-Transcoder. Eingabe-Transcoder dekodieren blockweise während <code>io::scan</code> oder <code>io::transmit</code>; Ausgabe-Transcoder kodieren fortlaufend bei jedem <code>io::print</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Quell- und Zielkodierung über fast_io::text_encoding wählen (z. B. utf8, utf16le, gb18030)
auto tx = fast_io::cond<SrcEncoding, DstEncoding>(dev);

// Eigene Codecs wie base64_encode / base64_decode einbinden
auto ot = fast_io::make_otranscoder(sink_dev, codec_state);
auto it = fast_io::make_itranscoder(src_dev, codec_state);

// Benannte Ausgabe-Transcoder vor dem Verlassen des Gültigkeitsbereichs immer abschließen!
fast_io::operations::output_stream_finish(ot);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>SrcEncoding, DstEncoding</code></td><td><code>fast_io::text_encoding</code></td><td>Compilezeit-Kodierungstags wie <code>fast_io::text_encoding::utf8</code>, <code>utf16le</code> oder <code>gb18030</code>.</td><td>Bei Ausgabe-Adaptern entspricht <code>SrcEncoding</code> dem geschriebenen Text und <code>DstEncoding</code> den Bytes in <code>dev</code>.</td></tr>
      <tr><td><code>dev</code> / <code>sink_dev</code> / <code>src_dev</code></td><td>Strom / Datei / View</td><td>Zugrunde liegendes Ziel- oder Quellgerät (wie <code>obuf_file</code>, <code>obuffer_view</code> oder <code>ibuffer_view</code>).</td><td>Transcoder arbeiten direkt ohne Zwischenspeicher auf dem Heap.</td></tr>
      <tr><td><code>codec_state</code></td><td>Codec-Objekt</td><td>Transcoder-Zustand wie <code>transcoders::base64_encode{}</code>, <code>base64_decode{}</code> oder <code>lf_to_crlf{}</code>.</td><td>Hält Mehrbyte-Überträge und Regeln für abschließende Füllzeichen.</td></tr>
      <tr><td><code>ot</code> (bei <code>output_stream_finish</code>)</td><td>Benannter Ausgabe-Transcoder</td><td>Jeder lokale Adapter aus <code>cond</code>, <code>make_otranscoder</code> oder <code>io::to_crlf</code>.</td><td>Schreibt gepufferte Restbytes und abschließendes Base64-Padding (<code>=</code>) vor Bereichsende sauber aus.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Streaming-Adapter, der überall wie ein normaler Strom funktioniert (<code>io::print</code>, <code>io::scan</code>, <code>io::transmit</code>); <code>output_stream_finish</code> liefert <code>void</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei fehlerhaften Bytesequenzen oder I/O-Fehlern des Basisgeräts.</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">Bei benannten Ausgabe-Transcodern immer <code>output_stream_finish</code> aufrufen</p>
  <p>Da Destruktoren Fehler nicht sicher als Exception werfen können, bricht ein benannter Ausgabe-Transcoder beim Verlassen des Scopes ab, statt automatisch zu flushen. Wenn Sie den Adapter in einer lokalen Variablen halten (z. B. <code>auto enc = fast_io::make_otranscoder(...);</code>), rufen Sie nach der letzten Ausgabe explizit <code>fast_io::operations::output_stream_finish(enc);</code> auf, damit Restbytes und Base64-<code>=</code>-Zeichen vollständig ausgegeben werden.</p>
</div>

<h2 id="eol-and-regions">3. Zeilenenden (<code>to_crlf</code> / <code>to_lf</code>) &amp; Transcodieren in Regionen</h2>
<p>Wandeln Sie UNIX-<code>\n</code> und Windows-<code>\r\n</code> sauber mit <code>io::to_crlf</code>, <code>io::to_lf</code> und <code>io::to_cr</code> um. Für direkte Umwandlungen zwischen begrenzten Regionen oder positionierten Dateioffsets dienen <code>operations::rtranscode</code> und <code>operations::ptranscode</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto eol_out = fast_io::io::to_crlf(sink_dev); // Ebenso io::to_lf(sink_dev), io::to_cr(sink_dev)

auto res  = fast_io::operations::rtranscode(in_reg, in_pos, in_limit, out_reg, out_pos, codec);
auto pres = fast_io::operations::ptranscode(in_dev, in_pos, in_limit, out_dev, out_pos, codec);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in_reg</code> / <code>in_dev</code></td><td>Eingaberegion / Datei</td><td>Quellregion (<code>iregion_view</code>) oder positionierte Datei (<code>native_file</code>).</td><td>Liest Eingangsbytes beginnend ab <code>in_pos</code>.</td></tr>
      <tr><td><code>in_pos</code></td><td>Startkoordinate</td><td>Startposition in der Quelle (<code>beg</code>/<code>end</code> bei Regionen; <code>beg</code>/<code>cur</code>/<code>end</code> bei Dateien).</td><td>Folgt den jeweiligen Regions- bzw. P-Koordinatenregeln.</td></tr>
      <tr><td><code>in_limit</code></td><td>Byte-Limit</td><td>Maximale Anzahl Bytes ab <code>in_pos</code>, die dem Codec übergeben werden.</td><td>Bei bekannten Datensatz-Slices auf die exakte Länge setzen.</td></tr>
      <tr><td><code>out_reg</code> / <code>out_dev</code></td><td>Ausgaberegion / Datei</td><td>Zielregion (<code>oregion_view</code>) oder positionierte Zieldatei.</td><td>Nimmt das umkodierte Ergebnis ab <code>out_pos</code> auf.</td></tr>
      <tr><td><code>out_pos</code></td><td>Zielkoordinate</td><td>Startoffset innerhalb von <code>out_reg</code> oder <code>out_dev</code>.</td><td>Unterstützt ebenfalls zwei-argumentige <code>(off, anchor)</code>-Formen.</td></tr>
      <tr><td><code>codec</code></td><td>Codec-Objekt</td><td>Zustandsbehafteter oder zustandsloser Codec wie <code>fast_io::transcoders::base64_encode{}</code>.</td><td>Schreibt am Ende automatisch nötige Abschlusszeichen wie Base64-<code>=</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Ergebnisstruktur mit <code>.in_consumed</code> und <code>.out_written</code> (bei <code>ptranscode</code> inklusive neuer Offsets).</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei ungültigen Koordinaten, defekten Eingabedaten oder Regionsüberlauf.</div>
</div>
</div>

<h2 id="compiled-example">4. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_transcode_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/encoding.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Inline print conversion via mnp::code_cvt (UTF-16 -> UTF-8 char stream)
	std::u16string_view u16_msg = u"fast_io-\u4F60\u597D";
	io::println("code_cvt: ", mnp::code_cvt(u16_msg));

	// 2. UTF-8 -> UTF-16LE streaming transcoder into RAM buffer
	char u16_wire[64]{};
	fast_io::obuffer_view u16_sink(u16_wire, u16_wire + sizeof(u16_wire));
	{
		auto ot = fast_io::cond<fast_io::text_encoding::utf8, fast_io::text_encoding::utf16le>(u16_sink);
		io::print(ot, "Hi\u4F60");
		ops::output_stream_finish(ot);
	}
	io::println("utf8->utf16le bytes=", u16_sink.size());

	// 3. UTF-8 <-> GB18030 conversion using fast_io::cond
	char gb_buf[32]{};
	fast_io::obuffer_view gb_sink(gb_buf, gb_buf + sizeof(gb_buf));
	{
		auto to_gb = fast_io::cond<fast_io::text_encoding::utf8, fast_io::text_encoding::gb18030>(gb_sink);
		io::print(to_gb, "\u4E2D\u6587");
		ops::output_stream_finish(to_gb);
	}
	fast_io::ibuffer_view gb_src(gb_sink.cbegin(), gb_sink.cend());
	auto from_gb = fast_io::cond<fast_io::text_encoding::gb18030, fast_io::text_encoding::utf8>(gb_src);
	char roundtrip[32]{};
	fast_io::obuffer_view rt_sink(roundtrip, roundtrip + sizeof(roundtrip));
	auto tr_res = io::transmit(from_gb, rt_sink);
	io::println("gb18030 wire_bytes=", gb_sink.size(), " decoded_bytes=", tr_res.transmitted,
		" text=", std::string_view(rt_sink.data(), rt_sink.size()));

	// 4. Base64 encode/decode with make_otranscoder / make_itranscoder
	char b64_buf[32]{};
	fast_io::obuffer_view b64_sink(b64_buf, b64_buf + sizeof(b64_buf));
	{
		auto enc = fast_io::make_otranscoder(b64_sink, fast_io::transcoders::base64_encode{});
		io::print(enc, "hello");
		ops::output_stream_finish(enc); // emits final padding '='
	}
	fast_io::ibuffer_view b64_src(b64_sink.cbegin(), b64_sink.cend());
	auto dec = fast_io::make_itranscoder(b64_src, fast_io::transcoders::base64_decode{});
	std::string decoded;
	io::scan(dec, decoded);
	io::println("base64=", std::string_view(b64_sink.data(), b64_sink.size()), " decoded=", decoded);

	// 5. Line ending conversion (LF -> CRLF) + rtranscode on bounded regions
	char crlf_buf[32]{};
	fast_io::obuffer_view crlf_sink(crlf_buf, crlf_buf + sizeof(crlf_buf));
	{
		auto eol_out = io::to_crlf(crlf_sink);
		io::print(eol_out, "L1\nL2\n");
		ops::output_stream_finish(eol_out);
	}
	io::println("lf->crlf bytes=", crlf_sink.size());

	char const raw_in[] = "fast";
	char reg_out[16]{};
	fast_io::iregion_view r_in(raw_in, 4u);
	fast_io::oregion_view r_out(reg_out, sizeof(reg_out));
	auto rr = ops::rtranscode(r_in, 0u, 4u, r_out, 0u, fast_io::transcoders::base64_encode{});
	io::println("rtranscode: in=", rr.in_consumed, " out=", rr.out_written,
		" b64=", std::string_view(reg_out, rr.out_written));
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
code_cvt: fast_io-你好
utf8->utf16le bytes=6
gb18030 wire_bytes=4 decoded_bytes=6 text=中文
base64=aGVsbG8= decoded=hello
lf->crlf bytes=8
rtranscode: in=4 out=8 b64=ZmFzdA==
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/net-ipc">Sockets, Pipes &amp; Prozesse</a> für Prozesskommunikation und TCP-Netzwerke. Wie gepufferte Ströme, <code>output_stream_finish</code> und Strom-Dekoratoren intern zusammenwirken, lesen Sie in <a href="#/stream">S · Stream-Modell &amp; Pufferung</a>.</p>
</div>
`
});
