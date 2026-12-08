FIO.page('ja', 'tx-batch', {
  title: 'WAL バッチ・セーブポイント・永続化',
  lead: 'fast_io トランザクションストレージ第 4 層：インライン 512B バッファの basic_write_batch フレーム、12 バイト LE マスク済み Castagnoli CRC32C ヘッダ、O(1) セーブポイント、ゼロコピー・ベクタグループコミット、マルチ ISA ハードウェア高速化。',
  badges: [
    { kind: 'info', text: '12B LE WAL フレーム + マスク CRC32C' },
    { kind: 'ok', text: 'ゼロコピー・グループコミット' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-transactions">トランザクション I/O と永続化</a></div>
<h2 id="wal-frame-layout">1. WAL フレームのワイヤ構造とバイナリレコード符号化</h2>
<p><code>fast_io::tx::basic_write_batch&lt;Allocator&gt;</code>（<code>fast_io::native_global_allocator</code> を用いる既定エイリアス <code>fast_io::tx::write_batch</code>）は、フリースタンディング対応かつ小規模バッチでヒープ確保ゼロ（<code>inline_capacity = 512</code> バイト）の Write-Ahead Log フレームビルダーを提供します（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="157">transactional/impl.h</a>）。</p>
<p>封印（<code>seal()</code>）された各バッチは 1 つの連続リトルエンディアン・フレームを生成し、12 バイトヘッダが <code>rec_count</code> と全ペイロードバイト列をマスク済み Castagnoli CRC32C で検証します（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="129">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="307">isa_persist_crc32c.h</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>バイト範囲</th><th>フィールド</th><th>エンディアン / 長さ</th><th>正確なエンコードと不変条件</th></tr></thead>
  <tbody>
    <tr>
      <td><code>[0..4)</code></td>
      <td>マスク済み CRC32C</td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td><code>mask_crc32c(crc32c(bytes[8..end)))</code>。ここで <code>mask_crc32c(c) = ((c &gt;&gt; 15u) | (c &lt;&lt; 17u)) + 0xa282ead8u</code>（LevelDB/RocksDB 方式のマスクにより、全ゼロ列や入れ子フレームでの自己相殺衝突を防止）。</td>
    </tr>
    <tr>
      <td><code>[4..8)</code></td>
      <td><code>payload_size</code></td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td><code>frame_size() - 12</code> に等しく、<code>verify_frame</code> は CRC32C 計算前に総フレーム長との整合性を検査します。</td>
    </tr>
    <tr>
      <td><code>[8..12)</code></td>
      <td><code>rec_count</code></td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td>論理レコード数。<code>bytes[8..end)</code> の CRC32C 対象に直結しているため、Byte 8 の 1 ビット反転でも直ちに検証失敗となります。</td>
    </tr>
    <tr>
      <td><code>[12..N)</code></td>
      <td>レコード列</td>
      <td>可変長</td>
      <td>バイナリ Put レコード：<code>[tag=1 (1B)][klen (LE32)][vlen (LE32)][key (klen B)][val (vlen B)]</code>。<br>バイナリ Erase トゥームストーン：<code>[tag=0 (1B)][klen (LE32)][key (klen B)]</code>。<br><code>io::print(wb, ...)</code> や <code>io::print(mnp::tx::atomic_record(wb), ...)</code> + <code>wb.add_record()</code> による任意フォーマット書込にも対応。</td>
    </tr>
  </tbody>
</table>
</div>
<p><code>basic_write_batch</code> は <code>stream_output_device</code>（即時出力 <code>basic_write_batch_ref&lt;Alloc&gt;</code> 経由）と <code>rollbackable_output_device</code>（<code>output_checkpoint_define</code> を <code>savepoint()</code> に、<code>output_rollback_define</code> を <code>rollback_to(sp)</code> に写像）の双方を満たすため、<code>mnp::tx::atomic_record(wb)</code> でラップすればフォーマット途中の例外送出時にも既書込レコードを汚さず自動巻き戻しされます。</p>

<h2 id="interactive-wal">2. インタラクティブ WAL フレーム検査＆ビット反転 CRC32C 検証</h2>
<p><code>put</code>・<code>erase</code> レコードの追加、<code>savepoint()</code> と <code>rollback_to(sp)</code>、<code>seal()</code> や <code>pcommit_batch</code> を試し、任意のバイト（<code>rec_count</code> を含む Byte 8 やペイロード末尾）をクリックして 1 ビット反転させ、<code>verify_batch_frame()</code> による破損検出を確認できます：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"wal"}'></div>

<h2 id="write-batch-api">3. <code>basic_write_batch</code> ＆ <code>write_batch_savepoint</code> API リファレンス</h2>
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
  <p>名前空間：<code>fast_io::transactional</code>（別名 <code>fast_io::tx</code>）。出典：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="122">transactional_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="158">transactional/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>メソッド / パラメータ</th><th>型</th><th>意味と有効値</th><th>注記</th></tr></thead>
    <tbody>
      <tr><td><code>put_raw(key_ptr, key_len, val_ptr, val_len)</code></td><td><code>char const*</code>, <code>size_t</code></td><td>バイナリ Put レコード <code>[1][klen LE32][vlen LE32][key][val]</code> を追記し <code>rec_count</code> を加算。</td><td>空きがあれば 512B インラインバッファへ直接書込；<code>sealed = false</code> を設定。</td></tr>
      <tr><td><code>put(key, val)</code></td><td><code>.data(), .size()</code> を持つ範囲または <code>char const (&amp;)[N]</code></td><td>キー／値バイト列を <code>put_raw</code> へ転送。</td><td>文字列リテラル版は末尾の NUL 文字を自動除去します。</td></tr>
      <tr><td><code>erase_raw(key_ptr, key_len)</code> / <code>erase(key)</code></td><td><code>char const*</code>, <code>size_t</code> / 範囲またはリテラル</td><td>バイナリ削除トゥームストーン <code>[0][klen LE32][key]</code> を追記し <code>rec_count</code> を加算。</td><td>リテラルでは末尾 NUL を除去し、ダーティ状態にします。</td></tr>
      <tr><td><code>savepoint()</code> / <code>rollback_to(sp)</code></td><td><code>write_batch_savepoint</code></td><td>O(1) で <code>{byte_offset, record_count}</code> を取得；<code>sp.byte_offset &lt;= current_offset</code> なら O(1) でポインタと件数を復元。</td><td><code>mnp::tx::atomic_record(wb)</code> と <code>tx::rollback_guard{wb}</code> の基盤となります。</td></tr>
      <tr><td><code>clear()</code> / <code>rollback()</code></td><td><code>void</code></td><td>確保済み容量を保持したままカーソルを Byte 12（ゼロヘッダ）へ、<code>rec_count = 0</code> へ O(1) リセット。</td><td><code>rollback()</code> は <code>clear()</code> に直接委譲。</td></tr>
      <tr><td><code>add_record(n = 1u)</code> / <code>mark_dirty()</code></td><td><code>uint_least32_t n</code></td><td><code>io::print(wb, ...)</code> での独自レコード書込後に手動で <code>rec_count</code> を <code>n</code> 増加；<code>mark_dirty()</code> はキャッシュ済み封印を無効化。</td><td><code>obuffer_curr</code> 経由の書込では自動で <code>mark_dirty()</code> が呼ばれます。</td></tr>
      <tr><td><code>record_count()</code>, <code>payload_size()</code>, <code>frame_size()</code>, <code>empty()</code></td><td>アクセサ</td><td>それぞれ論理レコード数、<code>total - 12</code> ペイロード長、<code>12 + payload</code> 総フレーム長、<code>payload_size() == 0 &amp;&amp; rec_count == 0</code> を返却。</td><td><code>frame_size()</code> は常に <code>12</code> 以上。</td></tr>
      <tr><td><code>seal()</code>, <code>frame_data()</code>, <code>frame_bytes()</code></td><td>確定・取得</td><td><code>seal()</code> が LE32 <code>psize</code> と <code>rec_count</code> を格納し、<code>crc32c(bytes[8..end))</code> をマスクして <code>[0..4)</code> に書込。<code>frame_data()</code>/<code>frame_bytes()</code> は未封印時に自動封印。</td><td><code>seal()</code> と <code>frame_data()</code> は <code>consteval</code> でも実行可能。</td></tr>
      <tr><td><code>verify_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>size_t</code></td><td><code>first != nullptr &amp;&amp; len &ge; 12</code>、<code>psize == len - 12</code>、および <code>unmask_crc32c(hdr_crc) == crc32c(first + 8, 4 + psize)</code> を検証。</td><td><code>operations::tx::verify_batch_frame</code> と同等の静的メソッド。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>seal()</code> はマスク済み <code>uint_least32_t</code> CRC、<code>frame_data()</code> は <code>char const*</code>、<code>frame_bytes()</code> は <code>std::byte const*</code>、<code>verify_frame</code> は <code>bool</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>basic_write_batch</code> の全メソッドは無条件に <code>noexcept</code>。</div>
</div>
</div>

<h2 id="commit-operations">4. WAL コミット・グループコミット操作（<code>fast_io::operations::tx</code>）</h2>
<p>バッチコミット関数群は <code>fast_io::operations::tx</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="877">transactional/impl.h</a>）に定義され、対応する <code>mnp::async</code> 非同期オーバーロードが <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a> に用意されています：</p>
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
  <p>名前空間：<code>fast_io::operations::tx</code>。出典：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="880">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>batch</td><td><code>basic_write_batch&lt;Alloc&gt;&amp;</code></td><td><code>frame_bytes()</code> 経由で自動封印され、単一連続フレームとして書き込まれるバッチ。</td><td>ダーティ状態を自動封印するため非 const 参照を受け取ります。</td></tr>
      <tr><td>first, last</td><td><code>BatchIter</code>（<code>std::contiguous_iterator</code>）</td><td>64 エントリのスタック上 <code>write_batch_scatter_span</code> を介して単一のベクタ <code>pwritev2</code> / <code>IORING_OP_WRITEV</code> へまとめる連続バッチ列。</td><td>空範囲でも <code>mode != none</code> なら <code>sync</code> を実行；1 件時は単一バッチ経路へ委譲。</td></tr>
      <tr><td>out_s / out_p / out_r</td><td><code>OutS</code>（S）/ <code>OutP</code>（P）/ <code>OutR</code>（R）または <code>mnp::async(...)</code></td><td>出力先デバイス／領域。<code>pcommit_batch</code> は <code>RWF_DSYNC</code>/<code>RWF_SYNC</code>/<code>RWF_ATOMIC</code> を 1 システムコールへ融合（非同期時は 1 本の <code>IORING_OP_WRITE</code> SQE）。</td><td><code>rcommit_batch*</code> は書き込み前に領域全体の境界検証を行い、超過時は 1 バイトも変更しません。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>先頭フレームの開始座標：<code>P</code> では整数・<code>mnp::fpos</code>・<code>beg</code>/<code>cur</code>/<code>end</code>、<code>R</code> では非 <code>cur</code> 座標に対応。</td><td>解決後の負オフセット、領域への <code>seek_cur</code>、正の <code>seek_end</code> は書込前に失敗します。</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>書込と同時に（<code>RWF_*</code> 経由）または直後に適用される永続性バリア強度。</td><td><code>pcommit_batches</code> のみ既定 <code>data_only</code>、他 4 関数は既定 <code>none</code>。</td></tr>
      <tr><td>require_torn_safe</td><td><code>bool</code></td><td>ハードウェア／カーネル <code>RWF_ATOMIC</code>（または整列済み 2 冪領域 / <code>file_region</code> 原子書込）を要求するか。</td><td>既定 <code>false</code>。非対応時は確実に例外送出。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>commit_batch</code> は書込フレーム長（<code>size_t</code>）、<code>pcommit_batch*</code> は次の位置（<code>intfpos_t</code>）、<code>rcommit_batch*</code> は次の領域オフセット（<code>size_t</code>）。<code>mnp::async</code> 渡し時は awaitable / <code>task&lt;...&gt;</code>、<code>verify_batch_frame</code> は <code>bool</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>verify_batch_frame</code> は <code>noexcept</code>。コミット関数群は負オフセット、領域溢れ（事前遮断）、<code>require_torn_safe</code> 非対応、OS I/O エラー時に例外を送出します。</div>
</div>
</div>

<h2 id="isa-crc32c-persist">5. マルチ ISA ハードウェア Castagnoli CRC32C と PMEM 永続化</h2>
<p><a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="1">isa_persist_crc32c.h</a> と <a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="234">crc32.h</a> において、Castagnoli CRC32C（多項式 <code>0x1edc6f41</code>、ビット反転 <code>0x82f63b78</code>）と PMEM キャッシュラインフラッシュはコンパイル時・実行時に各アーキテクチャへ自動ディスパッチされます：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>サブシステム</th><th>対象 ISA / パス</th><th>ハードウェア選択とカーネル戦略</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td><code>if consteval</code></td>
      <td>コンパイル時 256 項目テーブル <code>crc32c_tb</code>（<code>consteval</code> にて <code>crc32c("123456789", 9) == 0xE3069283u</code> を静的検証済み）。</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>x86 / x86_64（<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="457">crc32.h</a>）</td>
      <td>実行時 CPUID + XCR0 判定により：<strong>VPCLMULQDQ + AVX2</strong>（<code>len &ge; 256</code> で 256-bit 4 レーン 128B キャリーレス畳み込み）&rarr; <strong>PCLMULQDQ</strong>（128-bit 4 レーン 64B 畳み込み）&rarr; <strong>SSE4.2</strong> 3 並列 ILP <code>CRC32Q</code>（192B ストライプを 512B ニブルシフト行列 <code>crc32_nibble_shift_matrix</code> で統合＋8/4/2/1B 末尾処理）&rarr; スカラーテーブル。</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>AArch64（<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="709">crc32.h</a>）</td>
      <td><code>__ARM_FEATURE_CRC32</code> または Linux <code>getauxval(AT_HWCAP)</code> ビット 7 により 3 並列 ILP <code>CRC32CX</code>/<code>CRC32CW</code>/<code>CRC32CB</code>（768B・192B ストライプ＋8/4/1B 末尾）へディスパッチ。</td>
    </tr>
    <tr>
      <td><strong>PMEM フラッシュ</strong></td>
      <td>x86 / ARM64 / RV64 / PPC64（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="169">isa_persist_crc32c.h</a>）</td>
      <td>x86 CPUID leaf 7 は <code>CLWB</code>（EBX bit 24）&gt; <code>CLFLUSHOPT</code>（bit 23）&gt; <code>CLFLUSH</code> + <code>SFENCE</code>；ARM64 は <code>CTR_EL0</code> ライン長と <code>AT_HWCAP</code> bit 16 で <code>DC CVAP</code> &gt; <code>DC CVAC</code> + <code>DSB ISH</code>；RISC-V <code>Zicbom</code> は <code>cbo.clean</code> + <code>fence rw, rw</code>；PPC64 は <code>dcbst</code>（128B）+ <code>sync</code> を発行。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="verified-examples">6. コンパイル＆実行検証済みの C++26 サンプル</h2>
<p>以下のプログラムは <code>put</code>・<code>erase</code>・<code>savepoint</code>/<code>rollback_to</code>・<code>mnp::tx::atomic_record(wb)</code> による書式化追記・<code>pcommit_batch</code>・Byte 8（<code>rec_count</code>）の 1 ビット改ざん検知・非同期ベクタ <code>pcommit_batches</code> を GCC 15.2 で実測したものです：</p>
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

    // ヘッダ Byte 8 (rec_count) の 1 ビットを反転し、CRC32C による検知を確認
    disk[8] ^= std::byte{0x01};
    bool ok_corrupt_hdr = tx_ops::verify_batch_frame(disk.data(), disk.size());
    disk[8] ^= std::byte{0x01};

    // 2 バッチの非同期ベクタ・グループコミット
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
<script type="text/x-code" data-lang="text" data-title="実測出力 (g++ -std=c++26 -O2 -I include -pthread)">
before_rb_cnt=3 final_cnt=2 payload_bytes=31 frame_bytes=43 masked_crc=0xc37dd6f5 next_off=43 verify_ok=1 verify_after_bitflip=0 grp_end=89
</script>
`
});
