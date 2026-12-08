FIO.page('ja', 'architecture', {
  title: '全体設計：SRP × 4 つの基本操作 × 3 指示子',
  lead: 'fast_io が値・デバイス 2 ドメイン、3 つのアクセス意味論（Stream・Positioned・Region）、4 つの基本操作（print・scan・to・transmit）、および直交する 3 指示子（async・parallel・tx）をどう統合するか。',
  badges: [
    { kind: 'info', text: 'SRP 3 意味論' },
    { kind: 'ok', text: '直交合成代数' }
  ],
  html: String.raw`
<div class="callout note"><strong>fast_io を使いたいだけですか？</strong>まずユーザーガイド（<a href="#/quickstart">クイックスタート</a>・<a href="#/tut-output">基本出力</a>・<a href="#/tut-positioned">位置指定アクセス</a>・<a href="#/tut-combining">機能の組み合わせ</a>）をご覧ください。本ページはコントリビュータ向けの内部直交アーキテクチャ解説です。</div>

<p><strong>背景の課題：</strong>従来の C++ I/O ライブラリでは、アクセスパターン（バッファ付きファイル・オフセット指定ファイル・メモリ領域）に非同期や並列スレッド、トランザクションを組み合わせるたびに <code>O(N&sup2;)</code> 個のアダプタクラスが必要になります。利用側の記述自体は常にシンプルに保てます：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("app.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(out, "stream row=", 1);                             // Stream (S)
fast_io::io::pprint(data, 64, "offset row=", 2);                         // Positioned (P)
fast_io::io::print(fast_io::mnp::tx::atomic_record(out), "committed\n"); // Stream + トランザクション指示子
</script>
<p>この簡潔な呼び出しの背後で、<code>fast_io</code> は 2 つの直交ドメイン、3 つのアクセスモデル（S&middot;P&middot;R）、4 つの基本操作、3 つの実行指示子へ分解することでアダプタ爆発を防いでいます。</p>

<h2 id="two-domains">1. 基盤層：2 つの直交ドメイン</h2>
<p>概念駆動インスタンス化プログラミング（CDP）において、<code>fast_io</code> の全エンティティは文字型 <code>Char</code> でパラメータ化された 2 つの互いに素なドメインに属します（<a class="src" data-src="include/fast_io_concept.h" data-line="9">fast_io_concept.h</a>）：</p>
<ul>
  <li><strong>値・オペランドドメイン（<span class="math">V</span>）</strong>：出力・走査・構築される対象。<code>V_out(C)</code>（printable）、<code>V_in(C)</code>（scannable）、<code>V_str(C)</code>（<code>concat</code> / <code>to</code> 用連続文字列領域）。</li>
  <li><strong>デバイス・アクセスドメイン（<span class="math">D = S ∪ P ∪ R</span>）</strong>：バイト位置の指定方式によって厳密に分類されるエンドポイント——<strong>Stream (S)</strong>、<strong>Positioned (P)</strong>、<strong>Region (R)</strong>。</li>
</ul>

<figure class="diagram">
<svg viewBox="0 0 820 280" width="820" height="280" role="img" aria-label="SRP と 4 操作と 3 指示子">
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1L10 5L0 9z" fill="var(--fg-muted)"/>
    </marker>
  </defs>
  <rect x="14" y="16" width="230" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="129" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">値ドメイン (V)</text>
  <rect x="30" y="58" width="198" height="52" rx="8" fill="var(--accent-soft)" stroke="var(--accent)"/>
  <text x="129" y="80" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--accent)">V_out(C) · printable</text>
  <text x="129" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">reserve · scatter · context</text>
  <rect x="30" y="122" width="198" height="52" rx="8" fill="var(--info-soft)" stroke="var(--info)"/>
  <text x="129" y="144" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--info)">V_in(C) · scannable</text>
  <text x="129" y="162" text-anchor="middle" font-size="11" fill="var(--fg-muted)">contiguous · padding · context</text>
  <rect x="30" y="186" width="198" height="52" rx="8" fill="var(--ok-soft)" stroke="var(--ok)"/>
  <text x="129" y="208" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--ok)">V_str(C) · strlike</text>
  <text x="129" y="226" text-anchor="middle" font-size="11" fill="var(--fg-muted)">to&lt;T&gt; · concat_std / fast_io</text>

  <rect x="274" y="16" width="244" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="396" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">3 つのアクセス意味論 (SRP)</text>
  <rect x="290" y="58" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-stream) 12%, var(--bg-elev))" stroke="var(--l-stream)"/>
  <text x="396" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-stream)">S · ストリーム (暗黙カーソル σ)</text>
  <text x="396" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">print · println · scan · transmit</text>
  <rect x="290" y="124" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-positioned) 12%, var(--bg-elev))" stroke="var(--l-positioned)"/>
  <text x="396" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-positioned)">P · 位置指定 (明示 offset)</text>
  <text x="396" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">pprint · pprintln · pscan · pread</text>
  <rect x="290" y="190" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-region) 12%, var(--bg-elev))" stroke="var(--l-region)"/>
  <text x="396" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-region)">R · 領域 (有界 [0, size))</text>
  <text x="396" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">rprint · rprintln · rscan · subregion</text>

  <rect x="548" y="16" width="258" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="677" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">直交実行指示子 (mnp)</text>
  <rect x="564" y="58" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-async) 12%, var(--bg-elev))" stroke="var(--l-async)"/>
  <text x="677" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-async)">mnp::async(ep)</text>
  <text x="677" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">OS リング / プール → task&lt;R&gt;</text>
  <rect x="564" y="124" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-parallel) 14%, var(--bg-elev))" stroke="var(--l-parallel)"/>
  <text x="677" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-parallel)">mnp::parallel*(pool, ep)</text>
  <text x="677" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">ワークスティーリング · NUMA · プレフィックス和</text>
  <rect x="564" y="190" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-tx) 12%, var(--bg-elev))" stroke="var(--l-tx)"/>
  <text x="677" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-tx)">mnp::tx::*(ep)</text>
  <text x="677" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">atomic_record · torn_safe · dsync</text>

  <line x1="230" y1="84" x2="288" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="230" y1="150" x2="288" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="84" x2="562" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="150" x2="562" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="216" x2="562" y2="216" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
</svg>
<figcaption>2 つのドメイン、SRP アクセス意味論、4 つの基本射、および可換な 3 つの実行指示子。</figcaption>
</figure>

<h2 id="srp-models">2. 3 つのアクセス意味論：Stream (S)・Positioned (P)・Region (R)</h2>
<p>従来の I/O ライブラリはシーケンシャルストリーム、位置指定 I/O、およびメモリ領域を単一のシーク位置に混在させています。<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a> はこれら 3 モデルをコンセプト層で明確に分離し、<code>fast_io::io</code> から統一的に提供します：</p>
<table>
  <thead><tr><th>モデル</th><th>アドレッシング</th><th>主要デバイスコンセプト</th><th><code>fast_io::io</code> 関数</th><th>並行性と境界保証</th></tr></thead>
  <tbody>
    <tr>
      <td><span class="badge layer-stream">S · Stream</span></td>
      <td>入出力ごとに更新される暗黙カーソル <span class="math">σ</span></td>
      <td><code>stream_input_device</code>, <code>stream_output_device</code>, <code>stream_io_device</code></td>
      <td><code>print</code>, <code>println</code>, <code>perr</code>, <code>scan</code>, <code>transmit</code></td>
      <td>非可換；並行書き込みには排他制御または分離バッファが必要</td>
    </tr>
    <tr>
      <td><span class="badge layer-positioned">P · Positioned</span></td>
      <td>明示座標 <code>Pos</code>（<code>intfpos_t</code>・<code>fpos</code>・<code>mnp::beg</code>/<code>cur</code>/<code>end</code>）または <code>(Off, Anchor)</code>（<code>pread</code>/<code>pwrite</code>）</td>
      <td><code>positioned_input_device</code>, <code>positioned_output_device</code>, <code>positioned_io_device</code></td>
      <td><code>pprint</code>, <code>pprintln</code>, <code>pscan</code>, <code>pfill</code>, <code>ptranscode</code></td>
      <td>カーソル競合なし；disjoint な並列書き込みと融合 <code>pwritev2</code> に対応</td>
    </tr>
    <tr>
      <td><span class="badge layer-region">R · Region</span></td>
      <td>既知の有限領域 <code>[0, size)</code> 内の有界座標 <code>Pos</code> または <code>(Off, Anchor)</code>（<code>beg</code>/<code>end</code> のみ・<code>cur</code> 拒否）</td>
      <td><code>region_input_device</code>, <code>region_output_device</code>, <code>contiguous_*_region</code></td>
      <td><code>rprint</code>, <code>rprintln</code>, <code>rscan</code>, <code>subregion</code>, <code>commit</code></td>
      <td>システムコール不要のスライス、ロックフリー並列、L3 超過時は非時間的ストア</td>
    </tr>
  </tbody>
</table>

<h2 id="four-ops">3. SRP 横断の 4 つの基本操作</h2>
<p><code>fast_io</code> のすべての高レベル操作は、<span class="math">V</span> と <span class="math">D</span> の間の 4 つの標準射のいずれかです：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>基本操作</th><th>射の形</th><th>Stream (S)</th><th>Positioned (P)</th><th>Region (R)</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>print</strong></td>
      <td><span class="math">V_out(C)* → D</span></td>
      <td><code>io::print(out, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pprint(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rprint(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>scan</strong></td>
      <td><span class="math">D → V_in(C)*</span></td>
      <td><code>io::scan(in, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pscan(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rscan(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>to / concat</strong></td>
      <td><span class="math">V_out(C)* → V_in / V_str</span></td>
      <td colspan="3">純粋値ドメイン変換：<code>io::to&lt;T&gt;(args...)</code>, <code>io::inplace_to(t, args...)</code>, <code>concat_std</code> / <code>concat_fast_io</code></td>
    </tr>
    <tr>
      <td><strong>transmit</strong></td>
      <td><span class="math">D_src → D_dst</span></td>
      <td colspan="3">9 通りモデル間転送：<code>transmit</code> (S&rarr;S), <code>sptransmit</code>, <code>srtransmit</code>, <code>pstransmit</code>, <code>pptransmit</code>, <code>prtransmit</code>, <code>rstransmit</code>, <code>rptransmit</code>, <code>rrtransmit</code> (<code>_some</code>/<code>_all</code> 付き)</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="three-indicators">4. 直交する 3 つの実行指示子</h2>
<p><code>fast_io::manipulators</code>（<code>mnp</code>）は関数を爆発的に増やすことなく、エンドポイントに対して直交する実行意図を付与し、<strong>C++ 型レベルで可換</strong>に合成されます：</p>
<div class="grid-3">
  <div class="card layer-card async">
    <h4><code>mnp::async</code>（同期 / 非同期）</h4>
    <p>同期操作を遅延実行可能なコルーチンタスク <code>fast_io::async::task&lt;R&gt;</code> へ昇格させ、OS リング（<code>io_uring</code>, <code>IoRing</code>, <code>kqueue</code>）またはユーザ空間プールで実行し、<code>.get()</code> や <code>co_await</code> で回収します。</p>
    <p><a href="#/sync-async">同期と非同期指示子へ &rarr;</a></p>
  </div>
  <div class="card layer-card parallel">
    <h4><code>mnp::parallel*</code>（マルチスレッド）</h4>
    <p>範囲出力（<code>mnp::parallel_range</code>）やトランスコード、領域充填をワークスティーリングプールと 2 パス・プレフィックス和で並列化。<code>parallel</code>, <code>parallel_static</code>, <code>parallel_affinity</code>, <code>parallel_numa</code>, <code>parallel_streaming</code>, <code>parallel_grained</code> を提供。</p>
    <p><a href="#/parallel">並列指示子へ &rarr;</a></p>
  </div>
  <div class="card layer-card tx">
    <h4><code>mnp::tx::*</code>（トランザクション I/O）</h4>
    <p>エンドポイントにコンパイル時 <code>tx_spec</code> 契約を付与：<code>atomic_record</code>（全か無）、<code>torn_safe</code>（<code>RWF_ATOMIC</code>）、永続化バリア（<code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>）、および CRC32C 保護付き <code>tx::write_batch</code> WAL。</p>
    <p><a href="#/transactional">トランザクション指示子へ &rarr;</a></p>
  </div>
</div>

<h2 id="interactive-composer">5. インタラクティブ SRP × 指示子コンポーザ</h2>
<p>アクセスモデル・基本操作・指示子の組み合わせを選択し、入力変更やラップ順回転で要求コンセプトと正規化後の型不変性を確認できます。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","async":true,"tx":["dsync"]}'></div>

<h2 id="verified-walkthrough">6. 検証済みエンドツーエンド実例 (S · P · R + 指示子)</h2>
<p><a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a> の実例は、1 つのプログラムで 3 モデルすべて・モデル間 <code>transmit</code>・直交する <code>mnp::async</code> &times; <code>mnp::parallel</code> を実行します：</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/stream_positioned_region_models.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char stream_storage[64]{};
    fast_io::obuffer_view stream_out{stream_storage, stream_storage + sizeof(stream_storage)};
    io::print(stream_out, "stream:", 42);

    fast_io::native_file pos_file{fast_io::io_temp};
    auto const p1{io::pprint(pos_file, 16, "alpha ", 123)};
    std::uint_least64_t parsed_u{};
    auto const p2{io::pscan(pos_file, 22, parsed_u)};

    std::array<char, 64> raw_region{};
    fast_io::ioregion_view mem_reg{raw_region.data(), raw_region.size()};
    auto header_sub{fast_io::operations::subregion(mem_reg, 0u, 16u)};
    auto body_sub{fast_io::operations::subregion(mem_reg, 16u, 32u)};
    (void)io::rprint(header_sub, 0u, "HDR=01");
    (void)io::rprint(body_sub, 0u, "BODY=", 777u);

    fast_io::ibuffer_view stream_in{stream_storage, stream_storage + stream_out.size()};
    auto const sp{io::sptransmit(stream_in, pos_file, 100)};
    auto const pr{io::prtransmit_all(pos_file, 16, mem_reg, 48u, 9u)};

    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::byte, 4096> par_src{}, par_dst{};
    par_src.fill(std::byte{0x3Cu});
    fast_io::byte_iregion_view src_reg{par_src.data(), par_src.size()};
    fast_io::byte_ioregion_view dst_reg{par_dst.data(), par_dst.size()};
    auto const tx{io::rrtransmit(mnp::async(src_reg), mnp::parallel(pool, dst_reg)).get()};
    return (tx.transmitted == par_src.size()) ? 0 : 1;
}
</script>
`
});
