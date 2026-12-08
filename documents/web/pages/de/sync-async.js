FIO.page('de', 'sync-async', {
  title: 'Synchron & Asynchron-Indikator (mnp::async)',
  lead: 'Synchrone Ausführung ist die zwingende Basis jedes fast_io-Protokolls; mnp::async hebt jeden geeigneten Endpunkt oder Operanden in einen lazy Koroutinen-Task mit kausal geordneten Beobachtungspunkten.',
  badges: [
    { kind: 'info', text: 'Beobachtungs-DAG' },
    { kind: 'ok', text: 'Zero-Cost Sync-Basis' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-async">Asynchrone E/A nutzen</a></div>
<h2 id="sync-vs-async">1. Synchrone Basis vs. <code>mnp::async</code></h2>
<p>In <code>fast_io</code> funktioniert jede Operation zunächst synchron und ohne Koroutinen-Allokation. Ein Wrapping mit <code>fast_io::mnp::async</code> schaltet die Ausführung über <code>has_async_intent</code> auf Compile-Zeit um (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>):</p>
<ul>
  <li><strong>Synchroner Aufruf</strong>: läuft inline im Aufrufer-Thread und gibt <code>void</code> / <code>intfpos_t</code> / <code>size_t</code> / <code>bool</code> / <code>transmit_result</code> direkt zurück.</li>
  <li><strong>Asynchroner Aufruf</strong>: liefert einen relozierbaren <code>fast_io::async::task&lt;R&gt;</code>. Abschluss durch <code>.get()</code>, <code>co_await</code> oder gebündelt via <code>fast_io::async::wait_all</code>.</li>
</ul>

<h2 id="interactive-anim">2. Tiefe Animation: Beobachtungs-DAG, Lanes &amp; Ringe</h2>
<p>Wählen Sie vier reale Szenarien, wechseln Sie zwischen OS-Kernelringen (<code>io_uring</code> / <code>IoRing</code> / <code>kqueue</code>) und dem Userspace-Worker-Pool und injizieren Sie Fehler, um kausale Konsistenz zu prüfen:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="api-reference">3. Vollständige API- &amp; Parameterreferenz</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto async(T &&value);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::manipulators</code> (<code>fast_io::mnp</code>). Quelle: <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code> (<code>valid_point_selector</code>)</td><td>Optionale Compile-Zeit-Indizes oder Enum-Tags zur Auswahl beobachtbarer Startpunkte.</td><td>Leeres Pack wählt alle Punkte (<code>whole_endpoint</code>).</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code> (<code>capturable</code>)</td><td>Zu asynchronisierender Endpunkt oder Operand. Lvalues werden geliehen, Rvalues in den Frame verschoben.</td><td>Kein doppeltes Wrapping eines <code>annotated_operand</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code> unter Erhalt der Eigentumskategorie von <code>value</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code> bei noexcept-Verschiebung/Ausleihe; E/A- und Bereichsfehler werfen erst bei <code>co_await</code> oder <code>.get()</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Jobs>
inline void wait_all(Jobs &&...jobs) FAST_IO_ASYNC_THROWS;

template <typename Iter>
inline void wait_all_range(Iter first, Iter last) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::async</code>. Quelle: <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3579">positioned_region.h</a>. Bündelt alle offenen Jobs in einen Kernel-Batch-Eintritt und wartet bis zum Abschluss aller Jobs.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>jobs...</td><td><code>Jobs&amp;&amp;...</code></td><td>Null oder mehr asynchrone Operationen / <code>task</code>-Objekte zur parallelen Abarbeitung.</td><td>Nesting-sicher innerhalb aktiver Koroutinen-Loops.</td></tr>
      <tr><td>first, last</td><td><code>Iter</code> (zusammenhängend)</td><td>Halboffener Bereich <code>[first, last)</code> gleichartiger Jobs (z. B. WAL-Gruppencommit).</td><td>Leerer Bereich kehrt in O(1) sofort zurück.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>. Alle Seiteneffekte sind nach Rückkehr sichtbar.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Reicht den ersten Fehler eines Kind-Jobs weiter.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Function>
[[nodiscard]] inline auto invoke(Function &&function) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::async</code>. Quelle: <a class="src" data-src="include/fast_io_freestanding_impl/async/blocking.h" data-line="200">blocking.h</a>. Lagert einen synchronen Funktor als <code>task&lt;R&gt;</code> in den Thread-Pool aus.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>function</td><td><code>Function&amp;&amp;</code></td><td>Aufrufbare Funktion / Lambda (etwa für <code>parallel_sort</code>).</td><td>Gefangene Referenzen müssen bis zum Abschluss gültig bleiben.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::async::task&lt;std::invoke_result_t&lt;Function&amp;&gt;&gt;</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Ausnahmen aus <code>function()</code> werden bei <code>co_await</code> oder <code>.get()</code> weitergereicht.</div>
</div>
</div>

<h2 id="point-states">4. Beobachtungspunkte (<span class="math">P, &lt;</span>) &amp; <code>point_state</code>-Werte</h2>
<p>Jede asynchrone Operation alterniert synchrone und asynchrone Segmente: <em>Sync Issue &rarr; start(p<sub>1</sub>) &rarr; Async Segment 1 &rarr; resume &rarr; Sync Bridge &rarr; … &rarr; Terminal Join</em> (<a class="src" data-src="include/fast_io_core_impl/concepts/async.h" data-line="5">async.h</a>):</p>
<table>
  <thead><tr><th><code>fast_io::async::point_state</code></th><th>Bedeutung</th></tr></thead>
  <tbody>
    <tr><td><code>unreached</code></td><td>Punkt liegt im DAG vor, Ausführung hat ihn noch nicht erreicht.</td></tr>
    <tr><td><code>submitted</code></td><td>In den Submission-Ring / die Worker-Queue eingestellt.</td></tr>
    <tr><td><code>started</code></td><td>Punkt gestartet; alle Vorgänger sind garantiert abgeschlossen oder übersprungen.</td></tr>
    <tr><td><code>pending</code></td><td>Asynchrones Segment läuft, Koroutine wartet suspendiert.</td></tr>
    <tr><td><code>complete</code></td><td>Segment erfolgreich abgeschlossen; Nachfolger freigegeben.</td></tr>
    <tr><td><code>unused</code></td><td>Statisch oder dynamisch übersprungen (zählt kausal als erfüllt).</td></tr>
    <tr><td><code>failed</code></td><td>Fehler aufgetreten; nachfolgende Punkte bleiben unberührt.</td></tr>
    <tr><td><code>unavailable</code></td><td>Optionaler Punkt vom aktiven Gerät/Backend nicht unterstützt.</td></tr>
  </tbody>
</table>

<h2 id="examples">5. Kompilierte &amp; verifizierte Beispiele</h2>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/positioned_file.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <string_view>

int main()
{
    namespace io = fast_io::io;
    using fast_io::mnp::async;

    fast_io::native_file file{fast_io::io_temp};
    io::pprint(async(file), 0, "left", "right").get();

    char first[4], second[5];
    fast_io::async::wait_all(
        fast_io::operations::pread_all(async(file), 0, first, sizeof first),
        fast_io::operations::pread_all(async(file), 4, second, sizeof second));
    return std::string_view(first, sizeof first) != "left" ||
           std::string_view(second, sizeof second) != "right";
}
</script>

<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/sort_and_write.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstdint>
#include <string_view>

namespace ax = fast_io::async;
namespace par = fast_io::parallel;
namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

ax::task<void> sort_and_write(par::work_stealing_pool &pool, fast_io::native_file &out,
                              std::array<std::uint_least32_t, 65536> &values)
{
    auto largest{co_await ax::invoke([&] {
        par::parallel_sort(pool, values.begin(), values.end());
        return values.back();
    })};
    co_await io::pprint(mnp::async(out), 0, largest);
}

int main()
{
    par::work_stealing_pool pool{4};
    fast_io::native_file file{fast_io::io_temp};
    std::array<std::uint_least32_t, 65536> values;
    for (std::size_t i{}; i != values.size(); ++i)
        values[i] = static_cast<std::uint_least32_t>(values.size() - i);
    sort_and_write(pool, file, values).get();
    char text[5];
    fast_io::operations::pread_all(file, 0, text, sizeof text);
    return std::string_view(text, sizeof text) != "65536" || values.front() != 1;
}
</script>
`
});
