FIO.page('de', 'transactional', {
  title: 'Transaktionale E/A-Indikatoren (mnp::tx::*)',
  lead: 'Wie fast_io vier Schichten transaktionaler und dauerhafter Speichergarantien über Compile-Time-Endpunktindikatoren (mnp::tx::*), RAII-rollback_guard-Cursor, Hardware-RWF_ATOMIC-Prüfungen und sauber getrennte fast_io::operations::tx-Barrieren komponiert.',
  badges: [
    { kind: 'info', text: 'Alles-oder-Nichts-Datensätze' },
    { kind: 'ok', text: 'Kommutativ mit Async & Parallel' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-transactions">Transaktionale E/A &amp; Persistenz</a></div>
<h2 id="four-layer-architecture">1. Vierschichtige Transaktionsarchitektur &amp; CDP-Konzepte</h2>
<p>In <code>fast_io</code> sind transaktionale und dauerhafte Speichersemantiken in vier orthogonale Schichten innerhalb von <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="1">transactional_io.h</a> und <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1">transactional/impl.h</a> gegliedert. Policy-Dekoratoren liegen in <code>fast_io::manipulators::transactional</code> (Alias <code>fast_io::mnp::tx</code>), Fähigkeitskonzepte und Spezifikationen in <code>fast_io::transactional</code> (Alias <code>fast_io::tx</code>) und explizite Speicherbarrieren strikt in <code>fast_io::operations::tx</code> — ohne <code>fast_io::io</code> zu verschmutzen (geprüft in <a class="src" data-src="tests/0042.async/transactional_storage_full_matrix.cc" data-line="50">transactional_storage_full_matrix.cc</a>):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Schicht</th><th>Garantie</th><th>CDP-Konzepte (<code>fast_io::tx</code>)</th><th>Zentrale Einstiegspunkte</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Layer 1</strong></td>
      <td>Alles-oder-Nichts für logische Datensätze (0 schmutzige Bytes bei Fehler/Überlauf)</td>
      <td><code>rollbackable_output_device&lt;D&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="159">transactional_io.h</a>)</td>
      <td><code>mnp::tx::atomic_record</code>, <code>tx::rollback_guard</code>, <code>operations::tx::checkpoint</code> / <code>rollback</code></td>
    </tr>
    <tr>
      <td><strong>Layer 2</strong></td>
      <td>Zerreißsichere physische Blöcke (ein unteilbarer Hardware-Write)</td>
      <td><code>atomic_positioned_output_device</code>, <code>vectored_atomic_positioned_output_device</code>, <code>atomic_region_output_device</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="165">transactional_io.h</a>)</td>
      <td><code>mnp::tx::torn_safe</code>, <code>atomic_write_granularity</code>, <code>operations::tx::atomic_write_limits</code>, <code>atomic_pwrite_all_bytes</code>, <code>atomic_rwrite_all_bytes</code></td>
    </tr>
    <tr>
      <td><strong>Layer 3</strong></td>
      <td>Dauerhaftigkeitsbarrieren &amp; PMEM-Cacheline-Persistenz</td>
      <td><code>durable_sync_device</code>, <code>range_durable_device</code>, <code>persistent_memory_region</code>, <code>fused_durable_positioned_output_device</code>, <code>vectored_fused_durable_positioned_output_device</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="190">transactional_io.h</a>)</td>
      <td><code>mnp::tx::durable</code>, <code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>, <code>operations::tx::sync*</code>, <code>persist_memory</code>, <code>persist_region</code></td>
    </tr>
    <tr>
      <td><strong>Layer 4</strong></td>
      <td>CRC32C-gerahmte Write-Ahead-Log-Batches &amp; Savepoints</td>
      <td><code>basic_write_batch&lt;Alloc&gt;</code> (erfüllt <code>stream_output_device</code> &amp; <code>rollbackable_output_device</code>)</td>
      <td><code>tx::write_batch</code>, <code>operations::tx::*commit_batch*</code> (<a href="#/tx-batch">WAL-Batch-Leitfaden</a>)</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="tx-enums-specs">2. Vokabular-Enums, Flag-Mapper &amp; Spezifikationen</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Typ / Helfer</th><th>Quelle</th><th>Exakte Member / Werte / Formel</th><th>Aufgabe</th></tr></thead>
  <tbody>
    <tr>
      <td><code>durability_mode</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="16">transactional_io.h</a></td>
      <td><code>none = 0</code> (flüchtiger Page-Cache), <code>pmem_persist = 1</code> (CPU-Cacheline-Clean + Fence), <code>data_only = 2</code> (Daten + Größen-Metadaten), <code>full_metadata = 3</code> (Daten + alle Inode-Metadaten), <code>full_physical = 4</code> (physischer Medien-Write-Cache-Flush)</td>
      <td>Geordnete Dauerhaftigkeitsleiter; der numerisch stärkere Modus gewinnt bei <code>tx_spec::stronger_durability</code>.</td>
    </tr>
    <tr>
      <td><code>sync_op_kind</code> &amp;<br><code>durability_to_sync_op</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="31">transactional_io.h</a></td>
      <td><code>none = 0</code>, <code>fsync = 1</code>, <code>fdatasync = 2</code>, <code>sync_file_range = 3</code>, <code>fullfsync = 4</code></td>
      <td><code>durability_to_sync_op(dm, is_range = false)</code> bildet <code>data_only</code> auf <code>sync_file_range</code> (mit Bereich) bzw. <code>fdatasync</code>, <code>full_metadata</code> auf <code>fsync</code> und <code>full_physical</code> auf <code>fullfsync</code> ab.</td>
    </tr>
    <tr>
      <td><code>tx_to_rwf_flags</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="57">transactional_io.h</a></td>
      <td><code>tx_to_rwf_flags(durability_mode dm, bool torn_safe = false) noexcept -&gt; unsigned</code></td>
      <td>Kodiert Linux-<code>pwritev2</code>/<code>io_uring</code>-Flags: <code>RWF_ATOMIC</code> (<code>0x40</code>) bei <code>torn_safe</code>, plus <code>RWF_DSYNC</code> (<code>0x02</code>) für <code>data_only</code> bzw. <code>RWF_SYNC</code> (<code>0x04</code>) für <code>full_metadata</code>/<code>full_physical</code>.</td>
    </tr>
    <tr>
      <td><code>persist_isa_kind</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="75">transactional_io.h</a></td>
      <td><code>generic_fence = 0</code>, <code>x86_clflush = 1</code>, <code>x86_clflushopt = 2</code>, <code>x86_clwb = 3</code>, <code>arm64_dc_cvac = 4</code>, <code>arm64_dc_cvap = 5</code>, <code>arm64_dc_cvadp = 6</code>, <code>riscv_zicbom = 7</code>, <code>ppc_dcbst = 8</code></td>
      <td>Rückgabe von <code>operations::tx::active_persist_isa()</code> über CPUID / <code>AT_HWCAP</code> / Compile-Time-ISA.</td>
    </tr>
    <tr>
      <td><code>atomic_write_granularity</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="89">transactional_io.h</a></td>
      <td><code>size_t unit_min</code>, <code>unit_max</code>, <code>unit_max_opt</code>, <code>alignment</code>, <code>segments_max</code>; <code>bool hardware_guaranteed</code>; Methode <code>supports_range(uint_least64_t file_offset, size_t byte_len, uintptr_t mem_addr = 0u) const noexcept</code></td>
      <td>Aus Linux <code>statx(STATX_WRITE_ATOMIC | STATX_DIOALIGN)</code> befüllt. <code>supports_range</code> prüft <code>hardware_guaranteed</code>, <code>unit_min &le; byte_len &le; unit_max</code>, Zweierpotenzlänge, natürliche Offset-Ausrichtung <code>(file_offset &amp; (byte_len - 1)) == 0</code> und Speicherausrichtung.</td>
    </tr>
    <tr>
      <td><code>tx_spec</code> &amp; <code>operator|</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="131">transactional_io.h</a></td>
      <td><code>bool atomic_record{}</code>, <code>bool torn_safe{}</code>, <code>durability_mode durability{durability_mode::none}</code>; <code>operator|(tx_spec a, tx_spec b)</code></td>
      <td>Idempotentes kommutatives Monoid aus <code>a.atomic_record || b.atomic_record</code>, <code>a.torn_safe || b.torn_safe</code> und <code>stronger_durability</code>.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="mnp-tx-indicators">3. Endpunkt-Indikatoren (<code>mnp::tx::*</code>) &amp; Kommutative Typalgebra</h2>
<p>Jeder Indikator in <code>fast_io::manipulators::transactional</code> (Alias <code>fast_io::mnp::tx</code>) verpackt einen Endpunkt als <code>fast_io::details::basic_tx_endpoint&lt;Spec, Ep&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>). Mehrere <code>mnp::tx::*</code>-Wrapper verschmelzen per <code>Spec | InnerSpec</code>, und <code>tx_endpoint_wrap_traits</code> kanonisiert Schachtelungsreihenfolgen auf C++-Typebene, sodass <code>mnp::tx::*(mnp::async(ep))</code> und <code>mnp::async(mnp::tx::*(ep))</code> bzw. <code>mnp::tx::*(mnp::parallel(pool, ep))</code> und <code>mnp::parallel(pool, mnp::tx::*(ep))</code> identische Typen ergeben (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1109">transactional/impl.h</a>).</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::manipulators::transactional { // Alias fast_io::mnp::tx

template <typename Ep>
[[nodiscard]] inline constexpr auto atomic_record(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode = fast_io::tx::durability_mode::none, typename Ep>
[[nodiscard]] inline constexpr auto torn_safe(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode, typename Ep>
[[nodiscard]] inline constexpr auto durable(Ep &&ep) noexcept;

template <typename Ep>
[[nodiscard]] inline constexpr auto dsync(Ep &&ep) noexcept;     // durability_mode::data_only

template <typename Ep>
[[nodiscard]] inline constexpr auto fsync(Ep &&ep) noexcept;     // durability_mode::full_metadata

template <typename Ep>
[[nodiscard]] inline constexpr auto fullfsync(Ep &&ep) noexcept; // durability_mode::full_physical

template <typename Ep>
[[nodiscard]] inline constexpr auto persist(Ep &&ep) noexcept;   // durability_mode::pmem_persist

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::manipulators::transactional</code> (Alias <code>fast_io::mnp::tx</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="343">transactional_io.h</a>.</p>
  <table class="params">
    <thead><tr><th>Indikator / Parameter</th><th>Typ / Template-Arg</th><th>Bedeutung &amp; erzeugte <code>tx_spec</code></th><th>Standard / Dispatch-Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code> (alle 7 Wrapper)</td><td><code>Ep&amp;&amp;</code></td><td>Ziel-Stream-, Positioned- oder Region-Endpunkt bzw. bereits gewrappter <code>basic_tx_endpoint</code> / <code>basic_async</code> / <code>basic_parallel_hint</code>.</td><td>Lvalues werden geliehen, Rvalues verschoben.</td></tr>
      <tr><td><code>atomic_record(ep)</code></td><td>—</td><td><code>tx_spec{true, false, durability_mode::none}</code>. Garantiert Alles-oder-Nichts-Ausgabe ohne Teilbytes bei Ausnahme oder Überlauf.</td><td>Region: Tier-1-<code>consteval</code>-<code>.rodata</code>-Nullkopiepfad, direkte Vorprüfung oder 64-B-SSO-Staging. Stream: Nullkopie-RAII-Rollback bei <code>rollbackable_output_device</code>, sonst 64-B-SSO-Staging.</td></tr>
      <tr><td><code>torn_safe&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, true, Mode}</code>. Erzwingt unteilbare Hardware-Writes (Linux <code>RWF_ATOMIC</code> oder ausgerichtete Zweierpotenz-Schreibzugriffe in Speicher/PMEM).</td><td><code>Mode</code> standardmäßig <code>durability_mode::none</code>. Schlägt deterministisch fehl, wenn Hardware-Atomik fehlt (niemals stilles Zerreißen).</td></tr>
      <tr><td><code>durable&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, false, Mode}</code>. Hängt die angegebene Persistenzbarriere an Schreibvorgänge an.</td><td>Kein Standard für <code>Mode</code>; verschmilzt <code>RWF_DSYNC</code>/<code>RWF_SYNC</code> direkt in <code>pwritev2</code> / <code>io_uring</code>.</td></tr>
      <tr><td><code>dsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::data_only}</code>.</td><td>Kurzform für <code>durable&lt;durability_mode::data_only&gt;(ep)</code>.</td></tr>
      <tr><td><code>fsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_metadata}</code>.</td><td>Kurzform für <code>durable&lt;durability_mode::full_metadata&gt;(ep)</code>.</td></tr>
      <tr><td><code>fullfsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_physical}</code>.</td><td>Kurzform für <code>durable&lt;durability_mode::full_physical&gt;(ep)</code>.</td></tr>
      <tr><td><code>persist(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::pmem_persist}</code>.</td><td>Führt ISA-Cacheline-Clean + Persistenz-Fence für den geschriebenen Bereich aus.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_tx_endpoint&lt;Spec, Ep&gt;</code> (oder kanonisierter <code>basic_async</code> / <code>basic_parallel_hint</code> mit kombinierter <code>tx_spec</code>). Inneres Handle per <code>.get()</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wrapper-Konstruktion ist <code>noexcept</code>; E/A-Fehler, Überläufe oder fehlende <code>RWF_ATOMIC</code>-Unterstützung werfen bei Ausführung der Operation.</div>
</div>
</div>

<h2 id="anim-atomic-record">4. Tiefe Animation: <code>atomic_record</code> ohne schmutzigen Präfix</h2>
<p>Verfolgen Sie sowohl den vorgeprüften Direktpfad als auch den 64-Byte-SSO-Staging-Pfad (inklusive 1-Byte-Überlauf und mehrstufigem <code>context_printable</code>-Abbruch), um zu sehen, warum bei Fehlern kein einziges Zielbyte verändert wird:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="rollback-guard">5. RAII-Cursorschutz: <code>tx::rollback_guard&lt;Dev&gt;</code></h2>
<p><code>fast_io::tx::rollback_guard&lt;Dev&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>) schützt mehrteilige Schreibfolgen auf jedem <code>rollbackable_output_device</code> (integriert für <code>obuffer_view</code>, <code>basic_obuffer_view_ref</code>, <code>basic_generic_dynamic_output_buffer</code> und <code>tx::basic_write_batch</code>):</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::tx::rollbackable_output_device Dev>
class rollback_guard
{
public:
    using checkpoint_type = std::remove_cvref_t<decltype(output_checkpoint_define(std::declval<Dev &>()))>;

    inline explicit constexpr rollback_guard(Dev &d) noexcept;
    rollback_guard(rollback_guard const &) = delete;
    rollback_guard &operator=(rollback_guard const &) = delete;

    inline constexpr void commit() noexcept;
    inline constexpr void rollback() noexcept;
    inline constexpr ~rollback_guard() noexcept;
};
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::transactional</code> (Alias <code>fast_io::tx</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Member / Parameter</th><th>Typ</th><th>Verhalten &amp; Lebensdauer</th></tr></thead>
    <tbody>
      <tr><td><code>rollback_guard(Dev &amp;d)</code></td><td><code>Dev&amp;</code> (nicht-kopierbarer RAII-Guard)</td><td>Sichert <code>dev_ptr = addressof(d)</code> und <code>saved = output_checkpoint_define(d)</code> mit <code>committed = false</code>. <code>d</code> muss den Guard überleben.</td></tr>
      <tr><td><code>.commit()</code></td><td><code>void noexcept</code></td><td>Setzt <code>committed = true</code>, sodass weder Destruktor noch <code>.rollback()</code> zurückrollen.</td></tr>
      <tr><td><code>.rollback()</code></td><td><code>void noexcept</code></td><td>Ruft bei <code>!committed</code> in O(1) <code>output_rollback_define(*dev_ptr, saved)</code> auf und setzt <code>committed = true</code> (idempotent, explizit vor Scope-Ende aufrufbar).</td></tr>
      <tr><td><code>~rollback_guard()</code></td><td><code>noexcept</code></td><td>Ruft beim regulären Verlassen oder Stack-Unwinding automatisch <code>output_rollback_define(*dev_ptr, saved)</code> auf, falls <code>!committed</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Konstruktor initialisiert den Guard; alle Methoden liefern <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Sämtliche Operationen sind bedingungslos <code>noexcept</code>.</div>
</div>
</div>

<h2 id="anim-durability">6. Dauerhaftigkeitsleiter &amp; OS-übergreifende Flush-Semantik</h2>
<p>Wählen Sie unten <code>durability_mode</code> sowie Ziel-OS, durchschreiten Sie die Cache-Hierarchie und ziehen Sie den Netzstecker, um zu beobachten, welche Schichten einen Stromausfall überleben (<a class="src" data-src="include/fast_io_hosted/platforms/transactional_os.h" data-line="28">transactional_os.h</a>):</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"durability"}'></div>

<h2 id="tx-operations">7. Low-Level-Speicherprimitive (<code>fast_io::operations::tx</code>)</h2>
<p>Alle expliziten Barrieren, Checkpoint-Helfer, PMEM-Flushes und zerreißsicheren Schreibfunktionen leben in <code>fast_io::operations::transactional</code> (Alias <code>fast_io::operations::tx</code> &amp; <code>fast_io::tx::operations</code>; <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="513">transactional/impl.h</a>). Asynchrone Varianten für <code>mnp::async(dev)</code> stehen in <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>.</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx { // fast_io::operations::transactional

// 1. Checkpoints & Hardware-Atomik-Grenzen
template <typename Dev>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
[[nodiscard]] inline constexpr auto checkpoint(Dev &dev) noexcept;

template <typename Dev, typename Cp>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
inline constexpr void rollback(Dev &dev, Cp cp) noexcept;

template <typename Dev>
[[nodiscard]] inline constexpr fast_io::tx::atomic_write_granularity
atomic_write_limits(Dev const &dev) noexcept;

// 2. OS-Dauerhaftigkeitsbarrieren (mit mnp::async(dev) auch als Awaiter/Task)
template <typename Dev>
inline void sync(Dev &&dev, fast_io::tx::durability_mode mode);

template <typename Dev> inline void sync_data(Dev &&dev);     // durability_mode::data_only
template <typename Dev> inline void sync_all(Dev &&dev);      // durability_mode::full_metadata
template <typename Dev> inline void sync_physical(Dev &&dev); // durability_mode::full_physical

template <typename Dev, fast_io::positioned_coordinate Pos>
inline void sync_range(Dev &&dev, Pos pos, std::size_t bytes,
                       fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void sync_range(Dev &&dev, Off off, Anchor sdir, std::size_t bytes,
                       fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only);

// 3. Persistent-Memory-Cacheline-Primitive (PMEM / CXL / ADR)
inline constexpr void persist_memory(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void flush_cachelines_nofence(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void memory_persist_fence() noexcept;

template <typename Reg, fast_io::region_coordinate Pos>
inline constexpr void persist_region(Reg &&reg, Pos pos, std::size_t bytes);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr void persist_region(Reg &&reg, Off off, Anchor sdir, std::size_t bytes);

// 4. Zerreißsichere physische Block-Writes (Sync- & mnp::async-Überladungen)
template <typename Dev, fast_io::positioned_coordinate Pos>
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Pos pos, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Off off, Anchor sdir, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, fast_io::positioned_coordinate Pos>
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Pos pos, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Off off, Anchor sdir, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, fast_io::positioned_coordinate Pos>
inline void scatter_atomic_pwrite_all_bytes(
    Dev &&dev, Pos pos, fast_io::io_scatter_t const *scs, std::size_t n,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void scatter_atomic_pwrite_all_bytes(
    Dev &&dev, Off off, Anchor sdir, fast_io::io_scatter_t const *scs, std::size_t n,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, fast_io::region_coordinate Pos>
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Pos pos, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, fast_io::region_coordinate Pos>
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Pos pos, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Off off, Anchor sdir, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations::tx</code> (Alias für <code>fast_io::operations::transactional</code> / <code>fast_io::tx::operations</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="521">transactional/impl.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> / <code>Dev const&amp;</code></td><td>Zieldatei, Observer, Puffer oder <code>mnp::async(dev)</code>. Bei <code>sync</code> werden gepufferte <code>obuf_file</code>-Daten vorher automatisch geleert.</td><td>Mit <code>mnp::async</code> werden <code>sync*</code> und <code>atomic_*write_all_bytes</code> über <code>io_uring</code>/Worker-Pool ausgeführt und liefern einen Awaiter / <code>task&lt;void&gt;</code>.</td></tr>
      <tr><td>cp</td><td><code>Cp</code> (von <code>checkpoint(dev)</code>)</td><td>Gesicherter Cursor-/Offset-Checkpoint für <code>rollback(dev, cp)</code>.</td><td>Stellt den Zustand in O(1) wieder her.</td></tr>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code> (<code>persistent_memory_region</code> / <code>region_byte_output_device</code>)</td><td>Zielregion (<code>oregion_view</code>, <code>byte_oregion_view</code>, <code>file_oregion</code>).</td><td><code>persist_region</code> und <code>atomic_rwrite_all_bytes</code> prüfen vorab <code>[offset, offset + bytes)</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Zielkoordinate &amp; Anker für Bereichs-Sync, PMEM-Flush oder unteilbaren Block-Write (<code>beg</code>/<code>cur</code>/<code>end</code> auf <code>P</code>; nur <code>beg</code>/<code>end</code> auf <code>R</code>).</td><td>Aufgelöste Startadresse muss auf zusammenhängenden Regionen und Hardware-<code>RWF_ATOMIC</code>-Dateien zur Schreiblänge ausgerichtet sein.</td></tr>
      <tr><td>first, last / src, bytes</td><td><code>std::byte const*</code> / <code>void const*</code>, <code>size_t</code></td><td>Unteilbar zu schreibender Quell-Bytespan.</td><td>Zusammenhängende Regionen fordern Zweierpotenzlänge &gt; 0; 0-Byte-Atomik wird mit <code>EINVAL</code> abgelehnt.</td></tr>
      <tr><td>scs, n</td><td><code>io_scatter_t const*</code>, <code>size_t</code></td><td>Scatter-Array für <code>pwritev2(..., RWF_ATOMIC)</code>.</td><td>Muss <code>segments_max</code> und Gesamtausrichtung einhalten.</td></tr>
      <tr><td>ptr, bytes</td><td><code>void const*</code>, <code>size_t</code></td><td>Virtueller Adressbereich für <code>CLWB</code>/<code>CLFLUSHOPT</code>/<code>CLFLUSH</code>, ARM64 <code>DC CVAP</code>/<code>CVAC</code>, RISC-V <code>cbo.clean</code> oder PPC64 <code>dcbst</code>.</td><td><code>flush_cachelines_nofence</code> lässt die Store-Fence weg, damit mehrere Bereiche vor einem gemeinsamen <code>memory_persist_fence()</code> gespült werden können.</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>Atomar verschmolzene oder nachgelagerte Persistenzbarriere.</td><td>Bei Schreibfunktionen standardmäßig <code>none</code>, bei <code>sync_range</code> standardmäßig <code>data_only</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>checkpoint</code> liefert den Checkpoint-Token; <code>atomic_write_limits</code> liefert <code>atomic_write_granularity</code>; Barrieren/Schreiboperationen liefern synchron <code>void</code> bzw. einen Awaiter / <code>task&lt;void&gt;</code> bei <code>mnp::async</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>checkpoint</code>, <code>rollback</code>, <code>atomic_write_limits</code>, <code>persist_memory</code>, <code>flush_cachelines_nofence</code> und <code>memory_persist_fence</code> sind <code>noexcept</code>. Bereichs- oder Hardwareverstöße werfen POSIX-/Win32-/NT- bzw. Regionsfehler.</div>
</div>
</div>

<h2 id="verified-examples">8. Kompiliertes &amp; verifiziertes C++26-Beispiel</h2>
<p>Dieses Programm prüft <code>mnp::tx::atomic_record</code>-Überlaufsicherheit, <code>tx::rollback_guard</code>-O(1)-Rollback, <code>atomic_write_granularity::supports_range</code>, <code>atomic_rwrite_all_bytes</code> mit <code>pmem_persist</code>, <code>mnp::tx::dsync</code>, <code>sync_range</code>/<code>sync_data</code>/<code>sync_all</code>, <code>tx_to_rwf_flags</code> und <code>active_persist_isa</code> mit GCC 15.2:</p>
<script type="text/x-code" data-lang="cpp" data-title="transactional_overview.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstddef>
#include <cstring>
#include <string_view>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
    // 1. atomic_record auf oregion_view: Überlauf wirft VOR jeder Mutation
    char arena[16];
    std::memset(arena, '#', sizeof(arena));
    fast_io::oregion_view reg{arena, sizeof(arena)};
    bool ovf_caught{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(reg), 0u, "0123456789ABCDEF_"); // 17B > 16B
    }
    catch (...)
    {
        ovf_caught = true;
    }
    bool untouched = std::string_view{arena, sizeof(arena)} == "################";
    auto const reg_end = io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

    // 2. rollback_guard auf obuffer_view: automatischer O(1)-Rollback bei Scope-Ende
    char obuf[32]{};
    fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
    io::print(obv, "HDR|");
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "UNCOMMITTED");
    } // kein .commit() -> Cursor zurück auf 4
    auto const after_rb = obv.size();
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "SEQ=42");
        guard.commit();
    }

    // 3. atomic_write_granularity + atomic_rwrite_all_bytes + Dauerhaftigkeitshelfer
    tx::atomic_write_granularity const lim{4096u, 65536u, 16384u, 4096u, 16u, true};
    bool ok_8k = lim.supports_range(8192u, 8192u);
    bool bad_straddle = lim.supports_range(4096u, 8192u);

    alignas(64) std::byte pmem[128]{};
    std::memset(pmem, 0x11, sizeof(pmem));
    fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
    alignas(64) std::byte blk64[64];
    std::memset(blk64, 0x7B, sizeof(blk64));
    tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);

    fast_io::native_file tmp{fast_io::io_temp};
    auto const p_end = io::pprint(mnp::tx::dsync(tmp), 0, "DURABLE_REC\n");
    tx_ops::sync_range(tmp, 0, static_cast<std::size_t>(p_end), tx::durability_mode::data_only);
    tx_ops::sync_data(tmp);
    tx_ops::sync_all(tmp);

    auto const rwf = tx::tx_to_rwf_flags(tx::durability_mode::data_only, true);
    auto const isa = static_cast<unsigned>(tx_ops::active_persist_isa());

    io::println("ovf_caught=", mnp::boolalpha(ovf_caught),
                " untouched=", mnp::boolalpha(untouched),
                " reg=", mnp::strvw(arena, arena + reg_end),
                " after_rb=", after_rb,
                " obv=", mnp::strvw(obv.begin(), obv.curr_ptr),
                " ok_8k=", mnp::boolalpha(ok_8k),
                " bad_straddle=", mnp::boolalpha(bad_straddle),
                " pmem64=0x", mnp::hex(static_cast<unsigned>(pmem[64])),
                " pprint_end=", p_end,
                " rwf_flags=0x", mnp::hex(rwf),
                " persist_isa=", isa);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Gemessene Ausgabe (g++ -std=c++26 -O2 -I include -pthread)">
ovf_caught=true untouched=true reg=TX=2026 after_rb=4 obv=HDR|SEQ=42 ok_8k=true bad_straddle=false pmem64=0x7b pprint_end=12 rwf_flags=0x42 persist_isa=3
</script>
`
});
