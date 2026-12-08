FIO.page('de', 'glossary', {
  title: 'Glossar',
  lead: 'Alphabetischer Index von 100 fast_io-Schlüsselbegriffen: Streams, Dateien, Manipulatoren, Formatierung, Parsing, Strings, Positions-/Regionen-I/O sowie knappe [Dev]-Verweise auf die Entwicklerdoku.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: '100 Begriffe · A–Z', kind: 'info' }
  ],
  html: String.raw`
<h2 id="quick-jump">1. Schnelleinstieg: Häufige Basisbegriffe</h2>
<div class="callout tip">
  <p class="callout-title">Aufbau der Einträge</p>
  <p>Einträge mit dem Abzeichen <strong>Handbuch</strong> behandeln alltägliche APIs und verlinken direkt zu den Tutorials. Einträge mit <strong>[Dev]</strong> fassen interne Mechanismen verständlich zusammen und verweisen auf die Entwicklerdokumentation. Alle Begriffe sind sprachspezifisch alphabetisch sortiert.</p>
</div>
<p>Neu bei <code>fast_io</code>? Starten Sie mit diesen besonders häufigen Begriffen, bevor Sie die vollständige Liste durchsuchen:</p>
<p style="display:flex;flex-wrap:wrap;gap:8px;line-height:1.9"><a class="badge ok" href="#/glossary/term-print">io::print / println</a> <a class="badge ok" href="#/glossary/term-scan">io::scan</a> <a class="badge ok" href="#/glossary/term-manipulator">mnp::*</a> <a class="badge ok" href="#/glossary/term-obuf-file">obuf_file / ibuf_file</a> <a class="badge ok" href="#/glossary/term-native-file">native_file</a> <a class="badge ok" href="#/glossary/term-open-mode">open_mode</a> <a class="badge ok" href="#/glossary/term-concat-std">concat_std / concat_fast_io</a> <a class="badge ok" href="#/glossary/term-to">io::to / inplace_to</a> <a class="badge ok" href="#/glossary/term-error">fast_io::error</a> <a class="badge ok" href="#/glossary/term-parse-by-scan">io::parse_by_scan</a> <a class="badge ok" href="#/glossary/term-positioned-io">pprint / pscan</a> <a class="badge ok" href="#/glossary/term-region-io">rprint / rscan</a> <a class="badge ok" href="#/glossary/term-anchor">seek_beg / cur / end</a> <a class="badge ok" href="#/glossary/term-transmit">io::transmit</a></p>

<h2 id="alphabetical-terms">2. Alphabetisches Glossar (A–Z)</h2>
<dl class="defs">
  <dt id="term-dev-adl">ADL-Erweiterungspunkte (<code>print_define</code> / <code>scan_define</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Mechanismus, mit dem eigene Typen per Argument-Dependent Lookup im eigenen Namensraum druck- und scanbar werden. <a href="#/custom-types">Siehe auch: custom-types</a></dd>
  <dt id="term-anchor">Anker (<code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Bezugspunkt für Versätze bei Positions- oder Regionen-I/O (<code>seek_beg</code>, <code>seek_cur</code>, <code>seek_end</code> bzw. <code>mnp::beg</code>, <code>mnp::cur</code>, <code>mnp::end</code>). Bei Positioned-I/O (<code>pprint</code>/<code>pscan</code>) bezieht sich <code>mnp::cur(n)</code> auf den aktuellen Stream-Cursor, ohne ihn zu verschieben. Region-I/O (<code>rprint</code>/<code>rscan</code>) erlaubt nur <code>beg</code> und <code>end</code> und lehnt <code>cur</code> ab. <a href="#/tut-positioned">Siehe auch: tut-positioned</a></dd>
  <dt id="term-dev-async-backend">Asynchrone Backends (<code>io_uring</code> / IOCP / kqueue) <span class="badge info">[Dev]</span></dt>
  <dd>Kernel-Event-Ring-Adapter, die nicht-blockierende Requests einreichen und pausierte Koroutinen bei Abschluss fortsetzen. <a href="#/async-backends">Siehe auch: async-backends</a></dd>
  <dt id="term-dev-tx-batch">Batch-Commit-Scheduling (<code>pcommit_batch</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Bündelung mehrerer Positions- oder Regionenschreibvorgänge unter gemeinsamen Persistenzbarrieren zur Reduktion von Sync-Latenz. <a href="#/tx-batch">Siehe auch: tx-batch</a></dd>
  <dt id="term-custom-type-user">Benutzerdefinierte Ausgabetypen <span class="badge ok">Handbuch</span></dt>
  <dd>Eigene Structs lassen sich ohne <code>operator&lt;&lt;</code> direkt in <code>io::print</code> und <code>concat_std</code> einbinden (Details siehe zugehöriger <code>[Dev]</code>-Eintrag). <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-width">Breite &amp; Ausrichtung (<code>mnp::left</code> / <code>right</code> / <code>middle</code> / <code>internal</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Manipulatoren für Feldbreite, Ausrichtung und Füllzeichen (z. B. <code>mnp::right(42, 6, '0')</code> ergibt <code>000042</code>; <code>internal</code> fügt Füllzeichen nach dem Vorzeichen ein). <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-c-stdin">C-Stream-Wrapper (<code>c_stdin</code> / <code>wc_stdout</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Overhead-freie Observer für C-<code>stdin</code>, <code>stdout</code> und <code>stderr</code> in schmalen, weiten (<code>wc_stdout()</code>) und UTF-8-Varianten. <a href="#/legacy">Siehe auch: legacy</a></dd>
  <dt id="term-modules">C++20-Module (<code>share/fast_io/</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>C++20-Moduldateien unter <code>share/fast_io/</code>, die u. a. <code>fast_io::fpos</code> sowie <code>seek_beg</code>/<code>cur</code>/<code>end</code> exportieren. <a href="#/install">Siehe auch: install</a></dd>
  <dt id="term-char-arrays"><code>char[N]</code>-Arrays vs. String-Literale bei der Ausgabe <span class="badge ok">Handbuch</span></dt>
  <dd>String-Literale geben ihren Text direkt aus; für rohe Zeiger oder veränderliche Puffer nutzen Sie explizit <code>mnp::os_c_str</code> oder <code>mnp::strvw</code>. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-compile-time-fmt">Compile-Time-Formatstrings (<code>fast_io::fmt::print</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Optionales Frontend in <code>&lt;fast_io_format/format.h&gt;</code> für <code>{}</code>- und <code>%</code>-Syntax; nicht-konstante Laufzeit-Formatarrays werden beim Kompilieren abgewiesen. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-dev-cdp">Concept-Driven Polymorphism (CDP) <span class="badge info">[Dev]</span></dt>
  <dd>Statische C++20-Concept-Architektur ohne Virtual-Tabellen, sodass Geräte und Decorator direkt zu spezialisiertem Code kompilieren. <a href="#/cdp-intro">Siehe auch: cdp-intro</a></dd>
  <dt id="term-dev-cpo-network">CPO-Fallback- &amp; Dispatch-Netzwerk <span class="badge info">[Dev]</span></dt>
  <dd>Internes Dispatch-Netzwerk, das High-Level-Aufrufe automatisch auf das schnellste verfügbare Geräteprimitiv abbildet. <a href="#/cpo-network">Siehe auch: cpo-network</a></dd>
  <dt id="term-decorator">Decorator-Gerät <span class="badge ok">Handbuch</span></dt>
  <dd>Zusammensetzbare Zwischenschicht über einem Stream oder einer Datei, die während der I/O transparent Transkodierungen oder Hashes berechnet. <a href="#/tut-combining">Siehe auch: tut-combining</a></dd>
  <dt id="term-drivers">Drittanbieter-Treiber (<code>&lt;fast_io_driver/*.h&gt;</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Adapter-Header, die Qt, Boost.Asio, OpenSSL, zlib, LLVM, Python und WinRT direkt an <code>fast_io</code> anbinden. <a href="#/drivers">Siehe auch: drivers</a></dd>
  <dt id="term-dsal">DSAL (<code>fast_io::dsal</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Data Structure Abstraction Layer (<code>&lt;fast_io_dsal/*.h&gt;</code>) mit freestanding-fähigen Containern wie <code>fast_io::vector</code>, <code>fast_io::string</code> und <code>fast_io::deque</code>. <a href="#/dsal">Siehe auch: dsal</a></dd>
  <dt id="term-dev-status-define">Dynamische Druck-Hooks (<code>status_io_print_define</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Erweiterungspunkt für Objekte unbekannter Ausgabelänge, die direkt in das Zielgerät streamen. <a href="#/custom-types">Siehe auch: custom-types</a></dd>
  <dt id="term-c-file"><code>fast_io::c_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Besitzender Wrapper um C-<code>FILE*</code> aus <code>&lt;cstdio&gt;</code> mit direktem Zugriff auf den internen Puffer (inkl. <code>c_file_unlocked</code> und <code>c_io_observer</code>). <a href="#/legacy">Siehe auch: legacy</a></dd>
  <dt id="term-concat-fast-io"><code>fast_io::concat_fast_io</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Erzeugt einen <code>fast_io::string</code> (aus <code>&lt;fast_io_dsal/string.h&gt;</code>) mit exakt vorberechneter Größe unter Beibehaltung aller Leerzeichen (statt veraltetem <code>concat</code>). <a href="#/tut-strings">Siehe auch: tut-strings</a></dd>
  <dt id="term-concat-std"><code>fast_io::concat_std</code> / <code>concatln_std</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Erstellt einen <code>std::string</code> (<code>&lt;string&gt;</code> vor <code>&lt;fast_io.h&gt;</code> einbinden) mit einmaliger Größenberechnung und vollständigem Erhalt von Leer- und Zeilenumbruchzeichen. <a href="#/tut-strings">Siehe auch: tut-strings</a></dd>
  <dt id="term-error"><code>fast_io::error</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Leichtgewichtiger Ausnahmetyp bei I/O- oder Parse-Fehlern; lässt sich direkt mit <code>io::perrln(e)</code> ausgeben und mit <code>fast_io::parse_code</code> vergleichen. <a href="#/quickstart">Siehe auch: quickstart</a></dd>
  <dt id="term-fpos"><code>fast_io::fpos</code> / <code>mnp::fpos</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Koordinatentyp, der einen Versatz mit einem <code>seekdir</code>-Anker für Operationen wie <code>pprint</code> und <code>pscan</code> bündelt. <a href="#/tut-positioned">Siehe auch: tut-positioned</a></dd>
  <dt id="term-ibuf-file"><code>fast_io::ibuf_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Gepufferte Eingabedatei um <code>native_file</code> mit automatischem Lesepuffer – die Standardwahl für sequentielles <code>io::scan</code>. <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-io-temp"><code>fast_io::io_temp</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Erzeugt über <code>io_temp()</code> eine anonyme, vom OS verwaltete temporäre Datei mit automatischer Bereinigung beim Schließen. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-inplace-to"><code>fast_io::io::inplace_to</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Überschreibt eine bestehende Variable (z. B. einen vorab reservierten <code>std::string</code>) direkt vor Ort ohne wiederholte Heap-Allokationen. <a href="#/tut-strings">Siehe auch: tut-strings</a></dd>
  <dt id="term-to"><code>fast_io::io::to&lt;T&gt;</code> <span class="badge ok">Handbuch</span></dt>
  <dd><code>constexpr</code>-fähige Konvertierungsfunktion (auch <code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code>). Achtung: <code>io::to&lt;std::string&gt;</code> stoppt bei Leerraum – für ganze Strings <code>concat_std</code> nutzen. <a href="#/tut-strings">Siehe auch: tut-strings</a></dd>
  <dt id="term-iobuf-file"><code>fast_io::iobuf_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Bidirektionale gepufferte Datei mit getrennten Eingabe- und Ausgabepuffern über einem Gerät. <a href="#/buffers">Siehe auch: buffers</a></dd>
  <dt id="term-native-file"><code>fast_io::native_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Ungepuffertes OS-Dateihandle (<code>posix_file</code> unter POSIX bzw. <code>win32_file</code>/<code>nt_file</code> unter Windows) für direkte Systemaufrufe ohne <code>FILE*</code>-Overhead. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-obuf-file"><code>fast_io::obuf_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Gepufferte Ausgabedatei um <code>native_file</code>; leert den Puffer automatisch bei Vollbelegung, explizitem <code>io::flush</code> oder Zerstörung. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-open-mode"><code>fast_io::open_mode</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Stark typisierte Bitflags (<code>in</code>, <code>out</code>, <code>app</code>, <code>trunc</code>, <code>creat</code>, <code>excl</code>, <code>sync</code>, <code>direct</code>, <code>noreplace</code>) für Zugriffsart, Truncation und Synchronisierung. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-parse-code"><code>fast_io::parse_code</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Status-Enum (<code>ok</code>, <code>end_of_file</code>, <code>invalid</code>, <code>overflow</code>, <code>partial</code>) für <code>parse_by_scan</code> sowie den direkten Vergleich mit <code>fast_io::error</code>. <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-posix-file"><code>fast_io::posix_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Wrapper um POSIX-Dateideskriptoren (<code>int fd</code>) für direkte Aufrufe von <code>read</code>, <code>write</code>, <code>pread</code> und <code>pwrite</code>. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-dev-formal">Formale Verifikation mit Lean 4 <span class="badge info">[Dev]</span></dt>
  <dd>Maschinengeprüfte mathematische Beweise in Lean 4 für Pufferinvarianten, Zahlenkonvertierungen und Fähigkeitsregeln. <a href="#/formal-overview">Siehe auch: formal-overview</a></dd>
  <dt id="term-dev-decay">Forwarding &amp; Value-Decay (<code>io_print_forward</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Normalisierungsschritt vor dem Dispatch, der Referenzen und Wrapper vereinheitlicht und unnötige Template-Instanziierungen vermeidet. <a href="#/print-dispatch">Siehe auch: print-dispatch</a></dd>
  <dt id="term-freestanding">Freestanding-Modus <span class="badge ok">Handbuch</span></dt>
  <dd>Einsatz von <code>&lt;fast_io_core.h&gt;</code> oder <code>&lt;fast_io_freestanding.h&gt;</code> in Kernel- oder Embedded-Builds (z. B. mit <code>-ffreestanding -fno-exceptions -fno-rtti</code>) ohne Host-OS. <a href="#/install">Siehe auch: install</a></dd>
  <dt id="term-buffered-device">Gepufferte I/O (<code>ibuf_file</code> / <code>obuf_file</code> / <code>iobuf_file</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Geräte-Wrapper mit internem Speicherpuffer um ein ungepuffertes OS-Handle, damit viele kleine Operationen zu wenigen Syscalls gebündelt werden. <a href="#/buffers">Siehe auch: buffers</a></dd>
  <dt id="term-file-loader">Gesamtdatei-Laden (<code>native_file_loader</code> / <code>whole_get</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Lädt eine komplette Datei auf einmal in zusammenhängenden Speicher (<code>native_file_loader</code> oder <code>mnp::whole_get(str)</code>) für schnelles In-Memory-Parsing. <a href="#/tut-memory">Siehe auch: tut-memory</a></dd>
  <dt id="term-fixed-sci">Gleitkomma-Manipulatoren (<code>mnp::fixed</code> / <code>scientific</code> / <code>general</code> / <code>hexfloat</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Kürzeste exakte Dezimal- und Hex-Gleitkommaformatierung. Hinweis: <code>mnp::fixed(x, prec)</code> entfernt Nullen am Ende, sofern nicht <code>fractional_preserve_trailing_zero</code> gewählt wird. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-zlib-crypto">Hash- &amp; Kompressions-Senken (<code>sha256</code> / <code>zlib</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Kryptographische Hash-Kontexte (<code>sha1</code>, <code>sha256</code>, <code>sha512</code>, <code>hmac</code>) und Kompressions-Wrapper als reguläre druckbare I/O-Ziele. <a href="#/crypto">Siehe auch: crypto</a></dd>
  <dt id="term-header-order">Header-Einbindungsreihenfolge <span class="badge ok">Handbuch</span></dt>
  <dd>Regel, Standard-Header wie <code>&lt;string&gt;</code> oder <code>&lt;string_view&gt;</code> <em>vor</em> <code>&lt;fast_io.h&gt;</code> einzubinden, damit Hilfsfunktionen wie <code>concat_std</code> aktiviert werden. <a href="#/install">Siehe auch: install</a></dd>
  <dt id="term-cmake">Header-Only-CMake-Einrichtung <span class="badge ok">Handbuch</span></dt>
  <dd>Da <code>fast_io</code> header-only ist, binden Sie es direkt über <code>-I include</code> (C++20+) oder ein eigenes <code>INTERFACE</code>-Target auf <code>include/</code> samt <code>Threads::Threads</code> ein. <a href="#/install">Siehe auch: install</a></dd>
  <dt id="term-hosted">Hosted-Modus <span class="badge ok">Handbuch</span></dt>
  <dd>Vollständiger OS-Modus über <code>&lt;fast_io.h&gt;</code> oder <code>&lt;fast_io_hosted.h&gt;</code> mit nativen Dateien, Verzeichnissen, Konsolen, Sockets, Prozessen und Memory-Mapping. <a href="#/install">Siehe auch: install</a></dd>
  <dt id="term-playground">Interaktiver Playground <span class="badge ok">Handbuch</span></dt>
  <dd>Integrierter Browser-Simulator zur Veranschaulichung von Stream-Ausgabe, Positions-/Regionenkoordinaten, Parsing und String-Konvertierung. <a href="#/playground">Siehe auch: playground</a></dd>
  <dt id="term-debug-print"><code>io::debug_print</code> / <code>io::debug_println</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Diagnoseausgabe für Debug-Builds, die bei gesetztem <code>FAST_IO_DISABLE_DEBUG_PRINT</code> restlos zu einer Null-Operation wegoptimiert wird. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-flush"><code>io::flush</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Schreibt ausstehende Bytes aus einem gepufferten Ausgabegerät (z. B. <code>obuf_file</code>) sofort in das OS-Zielgerät, ohne es zu schließen. <a href="#/buffers">Siehe auch: buffers</a></dd>
  <dt id="term-panic"><code>io::panic</code> / <code>io::panicln</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Schreibt eine ungepufferte fatale Fehlermeldung direkt auf stderr und beendet den Prozess sofort ohne Rückkehr. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-parse-by-scan"><code>io::parse_by_scan</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Ausnahmefreier Scanner über zusammenhängendem Speicher, der <code>{iter, code}</code> mit einem <code>fast_io::parse_code</code> zurückgibt. <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-perr"><code>io::perr</code> / <code>io::perrln</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Schreibt ungepufferte Diagnoseausgaben direkt auf <code>fast_io::err()</code> (stderr), unabhängig von gepuffertem stdout. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-pfill-rfill"><code>io::pfill</code> / <code>io::rfill</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Schreibt ein Muster wiederholt an eine Position (<code>pfill</code>) oder in eine begrenzte Region (<code>rfill</code>) per <code>Pos</code> oder <code>(off, anchor)</code>. <a href="#/tut-positioned">Siehe auch: tut-positioned</a></dd>
  <dt id="term-print"><code>io::print</code> / <code>io::println</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Zentrale typsichere Ausgabe-Funktionen auf <code>fast_io::out()</code> oder ein angegebenes Zielgerät; <code>println</code> hängt zusätzlich einen Zeilenumbruch an. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-ptranscode-rtranscode"><code>io::ptranscode</code> / <code>io::rtranscode</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Positions- und Regionen-Varianten der Umkodierung mit wahlfreier Adressierung auf Eingabe- und Ausgabeseite. <a href="#/transcode">Siehe auch: transcode</a></dd>
  <dt id="term-scan"><code>io::scan</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Zentrale typsichere Eingabefunktion, die führenden Leerraum überspringt, Zielvariablen füllt und bei EOF oder Syntaxfehlern <code>fast_io::error</code> wirft. <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-transmit"><code>io::transmit</code> / <code>sptransmit</code> / <code>srtransmit</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Direkte Stream-, Positions- und Regionen-Datenübertragung zwischen Geräten, bei Unterstützung automatisch über OS-Zero-Copy-Pfade. <a href="#/tut-copy">Siehe auch: tut-copy</a></dd>
  <dt id="term-sync-async">Koroutinen-Asynchron-I/O (<code>async_print</code> / <code>task</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Nicht-blockierende I/O per C++20-Koroutinen über <code>io_uring</code>, IOCP oder kqueue via <code>co_await</code> auf Dateien und Sockets. <a href="#/tut-async">Siehe auch: tut-async</a></dd>
  <dt id="term-ws-skip">Leerraum-Überspringen vs. Exaktes Lesen <span class="badge ok">Handbuch</span></dt>
  <dd>Standardmäßig überspringt <code>io::scan</code> führenden Leerraum vor Zahlen/Tokens; nutzen Sie <code>mnp::line_get</code>, <code>mnp::whole_get</code> oder <code>mnp::ch_get</code> für exakte Zeichen. <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-i18n">Lokalisierung &amp; I18n (<code>&lt;fast_io_i18n.h&gt;</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Explizit zuschaltbares Lokalisierungsmodul (<code>native_l10n</code>), damit globale Locale-Sperren die Standard-I/O nicht ausbremsen. <a href="#/i18n">Siehe auch: i18n</a></dd>
  <dt id="term-manipulator">Manipulator (<code>fast_io::mnp::*</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Leichtgewichtige Wrapper für ein einzelnes Argument (Basis, Genauigkeit, Breite, Zeilenlesen, Koordinaten), ohne globalen Stream-Zustand zu verändern. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-mmap-file">Memory-Mapped-Datei (<code>memory_map_file</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Bildet Dateiseiten direkt in den Prozess-Adressraum ab (<code>native_memory_map_file</code>) für kopierfreies Scannen großer Dateien. <a href="#/tut-memory">Siehe auch: tut-memory</a></dd>
  <dt id="term-bin"><code>mnp::bin</code> / <code>mnp::bin0b</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Binäre Ganzzahl-Manipulatoren: <code>mnp::bin(n)</code> gibt reine Dualziffern aus, <code>mnp::bin0b(n)</code> stellt <code>0b</code> voran. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-boolalpha"><code>mnp::boolalpha</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Formatiert einen <code>bool</code>-Wert als <code>true</code> bzw. <code>false</code> statt als <code>1</code> oder <code>0</code>. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-chvw"><code>mnp::chvw</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Zeichen-Manipulator, der ein Zeichen oder eine Ganzzahl explizit als einzelnes Zeichen statt als Dezimalzahl ausgibt. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-cond"><code>mnp::cond</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Inline-Bedingungsmanipulator: <code>mnp::cond(flag, a, b)</code> gibt je nach Bedingung den passenden Zweig aus, selbst bei unterschiedlichen Argumenttypen. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-hex"><code>mnp::hex</code> / <code>hex0x</code> / <code>hexupper</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Hexadezimal- und Basis-Manipulatoren (<code>hex</code>, <code>hex0x</code>, <code>hexupper</code>, <code>hex0xupper</code> sowie <code>base&lt;bs, shbase&gt;</code> / <code>baseupper</code> für Basen 2–36). <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-hex-get"><code>mnp::hex_get</code> / <code>mnp::hex0x_get</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Eingabe-Manipulatoren für <code>io::scan</code> und <code>io::inplace_to</code> zum Einlesen reiner Hex-Ziffern (<code>hex_get</code>) oder <code>0x</code>-präfigierter Hex-Zahlen (<code>hex0x_get</code>). <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-line-get"><code>mnp::line_get</code> / <code>mnp::whole_get</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Eingabe-Manipulatoren mit Erhalt von Leerzeichen: <code>line_get(str)</code> liest eine komplette Zeile, <code>whole_get(str)</code> den gesamten Rest bis EOF. <a href="#/tut-input">Siehe auch: tut-input</a></dd>
  <dt id="term-oct"><code>mnp::oct</code> / <code>mnp::oct0o</code> / <code>mnp::oct0</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Oktale Ganzzahl-Manipulatoren ohne Präfix (<code>oct</code>), mit <code>0o</code> (<code>oct0o</code>) oder führender <code>0</code> (<code>oct0</code>). <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-strvw"><code>mnp::os_c_str</code> / <code>mnp::strvw</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Explizite Text-Wrapper für nullterminierte C-Zeiger (<code>os_c_str(ptr)</code>) oder explizite Bereiche (<code>strvw(beg, end)</code>) zur Abgrenzung von festen <code>char[N]</code>-Arrays. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-pointervw"><code>mnp::pointervw</code> / <code>mnp::addrvw</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Formatiert Zeiger (<code>pointervw(p)</code>) oder Ganzzahl-Adressen (<code>addrvw(val)</code>) eindeutig als <code>0x...</code>-Hexwert statt als C-String. <a href="#/tut-format">Siehe auch: tut-format</a></dd>
  <dt id="term-dev-print-dispatch">Multi-Argument-Print-Pipeline <span class="badge info">[Dev]</span></dt>
  <dd>Compile-Time-Bündelung mehrerer Argumente in eine gemeinsame Pufferprüfung oder ein Scatter-Array. <a href="#/print-dispatch">Siehe auch: print-dispatch</a></dd>
  <dt id="term-dev-numeric">Numerische Tabellen &amp; Dragonbox/Ryū-Kern <span class="badge info">[Dev]</span></dt>
  <dd>Mehrstellige Lookup-Tabellen, SIMD-Ziffernzerlegung und exakte IEEE-754-Konvertierung für maximalen Durchsatz. <a href="#/numeric">Siehe auch: numeric</a></dd>
  <dt id="term-observer">Observer-Handle (<code>io_observer</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Nicht-besitzender Verweis auf ein offenes Handle, einen Dateideskriptor oder <code>FILE*</code> (z. B. <code>native_io_observer</code>), der beim Verlassen des Scopes nicht schließt. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-dev-parallel-algo">Parallele Bereichspartitionierung <span class="badge info">[Dev]</span></dt>
  <dd>Interne Blockaufteilung, Thread-Zuweisung und Synchronisation für parallele Datei-Algorithmen. <a href="#/parallel-algorithms">Siehe auch: parallel-algorithms</a></dd>
  <dt id="term-async-parallel">Parallele Block-I/O <span class="badge ok">Handbuch</span></dt>
  <dd>Gleichzeitige Lese-, Schreib- oder Übertragungsoperationen auf disjunkten Dateibereichen über Worker-Threads (unter POSIX mit <code>-pthread</code> linken). <a href="#/tut-parallel">Siehe auch: tut-parallel</a></dd>
  <dt id="term-barriers"><code>pcommit_batch</code> / <code>rcommit_batch</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Batch-Schreib- und Commit-Operationen mit Positions- oder Regionenkoordinaten für gebündelte Aktualisierungen. <a href="#/tut-transactions">Siehe auch: tut-transactions</a></dd>
  <dt id="term-persist-region"><code>persist_region</code> / <code>tx::sync_range</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Bereichsbezogene Persistenzprimitive zum gezielten Zurückschreiben geänderter Seiten eines Offset- oder Region-Intervalls. <a href="#/tut-transactions">Siehe auch: tut-transactions</a></dd>
  <dt id="term-ipc-socket">Pipes &amp; Sockets (<code>native_pipe</code> / <code>native_socket_file</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>OS-Pipes, TCP/UDP-Sockets und Kindprozess-Streams, die nahtlos mit <code>io::print</code>, <code>io::scan</code> und Puffern funktionieren. <a href="#/net-ipc">Siehe auch: net-ipc</a></dd>
  <dt id="term-dev-positioned-impl">Positions-Auflösung &amp; Retry-Schleifen <span class="badge info">[Dev]</span></dt>
  <dd>Umrechnung von <code>Pos</code> / <code>(off, sdir)</code> in absolute Offsets samt Retry-Schleifen bei partiellen <code>pread</code>/<code>pwrite</code>-Aufrufen. <a href="#/positioned">Siehe auch: positioned</a></dd>
  <dt id="term-positioned-io">Positions-I/O (<code>pprint</code> / <code>pprintln</code> / <code>pscan</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Wahlfreie Zugriffe mit <code>Pos</code> oder <code>(off, sdir)</code> (<code>mnp::beg</code>/<code>cur</code>/<code>end</code>, <code>fpos</code>, <code>seekdir</code>); geben den absoluten Endversatz zurück. <code>mnp::cur(n)</code> bezieht sich auf den Stream-Cursor, ohne ihn zu bewegen. <a href="#/tut-positioned">Siehe auch: tut-positioned</a></dd>
  <dt id="term-posix-error">POSIX- / Win32-Fehlercodes <span class="badge ok">Handbuch</span></dt>
  <dd>Native POSIX-<code>errno</code>- oder Win32/NT-Fehlercodes innerhalb von <code>fast_io::error</code> ohne <code>std::system_error</code>-Overhead. <a href="#/quickstart">Siehe auch: quickstart</a></dd>
  <dt id="term-region-io">Regionen-I/O (<code>rprint</code> / <code>rprintln</code> / <code>rscan</code> / <code>subregion</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Begrenzte Bereichs-I/O mit <code>region_coordinate</code> oder <code>(off, anchor)</code> nur für <code>beg</code>/<code>end</code>. Sowohl <code>cur</code> als auch positive End-Versätze (<code>mnp::end(+n)</code> wirft <code>fast_io::error</code> Invalid argument) sind ungültig. <a href="#/tut-positioned">Siehe auch: tut-positioned</a></dd>
  <dt id="term-dev-region-impl">Regionenkoordinaten-Validierung <span class="badge info">[Dev]</span></dt>
  <dd>Statische (<code>cur</code>, negative Konstanten, positives <code>end</code>) und dynamische Prüfungen (<code>parse_code::invalid</code> bzw. <code>fast_io::error</code> Invalid argument bei <code>mnp::end(+n)</code>) zum Schutz begrenzter Regionen. <a href="#/region">Siehe auch: region</a></dd>
  <dt id="term-dev-contiguous">Reserve-Printable-Vorberechnung (<code>print_reserve_define</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Verfahren, mit dem Typen bekannter Maximalgröße direkt in einen Ausgabepuffer formatieren, ohne Zwischenpuffer zu allokieren. <a href="#/print">Siehe auch: print</a></dd>
  <dt id="term-dev-io-scatter">Scatter-Gather-I/O (<code>io_scatter_t</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Vektorisierte Pufferlisten für nicht-zusammenhängende Speicherbereiche in einem einzigen <code>writev</code>- oder <code>WSASend</code>-Aufruf. <a href="#/stream">Siehe auch: stream</a></dd>
  <dt id="term-dev-composition">Schichtenkomposition &amp; Adapter-Stacking <span class="badge info">[Dev]</span></dt>
  <dd>Zusammensetzungsregeln, nach denen Puffer, Dekoratoren und Senken Gerätefähigkeiten ohne Abstraktionsverlust durchreichen. <a href="#/composition">Siehe auch: composition</a></dd>
  <dt id="term-layer-cast">Sechs-Schichten-Dateistapel <span class="badge ok">Handbuch</span></dt>
  <dd>Hierarchie <code>wine_file</code> → <code>nt_file</code> → <code>win32_file</code> → <code>posix_file</code> → <code>c_file</code> → <code>filebuf_file</code>: nach oben verschieben, nach unten per <code>static_cast</code> auf einen niedrigeren <code>*_io_observer</code> zugreifen. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-memory-file">Speicherpuffer & Views (<code>ibuffer_view</code> / <code>obuffer_view</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Allokationsfreie RAM-Streams über Speicherbereiche oder String-Referenzen (<code>ibuffer_view</code>, <code>obuffer_view</code>, <code>ostring_ref</code>) für schnelles <code>print</code> und <code>scan</code>. <a href="#/tut-memory">Siehe auch: tut-memory</a></dd>
  <dt id="term-standard-streams">Standard-Streams (<code>out()</code> / <code>err()</code> / <code>in()</code> / <code>u8out()</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Direkte Zugriffsfunktionen für Konsole/Streams (<code>out()</code>, <code>err()</code>, <code>in()</code>, <code>u8out()</code>). Für Wide-Ausgaben nutzen Sie <code>wc_stdout()</code> oder <code>native_stdout&lt;wchar_t&gt;()</code> (kein <code>wout()</code>). <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-cxx-stream-interop"><code>std::streambuf</code>-Interop (<code>filebuf_file</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Oberste Ebene des Dateistapels für nahtlose Zusammenarbeit mit C++-<code>&lt;iostream&gt;</code> und <code>std::filebuf</code> ohne erneutes Öffnen. <a href="#/legacy">Siehe auch: legacy</a></dd>
  <dt id="term-dev-concept-tree">Stream- &amp; Geräte-Concept-Hierarchie <span class="badge info">[Dev]</span></dt>
  <dd>Fähigkeitsbaum, der Geräte nach Stream-, Puffer-, Positions-, Regionen- und Asynchron-Unterstützung klassifiziert. <a href="#/concept-tree">Siehe auch: concept-tree</a></dd>
  <dt id="term-stream-io">Stream-I/O <span class="badge ok">Handbuch</span></dt>
  <dd>Sequentielles I/O-Modell (<code>io::print</code>, <code>io::scan</code>), bei dem jeder Aufruf den aktuellen Geräte-Cursor fortschreibt. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-subregion"><code>subregion</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Member-Hilfsfunktion zum Abgrenzen eines Unterbereichs über <code>subregion(pos, len)</code>, <code>subregion(off, anchor, len)</code> oder <code>subregion(off, len, anchor)</code>. <a href="#/tut-positioned">Siehe auch: tut-positioned</a></dd>
  <dt id="term-dev-transactional">Transaktionales Persistenzprotokoll <span class="badge info">[Dev]</span></dt>
  <dd>Interne Reihenfolge aus temporärem Schreiben, Kernel-Sync-Barrieren und atomarer Verzeichnisersetzung. <a href="#/transactional">Siehe auch: transactional</a></dd>
  <dt id="term-atomic-pwrite"><code>tx::atomic_pwrite_all_bytes</code> / <code>tx::atomic_rwrite_all_bytes</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Transaktionale Positions-/Regionen-Hilfsfunktionen, die <code>Pos</code> oder <code>(off, anchor)</code> akzeptieren, um Bytefolgen zuverlässig und konsistent zu schreiben. <a href="#/tut-transactions">Siehe auch: tut-transactions</a></dd>
  <dt id="term-dev-overflow-guard">Überlauffreie Ziffernakkumulation <span class="badge info">[Dev]</span></dt>
  <dd>Geprüfte Schwellenwerte beim Parsen, die <code>parse_code::overflow</code> ohne undefiniertes Verhalten bei Überläufen melden. <a href="#/scan">Siehe auch: scan</a></dd>
  <dt id="term-utf-streams">UTF-8- / Wide- / UTF-16- / UTF-32-Familien <span class="badge ok">Handbuch</span></dt>
  <dd>Einheitliche Präfixe für Zeichentypen bei Strings und Streams: ohne (<code>char</code>), <code>w</code> (<code>wchar_t</code>), <code>u8</code>, <code>u16</code> und <code>u32</code>. <a href="#/tut-output">Siehe auch: tut-output</a></dd>
  <dt id="term-dir-file">Verzeichnis-Handles (<code>dir_file</code> / <code>at()</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Capability-sichere Verzeichnisdeskriptoren für relative Öffnungen (<code>at(dir)</code>) ohne Race-Conditions über das Arbeitsverzeichnis. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-dev-scan-ctx">Wiederaufsetzbare Scan-Zustandsmaschine <span class="badge info">[Dev]</span></dt>
  <dd>Zweistufiges Parser-Modell, das Scanner an Nachladegrenzen von Eingabepuffern sauber pausieren und fortsetzen lässt. <a href="#/scan">Siehe auch: scan</a></dd>
  <dt id="term-win32-nt-file"><code>win32_file</code> &amp; <code>nt_file</code> <span class="badge ok">Handbuch</span></dt>
  <dd>Windows-Dateihandles: <code>win32_file</code> nutzt Win32-APIs, während <code>nt_file</code> direkt auf native NT-Systemdienste zugreift. <a href="#/tut-files">Siehe auch: tut-files</a></dd>
  <dt id="term-codecvt">Zeichenkodierungskonvertierung (<code>mnp::code_cvt</code>) <span class="badge ok">Handbuch</span></dt>
  <dd>Direkte Umkodierung zwischen UTF-8, UTF-16, UTF-32, <code>wchar_t</code> und GB18030 ohne temporäre Zwischenpuffer. <a href="#/transcode">Siehe auch: transcode</a></dd>
  <dt id="term-dev-transmit-impl">Zero-Copy-Transmit-Dispatch (<code>sendfile</code> / <code>copy_file_range</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Compile-Time-Auswahl zwischen <code>copy_file_range</code>, <code>sendfile</code>, direkter Pufferkopie und gestückelter Schleife. <a href="#/transmit">Siehe auch: transmit</a></dd>
  <dt id="term-dev-to-concat-impl">Zweiphasige String-Größenberechnung <span class="badge info">[Dev]</span></dt>
  <dd>Wie <code>concat_std</code> Gesamtlängen vorab bestimmt und in einem Schritt schreibt sowie wie <code>io::to</code> in <code>constexpr</code> läuft. <a href="#/to-concat">Siehe auch: to-concat</a></dd>
</dl>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Werfen Sie einen Blick in den <a href="#/api-index">API-Index</a> und die <a href="#/header-map">Header-Übersicht</a> oder wechseln Sie in der Entwicklerdoku zu <a href="#/cdp-intro">Concept-Driven Polymorphism</a> und <a href="#/architecture">Architektur-Überblick</a>.</p>
</div>
`
});
