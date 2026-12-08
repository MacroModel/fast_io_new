FIO.page('de', 'tut-async', {
  title: 'Asynchrone E/A nutzen',
  lead: 'Umschließen Sie beliebige Dateien, Puffer oder Speicherbereiche mit fast_io::mnp::async(...), und treiben Sie Aufgaben über .get(), co_await oder wait_all asynchron an – ohne Ihre E/A-Aufrufe umzuschreiben.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'info' },
    { text: 'mnp::async', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="when-async">1. Wann sich <code>mnp::async</code> lohnt</h2>
<p>Die alltäglichen Funktionen <code>io::println</code>, <code>io::pprint</code>, <code>io::rprint</code>, <code>io::scan</code>, <code>io::pscan</code> und <code>io::transmit</code> laufen standardmäßig synchron ab. Sobald Sie Datenträger- oder Netzwerkwartezeiten mit CPU-Berechnungen überlappen, mehrere positionierte Lesevorgänge gleichzeitig anstoßen oder innerhalb einer C++20-Coroutine pausieren möchten, umschließen Sie das Zielgerät oder den Stream einfach mit <code>fast_io::mnp::async(...)</code>.</p>
<p>Reihenfolge der Parameter und Formatierungsregeln bleiben unverändert. Statt sofort <code>void</code> oder einen Byte-Versatz zurückzugeben, liefert der Aufruf ein wartefähiges Task-Handle (<code>fast_io::async::task&lt;R&gt;</code>), das erst startet, sobald Sie <code>.get()</code> aufrufen, <code>co_await</code> nutzen oder es an <code>fast_io::async::wait_all</code> übergeben.</p>

<h2 id="interactive-demo">2. Interaktive Vorschau zur asynchronen Ausführung</h2>
<p>Wechseln Sie im folgenden Widget zwischen positionierten Schreibvorgängen, Coroutine-Unterbrechungen, gebündelten <code>wait_all</code>-Lesevorgängen und transcodierten Übertragungen, um Kernel-Ringwarteschlangen (<code>io_uring</code> / <code>IoRing</code>) und Worker-Pool-Fallbacks zu vergleichen:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="core-calls">3. Häufige asynchrone Aufrufe &amp; Parameter</h2>

<h3 id="api-mnp-async">3.1 Ziele mit <code>mnp::async</code> umschließen</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Beliebige Datei, Pufferansicht, Speicherregion oder Transcoder umschließen:
auto task1 = fast_io::io::println(fast_io::mnp::async(file), "status=", 200);
auto task2 = fast_io::io::pprint(fast_io::mnp::async(file), fast_io::mnp::beg(0), "HDR");
auto task3 = fast_io::io::rprint(fast_io::mnp::async(reg), 0u, "item=", 42);
auto task4 = fast_io::io::scan(fast_io::mnp::async(in_buf), word);
auto task5 = fast_io::io::transmit(fast_io::mnp::async(src), fast_io::mnp::async(dst));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Hinweise &amp; Regeln</th></tr></thead>
    <tbody>
      <tr><td><code>target</code></td><td>Datei, Puffer, Region oder Transcoder</td><td>Übergeben Sie einen Lvalue (wird bis zum Abschluss ausgeliehen) oder verschieben Sie einen Rvalue in <code>mnp::async(target)</code>.</td><td>Ausgeliehene Lvalues müssen gültig bleiben, bis <code>.get()</code>, <code>co_await</code> oder <code>wait_all</code> beendet ist.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>fast_io::intfpos_t</code>, <code>fpos</code> oder <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td>Positionierte Aufrufe (<code>pprint</code>/<code>pscan</code>) akzeptieren nicht-negative Ganzzahlen, <code>mnp::beg(n &ge; 0)</code>, <code>mnp::cur(n)</code> und <code>mnp::end(n)</code>. Regionsaufrufe (<code>rprint</code>) erlauben nur <code>beg(&ge; 0)</code> und <code>end(&le; 0)</code>.</td><td><code>mnp::cur(n)</code> arbeitet bei positionierten Aufrufen relativ zum aktuellen Stream-Cursor, <strong>ohne diesen zu verschieben</strong>. Regionen besitzen keinen Cursor: <code>cur</code> wird zur Übersetzungszeit abgelehnt, ein dynamisches positives <code>mnp::end(+n)</code> wirft <code>fast_io::error (Invalid argument)</code>.</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>Werte &amp; Manipulatoren</td><td>Identische Formatierungs- oder Scan-Argumente wie beim synchronen Aufruf.</td><td><code>io::transmit</code> unterstützt <code>mnp::async</code> auf einer Seite oder auf beiden Seiten gleichzeitig.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> Liefert ein wartefähiges Task-Objekt, dessen Ergebnistyp genau dem synchronen Gegenstück entspricht (<code>void</code> bei <code>println</code>/<code>scan</code>, <code>fast_io::intfpos_t</code> bei <code>pprint</code>/<code>pscan</code>, <code>std::size_t</code> bei <code>rprint</code>, <code>fast_io::transmit_result</code> bei <code>transmit</code>).</div>
  <div class="throws"><strong>Fehlerbehandlung:</strong> Das reine Erstellen des Wrappers wirft nie. E/A-Fehler, Parse-Fehler oder unzulässige Offsets werden erst bei <code>.get()</code>, <code>co_await</code> oder <code>wait_all</code> als <code>fast_io::error</code> ausgelöst.</div>
</div>
</div>

<h3 id="api-driving">3.2 Tasks ausführen: <code>.get()</code>, <code>co_await</code>, <code>wait_all</code> und <code>invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. Synchrones Warten aus normalen Funktionen:
auto end_off = fast_io::io::pprint(fast_io::mnp::async(file), 0, "ok").get();

// 2. Anhalten in einer Coroutine mit Rückgabetyp fast_io::async::task<T>:
fast_io::async::task<std::size_t> write_job(fast_io::native_file &out);

// 3. Mehrere asynchrone Operationen gemeinsam als Batch ausführen:
fast_io::async::wait_all(op1, op2, op3);
fast_io::async::wait_all_range(ops.begin(), ops.end());

// 4. CPU-intensive Aufgaben aus einer Coroutine auf Worker-Threads auslagern:
auto value = co_await fast_io::async::invoke([&] { return compute_hash(); });
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>op1, op2, ...</code></td><td>Asynchrone Operationen oder <code>task&lt;T&gt;</code></td><td>Beliebig viele ausstehende Tasks für <code>wait_all(...)</code>.</td><td>Reicht Kernel-Aufträge gebündelt ein, wenn die OS-Ringwarteschlange Batch-Submission unterstützt.</td></tr>
      <tr><td><code>first, last</code></td><td>Iteratoren / Zeiger</td><td>Halboffener Bereich <code>[first, last)</code> homogener Tasks für <code>wait_all_range</code>.</td><td>Praktisch, wenn die Anzahl der Lese-/Schreibvorgänge erst zur Laufzeit feststeht.</td></tr>
      <tr><td><code>fn</code></td><td>Aufrufbares Objekt</td><td>Parameterloses Lambda oder Funktion für <code>fast_io::async::invoke(fn)</code>.</td><td>Läuft im Worker-Thread und liefert ein mit <code>co_await</code> nutzbares <code>fast_io::async::task&lt;R&gt;</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>.get()</code> und <code>co_await</code> liefern das Ergebnis <code>R</code>; <code>wait_all</code> und <code>wait_all_range</code> liefern <code>void</code>.</div>
  <div class="throws"><strong>Fehlerbehandlung:</strong> Jede Ausnahme einer Teiloperation oder eines <code>invoke</code>-Callbacks wird aus <code>.get()</code>, <code>co_await</code> oder <code>wait_all</code> weitergeleitet.</div>
</div>
</div>

<h2 id="backends">4. Auswahl von Kernel-Ringen vs. Thread-Pool-Fallback</h2>
<p><code>fast_io</code> wählt je Plattform und Endpunkt selbstständig das schnellste verfügbare Ausführungs-Backend – eine manuelle Event-Loop-Initialisierung entfällt:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Plattform</th><th>Primärer Kernel-Pfad</th><th>Automatischer Fallback</th><th>Optionales Deaktivierungs-Makro</th></tr></thead>
  <tbody>
    <tr><td>Linux</td><td><code>io_uring</code> (sowie <code>epoll</code> für Sockets/Pipes)</td><td>POSIX Worker-Thread-Pool / <code>poll</code></td><td>Vor <code>&lt;fast_io.h&gt;</code> <code>FAST_IO_DISABLE_IO_URING</code> oder <code>FAST_IO_DISABLE_EPOLL</code> definieren</td></tr>
    <tr><td>Windows</td><td><code>IoRing</code> / IOCP / Registered I/O</td><td>Elastische Windows-Wait-Threads</td><td><code>FAST_IO_DISABLE_NT_IORING</code> definieren, um auf IOCP zurückzufallen</td></tr>
    <tr><td>macOS / BSD</td><td><code>kqueue</code></td><td>POSIX <code>poll</code> / Worker-Threads</td><td><code>FAST_IO_DISABLE_KQUEUE</code> definieren</td></tr>
    <tr><td>Single-Thread / Freestanding</td><td>Kooperativer Inline-Scheduler</td><td>Läuft direkt inline bei gesetztem <code>FAST_IO_DISABLE_ASYNC_WORKERS</code></td><td><code>FAST_IO_DISABLE_ASYNC_WORKERS</code> definieren</td></tr>
  </tbody>
</table>
</div>
<p>Um eine Coroutine gezielt auf einem eigenen <code>fast_io::parallel::work_stealing_pool</code> fortzusetzen, rufen Sie innerhalb Ihres <code>fast_io::async::task</code> einfach <code>co_await fast_io::parallel::schedule_on(pool);</code> auf.</p>

<h2 id="verified-example">5. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Binden Sie <code>&lt;string&gt;</code> und <code>&lt;string_view&gt;</code> stets vor <code>&lt;fast_io.h&gt;</code> ein. Das folgende Programm lässt sich sauber mit <code>g++ -std=c++26 -O2 -I include -pthread</code> kompilieren und ausführen:</p>
<script type="text/x-code" data-lang="cpp" data-title="async_guide_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ax = fast_io::async;

ax::task<std::size_t> append_async_log(fast_io::native_file &file, int seq)
{
	auto end1 = co_await io::pprint(mnp::async(file), mnp::beg(0), "SEQ=", seq, " ");
	auto end2 = co_await io::pprint(mnp::async(file), mnp::end(0), "[TAIL]");
	co_return static_cast<std::size_t>(end2 - end1);
}

int main()
{
	fast_io::native_file file{fast_io::io_temp};

	// 1. Synchrones .get() auf mnp::async-Stream & positionierte Schreibvorgänge
	io::println(mnp::async(file), "line1 42").get();

	// mnp::cur(0) adressiert relativ zum Stream-Cursor, ohne ihn zu bewegen
	auto before_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);
	auto p_end = io::pprint(mnp::async(file), mnp::cur(0), "[PATCH]").get();
	auto after_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);

	// 2. Coroutine-Task mit co_await + End-Anker mnp::end(0)
	fast_io::native_file logf{fast_io::io_temp};
	auto tail_len = append_async_log(logf, 77).get();

	// 3. Asynchrones rprint in eine Speicherregion
	char rbuf[32]{};
	fast_io::ioregion_view reg{rbuf, sizeof(rbuf)};
	auto reg_len = io::rprint(mnp::async(reg), 0u, "A=100 B=200").get();

	// 4. Asynchrones scan auf ibuffer_view + positioniertes pscan
	fast_io::ibuffer_view iv{rbuf, rbuf + reg_len};
	std::string k1;
	int v1{};
	io::scan(mnp::async(iv), k1).get();
	auto ps_end = io::pscan(mnp::async(logf), mnp::beg(4), v1).get();

	// 5. Gebündelte parallele Lesevorgänge über wait_all
	char chk1[7]{}, chk2[6]{};
	ax::wait_all(
		fast_io::operations::pread_all(mnp::async(file), 9, chk1, sizeof(chk1)),
		fast_io::operations::pread_all(mnp::async(logf), mnp::end(-6), chk2, sizeof(chk2))
	);

	// 6. Asynchrones transmit zwischen Speicherpuffern
	char dst[32]{};
	fast_io::ibuffer_view src_v{rbuf, rbuf + reg_len};
	fast_io::obuffer_view dst_v{dst, dst + sizeof(dst)};
	auto tx_res = io::transmit(mnp::async(src_v), mnp::async(dst_v)).get();

	io::println("before_cur=", before_cur,
				" p_end=", p_end,
				" after_cur=", after_cur,
				" tail_len=", tail_len,
				" reg_len=", reg_len,
				" k1=", k1,
				" v1=", v1,
				" ps_end=", ps_end,
				" chk1=", std::string_view{chk1, sizeof(chk1)},
				" chk2=", std::string_view{chk2, sizeof(chk2)},
				" tx=", tx_res.transmitted);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ -std=c++26 -O2 -pthread)">
before_cur=9 p_end=16 after_cur=9 tail_len=6 reg_len=11 k1=A=100 v1=77 ps_end=6 chk1=[PATCH] chk2=[TAIL] tx=11
</script>

<h2 id="pitfalls">6. Häufige Fallstricke</h2>
<ul>
  <li><strong><code>.get()</code> oder <code>co_await</code> vergessen:</strong> Aufrufe mit <code>mnp::async(...)</code> starten verzögert – wer den Task ohne <code>.get()</code>, <code>co_await</code> oder <code>wait_all</code> verwirft, führt die E/A nicht bis zum Ende aus.</li>
  <li><strong>Kurzlebige lokale Puffer:</strong> Halten Sie Quell-Strings, Arrays und Dateideskriptoren so lange gültig, bis die erwartete Operation abgeschlossen ist.</li>
  <li><strong><code>mnp::cur</code> auf Regionsansichten:</strong> <code>io::rprint(mnp::async(reg), mnp::cur(0), ...)</code> schlägt schon beim Kompilieren fehl, da Speicherregionen keinen Cursor haben. Nutzen Sie auf Regionen nur <code>mnp::beg(&ge; 0)</code> oder nicht-positive <code>mnp::end(&le; 0)</code>.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Möchten Sie wissen, wie es intern funktioniert?</p>
  <p>Lesen Sie in der Entwicklerdokumentation <a href="#/sync-async">Async-Point-Graph &amp; mnp::async</a> sowie <a href="#/async-backends">OS-Async-Ringe vs. User-Space-Brücken</a> für Details zu Observation-Points, <code>io_uring</code>-/<code>IoRing</code>-Batching und Coroutine-Schedulern.</p>
</div>
`
});
