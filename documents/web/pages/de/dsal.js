FIO.page('de', 'dsal', {
  title: 'DSAL-Container',
  lead: 'Verwenden Sie fast_io::vector, string, array, deque, list, span und index_span in Freestanding- und Hosted-Builds ganz ohne schwergewichtige STL-Header.',
  badges: [
    { text: '<fast_io_dsal/*.h>', kind: 'info' },
    { text: 'Freestanding-tauglich', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Verfügbare DSAL-Container-Header</h2>
<p>Die Data Structure Abstraction Layer (DSAL) von <code>fast_io</code> stellt unter <code>&lt;fast_io_dsal/*.h&gt;</code> schlanke, extrem schnell kompilierende Container für Freestanding-Kernel, Embedded-Systeme und Hosted-C++20/26-Programme bereit. Anders als STL-Header, die tausende Zeilen Locale-, Iterator-Debug- und Ausnahmelogik transitiv einziehen, bindet jeder DSAL-Header nur genau diesen einen Container ein:</p>
<ul>
  <li><strong>Strings &amp; Views</strong>: <code>&lt;fast_io_dsal/string.h&gt;</code> (<code>fast_io::string</code>, <code>u8string</code>, <code>u16string</code>, <code>u32string</code>, <code>wstring</code>) sowie <code>&lt;fast_io_dsal/string_view.h&gt;</code> (<code>fast_io::string_view</code>, <code>fast_io::cstring_view</code>).</li>
  <li><strong>Sequenzcontainer</strong>: <code>&lt;fast_io_dsal/vector.h&gt;</code> (<code>fast_io::vector&lt;T&gt;</code>), <code>&lt;fast_io_dsal/array.h&gt;</code> (<code>fast_io::array&lt;T, N&gt;</code>), <code>&lt;fast_io_dsal/deque.h&gt;</code> (<code>fast_io::deque&lt;T&gt;</code>), <code>&lt;fast_io_dsal/list.h&gt;</code> (<code>fast_io::list&lt;T&gt;</code>) und <code>&lt;fast_io_dsal/forward_list.h&gt;</code>.</li>
  <li><strong>Nicht-besitzende Slices</strong>: <code>&lt;fast_io_dsal/span.h&gt;</code> (<code>fast_io::span&lt;T&gt;</code>) und <code>&lt;fast_io_dsal/index_span.h&gt;</code> (<code>fast_io::index_span&lt;T, N&gt;</code> mit statisch fester Längenprüfung).</li>
  <li><strong>Adapter &amp; Hilfstypen</strong>: <code>&lt;fast_io_dsal/stack.h&gt;</code>, <code>&lt;fast_io_dsal/queue.h&gt;</code>, <code>&lt;fast_io_dsal/priority_queue.h&gt;</code>, <code>&lt;fast_io_dsal/bitvec.h&gt;</code>, <code>&lt;fast_io_dsal/tuple.h&gt;</code> und <code>&lt;fast_io_dsal/str_btree_set.h&gt;</code>.</li>
</ul>
<p>Jeder dynamisch allozierende Container besitzt zudem ein Thread-Local-Cache-Gegenstück unter <code>fast_io::tlc::*</code> (z. B. <code>fast_io::tlc::vector</code> oder <code>fast_io::tlc::string</code>) für hochskalierende Multithread-Lasten.</p>

<h2 id="construction-printing">2. Erzeugung &amp; direkte Ausgabe mit fast_io</h2>
<p><code>fast_io::string</code>, <code>fast_io::string_view</code> und <code>fast_io::cstring_view</code> lassen sich unmittelbar an <code>fast_io::io::print</code> / <code>io::println</code> übergeben, und <code>fast_io::concat_fast_io(args...)</code> erzeugt Strings in einer einzigen exakt bemessenen Allokation ganz ohne <code>&lt;string&gt;</code>.</p>
<p>Alle Sequenzcontainer und Spans (<code>vector</code>, <code>array</code>, <code>deque</code>, <code>list</code>, <code>span</code>, <code>index_span</code>) geben Sie mit dem Range-View-Manipulator <code>fast_io::mnp::rgvw(container, trenner)</code> in einem Durchlauf mit wählbarem Trennzeichen aus.</p>

<h3 id="api-dsal">Wichtige Typen &amp; Parameter</h3>
<table class="params">
  <thead><tr><th>Typ / Helfer</th><th>Parameter</th><th>Bedeutung &amp; Regeln</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::concat_fast_io(args...)</code></td>
      <td><code>args...</code></td>
      <td>Druckbare Werte in einem Allokationsschritt zu einem <code>fast_io::string</code> verkettet; ersetzt veraltetes <code>concat</code> (für <code>std::string</code> siehe <code>concat_std</code>).</td>
    </tr>
    <tr>
      <td><code>fast_io::string_view(ptr, len)</code></td>
      <td><code>ptr, len</code></td>
      <td>Zeiger und Länge (bei einem <code>fast_io::string</code> explizit <code>str.data(), str.size()</code> übergeben).</td>
    </tr>
    <tr>
      <td><code>fast_io::span&lt;T&gt;(ptr, count)</code></td>
      <td><code>ptr, count</code></td>
      <td>Zeiger und Elementanzahl eines zusammenhängenden Speicherbereichs; unterstützt <code>.subspan(offset, count)</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::index_span&lt;T, N&gt;(from_range, rng)</code></td>
      <td><code>fast_io::freestanding::from_range, rng</code></td>
      <td>Zusammenhängender Quellbereich, der mindestens <code>N</code> Elemente fassen muss; bricht bei kürzeren Eingaben ab.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::rgvw(rng, sep)</code></td>
      <td><code>rng, sep</code></td>
      <td>Beliebiger iterierbarer Container/Span samt Trennzeichenfolge zwischen aufeinanderfolgenden Elementen.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Dieses Programm baut Strings mit <code>concat_fast_io</code>, füllt <code>vector</code>, <code>array</code>, <code>deque</code> und <code>list</code>, bildet Teilansichten mit <code>span</code> und <code>index_span</code> und druckt alle Container direkt aus:</p>
<script type="text/x-code">
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/array.h>
#include <fast_io_dsal/deque.h>
#include <fast_io_dsal/index_span.h>
#include <fast_io_dsal/list.h>
#include <fast_io_dsal/span.h>
#include <fast_io_dsal/string.h>
#include <fast_io_dsal/string_view.h>
#include <fast_io_dsal/vector.h>

int main() {
    fast_io::string title = fast_io::concat_fast_io("DSAL-", 2026);
    fast_io::string_view vw(title.data(), title.size());

    fast_io::vector<int> vec{10, 20, 30};
    vec.push_back(40);

    fast_io::array<int, 3> arr{7, 8, 9};
    fast_io::deque<int> deq;
    deq.push_back(2);
    deq.push_front(1);
    deq.push_back(3);

    fast_io::list<int> lst;
    lst.push_back(100);
    lst.push_back(200);

    fast_io::span<int> sp(vec.data(), vec.size());
    auto sub = sp.subspan(1, 2);
    fast_io::index_span<int, 2> isp(fast_io::freestanding::from_range, sub);

    fast_io::io::println(
        "title=", title, " vw=", vw, "\n",
        "vec=", fast_io::mnp::rgvw(vec, ", "), "\n",
        "arr=", fast_io::mnp::rgvw(arr, ", "), "\n",
        "deq=", fast_io::mnp::rgvw(deq, ", "), "\n",
        "lst=", fast_io::mnp::rgvw(lst, ", "), "\n",
        "span=", fast_io::mnp::rgvw(sp, "|"),
        " idx_span=", fast_io::mnp::rgvw(isp, "|"));
}
</script>
<p>Kompiliert mit <code>g++ -std=c++26 -O2 -I include -pthread dsal_demo.cc</code> und lokal ausgeführt:</p>
<pre><code>title=DSAL-2026 vw=DSAL-2026
vec=10, 20, 30, 40
arr=7, 8, 9
deq=1, 2, 3
lst=100, 200
span=10|20|30|40 idx_span=20|30</code></pre>

<h2 id="pitfalls">4. Häufige Fallstricke</h2>
<ul>
  <li><strong><code>fast_io::string_view</code> aus <code>fast_io::string</code> konstruieren</strong>: Übergeben Sie <code>(str.data(), str.size())</code> oder <code>fast_io::freestanding::from_range</code>, statt direkt <code>{str}</code> zu schreiben.</li>
  <li><strong>Include-Reihenfolge beim Mischen mit STL-Strings</strong>: Wenn Sie sowohl <code>&lt;string&gt;</code>/<code>&lt;string_view&gt;</code> als auch <code>&lt;fast_io.h&gt;</code> nutzen, stellen Sie die STL-String-Header immer vor <code>&lt;fast_io.h&gt;</code>.</li>
  <li><strong>Markierte Konstruktion von <code>index_span</code></strong>: Im Unterschied zu <code>std::span</code> erwartet <code>fast_io::index_span&lt;T, N&gt;</code> explizit <code>(fast_io::freestanding::from_range, rng)</code> (geprüft) oder <code>(fast_io::index_unchecked, ptr)</code> (ungeprüft).</li>
  <li><strong><code>fast_io::tlc::*</code> für viele parallele Worker-Threads</strong>: Wo mehrere Threads laufend kurze Strings oder Puffer anlegen und freigeben, vermeidet <code>fast_io::tlc::vector</code> bzw. <code>fast_io::tlc::string</code> globale Allocator-Sperren bei identischer Container-API.</li>
</ul>

<div class="callout note">
  <strong>Möchten Sie wissen, wie es intern funktioniert?</strong> Lesen Sie <a href="#/to-concat">Konvertierung &amp; Konkatenation</a> sowie <a href="#/architecture">Architektur-Überblick</a>, um zu erfahren, wie DSAL transitive STL-Abhängigkeiten vermeidet.
</div>
`
});
