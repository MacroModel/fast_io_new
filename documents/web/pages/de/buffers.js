FIO.page('de', 'buffers', {
  title: 'Gepufferte Dateien & Ströme',
  lead: 'Wählen Sie gezielt zwischen ungepuffertem native_file und gepuffertem obuf_file, ibuf_file sowie iobuf_file, steuern Sie automatisches und explizites Flushen via output_stream_buffer_flush, nutzen Sie thread-sichere lockable-Ströme und arbeiten Sie allokationsfrei im RAM.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Interaktive Animation', kind: 'info' }
  ],
  html: String.raw`
<h2 id="buffered-vs-unbuffered">1. Gepuffert oder ungepuffert: Wann nimmt man was?</h2>
<p>Jeder kleine Aufruf auf einem ungepufferten <code>fast_io::native_file</code> (oder <code>fast_io::out()</code>) löst sofort einen Systemaufruf aus. Verpackt man die Datei dagegen in <code>obuf_file</code>, <code>ibuf_file</code> oder <code>iobuf_file</code>, bündelt ein schneller RAM-Puffer tausende winzige Schreibvorgänge oder Token-Scans zu wenigen großen Blocktransfers.</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Gerätetyp</th><th>Richtung &amp; Pufferung</th><th>Wann am besten einsetzen?</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::native_file</code></td><td>Direktes OS-Handle (kein RAM-Puffer)</td><td>Direktzugriff per <code>pprint</code>/<code>pscan</code>, feste Dateibereiche, sofort sichtbare Trace-Logs oder große Einzelblock-Transfers.</td></tr>
    <tr><td><code>fast_io::obuf_file</code></td><td>Gepufferter Ausgabestrom</td><td>Protokollierung, CSV-/JSON-Berichte, formatierte Tabellen oder viele aufeinanderfolgende <code>io::println</code>-Einträge.</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>Gepufferter Eingabestrom</td><td>Zeilen- oder tokenweises Parsen großer Textdateien mit <code>io::scan</code>.</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>Ein- und Ausgabepuffer</td><td>Temporäre Arbeitsdateien (<code>io_temp</code>) oder Arbeitsabläufe, bei denen zwischen Schreib- und Lesephase geflusht und zurückgespult wird.</td></tr>
  </tbody>
</table>
</div>

<h2 id="flush-lifecycle">2. Automatisches &amp; explizites Flushen (<code>output_stream_buffer_flush</code>)</h2>
<p>Ausgaben in einen Ausgabepuffer bleiben so lange rein im RAM, bis eines von drei Ereignissen eintritt:</p>
<ol class="steps">
  <li><strong>Der Puffer ist voll</strong>: Passt ein neuer Schreibvorgang nicht mehr in den freien Rest des Puffers, leert <code>fast_io</code> den bisherigen Block automatisch ins OS-Handle.</li>
  <li><strong>Expliziter Flush-Aufruf</strong>: Rufen Sie <code>fast_io::operations::output_stream_buffer_flush(bf)</code> immer dann auf, wenn nachfolgende Leser, Metadatenabfragen (wie <code>file_size</code>) oder Kindprozesse aktuelle Bytes sofort sehen müssen.</li>
  <li><strong>Schließen oder Zerstörung</strong>: Ein explizites <code>bf.close()</code> (empfohlen, um Schreibfehler direkt zu prüfen) oder das Verlassen des Gültigkeitsbereichs leert alle übrigen Pufferbytes und schließt anschließend das Handle.</li>
</ol>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::operations::output_stream_buffer_flush(OutStream &&out);
void fast_io::operations::io_stream_rewind_bytes(SeekableHandle &&handle);

// Beispiel: iobuf_file leeren und das innere Handle zum erneuten Lesen zurückspulen
fast_io::operations::output_stream_buffer_flush(iob);
fast_io::operations::io_stream_rewind_bytes(iob.handle);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Gepufferter Ausgabestrom</td><td><code>obuf_file</code>, <code>iobuf_file</code>, <code>obuf_file_lockable</code> oder ein eigenes <code>basic_io_buffer</code>.</td><td>Sendet alle gepufferten Bytes an das darunterliegende OS-Handle, ohne die Datei zu schließen.</td></tr>
      <tr><td><code>handle</code></td><td>Suchfähiges Innen-Handle</td><td>Zugrunde liegendes OS-Handle (etwa <code>iob.handle</code> bei <code>iobuf_file</code>).</td><td>Leeren Sie <code>iobuf_file</code> stets vor dem Zurückspulen von <code>iob.handle</code>, damit der Cursor erst nach dem Flush auf 0 springt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code>, falls der Schreib- oder Seek-Systemaufruf fehlschlägt.</div>
</div>
</div>

<h2 id="visual-anim">3. Pufferung &amp; Überlauf-Flush Schritt für Schritt</h2>
<p>Verfolgen Sie, wie ein 8-Byte-Ausgabepuffer <code>"FAST_IO=12345"</code> aufnimmt: Die ersten 8 Bytes landen vollständig im RAM (0 Festplatten-Syscalls), das 9. Byte löst automatisch den 8-Byte-Flush aus und die übrigen <code>"12345"</code> warten auf den expliziten Flush oder das Schließen:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="thread-safe-and-views">4. Thread-sichere Lock-Ströme &amp; RAM-Puffer-Views</h2>
<p>Wenn mehrere Worker-Threads gleichzeitig Logzeilen in dieselbe Datei schreiben sollen, wechseln Sie von <code>obuf_file</code> auf <code>fast_io::obuf_file_lockable</code> (bzw. <code>ibuf_file_lockable</code> oder <code>iobuf_file_lockable</code>). Jeder Aufruf von <code>io::print</code> / <code>io::println</code> sperrt automatisch für die gesamte Zeile den integrierten Mutex, sodass Zeilen niemals mitten im Wort vermischt werden.</p>
<p>Für allokationsfreies Formatieren direkt in eigenen Stack-Arrays ohne jedes OS-Handle nutzen Sie <code>fast_io::obuffer_view</code> und <code>fast_io::ibuffer_view</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Thread-sichere gepufferte Dateiströme (<fast_io_device.h> einbinden):
fast_io::obuf_file_lockable log(path_or_tag, open_mode...);
fast_io::ibuf_file_lockable  locked_in(path_or_tag, open_mode...);
fast_io::iobuf_file_lockable locked_io(path_or_tag, open_mode...);

// Allokationsfreie Speicher-Strom-Views (<fast_io.h> genügt):
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_tag</code></td><td>Pfad oder <code>fast_io::io_temp</code></td><td>Identische Konstruktorargumente wie bei <code>obuf_file</code> / <code>ibuf_file</code> / <code>iobuf_file</code>.</td><td>Sperrt automatisch einen internen Mutex um jedes Lesen, Schreiben und Flushen; inneres Datei-Handle über <code>log.handle.handle</code> erreichbar.</td></tr>
      <tr><td><code>open_mode...</code></td><td>Optionaler Modus &amp; Rechte</td><td>Optionale <code>fast_io::open_mode</code>-Bitmaske und <code>fast_io::perms</code>.</td><td>Standardwerte entsprechen den ungelockten Varianten.</td></tr>
      <tr><td><code>first, last</code></td><td>Zeigerpaar</td><td>Halboffener Puffer <code>[first, last)</code> des Aufrufers für <code>obuffer_view</code> oder <code>ibuffer_view</code>.</td><td>Über <code>obv.cbegin(), obv.cend()</code> bzw. <code>obv.data(), obv.size()</code> lässt sich der geschriebene Bereich direkt auslesen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Besitzende Lock-Ströme bzw. leichtgewichtige nicht-besitzende RAM-Views.</div>
  <div class="throws"><strong>Wirft:</strong> Lock-Ströme werfen <code>fast_io::error</code> bei Open-/I/O-Fehlern; RAM-Views werfen bei Überlauf bzw. vorzeitigem EOF beim Scannen.</div>
</div>
</div>

<h2 id="compiled-example">5. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_buffers_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <thread>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

using tiny_traits = fast_io::basic_io_buffer_traits<
	fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_traits>;

int main()
{
	// 1. RAM buffering & automatic flush on overflow vs explicit flush
	fast_io::native_file raw_file(fast_io::io_temp);
	{
		tiny_obuf ob(raw_file);
		io::print(ob, "FAST_");
		io::println("after 'FAST_': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "IO="); // 5 + 3 = 8 B fits exactly inside 8 B buffer!
		io::println("after 'IO=': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "12345"); // triggers auto-flush of 8 B, buffers 5 B
		io::println("after '12345': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		ops::output_stream_buffer_flush(ob); // explicit flush of remainder
		io::println("after flush: buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));
	}

	// 2. Switching iobuf_file from write to read: flush + rewind underlying handle
	{
		fast_io::iobuf_file iob(fast_io::io_temp);
		io::println(iob, "port ", 8080);
		ops::output_stream_buffer_flush(iob);
		ops::io_stream_rewind_bytes(iob.handle);
		std::string key;
		int port{};
		io::scan(iob, key, port);
		io::println("iobuf_file scan: ", key, "=", port);
	}

	// 3. Thread-safe locked stream across 4 threads (zero interleaved lines)
	{
		fast_io::obuf_file_lockable log(fast_io::io_temp);
		{
			std::vector<std::jthread> workers;
			for (int tid = 0; tid < 4; ++tid)
			{
				workers.emplace_back([&log, tid] {
					io::println(log, "worker=", tid, " status=ok");
				});
			}
		}
		ops::output_stream_buffer_flush(log);
		io::println("locked_bytes=", fast_io::file_size(log.handle.handle));
	}

	// 4. Zero-allocation RAM buffer views
	char ram[32]{};
	fast_io::obuffer_view obv(ram, ram + sizeof(ram));
	io::print(obv, "99 100");
	fast_io::ibuffer_view ibv(obv.cbegin(), obv.cend());
	int a{}, b{};
	io::scan(ibv, a, b);
	io::println("ram_views: ", a, "+", b, "=", a + b);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
after 'FAST_': buffered=5 on_disk=0
after 'IO=': buffered=8 on_disk=0
after '12345': buffered=5 on_disk=8
after flush: buffered=0 on_disk=13
iobuf_file scan: port=8080
locked_bytes=76
ram_views: 99+100=199
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/transcode">Kodierung &amp; Zeilenenden</a> für das direkte Umkodieren von UTF, GB18030, Base64 und CRLF. Details zum internen Dreizeiger-Puffermodell (<code>buffer_begin</code> / <code>buffer_curr</code> / <code>buffer_end</code>) und zur Strom-Normalisierung lesen Sie in <a href="#/stream">S · Stream-Modell &amp; Pufferung</a>.</p>
</div>
`
});
