FIO.page('de', 'tx-batch', {
  title: 'WAL-Write-Batches, Savepoints & Persistenz',
  lead: 'Schicht 4 der transaktionalen fast_io-Speicherarchitektur: stackresidente basic_write_batch-Frames mit 12-Byte-LE-Header, maskierter Castagnoli-CRC32C, O(1)-Savepoints, vektorisierten Zero-Copy-Group-Commits und Multi-ISA-Hardwarebeschleunigung.',
  badges: [
    { kind: 'info', text: '12-B-LE-WAL-Frame + Maskierte CRC32C' },
    { kind: 'ok', text: 'Zero-Copy-Group-Commit' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-transactions">Transaktionale E/A &amp; Persistenz</a></div>
<h2 id="wal-frame-layout">1. WAL-Frame-Aufbau &amp; binäre Datensatzkodierung</h2>
<p><code>fast_io::tx::basic_write_batch&lt;Allocator&gt;</code> (Standardalias <code>fast_io::tx::write_batch</code> mit <code>fast_io::native_global_allocator</code>) implementiert einen freestanding-tauglichen Write-Ahead-Log-Frame-Builder ohne Heap-Allokation für kleine Batches (<code>inline_capacity = 512</code> Bytes; <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="157">transactional/impl.h</a>).</p>
<p>Jeder versiegelte Batch erzeugt einen zusammenhängenden Little-Endian-Frame, dessen 12-Byte-Header sowohl <code>rec_count</code> als auch die gesamten Nutzdaten mittels maskierter Castagnoli-CRC32C absichert (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="129">transactional/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="307">isa_persist_crc32c.h</a>):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Byte-Bereich</th><th>Feld</th><th>Endianness / Größe</th><th>Exakte Kodierung &amp; Invariante</th></tr></thead>
  <tbody>
    <tr>
      <td><code>[0..4)</code></td>
      <td>Maskierte CRC32C</td>
      <td><code>uint32_t</code> LE (4 B)</td>
      <td><code>mask_crc32c(crc32c(bytes[8..end)))</code> mit <code>mask_crc32c(c) = ((c &gt;&gt; 15u) | (c &lt;&lt; 17u)) + 0xa282ead8u</code> (LevelDB/RocksDB-Maskierung verhindert Null-/Selbstauslöschungskollisionen in verschachtelten Frames).</td>
    </tr>
    <tr>
      <td><code>[4..8)</code></td>
      <td><code>payload_size</code></td>
      <td><code>uint32_t</code> LE (4 B)</td>
      <td>Entspricht <code>frame_size() - 12</code>. <code>verify_frame</code> prüft vor der CRC32C-Berechnung auf Gleichheit mit der Gesamtlänge minus 12.</td>
    </tr>
    <tr>
      <td><code>[8..12)</code></td>
      <td><code>rec_count</code></td>
      <td><code>uint32_t</code> LE (4 B)</td>
      <td>Logische Datensatzanzahl. Liegt direkt im CRC32C-Bereich <code>bytes[8..end)</code>, sodass selbst ein einzelner Bit-Flip in Byte 8 sofort erkannt wird.</td>
    </tr>
    <tr>
      <td><code>[12..N)</code></td>
      <td>Datensätze</td>
      <td>Variabel</td>
      <td>Binärer Put-Satz: <code>[tag=1 (1B)][klen (LE32)][vlen (LE32)][key (klen B)][val (vlen B)]</code>.<br>Binärer Erase-Tombstone: <code>[tag=0 (1B)][klen (LE32)][key (klen B)]</code>.<br>Beliebig formatierte Einträge via <code>io::print(wb, ...)</code> oder <code>io::print(mnp::tx::atomic_record(wb), ...)</code> + <code>wb.add_record()</code>.</td>
    </tr>
  </tbody>
</table>
</div>
<p>Da <code>basic_write_batch</code> sowohl <code>stream_output_device</code> (über das unmittelbare <code>obuffer</code>-Protokoll von <code>basic_write_batch_ref&lt;Alloc&gt;</code>) als auch <code>rollbackable_output_device</code> erfüllt (<code>output_checkpoint_define</code> &rarr; <code>savepoint()</code>, <code>output_rollback_define</code> &rarr; <code>rollback_to(sp)</code>), rollt <code>mnp::tx::atomic_record(wb)</code> bei Ausnahmen mitten in einem formatierten Eintrag automatisch bis zum letzten bestätigten Stand zurück.</p>

<h2 id="interactive-wal">2. Interaktiver WAL-Frame-Inspektor &amp; Bit-Flip-CRC32C-Prüfer</h2>
<p>Fügen Sie <code>put</code>- und <code>erase</code>-Sätze hinzu, setzen Sie einen <code>savepoint()</code> samt Rollback, führen Sie <code>seal()</code> oder <code>pcommit_batch</code> aus und klicken Sie auf ein beliebiges Byte (etwa Byte 8 in <code>rec_count</code> oder das letzte Nutzdaten-Byte), um einen Bit-Flip auszulösen und <code>verify_batch_frame()</code> zu testen:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"wal"}'></div>

<h2 id="write-batch-api">3. <code>basic_write_batch</code> &amp; <code>write_batch_savepoint</code> API-Referenz</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::transactional { // fast_io::tx

struct write_batch_savepoint
{
    std::size_t byte_offset{};
    std::uint_least32_t record_count{};
    friend inline constexpr bool operator==(write_batch_savepoint, write_batch_savepoint) noexcept = default;
};

template <typename Allocator = fast_io::native_global_allocator>
class basic_write_batch
{
public:
    using char_type = char;
    using output_char_type = char;
    using allocator_type = Allocator;
    static inline constexpr std::size_t header_bytes{12u};
    static inline constexpr std::size_t inline_capacity{512u};

    inline constexpr basic_write_batch() noexcept;
    basic_write_batch(basic_write_batch const &) = delete;
    basic_write_batch &operator=(basic_write_batch const &) = delete;
    basic_write_batch(basic_write_batch &&) noexcept = default;
    basic_write_batch &operator=(basic_write_batch &&) noexcept = default;

    inline constexpr void put_raw(char const *key_ptr, std::size_t key_len,
                                  char const *val_ptr, std::size_t val_len) noexcept;
    template <typename K, typename V>
    inline constexpr void put(K const &key, V const &val) noexcept;
    template <std::size_t NK, std::size_t NV>
    inline constexpr void put(char const (&key)[NK], char const (&val)[NV]) noexcept;

    inline constexpr void erase_raw(char const *key_ptr, std::size_t key_len) noexcept;
    template <typename K>
    inline constexpr void erase(K const &key) noexcept;
    template <std::size_t NK>
    inline constexpr void erase(char const (&key)[NK]) noexcept;

    [[nodiscard]] inline constexpr write_batch_savepoint savepoint() const noexcept;
    inline constexpr void rollback_to(write_batch_savepoint sp) noexcept;
    inline constexpr void clear() noexcept;
    inline constexpr void rollback() noexcept;
    inline constexpr void mark_dirty() noexcept;
    inline constexpr void add_record(std::uint_least32_t n = 1u) noexcept;

    [[nodiscard]] inline constexpr std::uint_least32_t record_count() const noexcept;
    [[nodiscard]] inline constexpr std::size_t payload_size() const noexcept;
    [[nodiscard]] inline constexpr std::size_t frame_size() const noexcept;
    [[nodiscard]] inline constexpr bool empty() const noexcept;

    inline constexpr std::uint_least32_t seal() noexcept;
    [[nodiscard]] inline constexpr char const *frame_data() noexcept;
    [[nodiscard]] inline std::byte const *frame_bytes() noexcept;
    [[nodiscard]] static inline constexpr bool verify_frame(std::byte const *first, std::size_t len) noexcept;
};

using write_batch = basic_write_batch<fast_io::native_global_allocator>;

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::transactional</code> (Alias <code>fast_io::tx</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="122">transactional_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="158">transactional/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Methode / Parameter</th><th>Typ</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>put_raw(key_ptr, key_len, val_ptr, val_len)</code></td><td><code>char const*</code>, <code>size_t</code></td><td>Hängt binären Put-Datensatz <code>[1][klen LE32][vlen LE32][key][val]</code> an und erhöht <code>rec_count</code>.</td><td>Schreibt im Fast-Path direkt in den 512-B-Inline-Puffer; setzt <code>sealed = false</code>.</td></tr>
      <tr><td><code>put(key, val)</code></td><td>Range mit <code>.data(), .size()</code> oder <code>char const (&amp;)[N]</code></td><td>Leitet Key-/Value-Bytes an <code>put_raw</code> weiter.</td><td>Stringliteral-Überladung entfernt automatisch abschließende NUL-Bytes.</td></tr>
      <tr><td><code>erase_raw(key_ptr, key_len)</code> / <code>erase(key)</code></td><td><code>char const*</code>, <code>size_t</code> / Range oder Literal</td><td>Hängt binären Delete-Tombstone <code>[0][klen LE32][key]</code> an und erhöht <code>rec_count</code>.</td><td>Entfernt bei Literalen das NUL-Byte und markiert als unversiegelt.</td></tr>
      <tr><td><code>savepoint()</code> / <code>rollback_to(sp)</code></td><td><code>write_batch_savepoint</code></td><td>Erfasst <code>{byte_offset, record_count}</code> in O(1); <code>rollback_to(sp)</code> setzt Zeiger und Zähler in O(1) zurück, sofern <code>sp.byte_offset &lt;= current_offset</code>.</td><td>Speist automatisch <code>mnp::tx::atomic_record(wb)</code> und <code>tx::rollback_guard{wb}</code>.</td></tr>
      <tr><td><code>clear()</code> / <code>rollback()</code></td><td><code>void</code></td><td>Setzt Cursor auf Byte 12 (genullter Header) und <code>rec_count = 0</code> in O(1) zurück; behält allozierte Kapazität zur Wiederverwendung.</td><td><code>rollback()</code> delegiert direkt an <code>clear()</code>.</td></tr>
      <tr><td><code>add_record(n = 1u)</code> / <code>mark_dirty()</code></td><td><code>uint_least32_t n</code></td><td>Erhöht <code>rec_count</code> manuell um <code>n</code> nach Stream-Formatierung via <code>io::print(wb, ...)</code>; <code>mark_dirty()</code> invalidiert die Versiegelung.</td><td>Zugriff über <code>obuffer_curr</code> ruft automatisch <code>mark_dirty()</code> auf.</td></tr>
      <tr><td><code>record_count()</code>, <code>payload_size()</code>, <code>frame_size()</code>, <code>empty()</code></td><td>Abfragen</td><td>Liefert <code>rec_count</code>, Nutzlast <code>total - 12</code>, Gesamtgröße <code>12 + payload</code> sowie <code>payload_size() == 0 &amp;&amp; rec_count == 0</code>.</td><td><code>frame_size()</code> ist stets <code>&ge; 12</code>.</td></tr>
      <tr><td><code>seal()</code>, <code>frame_data()</code>, <code>frame_bytes()</code></td><td>Finalisierung</td><td><code>seal()</code> schreibt LE32 <code>psize</code> + <code>rec_count</code>, berechnet <code>crc32c(bytes[8..end))</code>, speichert <code>mask_crc32c(crc)</code> in <code>[0..4)</code> und setzt <code>sealed = true</code>. <code>frame_data()</code>/<code>frame_bytes()</code> versiegeln bei Bedarf automatisch.</td><td><code>seal()</code> und <code>frame_data()</code> sind sogar in <code>consteval</code> nutzbar.</td></tr>
      <tr><td><code>verify_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>size_t</code></td><td>Prüft <code>first != nullptr &amp;&amp; len &ge; 12</code>, <code>psize == len - 12</code> und <code>unmask_crc32c(hdr_crc) == crc32c(first + 8, 4 + psize)</code>.</td><td>Statische Variante identisch zu <code>operations::tx::verify_batch_frame</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>seal()</code> liefert die maskierte <code>uint_least32_t</code>-CRC, <code>frame_data()</code> einen <code>char const*</code>, <code>frame_bytes()</code> einen <code>std::byte const*</code>, <code>verify_frame</code> einen <code>bool</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Alle Methoden von <code>basic_write_batch</code> sind ausnahmslos <code>noexcept</code>.</div>
</div>
</div>

<h2 id="commit-operations">4. WAL-Commit- &amp; Group-Commit-Operationen (<code>fast_io::operations::tx</code>)</h2>
<p>Die Commit-Operationen befinden sich in <code>fast_io::operations::tx</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="877">transactional/impl.h</a>) samt passenden asynchronen <code>mnp::async</code>-Überladungen in <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx {

template <typename Alloc, typename OutS>
inline std::size_t commit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutS &&out_s,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Alloc, typename OutP, fast_io::positioned_coordinate Pos>
inline fast_io::intfpos_t pcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <typename Alloc, typename OutP, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutP, fast_io::positioned_coordinate Pos>
inline fast_io::intfpos_t pcommit_batches(
    BatchIter first, BatchIter last, OutP &&out_p, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutP, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pcommit_batches(
    BatchIter first, BatchIter last, OutP &&out_p, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only,
    bool require_torn_safe = false);

template <typename Alloc, typename OutR, fast_io::region_coordinate Pos>
inline std::size_t rcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <typename Alloc, typename OutR, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline std::size_t rcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutR, fast_io::region_coordinate Pos>
inline std::size_t rcommit_batches(
    BatchIter first, BatchIter last, OutR &&out_r, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutR, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline std::size_t rcommit_batches(
    BatchIter first, BatchIter last, OutR &&out_r, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

[[nodiscard]] inline constexpr bool verify_batch_frame(std::byte const *first, std::size_t len) noexcept;

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations::tx</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="880">transactional/impl.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>batch</td><td><code>basic_write_batch&lt;Alloc&gt;&amp;</code></td><td>Batch, der per <code>frame_bytes()</code> automatisch versiegelt und als ein zusammenhängender Frame geschrieben wird.</td><td>Nicht-const-Referenz erlaubt automatisches Versiegeln schmutziger Batches.</td></tr>
      <tr><td>first, last</td><td><code>BatchIter</code> (<code>std::contiguous_iterator</code>)</td><td>Zusammenhängende Batch-Spanne, über einen stackresidenten 64er-<code>write_batch_scatter_span</code> in einen einzigen <code>pwritev2</code>/<code>IORING_OP_WRITEV</code>-Aufruf gebündelt.</td><td>Leere Spanne synct noch bei <code>mode != none</code>; 1 Element delegiert an Einzel-Batch.</td></tr>
      <tr><td>out_s / out_p / out_r</td><td><code>OutS</code> (S) / <code>OutP</code> (P) / <code>OutR</code> (R) bzw. <code>mnp::async(...)</code></td><td>Zielgerät oder -region. <code>pcommit_batch</code> verschmilzt <code>RWF_DSYNC</code>/<code>RWF_SYNC</code>/<code>RWF_ATOMIC</code> in 1 Syscall (async: 1 <code>IORING_OP_WRITE</code>-SQE).</td><td><code>rcommit_batch*</code> prüft die Gesamtlänge VOR jeglicher Zielmutation.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Startkoordinate des ersten Frames: Ganzzahl/<code>mnp::fpos</code>/<code>beg</code>/<code>cur</code>/<code>end</code> auf <code>P</code>; ohne <code>cur</code> auf <code>R</code>.</td><td>Negative aufgelöste Werte, <code>seek_cur</code> oder positives <code>seek_end</code> auf <code>R</code> scheitern vor jedem Schreibzugriff.</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>Atomar (<code>RWF_*</code>) oder nach dem Schreiben ausgeführte Persistenzbarriere.</td><td>Standard <code>data_only</code> bei <code>pcommit_batches</code>; sonst standardmäßig <code>none</code>.</td></tr>
      <tr><td>require_torn_safe</td><td><code>bool</code></td><td>Erzwingt Hardware-/Kernel-<code>RWF_ATOMIC</code> (bzw. Zweierpotenz-Region / <code>file_region</code>-Atomik).</td><td>Standard <code>false</code>. Wirft deterministisch, wenn nicht unterstützt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>commit_batch</code> liefert geschriebene Bytes (<code>size_t</code>); <code>pcommit_batch*</code> liefert das nächste Offset (<code>intfpos_t</code>); <code>rcommit_batch*</code> das nächste Regions-Offset (<code>size_t</code>). Mit <code>mnp::async(...)</code> entsteht ein Awaitable/<code>task&lt;...&gt;</code>; <code>verify_batch_frame</code> liefert <code>bool</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>verify_batch_frame</code> ist <code>noexcept</code>. Commits werfen bei negativem Offset, Regionsüberlauf (vor jeder Mutation), fehlender <code>require_torn_safe</code>-Hardware oder OS-E/A-Fehlern.</div>
</div>
</div>

<h2 id="isa-crc32c-persist">5. Multi-ISA-Hardware-Castagnoli-CRC32C &amp; PMEM-Persistenz</h2>
<p>In <a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="1">isa_persist_crc32c.h</a> und <a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="234">crc32.h</a> wählen Castagnoli CRC32C (Polynom <code>0x1edc6f41</code>, reflektiert <code>0x82f63b78</code>) und PMEM-Cacheline-Flushes zur Compile- und Laufzeit automatisch die beste verfügbare ISA:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Teilsystem</th><th>Ziel-ISA / Pfad</th><th>Hardware-Dispatch &amp; Kernel-Strategie</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td><code>if consteval</code></td>
      <td>256-Einträge-Tabelle <code>crc32c_tb</code> zur Compile-Zeit (per <code>consteval</code> verifiziert: <code>crc32c("123456789", 9) == 0xE3069283u</code>).</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>x86 / x86_64 (<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="457">crc32.h</a>)</td>
      <td>Laufzeit-CPUID + XCR0 wählt gestaffelt: <strong>VPCLMULQDQ + AVX2</strong> (256-Bit 4-fach 128-B-Carryless-Folding für <code>len &ge; 256</code>) &rarr; <strong>PCLMULQDQ</strong> (128-Bit 4-fach 64-B-Folding) &rarr; <strong>SSE4.2</strong> 3-fach ILP <code>CRC32Q</code> (192-B-Streifen kombiniert per 512-B-Nibble-Shift-Matrix <code>crc32_nibble_shift_matrix</code> + 8/4/2/1-B-Rest) &rarr; Skalartabelle.</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>AArch64 (<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="709">crc32.h</a>)</td>
      <td><code>__ARM_FEATURE_CRC32</code> oder Linux-<code>getauxval(AT_HWCAP)</code> Bit 7 wählt 3-fach ILP <code>CRC32CX</code>/<code>CRC32CW</code>/<code>CRC32CB</code> (768-B- und 192-B-Streifen + 8/4/1-B-Rest).</td>
    </tr>
    <tr>
      <td><strong>PMEM-Flush</strong></td>
      <td>x86 / ARM64 / RV64 / PPC64 (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="169">isa_persist_crc32c.h</a>)</td>
      <td>x86 CPUID Leaf 7 bevorzugt <code>CLWB</code> (EBX Bit 24) &gt; <code>CLFLUSHOPT</code> (Bit 23) &gt; <code>CLFLUSH</code> + <code>SFENCE</code>; ARM64 liest <code>CTR_EL0</code>-Line-Größe &amp; <code>AT_HWCAP</code> Bit 16 für <code>DC CVAP</code> &gt; <code>DC CVAC</code> + <code>DSB ISH</code>; RISC-V <code>Zicbom</code> nutzt <code>cbo.clean</code> + <code>fence rw, rw</code>; PPC64 emittiert <code>dcbst</code> (128 B) + <code>sync</code>.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="verified-examples">6. Kompiliertes &amp; verifiziertes C++26-Beispiel</h2>
<p>Dieses Beispiel kombiniert <code>put</code>, <code>erase</code>, <code>savepoint</code>/<code>rollback_to</code>, transaktionales Formatieren per <code>mnp::tx::atomic_record(wb)</code>, <code>pcommit_batch</code>, 1-Bit-Fehlerinjektion in Header-Byte 8 (<code>rec_count</code>) und asynchron-vektorisiertes <code>pcommit_batches</code> unter GCC 15.2:</p>
<script type="text/x-code" data-lang="cpp" data-title="tx_batch_wal.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <cstddef>
#include <vector>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
    tx::write_batch wb{};
    wb.put("user:1001", "Alice");
    auto const sp = wb.savepoint();
    wb.put("user:temp", "discard_me");
    wb.erase("user:0999");
    auto const before_rb_cnt = wb.record_count();
    wb.rollback_to(sp);

    io::print(mnp::tx::atomic_record(wb), "|META=", 99);
    wb.add_record();
    auto const sealed_crc = wb.seal();

    fast_io::native_file wal{fast_io::io_temp};
    auto const next_off = tx_ops::pcommit_batch(wb, wal, 0, tx::durability_mode::data_only);

    std::vector<std::byte> disk(wb.frame_size());
    fast_io::operations::pread_all_bytes(wal, 0, disk.data(), disk.size());
    bool ok_initial = tx_ops::verify_batch_frame(disk.data(), disk.size());

    // 1 Bit in Header-Byte 8 (rec_count) kippen -> CRC32C muss Fehler melden!
    disk[8] ^= std::byte{0x01};
    bool ok_corrupt_hdr = tx_ops::verify_batch_frame(disk.data(), disk.size());
    disk[8] ^= std::byte{0x01};

    // Asynchroner vektorisierter Group-Commit zweier Batches
    tx::write_batch grp[2];
    grp[0].put("kA", "valA");
    grp[1].erase("kB");
    auto const grp_end = tx_ops::pcommit_batches(
        grp, grp + 2, mnp::async(wal), next_off, tx::durability_mode::data_only).get();

    io::println("before_rb_cnt=", before_rb_cnt,
                " final_cnt=", wb.record_count(),
                " payload_bytes=", wb.payload_size(),
                " frame_bytes=", wb.frame_size(),
                " masked_crc=0x", mnp::hex(sealed_crc),
                " next_off=", next_off,
                " verify_ok=", ok_initial,
                " verify_after_bitflip=", ok_corrupt_hdr,
                " grp_end=", grp_end);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Gemessene Ausgabe (g++ -std=c++26 -O2 -I include -pthread)">
before_rb_cnt=3 final_cnt=2 payload_bytes=31 frame_bytes=43 masked_crc=0xc37dd6f5 next_off=43 verify_ok=1 verify_after_bitflip=0 grp_end=89
</script>
`
});
