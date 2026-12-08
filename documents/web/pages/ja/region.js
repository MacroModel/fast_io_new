FIO.page('ja', 'region', {
  title: 'R · 領域意味論 (rprint / rscan / region)',
  lead: '厳格に有界な [0, region_size) メモリ・マップファイル・ファイルウィンドウ I/O：暗黙拡張なし、オーバーフロー検査済みオフセット演算、ゼロコピー連続パス、およびロックフリーな非重複サブ領域分割を実現します。',
  badges: [
    { kind: 'layer-region', text: 'R · 領域' },
    { kind: 'ok', text: '有界 [0, size)' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-memory">メモリバッファと領域ビュー</a></div>
<h2 id="bounded-extent">1. 厳格な有界ウィンドウ <code>[0, region_size)</code> とオーバーフロー意味論</h2>
<p>暗黙カーソル <span class="math">σ</span> を持つ Stream やファイル拡張を許す Positioned とは異なり、<strong>Region（領域、R）</strong> エンドポイントは <code>noexcept</code> な <code>region_size_define(r)</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a>）で定数時間取得できる有限バイト範囲 <code>[0, region_size)</code> を表します。領域ビューは <code>curr_ptr</code> を一切持たず、<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="63">region_view.h</a> および <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="14">operations/region/impl.h</a> 全体で次の 3 つの不変条件を強制します。</p>
<ul>
  <li><strong>オーバーフロー検査付き演算</strong>：<code>offset + len</code>、要素乗算 <code>count * sizeof(Elem)</code>（<code>region_checked_mul</code>）、スキャッタ合計長（<code>region_checked_scatter_total</code>）、およびポインタ加算（<code>region_pointer_add_valid</code>）は、読み書きやシステムコール発行前に必ず検証されます。</li>
  <li><strong>暗黙拡張なし</strong>：<code>rprint</code>、<code>rwrite_all</code>、<code>rfill</code>、および <code>srtransmit</code> は <code>region_size()</code> を超えて書き込むことも、下位ファイルサイズを暗黙に拡張することもありません。</li>
  <li><strong>同期オーバーフローと <code>mnp::tx::atomic_record</code> の違い</strong>：
    <ul>
      <li>ラップなしの <code>io::rprint</code> は意味的上限が収まる場合にゼロコピー高速パス（<code>try_rprint_direct_contiguous</code>）を先に試行します。<code>bounded_region_output_sink</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2909">impl.h</a>）へフォールバックした場合、<code>parse_code::overflow</code>（<code>-fherbceptions</code> 下では <code>std::parse_errc::overflow</code>）を送出する前に <code>region_size</code> 上限までの先頭バイトが書き込まれる可能性があります。</li>
      <li><code>mnp::tx::atomic_record(reg)</code> でラップすると <code>rprint_tx_endpoint_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>）を経由し、事前適合証明または領域外ステージングを行うため、オーバーフロー時に対象領域へ<strong>1 バイトも汚さず</strong> <code>parse_code::overflow</code> を送出します。</li>
      <li><code>rread_some</code> と <code>rwrite_some</code> は例外を出さずに末尾を <code>region_size - offset</code> まで安全にクリップする一方、<code>rread_all</code>、<code>rwrite_all</code>、<code>rfill</code>、<code>subregion</code> は範囲外を即座に拒否し番兵バイトに一切触れません。</li>
    </ul>
  </li>
</ul>

<h2 id="region-concepts">2. 領域コンセプト、キャッシュポリシーとパディング</h2>
<p><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="463">region_io.h</a> では、Region デバイスが有限境界の意味論を連続メモリ所有から切り離し、SIMD パディング、非一時的ストアしきい値、サブスライス、およびコミットを直交コンセプトとして表現します。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>コンセプト / 構造体</th><th>ヘッダ</th><th>要件と機能</th></tr></thead>
  <tbody>
    <tr><td><code>region_size_measurable</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a></td><td><code>region_size_define(r)</code> が <code>noexcept</code>（Herbceptions では <code>throws(false)</code>）で <code>std::size_t</code> を返します。</td></tr>
    <tr><td><code>contiguous_input_region</code> / <code>contiguous_output_region</code> / <code>contiguous_io_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="470">region_io.h</a></td><td><code>region_input_data_define</code> / <code>region_output_data_define</code> ポインタを公開し、ゼロコピー <code>rprint</code>、SWAR <code>rscan</code>、<code>direct_transcodable_region_pair</code> を解放します。</td></tr>
    <tr><td><code>region_input_device</code> / <code>region_output_device</code> / <code>region_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="487">region_io.h</a></td><td>連続領域または非連続 ADL バイト領域操作（<code>region_read_*</code> / <code>region_write_*</code>。例：<code>basic_file_region</code>）のいずれかを満たします。</td></tr>
    <tr><td><code>padded_input_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="502">region_io.h</a></td><td>論理 EOF を変えることなく投機的 SIMD/SWAR ロードで安全に読める末尾パディング長（<code>region_input_padding_define</code> / <code>contiguous_range_padding_size</code>）を報告します。</td></tr>
    <tr><td><code>cache_temporal_output_region</code> と <code>region_cache_policy</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="30">region_io.h</a></td><td><code>rfill</code> や <code>mnp::parallel_streaming</code> 向けに <code>non_temporal_store_threshold</code>（既定 16 MiB）、<code>parallel_grain_alignment</code>（2 MiB）、<code>shared_file_mapping</code> を設定します。</td></tr>
    <tr><td><code>sliceable_input_region</code> / <code>sliceable_output_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="530">region_io.h</a></td><td><code>region_subregion_define(r, off, len)</code> による境界検査付きサブウィンドウ導出をサポートします。</td></tr>
    <tr><td><code>commit_capable_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="524">region_io.h</a></td><td><code>region_commit_define(r, committed_bytes)</code> により最終サイズを確定公開します（<code>region_file_writer</code> 系クラスなど）。</td></tr>
    <tr><td><code>direct_transcodable_region_pair</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="634">region_io.h</a></td><td>連続入力領域 ＋ 連続出力領域 ＋ <code>bounded_transcoder</code> の組み合わせで、<code>rtranscode</code> におけるステージングなしポインタ直結変換を有効化します。</td></tr>
    <tr><td><code>region_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="26">impl.h</a></td><td>構造体 <code>{ size_t in_consumed; size_t out_written; size_t new_in_offset; size_t new_out_offset; }</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="views-and-files">3. メモリビューとホストファイル領域アダプタ</h2>
<p><code>fast_io</code> はコアヘッダに軽量なメモリ領域ビューを備えるほか、<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a> と <a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="21">region_file_writer.h</a> にホスト向けファイル領域アダプタを提供しています。</p>
<ul>
  <li><strong>メモリビュー</strong>（<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="82">region_view.h</a>）：<code>basic_iregion_view&lt;Val&gt;</code>、<code>basic_padded_iregion_view&lt;Val&gt;</code>、<code>basic_oregion_view&lt;Val&gt;</code>、および <code>basic_ioregion_view&lt;Val&gt;</code>（<code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>、<code>padded_iregion_view</code>、<code>byte_*region_view</code>、さらに <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> バリアントのエイリアスを含む）。</li>
  <li><strong>非連続ファイルウィンドウ</strong>（<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a>）：<code>basic_file_region&lt;Obs, Readable, Writable&gt;</code>（エイリアス：<code>basic_file_iregion</code>、<code>basic_file_oregion</code>、<code>basic_file_ioregion</code>）は <code>{obs, base_offset, length_bytes}</code> をラップします。設計上 <code>contiguous_*_region</code> も <code>stream_*_device</code> も満たさず、すべての <code>rread</code>/<code>rwrite</code> はファイルを拡張せず安全に <code>[0, length_bytes)</code> 内へオフセット変換されます。
    <ul>
      <li><code>operations::iregion/oregion/ioregion(dev, base_offset, length_bytes)</code> は <code>[base_offset, base_offset + length_bytes)</code> が既存ファイルサイズ内に収まることを検証します（範囲外なら <code>parse_code::overflow</code>）。</li>
      <li><code>operations::establish_file_region(dev, base_offset, length_bytes)</code> は必要に応じて先に <code>truncate</code> で明示拡張してから有界な <code>basic_file_ioregion</code> または <code>basic_file_oregion</code> を返します（<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="413">file_region.h</a>）。</li>
    </ul>
  </li>
  <li><strong>マップ済みローダーとコミット可能ライター</strong>：<code>posix_file_loader</code> / <code>win32_family_file_loader</code> / <code>nt_family_file_loader</code> / <code>allocation_file_loader</code> は <code>padded_input_region</code> ＋ <code>sliceable_input_region</code> を満たし（<a class="src" data-src="include/fast_io_hosted/file_loaders/posix_file_loader.h" data-line="612">posix_file_loader.h</a>）、<code>allocation_region_file_writer</code>、<code>posix_region_file_writer</code>、<code>nt_region_file_writer</code>、および <code>zw_region_file_writer</code> は <code>contiguous_io_region</code> ＋ <code>commit_capable_region</code> を満たします（<a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="1268">region_file_writer.h</a>）。</li>
</ul>

<h2 id="interactive-spr">4. インタラクティブ S · P · R エクスプローラ</h2>
<p><code>tx::atomic_record</code> のオン／オフを切り替えながら <code>regCap</code> を超える出力を試し、部分クランプ失敗とダーティバイトゼロの完全ロールバックを比較できます。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"region","op":"print","offset":4,"regCap":24}'></div>

<h2 id="api-reference">5. 領域 API とパラメータリファレンス</h2>

<h3 id="api-views-factories">5.1 ビュー・ファイル領域・サブ領域ファクトリ</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// メモリ領域ファクトリ (include/fast_io_core_impl/region_view.h)
auto iregion(Ptr first, Ptr last);
auto iregion(Ptr data, std::size_t count);
auto iregion(Range const &range);
auto padded_iregion(Ptr data, std::size_t count, std::size_t tail_padding_elems);
auto oregion(Ptr first_or_data, Ptr_or_count);
auto oregion(Range &range);
auto ioregion(Ptr first_or_data, Ptr_or_count);
auto ioregion(Range &range);

// ホストファイル領域ファクトリ (include/fast_io_hosted/file_loaders/file_region.h)
auto iregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto oregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto ioregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto establish_file_region(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);

// 境界検査付きサブ領域スライス（ビューのメンバ関数は Pos と (Off, Anchor, len) / (Off, len, Anchor) に対応）
decltype(auto) subregion(Reg &&reg, Pos byte_pos, std::size_t byte_length);
auto reg.subregion(Off byte_off, Anchor sdir, std::size_t byte_length) const; // seek_beg / seek_end のみ
auto reg.subregion(Off byte_off, std::size_t byte_length, Anchor sdir) const;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>（各ビューはメンバ関数 <code>.subregion(pos, len)</code>、<code>.subregion(off, sdir, len)</code>、<code>.subregion(off, len, sdir)</code>、<code>.subregion_unchecked(off, len)</code>、<code>.as_bytes()</code> も備えます）。ソース：<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="122">region_view.h</a>、<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="385">file_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>first, last / data, count / range</td><td><code>region_ctor_pointer</code> または連続レンジ</td><td>バッキング配列またはコンテナ（<code>std::vector</code>、<code>std::span</code>、C 配列）。<code>count != 0</code> でヌル不可、<code>last &lt; first</code> は拒否されます。</td><td><code>basic_*region_view</code> は CTAD により <code>Val</code> を推論します。</td></tr>
      <tr><td>tail_padding_elems</td><td><code>std::size_t</code></td><td><code>data + count</code> の後方で安全に読み取れる保証済みパディング要素数。</td><td><code>padded_input_region</code> を有効化し、<code>.subregion()</code> 時に安全に縮小されます。</td></tr>
      <tr><td>dev, base_offset, length_bytes</td><td><code>positioned_byte_*_device</code> ＋ <code>uint_least64_t</code> ＋ <code>size_t</code></td><td>ファイルデバイスとウィンドウ <code>[base_offset, base_offset + length_bytes)</code>。末尾は <code>intfpos_t</code> に収まる必要があります。</td><td><code>establish_file_region</code> は EOF 超え時に <code>truncate</code> を呼び、<code>iregion/oregion/ioregion</code> は既存ファイルサイズ内を要求します。</td></tr>
      <tr><td>reg, byte_pos / byte_off, sdir, byte_length</td><td><code>region_*_device</code>, <code>region_coordinate</code> または <code>(io_offset_value, region_seekdir_anchor)</code>, <code>size_t</code></td><td><code>[0, reg.size_bytes())</code> 内の半開スライス（<code>beg</code>/<code>end</code> のみ許可、<code>cur</code> 不可）。多バイトビューでは <code>sizeof(Val)</code> の倍数が必須。</td><td>境界が事前証明済みのホットループでは <code>.subregion_unchecked</code> で検査を省略できます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>basic_*region_view&lt;Val&gt;</code> または <code>basic_file_*region&lt;Obs&gt;</code> の有界ウィンドウ。</div>
  <div class="throws"><strong>例外：</strong>ヌルポインタ、<code>last &lt; first</code>、不正アンカー・負オフセット、未整列スライスで <code>parse_code::invalid</code> / <code>fast_io::error</code>、範囲超過で <code>parse_code::overflow</code> を送出します。</div>
</div>
</div>

<h3 id="api-rprint-rscan">5.2 書式付き領域 I/O（<code>io::rprint</code>、<code>io::rprintln</code>、<code>io::rscan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 各関数は単一座標 Pos (region_coordinate) と 2 引数 (Off off, Anchor sdir)（beg/end のみ）の両形式を提供：
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6313">rprint / rprintln</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6516">rscan</a>。メモリ領域上では <code>rprint</code>・<code>rscan</code> ともに <code>constexpr</code> 評価可能で、連続バイト／文字領域に対してゼロコピー直接書き込みおよび SWAR 10 進スキャン（<code>details::region_swar_scan::step_swar_u10</code>）を実行します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>書式化・スキャンに用いる文字単位型。</td><td>既定は <code>char</code>。</td></tr>
      <tr><td>reg</td><td><code>region_output_device</code> / <code>region_input_device</code>（または <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code>/トランスコーダ）</td><td>対象領域ハンドル。互いに素なサブ領域は複数スレッドからロックなしで <code>rprint</code>/<code>rscan</code> を同時実行できます。</td><td><code>mnp::tx::atomic_record(reg)</code> はオーバーフロー時のダーティバイトゼロを保証します。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> または <code>(io_offset_value, region_seekdir_anchor)</code></td><td>非負整数、<code>fpos</code>、<code>mnp::beg(n&ge;0)</code>、<code>mnp::end(n&le;0)</code>、または <code>(off, seek_beg|seek_end)</code>。静的 <code>cur</code>・負定数・正定数 <code>end(+n)</code> はコンパイル時に拒否。</td><td>解決位置は <code>[0, region_size_define(reg)]</code> 内に収まる必要があり、絶対終了インデックスを返します。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td><code>rprint</code>/<code>rprintln</code> では出力値、<code>rscan</code> では書き込み先参照を渡します。</td><td><code>rprintln</code> は境界検査に末尾の <code>'\n'</code> を含めます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>解決後オフセット <code>+ bytes_written</code>（または <code>+ bytes_consumed</code>）の <code>std::size_t</code>。<code>mnp::async</code> 時は <code>async::task&lt;std::size_t&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>実行時の負オフセットや <code>seekdir::cur</code>（<code>parse_code::invalid</code> と一致）、または正の <code>mnp::end(+n)</code> は <code>fast_io::error</code>（Invalid argument）を送出。範囲超過で <code>parse_code::overflow</code>、<code>rscan</code> 解析失敗で <code>end_of_file</code> / <code>invalid</code> / <code>overflow</code>。</div>
</div>
</div>

<h3 id="api-rfill-commit">5.3 一括領域操作・低レベルプリミティブ・コミット</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// ソース: include/fast_io_core_impl/operations/region/impl.h (L6841-7124)
// rfill / rtranscode / rread_* / rwrite_* / scatter_r* も (reg, Pos, ...) と (reg, Off, Anchor, ...) を提供：
constexpr std::size_t rfill(Reg &&reg, Pos pos, std::size_t byte_count, std::byte value = std::byte{});
constexpr std::size_t rfill(Reg &&reg, Off off, Anchor sdir, std::size_t byte_count, std::byte value = std::byte{});

region_transcode_result rtranscode(InReg &&in_reg, InPos in_pos, std::size_t in_bytes,
                                   OutReg &&out_reg, OutPos out_pos, Engine &&engine);

template <commit_capable_region Reg>
void commit(Reg &reg, std::size_t final_bytes) FAST_IO_HERBCEPTIONS_THROWS;

std::byte *rread_some_bytes(Reg &&reg, Pos pos, std::byte *first, std::byte *last);
void rread_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte *first, std::byte *last);
std::byte const *rwrite_some_bytes(Reg &&reg, Pos pos, std::byte const *first, std::byte const *last);
void rwrite_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6841">rfill</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6941">rtranscode</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="7135">commit</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>reg / in_reg / out_reg</td><td><code>region_*_device</code> / <code>commit_capable_region</code></td><td>入出力領域。<code>rfill</code> は <code>region_policy(reg)</code> を参照し、<code>!shared_file_mapping &amp;&amp; byte_count &gt;= non_temporal_store_threshold</code>（16 MiB）なら <code>isa_non_temporal_fill</code> を使います。</td><td><code>direct_transcodable_region_pair</code> が成り立ち、バッファが非重複かつ整列していれば <code>rtranscode</code> はゼロステージング経路を使用します。</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>region_coordinate</code> または <code>(io_offset_value, region_seekdir_anchor)</code></td><td><code>beg</code> または <code>end</code> のみを許す領域座標（<code>0 &le; abs &le; region_size</code>）。</td><td><code>cur</code> と正の <code>end</code> は静的・動的両方で拒否されます。</td></tr>
      <tr><td>byte_count / in_bytes / final_bytes</td><td><code>std::size_t</code></td><td>充填、変換読み取り、または <code>region_file_writer</code> へコミットする正確なバイト数。</td><td><code>commit</code> は下位ファイルを <code>final_bytes</code> に切り詰め／フラッシュします。</td></tr>
      <tr><td>value / engine</td><td><code>std::byte</code> / <code>bounded_transcoder</code></td><td>充填バイト（既定 <code>0x00</code>）またはトランスコーダ状態機械。</td><td>出力の膨張が <code>out_reg</code> 末尾を超えると <code>parse_code::overflow</code> を送出します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>rfill</code> は <code>resolved_offset + byte_count</code>、<code>rtranscode</code> は <code>region_transcode_result</code>、<code>r*_some*</code> はクリップされたポインタ／件数、<code>commit</code> と <code>r*_all*</code> は <code>void</code> を返します。</div>
  <div class="throws"><strong>例外：</strong>境界超過・算術オーバーフローで <code>parse_code::overflow</code>、<code>rread_all*</code> や <code>rtranscode</code> が入力境界を超えると <code>parse_code::end_of_file</code>、コード単位未整列・ヌルポインタ・不正アンカーで <code>parse_code::invalid</code> / <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="anchors">6. 領域アンカー制約（<code>beg</code> / <code>end</code> のみ、<code>cur</code> と正の <code>end</code> は禁止）</h2>
<p><strong>Region (R)</strong> ビューには可変ストリームカーソル <span class="math">σ</span> が存在せず領域外への拡張も許されないため、<code>region_coordinate</code> と <code>region_seekdir_anchor</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="251">concepts/type.h</a>）は次の制約を強制します。</p>
<ul>
  <li><strong>許可される座標</strong>：非負整数、<code>mnp::beg(n &ge; 0)</code> / <code>seek_beg</code>、および領域末尾からの非正相対オフセット <code>mnp::end(n &le; 0)</code> / <code>seek_end</code>。</li>
  <li><strong>コンパイル時拒否</strong>：<code>mnp::cur(...)</code> / <code>seek_cur</code>、静的負定数、および静的正定数 <code>mnp::end(1_c)</code> はコンセプト制約を満たしません。</li>
  <li><strong>実行時拒否</strong>：実行時の負オフセットと動的 <code>seekdir::cur</code> は <code>fast_io::error</code>（<code>parse_code::invalid</code> と一致）、実行時の正数 <code>mnp::end(+n)</code> は <code>fast_io::error</code>（Invalid argument）を送出します。</li>
</ul>
<script type="text/x-code" data-lang="cpp" data-title="Region アンカー許可形式とコンパイル／実行時検証 (g++ -std=c++26)">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

template <typename Reg>
concept reg_allows_cur = requires(Reg &r) { io::rprint(r, mnp::cur(0), "x"); };
template <typename Reg>
concept reg_allows_end_pos = requires(Reg &r) {
	io::rprint(r, mnp::end(std::integral_constant<fast_io::intfpos_t, 1>{}), "x");
};

int main()
{
	std::array<char, 16> rb{};
	rb.fill('.');
	fast_io::ioregion_view reg{rb.data(), rb.size()};

	auto r1 = io::rprint(reg, 0u, "HDR");
	auto r2 = io::rprint(reg, mnp::beg(4), "123 ");
	auto r3 = io::rprint(reg, -4, fast_io::seek_end, "TAIL");
	auto r4 = io::rprint(reg, mnp::end(-6), "!");
	auto tail_slice = reg.subregion(-4, fast_io::seek_end, 4u);

	std::uint_least32_t rnum{};
	auto rs = io::rscan(reg, fast_io::fpos(4, fast_io::seek_beg), rnum);

	bool r_end_pos_threw{};
	fast_io::intfpos_t dyn_p1{1};
	try { (void)io::rprint(reg, mnp::end(dyn_p1), "x"); }
	catch (fast_io::error const &) { r_end_pos_threw = true; }

	io::println("R static_cur=", reg_allows_cur<decltype(reg)>,
		" static_end_pos=", reg_allows_end_pos<decltype(reg)>,
		" r=", r1, ",", r2, ",", r3, ",", r4,
		" mem=", std::string_view(rb.data(), rb.size()),
		" sub=", std::string_view(tail_slice.data(), tail_slice.size()),
		" rscan=", rnum, "@", rs,
		" dyn_end_pos=", r_end_pos_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実行結果">
R static_cur=0 static_end_pos=0 r=3,8,16,11 mem=HDR.123 ..!.TAIL sub=TAIL rscan=123@7 dyn_end_pos=1
</script>

<h2 id="verified-example">7. コンパイル＆実行検証済み C++26 サンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行し、サブ領域分割、<code>rprint</code>/<code>rscan</code>、<code>rfill</code>/<code>rtranscode</code>、通常オーバーフロー対 <code>mnp::tx::atomic_record</code> ゼロ汚れロールバック、非連続 <code>establish_file_region</code>、および <code>operations::commit</code> を検証済みです。</p>
<script type="text/x-code" data-lang="cpp" data-title="region_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static_assert(fast_io::contiguous_io_region<fast_io::ioregion_view>);
static_assert(fast_io::padded_input_region<fast_io::padded_iregion_view>);
static_assert(fast_io::sliceable_input_region<fast_io::iregion_view>);
static_assert(fast_io::sliceable_output_region<fast_io::oregion_view>);
static_assert(fast_io::region_io_device<fast_io::basic_file_ioregion<fast_io::native_io_observer>>);
static_assert(!fast_io::contiguous_output_region<fast_io::basic_file_oregion<fast_io::native_io_observer>>);
static_assert(fast_io::commit_capable_region<fast_io::allocation_region_file_writer>);

int main()
{
    /* 1. 有界な oregion_view / iregion_view / subregion */
    std::array<char, 64> buf{};
    fast_io::ioregion_view reg{buf.data(), buf.size()};
    auto hdr{ops::subregion(reg, 0u, 16u)};
    auto body{reg.subregion(16u, 48u)};

    auto const hdr_end{io::rprint(hdr, 0u, "HDR=01")};
    auto const body_end{io::rprint(body, 0u, 100u, " ", 200u, " ", 300u)};

    std::uint_least64_t x{}, y{}, z{};
    auto const scan_end{io::rscan(fast_io::iregion_view{body}, 0u, x, y, z)};

    /* 2. rfill + rtranscode */
    std::array<std::byte, 16> raw_src{};
    fast_io::byte_ioregion_view src_reg{raw_src.data(), raw_src.size()};
    auto const fill_end{ops::rfill(src_reg, 0u, 5u, std::byte{'A'})};

    std::array<std::byte, 16> b64_dst{};
    fast_io::byte_oregion_view dst_reg{b64_dst.data(), b64_dst.size()};
    auto const tr{ops::rtranscode(src_reg, 0u, 5u, dst_reg, 0u, fast_io::transcoders::base64_encode{})};

    /* 3. オーバーフロー動作：通常の rprint 対 mnp::tx::atomic_record */
    std::array<char, 4> tiny_raw{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_raw_view{tiny_raw.data(), tiny_raw.size()};
    bool raw_overflow{};
    try
    {
        (void)io::rprint(tiny_raw_view, 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        raw_overflow = (e == fast_io::parse_code::overflow);
    }

    std::array<char, 4> tiny_tx{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_tx_view{tiny_tx.data(), tiny_tx.size()};
    bool tx_overflow{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(tiny_tx_view), 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        tx_overflow = (e == fast_io::parse_code::overflow);
    }

    /* 4. 非連続ファイル領域 ＋ コミット対応 allocation_region_file_writer */
    fast_io::native_file f{fast_io::io_temp};
    auto freg{ops::establish_file_region(f, 0u, 16u)};
    auto const f_end{io::rprint(freg, 0u, "FILE_OK")};
    bool f_overflow{};
    try
    {
        (void)io::rprint(freg, 12u, "TOO_LONG");
    }
    catch (fast_io::error e)
    {
        f_overflow = (e == fast_io::parse_code::overflow);
    }

    char const *tmp_path{"/tmp/fio_region_writer_demo.bin"};
    std::size_t committed_sz{};
    {
        fast_io::allocation_region_file_writer writer{fast_io::mnp::os_c_str(tmp_path), 32u};
        auto const w_end{io::rprint(writer, 0u, "COMMITTED=", 777u)};
        ops::commit(writer, w_end);
        committed_sz = writer.size();
    }
    std::remove(tmp_path);

    io::println("hdr_end=", hdr_end, " hdr=", std::string_view(hdr.data(), hdr_end),
                " body_end=", body_end, " rscan=", x, ",", y, ",", z, " scan_end=", scan_end);
    io::println("rfill_end=", fill_end, " rtranscode: in=", tr.in_consumed,
                " out=", tr.out_written, " b64=",
                std::string_view(reinterpret_cast<char const *>(b64_dst.data()), tr.out_written));
    io::println("raw_overflow=", raw_overflow, " raw_buf=", std::string_view(tiny_raw.data(), 4),
                " tx_overflow=", tx_overflow, " tx_buf=", std::string_view(tiny_tx.data(), 4));
    io::println("file_reg_end=", f_end, " file_overflow=", f_overflow,
                " writer_committed=", committed_sz);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力 (g++ 15.2.0 -std=c++26 -O2)">
hdr_end=6 hdr=HDR=01 body_end=11 rscan=100,200,300 scan_end=11
rfill_end=5 rtranscode: in=5 out=8 b64=QUFBQUE=
raw_overflow=1 raw_buf=ABCD tx_overflow=1 tx_buf=____
file_reg_end=7 file_overflow=1 writer_committed=13
</script>
<p><code>byte_oregion_view</code> 上で <code>rwrite_all</code> と <code>mnp::async</code> / <code>mnp::parallel</code> を組み合わせる例については <a class="src" data-src="examples/0045.parallel/positioned_io.cc" data-line="1">positioned_io.cc</a> もご参照ください。</p>
`
});
