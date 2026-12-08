FIO.page('de', 'parallel', {
  title: 'Multithreading-Indikatoren (mnp::parallel*)',
  lead: 'Wie fast_io Ausführungsindikatoren (fast_io::mnp::parallel*) von Schedulern und CPU-Algorithmen (fast_io::parallel) entkoppelt, samt vollständiger Parameterbeschreibung aller Hinweise und Deskriptoren.',
  badges: [
    { kind: 'info', text: 'Zwei-Pass-Präfixsummen' },
    { kind: 'ok', text: 'P≤1 Null-Overhead-Fallback' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-parallel">Parallele E/A &amp; Threads</a></div>
<h2 id="role">1. Architektonische Aufgabe: Userspace-Async &amp; Parallele Ausgabe</h2>
<p>Multithreading bildet eine eigenständige Konzeptschicht, getrennt von sequentiellen Streams:</p>
<ol>
  <li><strong>Basis für Userspace-Async</strong>: Besitzt eine Plattform keinen Kernel-Ring, übernimmt der <code>work_stealing_pool</code> die asynchrone Abarbeitung inklusive elastischer Blockade-Kompensation ohne Thread-Neuerzeugung pro Request (<a href="#/async-backends">OS-Async-Ringe vs. Userspace-Async</a>).</li>
  <li><strong>Parallele Formatierung, Transkodierung &amp; Region-Schreibzugriffe</strong>: Über <code>mnp::parallel*</code> und Bereichsdeskriptoren (<code>mnp::parallel_range</code>, <code>parallel_fill</code>, <code>parallel_pipeline</code> …) erzeugen <code>io::rprint</code> / <code>pprint</code> / <code>rrtransmit</code> bitgenau dieselbe Bytefolge wie ein einziger Thread (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>).</li>
</ol>

<h2 id="interactive-anim">2. Tiefe Animation: Work Stealing, Topologie &amp; Präfixsummen</h2>
<p>Variieren Sie Poolgröße <code>P</code> (bei <code>P = 1</code> greift der serielle Bypass), Policy-Hint, Granularität <code>grain</code> und Eingabeliste, um rekursives Splitting, 3-Stufen-Stealing und disjunkte Zwei-Pass-Platzierung Schritt für Schritt zu verfolgen:</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="endpoint-hints">3. Endpunkt-Indikatoren (<code>mnp::parallel*</code> mit allen Parametern)</h2>
<p>Jeder Endpunkt-Indikator existiert sowohl für <code>fast_io::parallel::global_scheduler()</code> als auch mit führendem <code>S &amp;sched</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>).</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel(T &&value) noexcept;

template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel(S &sched, T &&value) noexcept;
</script>
<div class="api-body">
  <p>Standardmäßige dynamische Work-Stealing-Policy (<code>schedule_kind::work_stealing</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>parallel::scheduler</code>)</td><td>Optionale Referenz auf Pool/Scheduler (z. B. <code>work_stealing_pool</code>).</td><td>Ohne Angabe: <code>global_scheduler()</code>.</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code></td><td>Ziel-Endpunkt (<code>oregion_view</code>, <code>posix_file</code>) oder Wrapper (<code>mnp::async</code>, <code>mnp::tx::*</code>).</td><td>Lvalues werden geliehen, Rvalues verschoben.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_parallel_hint&lt;S* | default_scheduler_tag, T&gt;</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_static(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_static(S &sched, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_grained(std::size_t grain, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_grained(S &sched, std::size_t grain, T &&value) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(S &sched, T &&value, std::size_t grain = 0u) noexcept;
</script>
<div class="api-body">
  <p>Statisch balancierte, granulare und Cache-umgehende Streaming-Policies.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>parallel::scheduler</code>)</td><td>Optionaler Scheduler/Pool.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code></td><td>Zu dekorierender Endpunkt oder Operand.</td><td>Bei <code>parallel_grained</code> steht <code>grain</code> vor <code>value</code>!</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>Minimale Element-/Bytezahl pro Blatt-Shard; unterhalb dieses Schwellwerts wird nicht weiter geteilt.</td><td><code>0u</code> wählt anhand L2/SMT automatisch.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_parallel_hint</code> mit <code>static_balanced</code>, expliziter Granularität oder <code>prefer_non_temporal = true</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    S &sched, fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_numa(std::size_t numa_node, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_numa(S &sched, std::size_t numa_node, T &&value) noexcept;
</script>
<div class="api-body">
  <p>Cache- und NUMA-Topologie-Affinitätsindikatoren.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>part</td><td><code>parallel::affinity_partitioner&amp;</code></td><td>Zustandsbehafteter Partitioner, der Worker-Zuordnungen für wiederholte Durchläufe speichert.</td><td>Muss bis Operationsende gültig bleiben.</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>Nullbasierter Hardware-NUMA-Knoten für Worker- und Slab-Allokation.</td><td><code>-1</code> intern = unbeschränkt.</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>Optionale Mindestgröße je Shard.</td><td><code>0u</code> = automatische Wahl.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_parallel_hint</code> mit <code>schedule_kind::numa_affinity</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_enter(B &backend) noexcept;

template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_global_enter(B &backend) noexcept;
</script>
<div class="api-body">
  <p>Marker in der Argumentliste zum Umschalten des parallelen Backends (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2270">parallel_io.h</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>backend</td><td><code>B&amp;</code> (<code>parallel::backend</code>)</td><td>Backend-Token (nativer Pool, TBB, OpenMP, eigener CPO). <code>parallel_enter</code> gilt für folgende Argumente; <code>parallel_global_enter</code> ändert auch den globalen Standard.</td><td>Schreibt 0 Bytes (<code>print_reserve_size == 0</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_parallel_enter_marker&lt;B*, PersistGlobal&gt;</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h2 id="range-descriptors">4. Parallele Nutzlast-Deskriptoren (<code>mnp::parallel_*</code>)</h2>
<p>Werden als Argumente an <code>io::rprint</code>, <code>io::pprint</code>, <code>io::print</code> oder <code>io::scan</code> übergeben (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Deskriptor-Fabrik</th><th>Alle Parameter &amp; Bedeutung</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_range(first, last, max_bytes_per_item, fn)</code><br><code>parallel_range(rng, max_bytes_per_item, fn)</code></td>
      <td><code>first, last</code> (Random-Access-Iteratoren) oder <code>rng</code>; <code>max_bytes_per_item</code> (geschätzte/obere Bytezahl je Element, z. B. <code>16u</code>); <code>fn(sink, elem)</code> Formatierungsfunktor.</td>
    </tr>
    <tr>
      <td><code>parallel_records&lt;Char&gt;(item_count, max_bytes_per_item, fn)</code></td>
      <td><code>item_count</code> (Gesamtzahl logischer Sätze); <code>max_bytes_per_item</code>; <code>fn(sink, index)</code> indexbasiert.</td>
    </tr>
    <tr>
      <td><code>parallel_fill(byte_val, count)</code></td>
      <td><code>byte_val</code> (<code>std::byte</code>-Füllwert); <code>count</code> (Byteanzahl; nutzt mehrkernige SIMD-/NT-Stores).</td>
    </tr>
    <tr>
      <td><code>parallel_scatter(specs, count)</code> / <code>(rng)</code></td>
      <td><code>specs</code> (<code>region_copy_spec const*</code> aus <code>{src, dst_offset, len}</code>) + <code>count</code> oder Range <code>rng</code>.</td>
    </tr>
    <tr>
      <td><code>parallel_lines(scan_fn, delim = '\n')</code><br><code>parallel_lines_ordered(parse_fn, commit_fn, delim)</code></td>
      <td><code>scan_fn(shard)</code> bzw. paralleles <code>parse_fn(shard)</code> + geordnetes <code>commit_fn(parsed)</code>; <code>delim</code> (<code>std::byte</code> Zeilengrenze).</td>
    </tr>
    <tr>
      <td><code>parallel_chunks(chunk_bytes, chunk_fn)</code></td>
      <td><code>chunk_bytes</code> (Ziel-Blockgröße); <code>chunk_fn(chunk_idx, span)</code>.</td>
    </tr>
    <tr>
      <td><code>parallel_feeder_print&lt;Item, Char&gt;(seeds, max_bytes, body_fn)</code></td>
      <td><code>seeds</code> (Startelemente); <code>max_bytes</code>; <code>body_fn(item, feeder, sink)</code> darf dynamisch weitere Elemente über <code>feeder</code> einfügen.</td>
    </tr>
    <tr>
      <td><code>parallel_transcode(engine, payload)</code></td>
      <td><code>engine</code> (<code>bounded_transcoder</code>); <code>payload</code> (parallele Umkodierung mit automatischer UTF-Grenzausrichtung).</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline(max_in_flight, in_st, xf_st[, out_st])</code></td>
      <td><code>max_in_flight</code> (max. parallele Tokens); Stages verpackt als <code>serial_in_order(fn)</code>, <code>serial_out_of_order(fn)</code> oder <code>parallel_stage(fn)</code>.</td>
    </tr>
  </tbody>
</table>
</div>
`
});
