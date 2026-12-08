FIO.page('ja', 'transactional', {
  title: 'トランザクション I/O 指示子 (mnp::tx::*)',
  lead: 'fast_io がコンパイル時エンドポイント指示子 mnp::tx::*、RAII rollback_guard カーソル保護、ハードウェア RWF_ATOMIC 粒度検証、ゼロ汚染の fast_io::operations::tx 永続性バリアで 4 階層のトランザクション保証をいかに合成するかを詳述します。',
  badges: [
    { kind: 'info', text: 'All-or-Nothing レコード' },
    { kind: 'ok', text: '非同期・並列と可換' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-transactions">トランザクション I/O と永続化</a></div>
<h2 id="four-layer-architecture">1. 4 階層トランザクション・ストレージ設計と CDP コンセプト</h2>
<p><code>fast_io</code> のトランザクションおよび永続ストレージ意味論は <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="1">transactional_io.h</a> と <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1">transactional/impl.h</a> において直交する 4 階層へ分離されています。高水準の実行ポリシー指示子は <code>fast_io::manipulators::transactional</code>（別名 <code>fast_io::mnp::tx</code>）、能力コンセプトと仕様型は <code>fast_io::transactional</code>（別名 <code>fast_io::tx</code>）、明示的な永続化バリアはすべて <code>fast_io::operations::tx</code> に配置され、<code>fast_io::io</code> を一切汚染しません（<a class="src" data-src="tests/0042.async/transactional_storage_full_matrix.cc" data-line="50">transactional_storage_full_matrix.cc</a> にて静的検証済み）。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>階層</th><th>保証内容</th><th>CDP コンセプト（<code>fast_io::tx</code>）</th><th>主要 API エントリ</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Layer 1</strong></td>
      <td>論理レコードの All-or-Nothing（例外や溢れ時に部分書込ゼロ）</td>
      <td><code>rollbackable_output_device&lt;D&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="159">transactional_io.h</a>）</td>
      <td><code>mnp::tx::atomic_record</code>, <code>tx::rollback_guard</code>, <code>operations::tx::checkpoint</code> / <code>rollback</code></td>
    </tr>
    <tr>
      <td><strong>Layer 2</strong></td>
      <td>テアリング防止物理ブロック書込（単一の不可分ハードウェア書込）</td>
      <td><code>atomic_positioned_output_device</code>, <code>vectored_atomic_positioned_output_device</code>, <code>atomic_region_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="165">transactional_io.h</a>）</td>
      <td><code>mnp::tx::torn_safe</code>, <code>atomic_write_granularity</code>, <code>operations::tx::atomic_write_limits</code>, <code>atomic_pwrite_all_bytes</code>, <code>atomic_rwrite_all_bytes</code></td>
    </tr>
    <tr>
      <td><strong>Layer 3</strong></td>
      <td>永続性バリアと PMEM キャッシュライン永続化</td>
      <td><code>durable_sync_device</code>, <code>range_durable_device</code>, <code>persistent_memory_region</code>, <code>fused_durable_positioned_output_device</code>, <code>vectored_fused_durable_positioned_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="190">transactional_io.h</a>）</td>
      <td><code>mnp::tx::durable</code>, <code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>, <code>operations::tx::sync*</code>, <code>persist_memory</code>, <code>persist_region</code></td>
    </tr>
    <tr>
      <td><strong>Layer 4</strong></td>
      <td>CRC32C フレーム付き WAL バッチコミットとセーブポイント</td>
      <td><code>basic_write_batch&lt;Alloc&gt;</code>（<code>stream_output_device</code> かつ <code>rollbackable_output_device</code>）</td>
      <td><code>tx::write_batch</code>, <code>operations::tx::*commit_batch*</code>（<a href="#/tx-batch">WAL バッチガイド</a>）</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="tx-enums-specs">2. ボキャブラリ列挙型・フラグ変換・仕様モノイド</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>型 / ヘルパ</th><th>出典</th><th>厳密なメンバ / 値 / 計算式</th><th>役割</th></tr></thead>
  <tbody>
    <tr>
      <td><code>durability_mode</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="16">transactional_io.h</a></td>
      <td><code>none = 0</code>（揮発ページキャッシュ）、<code>pmem_persist = 1</code>（CPU キャッシュラインフラッシュ＋フェンス）、<code>data_only = 2</code>（データ＋サイズメタデータ）、<code>full_metadata = 3</code>（データ＋全 Inode メタデータ）、<code>full_physical = 4</code>（物理メディア書込キャッシュフラッシュ）</td>
      <td>順序付き永続性段階。<code>tx_spec::stronger_durability</code> は大きい数値側を優先。</td>
    </tr>
    <tr>
      <td><code>sync_op_kind</code> と<br><code>durability_to_sync_op</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="31">transactional_io.h</a></td>
      <td><code>none = 0</code>, <code>fsync = 1</code>, <code>fdatasync = 2</code>, <code>sync_file_range = 3</code>, <code>fullfsync = 4</code></td>
      <td><code>durability_to_sync_op(dm, is_range = false)</code> は範囲指定の <code>data_only</code> を <code>sync_file_range</code>（非範囲なら <code>fdatasync</code>）、<code>full_metadata</code> を <code>fsync</code>、<code>full_physical</code> を <code>fullfsync</code> へ変換。</td>
    </tr>
    <tr>
      <td><code>tx_to_rwf_flags</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="57">transactional_io.h</a></td>
      <td><code>tx_to_rwf_flags(durability_mode dm, bool torn_safe = false) noexcept -&gt; unsigned</code></td>
      <td>Linux <code>pwritev2</code> / <code>io_uring</code> の <code>rw_flags</code> を生成：<code>torn_safe</code> で <code>RWF_ATOMIC</code>（<code>0x40</code>）、<code>data_only</code> で <code>RWF_DSYNC</code>（<code>0x02</code>）、<code>full_metadata</code>/<code>full_physical</code> で <code>RWF_SYNC</code>（<code>0x04</code>）。</td>
    </tr>
    <tr>
      <td><code>persist_isa_kind</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="75">transactional_io.h</a></td>
      <td><code>generic_fence = 0</code>, <code>x86_clflush = 1</code>, <code>x86_clflushopt = 2</code>, <code>x86_clwb = 3</code>, <code>arm64_dc_cvac = 4</code>, <code>arm64_dc_cvap = 5</code>, <code>arm64_dc_cvadp = 6</code>, <code>riscv_zicbom = 7</code>, <code>ppc_dcbst = 8</code></td>
      <td><code>operations::tx::active_persist_isa()</code> が CPUID / <code>AT_HWCAP</code> / コンパイル時 ISA 判定により返却。</td>
    </tr>
    <tr>
      <td><code>atomic_write_granularity</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="89">transactional_io.h</a></td>
      <td><code>size_t unit_min</code>, <code>unit_max</code>, <code>unit_max_opt</code>, <code>alignment</code>, <code>segments_max</code>; <code>bool hardware_guaranteed</code>; メソッド <code>supports_range(uint_least64_t file_offset, size_t byte_len, uintptr_t mem_addr = 0u) const noexcept</code></td>
      <td>Linux <code>statx(STATX_WRITE_ATOMIC | STATX_DIOALIGN)</code> から取得。<code>supports_range</code> は <code>hardware_guaranteed</code>、<code>unit_min &le; byte_len &le; unit_max</code>、2 の冪長、自然ファイルオフセット整列 <code>(file_offset &amp; (byte_len - 1)) == 0</code>、およびメモリアドレス整列を検証。</td>
    </tr>
    <tr>
      <td><code>tx_spec</code> と <code>operator|</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="131">transactional_io.h</a></td>
      <td><code>bool atomic_record{}</code>, <code>bool torn_safe{}</code>, <code>durability_mode durability{durability_mode::none}</code>; <code>operator|(tx_spec a, tx_spec b)</code></td>
      <td><code>a.atomic_record || b.atomic_record</code>、<code>a.torn_safe || b.torn_safe</code>、<code>stronger_durability</code> を合成する冪等可換モノイド。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="mnp-tx-indicators">3. エンドポイント指示子（<code>mnp::tx::*</code>）と可換型代数</h2>
<p><code>fast_io::manipulators::transactional</code>（別名 <code>fast_io::mnp::tx</code>）のすべての指示子はエンドポイントを <code>fast_io::details::basic_tx_endpoint&lt;Spec, Ep&gt;</code> でラップします（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>）。複数の <code>mnp::tx::*</code> を重ねると <code>Spec | InnerSpec</code> で自動統合され、<code>tx_endpoint_wrap_traits</code> がネスト順を正規化するため <code>mnp::tx::*(mnp::async(ep))</code> と <code>mnp::async(mnp::tx::*(ep))</code>、<code>mnp::tx::*(mnp::parallel(pool, ep))</code> と <code>mnp::parallel(pool, mnp::tx::*(ep))</code> は完全に同一の C++ 型になります（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1109">transactional/impl.h</a>）。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::manipulators::transactional { // 別名 fast_io::mnp::tx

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
  <p>名前空間：<code>fast_io::manipulators::transactional</code>（別名 <code>fast_io::mnp::tx</code>）。出典：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="343">transactional_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>指示子 / パラメータ</th><th>型 / テンプレート引数</th><th>意味と生成される <code>tx_spec</code></th><th>既定値 / ディスパッチ注記</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code>（全 7 ラッパー）</td><td><code>Ep&amp;&amp;</code></td><td>対象 Stream / Positioned / Region エンドポイント、またはラップ済みの <code>basic_tx_endpoint</code> / <code>basic_async</code> / <code>basic_parallel_hint</code>。</td><td>左辺値は参照保持、右辺値はムーブ保持。</td></tr>
      <tr><td><code>atomic_record(ep)</code></td><td>—</td><td><code>tx_spec{true, false, durability_mode::none}</code>。例外や溢れ時に部分書込ゼロで論理レコードを完結。</td><td>Region：Tier-1 <code>consteval</code> <code>.rodata</code> ゼロステージ経路、無汚れ直接検証経路、または 64B SSO ステージ。Stream：<code>rollbackable_output_device</code> ではゼロコピー RAII 巻戻し、それ以外は 64B SSO ステージ。</td></tr>
      <tr><td><code>torn_safe&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, true, Mode}</code>。単一システムコールでのテアリング防止書込（Linux <code>RWF_ATOMIC</code> または整列済み 2 冪連続メモリ/PMEM）。</td><td><code>Mode</code> の既定は <code>durability_mode::none</code>。ハードウェア非対応時は静かに分裂させず確実に失敗します。</td></tr>
      <tr><td><code>durable&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, false, Mode}</code>。書込後の永続性バリア <code>Mode</code> を付与。</td><td><code>Mode</code> に既定値なし；対応環境では <code>RWF_DSYNC</code>/<code>RWF_SYNC</code> を <code>pwritev2</code> / <code>io_uring</code> へ融合。</td></tr>
      <tr><td><code>dsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::data_only}</code>。</td><td><code>durable&lt;durability_mode::data_only&gt;(ep)</code> の短縮形。</td></tr>
      <tr><td><code>fsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_metadata}</code>。</td><td><code>durable&lt;durability_mode::full_metadata&gt;(ep)</code> の短縮形。</td></tr>
      <tr><td><code>fullfsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_physical}</code>。</td><td><code>durable&lt;durability_mode::full_physical&gt;(ep)</code> の短縮形。</td></tr>
      <tr><td><code>persist(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::pmem_persist}</code>。</td><td>書込範囲に対して ISA キャッシュラインクリーン＋永続ストアフェンスを発行。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>basic_tx_endpoint&lt;Spec, Ep&gt;</code>（または統合済み <code>tx_spec</code> を持つ正規化 <code>basic_async</code> / <code>basic_parallel_hint</code>）。内部ハンドルは <code>.get()</code> で取得。</div>
  <div class="throws"><strong>例外：</strong> ラッパー構築自体は <code>noexcept</code>。I/O エラー、範囲超過、<code>RWF_ATOMIC</code> 非対応エラーは実際の操作実行時に送出されます。</div>
</div>
</div>

<h2 id="anim-atomic-record">4. 深層アニメーション：<code>atomic_record</code> 無汚れ書込とステージング</h2>
<p>事前検証の直接パスと 64B SSO ステージングパス（1 バイト溢れと 2 段階動的 <code>context_printable</code> の途中例外を含む）をステップ実行し、失敗時にターゲット領域が 1 バイトも汚れない理由を確認できます：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="rollback-guard">5. RAII カーソル保護：<code>tx::rollback_guard&lt;Dev&gt;</code></h2>
<p><code>fast_io::tx::rollback_guard&lt;Dev&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>）は任意の <code>rollbackable_output_device</code>（<code>obuffer_view</code>、<code>basic_obuffer_view_ref</code>、<code>basic_generic_dynamic_output_buffer</code>、<code>tx::basic_write_batch</code> が標準対応）に対する複数文の書込を保護します：</p>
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
  <p>名前空間：<code>fast_io::transactional</code>（別名 <code>fast_io::tx</code>）。出典：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>メンバ / 引数</th><th>型</th><th>振る舞いと生存期間契約</th></tr></thead>
    <tbody>
      <tr><td><code>rollback_guard(Dev &amp;d)</code></td><td><code>Dev&amp;</code>（コピー禁止 RAII ガード）</td><td><code>dev_ptr = addressof(d)</code> と <code>saved = output_checkpoint_define(d)</code> を保存し <code>committed = false</code> に初期化。<code>d</code> はガードより長生きする必要があります。</td></tr>
      <tr><td><code>.commit()</code></td><td><code>void noexcept</code></td><td><code>committed = true</code> を設定し、デストラクタや後続の <code>.rollback()</code> による巻き戻しを無効化します。</td></tr>
      <tr><td><code>.rollback()</code></td><td><code>void noexcept</code></td><td>未確定なら O(1) で <code>output_rollback_define(*dev_ptr, saved)</code> を呼び出して <code>committed = true</code> にします（明示的早期ロールバック可・冪等）。</td></tr>
      <tr><td><code>~rollback_guard()</code></td><td><code>noexcept</code></td><td>通常脱出または例外スタック巻戻し時に <code>!committed</code> なら自動で <code>output_rollback_define(*dev_ptr, saved)</code> を実行します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> コンストラクタはガードを初期化、各メソッドは <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong> 全操作が無条件に <code>noexcept</code>。</div>
</div>
</div>

<h2 id="anim-durability">6. 永続性ラダーと OS 横断フラッシュ意味論</h2>
<p><code>durability_mode</code> とターゲット OS を切り替え、キャッシュ層をステップ実行して「電源遮断」ボタンで停電時のデータ生存範囲を確認できます（<a class="src" data-src="include/fast_io_hosted/platforms/transactional_os.h" data-line="28">transactional_os.h</a>）：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"durability"}'></div>

<h2 id="tx-operations">7. 低レベル永続ストレージ操作（<code>fast_io::operations::tx</code>）</h2>
<p>明示的バリア、チェックポイント補助、PMEM フラッシュ、テアリング防止書込プリミティブはすべて <code>fast_io::operations::transactional</code>（別名 <code>fast_io::operations::tx</code> および <code>fast_io::tx::operations</code>；<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="513">transactional/impl.h</a>）に定義されます。<code>mnp::async(dev)</code> 用の非同期オーバーロードは <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a> にあります。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx { // fast_io::operations::transactional

// 1. チェックポイントとハードウェア原子書込制限の取得
template <typename Dev>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
[[nodiscard]] inline constexpr auto checkpoint(Dev &dev) noexcept;

template <typename Dev, typename Cp>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
inline constexpr void rollback(Dev &dev, Cp cp) noexcept;

template <typename Dev>
[[nodiscard]] inline constexpr fast_io::tx::atomic_write_granularity
atomic_write_limits(Dev const &dev) noexcept;

// 2. OS 永続性バリア（mnp::async(dev) で awaiter/task を返す版も完備）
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

// 3. 永続メモリ（PMEM / CXL / ADR）キャッシュライン・プリミティブ
inline constexpr void persist_memory(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void flush_cachelines_nofence(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void memory_persist_fence() noexcept;

template <typename Reg, fast_io::region_coordinate Pos>
inline constexpr void persist_region(Reg &&reg, Pos pos, std::size_t bytes);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr void persist_region(Reg &&reg, Off off, Anchor sdir, std::size_t bytes);

// 4. テアリング防止物理ブロック書込（同期および mnp::async オーバーロード）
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
  <p>名前空間：<code>fast_io::operations::tx</code>（<code>fast_io::operations::transactional</code> および <code>fast_io::tx::operations</code> の別名）。出典：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="521">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> / <code>Dev const&amp;</code></td><td>対象ファイル、オブザーバ、バッファ、または <code>mnp::async(dev)</code>。<code>sync</code> はカーネルバリア前にユーザー空間 <code>obuf_file</code> バッファを自動フラッシュします。</td><td><code>mnp::async</code> 渡し時は <code>sync*</code> と <code>atomic_*write_all_bytes</code> が <code>io_uring</code> またはプールへディスパッチされ awaiter/<code>task&lt;void&gt;</code> を返します。</td></tr>
      <tr><td>cp</td><td><code>Cp</code>（<code>checkpoint(dev)</code> の戻り値）</td><td><code>rollback(dev, cp)</code> へ渡す保存済みカーソル／オフセットトークン。</td><td>O(1) でカーソル復元。</td></tr>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code>（<code>persistent_memory_region</code> / <code>region_byte_output_device</code>）</td><td>対象領域（<code>oregion_view</code>、<code>byte_oregion_view</code>、<code>file_oregion</code> 等）。</td><td><code>persist_region</code> と <code>atomic_rwrite_all_bytes</code> は先に <code>[offset, offset + bytes)</code> の境界検証を実行。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>範囲同期・PMEM 永続化・原子ブロック書込の開始座標：<code>P</code> は整数・<code>mnp::fpos</code>・<code>beg</code>/<code>cur</code>/<code>end</code>（<code>R</code> は <code>beg</code>/<code>end</code> のみ）。</td><td>解決後の開始位置は連続領域およびハードウェア <code>RWF_ATOMIC</code> ファイル上で書込長と自然整列している必要があります。</td></tr>
      <tr><td>first, last / src, bytes</td><td><code>std::byte const*</code> / <code>void const*</code>, <code>size_t</code></td><td>不可分に書き込む元バイト列。</td><td>連続領域は非ゼロ 2 の冪長が必須。0 バイト原子書込は <code>EINVAL</code> で拒否。</td></tr>
      <tr><td>scs, n</td><td><code>io_scatter_t const*</code>, <code>size_t</code></td><td><code>pwritev2(..., RWF_ATOMIC)</code> へ渡すベクタ配列。</td><td><code>segments_max</code> と全体整列条件を満たす必要があります。</td></tr>
      <tr><td>ptr, bytes</td><td><code>void const*</code>, <code>size_t</code></td><td><code>CLWB</code>/<code>CLFLUSHOPT</code>/<code>CLFLUSH</code>、ARM64 <code>DC CVAP</code>/<code>CVAC</code>、RISC-V <code>cbo.clean</code>、PPC64 <code>dcbst</code> によりフラッシュする仮想アドレス範囲。</td><td><code>flush_cachelines_nofence</code> は末尾フェンスを省くため、複数領域をパイプライン後に 1 回の <code>memory_persist_fence()</code> でまとめられます。</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>書込に融合または直後に実行する永続性バリア強度。</td><td>書込系は既定 <code>durability_mode::none</code>、<code>sync_range</code> は <code>data_only</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>checkpoint</code> はトークン、<code>atomic_write_limits</code> は <code>atomic_write_granularity</code>、バリア／書込関数は同期時 <code>void</code>、<code>mnp::async</code> 時は awaitable/<code>task&lt;void&gt;</code> を返します。</div>
  <div class="throws"><strong>例外：</strong> <code>checkpoint</code>、<code>rollback</code>、<code>atomic_write_limits</code>、<code>persist_memory</code>、<code>flush_cachelines_nofence</code>、<code>memory_persist_fence</code> は <code>noexcept</code>。境界違反や OS/デバイス非対応時は確定的に例外を送出します。</div>
</div>
</div>

<h2 id="verified-examples">8. コンパイル＆実行検証済みの C++26 サンプル</h2>
<p>以下のプログラムは GCC 15.2 で <code>mnp::tx::atomic_record</code> の溢れ保護、<code>tx::rollback_guard</code> の O(1) カーソル復元、<code>atomic_write_granularity::supports_range</code>、<code>pmem_persist</code> 付き <code>atomic_rwrite_all_bytes</code>、<code>mnp::tx::dsync</code>、<code>sync_range</code>/<code>sync_data</code>/<code>sync_all</code>、<code>tx_to_rwf_flags</code>、<code>active_persist_isa</code> を実測検証したものです：</p>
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
    // 1. oregion_view 上の atomic_record：1バイト超過時にターゲットを変更せず例外送出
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

    // 2. obuffer_view 上の rollback_guard：未コミット脱出時に O(1) でカーソル復元
    char obuf[32]{};
    fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
    io::print(obv, "HDR|");
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "UNCOMMITTED");
    } // .commit() 未呼出 -> 4 へロールバック
    auto const after_rb = obv.size();
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "SEQ=42");
        guard.commit();
    }

    // 3. atomic_write_granularity + atomic_rwrite_all_bytes + 永続化プリミティブ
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
<script type="text/x-code" data-lang="text" data-title="実測出力 (g++ -std=c++26 -O2 -I include -pthread)">
ovf_caught=true untouched=true reg=TX=2026 after_rb=4 obv=HDR|SEQ=42 ok_8k=true bad_straddle=false pmem64=0x7b pprint_end=12 rwf_flags=0x42 persist_isa=3
</script>
`
});
