FIO.page('de', 'net-ipc', {
  title: 'Sockets, Pipes & Prozesse',
  lead: 'Kommunizieren Sie zwischen Strömen und Kindprozessen mit native_pipe, iobuf_pipe und native_process, formatieren und parsen Sie ipv4/ipv6-Endpunkte, lösen Sie Hostnamen per to_ip auf und betreiben Sie TCP-Server/Clients mit native_socket_file und iobuf_socket_file.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Pipes, Prozesse & TCP', kind: 'info' }
  ],
  html: String.raw`
<h2 id="pipes">1. Anonyme Pipes: <code>native_pipe</code> &amp; <code>iobuf_pipe</code></h2>
<p>Pipes verbinden ein schreibbares Ausgabe-Ende (<code>.out()</code>) über OS-Deskriptoren direkt im Speicher mit einem lesbaren Eingabe-Ende (<code>.in()</code>). Verwenden Sie <code>fast_io::native_pipe</code> für ungepufferte OS-Zugriffe oder zum Weiterreichen roher Enden an Kindprozesse, und <code>fast_io::iobuf_pipe</code>, wenn Sie direkt gepuffertes <code>io::println</code> und <code>io::scan</code> auf der Pipe möchten.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_pipe raw_pipe;   // raw_pipe.in() (Lese-Ende), raw_pipe.out() (Schreib-Ende)
fast_io::iobuf_pipe  buf_pipe;   // buf_pipe.handle.in(), buf_pipe.handle.out()

buf_pipe.handle.out().close();   // EOF an wartende Leser der Pipe signalisieren
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Member / Helfer</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>raw_pipe</code></td><td><code>native_pipe</code></td><td>Besitzt ein ungepuffertes OS-Pipe-Paar für Lesen und Schreiben.</td><td>Zugriff auf die beiden Enden über <code>raw_pipe.in()</code> und <code>raw_pipe.out()</code>.</td></tr>
      <tr><td><code>buf_pipe</code></td><td><code>iobuf_pipe</code></td><td>Umschließt <code>native_pipe</code> mit Ein-/Ausgabepuffern für direktes <code>io::print</code> und <code>io::scan</code>.</td><td>Vor dem Schließen des Schreib-Endes stets <code>output_stream_buffer_flush(buf_pipe)</code> aufrufen.</td></tr>
      <tr><td><code>.out().close()</code></td><td>Methodenaufruf</td><td>Schließt das Schreib-Ende der Pipe gezielt.</td><td>Unverzichtbar, bevor man im selben Thread bis EOF liest, damit der Leser nicht blockiert.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> RAII-Pipe-Handles, die beim Verlassen des Scopes automatisch geschlossen werden.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code>, falls Anlegen, Flushen oder Schließen der Pipe fehlschlägt.</div>
</div>
</div>

<h2 id="processes">2. Kindprozesse starten &amp; abwarten (<code>native_process</code>)</h2>
<p><code>fast_io::native_process</code> startet ausführbare Programme direkt ohne Zwischen-Shell und verdrahtet Standard-Eingabe, -Ausgabe und -Fehlerkanal sauber mit Dateien, <code>posix_dev_null()</code> oder Pipe-Handles.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_process proc{
    executable_path,
    fast_io::native_process_args{arg1, arg2, ...},
    env_args,
    {stdin_dev, stdout_dev, stderr_dev},
    fast_io::process_mode::follow
};
auto status = fast_io::wait(proc); // status.wait_loc
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>executable_path</code></td><td>Pfad / String-View</td><td>Pfad zum ausführbaren Programm (z. B. <code>"/usr/bin/echo"</code>).</td><td>Direkte Ausführung durch das OS ohne Shell-Expansion.</td></tr>
      <tr><td><code>args</code></td><td><code>native_process_args</code></td><td>Kommandozeilenargumente nach <code>argv[0]</code>.</td><td>Ohne Zusatzargumente einfach <code>{}</code> übergeben.</td></tr>
      <tr><td><code>env_args</code></td><td>Umgebungsvariablen</td><td>Eigene Umgebungsliste oder <code>{}</code> zum Vererben der Elternumgebung.</td><td>Leere Klammern <code>{}</code> übernehmen die aktuelle Prozessumgebung.</td></tr>
      <tr><td><code>{stdin_dev, stdout_dev, stderr_dev}</code></td><td>Stdio-Trio</td><td>Handles wie <code>fast_io::posix_dev_null()</code>, <code>pipe.handle</code>, <code>fast_io::out()</code> oder <code>fast_io::err()</code>.</td><td>Schließen Sie nicht benötigte Eltern-Pipe-Schreibenden direkt nach dem Start, damit der Leser nach Kind-Exit EOF erkennt.</td></tr>
      <tr><td><code>mode</code></td><td><code>fast_io::process_mode</code></td><td>Optionale Startflags; geben Sie <code>fast_io::process_mode::follow</code> an, wenn der Programmpfad ein Symlink sein kann.</td><td>Der Standardmodus folgt keinen Symlinks und lehnt etwa <code>/usr/bin/echo</code> &rarr; coreutils unter Linux ab.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::wait(proc)</code> wartet auf das Prozessende und liefert eine Struktur mit <code>.wait_loc</code> (<code>0</code> bei regulärem Exit).</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei fehlender Datei, blockiertem Symlink ohne <code>process_mode::follow</code> oder Wait-Fehlern.</div>
</div>
</div>

<h2 id="ip-and-dns">3. IPv4-/IPv6-Adressen formatieren, parsen &amp; auflösen</h2>
<p>Erzeugen Sie <code>fast_io::ipv4</code> und <code>fast_io::ipv6</code> direkt, geben Sie sie per <code>io::println</code> aus, parsen Sie Eingabestrings ohne Exceptions mit <code>parse_by_scan</code> + <code>mnp::ip_scan_generic</code> oder lösen Sie Hostnamen via <code>native_dns_file</code> und <code>to_ip</code> auf:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::ipv4 v4{{127, 0, 0, 1}, port};
fast_io::ipv6 v6{};

auto [ptr, ec] = fast_io::parse_by_scan(
    first, last, fast_io::mnp::ip_scan_generic<fast_io::mnp::ip_scan_default_flags>(v6));

// DNS-Auflösung (benötigt System-/Netzwerk-DNS-Resolver):
fast_io::native_dns_file dns(hostname);
fast_io::ip resolved = fast_io::to_ip(dns, port); // oder fast_io::to_ip_address(dns)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>{a,b,c,d}, port</code></td><td>Oktette + Port</td><td>4 IPv4-Oktette und <code>std::uint_least16_t</code>-Portnummer (z. B. <code>8080</code>).</td><td>Wird per <code>io::println</code> direkt als <code>127.0.0.1:8080</code> gedruckt.</td></tr>
      <tr><td><code>first, last</code></td><td>Zeichenbereich</td><td>Zeiger auf einen Endpunktstring wie <code>"[2001:db8::1]:443"</code>.</td><td>Prüfen Sie <code>ec == fast_io::parse_code::ok</code> auf gültige Syntax.</td></tr>
      <tr><td><code>hostname</code>, <code>port</code></td><td>Hostname + Port</td><td>Hostname für <code>native_dns_file</code> und Port für <code>to_ip</code>.</td><td>Hinweis: Externe Namensauflösung benötigt eine funktionierende DNS-/Netzwerkverbindung (in Offline-Sandboxes nicht ausgeführt).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>parse_by_scan</code> liefert <code>{ptr, ec}</code>; <code>to_ip</code> liefert ein <code>fast_io::ip</code> passend für <code>tcp_connect</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>parse_by_scan</code> wirft niemals Exceptions; <code>native_dns_file</code> wirft <code>fast_io::error</code> bei fehlgeschlagener Auflösung.</div>
</div>
</div>

<h2 id="tcp-sockets">4. TCP-Sockets: <code>native_socket_file</code> &amp; <code>iobuf_socket_file</code></h2>
<p>Binden Sie <code>&lt;fast_io_device.h&gt;</code> ein, halten Sie im Scope einen <code>fast_io::net_service</code>-Guard (portabel für Winsock unter Windows, kostenfrei unter POSIX) und nutzen Sie für Listen, Accept und Connect dieselben Strom-Funktionen:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::net_service service; // während aktiver Socket-Nutzung lebend halten
fast_io::native_socket_file listener(fast_io::tcp_listen(port));
fast_io::iobuf_socket_file  conn(fast_io::tcp_accept(listener));
fast_io::iobuf_socket_file  client(fast_io::tcp_connect(endpoint));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>port</code></td><td><code>std::uint_least16_t</code></td><td>TCP-Port zum Binden und Lauschen (z. B. <code>39481</code>).</td><td><code>tcp_listen</code> öffnet ein gebundenes Listening-Socket.</td></tr>
      <tr><td><code>listener</code></td><td><code>native_socket_file</code></td><td>Lauschendes Socket für <code>fast_io::tcp_accept</code>.</td><td>Blockiert bis zum nächsten eingehenden Client und liefert die neue Verbindung.</td></tr>
      <tr><td><code>endpoint</code></td><td><code>ipv4</code> / <code>ipv6</code> / <code>ip</code></td><td>Zieladresse + Port (z. B. <code>ipv4{{127, 0, 0, 1}, port}</code> oder <code>to_ip(dns, port)</code>).</td><td>Umschlossen in <code>iobuf_socket_file</code> stehen gepuffertes <code>io::println</code>/<code>io::scan</code> bereit; <code>conn.close()</code> leert vor dem Schließen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Besitzende Socket-Objekte (<code>native_socket_file</code> ungepuffert, <code>iobuf_socket_file</code> gepuffert).</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Fehlern in Bind, Connect, Accept oder Socket-I/O.</div>
</div>
</div>

<h2 id="compiled-example">5. Lokales Beispiel (Pipes, Kindprozess, IPv4/IPv6 &amp; Loopback-TCP)</h2>
<p>Lokal kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code> (externe DNS-Abfragen wurden für Offline-Reproduzierbarkeit weggelassen):</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_net_ipc_demo.cc">
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Anonymous pipe: iobuf_pipe
	{
		fast_io::iobuf_pipe pipe;
		io::println(pipe, "pipe-msg ", 2026);
		ops::output_stream_buffer_flush(pipe);
		pipe.handle.out().close(); // send EOF to reader
		std::string tag;
		int year{};
		io::scan(pipe, tag, year);
		io::println("pipe_read: ", tag, " ", year);
	}

	// 2. Spawning a child process with native_process and reading its stdout
	{
		fast_io::iobuf_pipe child_out;
		fast_io::native_process proc{
			"/usr/bin/echo",
			fast_io::native_process_args{"hello-from-child"},
			{},
			{fast_io::posix_dev_null(), child_out.handle, fast_io::err()},
			fast_io::process_mode::follow};
		child_out.handle.out().close();

		std::string word;
		io::scan(child_out, word);
		auto ec = wait(proc);
		io::println("child_out: ", word, " exit_code=", ec.wait_loc);
	}

	// 3. IPv4 / IPv6 formatting & parsing
	{
		fast_io::ipv4 v4{{127, 0, 0, 1}, 8080};
		fast_io::ipv6 v6{};
		std::string_view v6_txt = "[2001:db8::1]:443";
		auto [ptr, ec] = fast_io::parse_by_scan(
			v6_txt.data(), v6_txt.data() + v6_txt.size(),
			mnp::ip_scan_generic<mnp::ip_scan_default_flags>(v6));
		io::println("ipv4=", v4, " ipv6_ok=", (ec == fast_io::parse_code::ok), " ipv6=", v6);
	}

	// 4. Loopback TCP socket server + client via native_socket_file / iobuf_socket_file
	{
		fast_io::net_service service;
		constexpr std::uint_least16_t port = 39481;
		fast_io::native_socket_file listener(fast_io::tcp_listen(port));
		std::jthread server([&] {
			fast_io::iobuf_socket_file conn(fast_io::tcp_accept(listener));
			io::println(conn, "pong ", 77);
			conn.close();
		});
		fast_io::iobuf_socket_file client(fast_io::tcp_connect(fast_io::ipv4{{127, 0, 0, 1}, port}));
		std::string reply;
		int code{};
		io::scan(client, reply, code);
		io::println("loopback_tcp: ", reply, " ", code);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
pipe_read: pipe-msg 2026
child_out: hello-from-child exit_code=0
ipv4=127.0.0.1:8080 ipv6_ok=1 ipv6=[2001:db8::1]:443
loopback_tcp: pong 77
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/legacy">Interop mit FILE* / iostream</a> für die schrittweise Nutzung neben C/C++-Altcode. Wie sich <code>native_socket_file</code>, <code>native_pipe</code> und <code>iobuf_pipe</code> in die OS-Handle-Hierarchie einfügen, lesen Sie in <a href="#/device-layers">Sechs Dateischichten &amp; Handle-Cast</a>.</p>
</div>
`
});
