FIO.page('zh-TW', 'architecture', {
  title: '總體架構：SRP × 四基礎操作 × 三指示器',
  lead: 'fast_io 如何由兩個正交域、三種存取語義（Stream 串流、Positioned 定位、Region 區域）、四大基礎操作（print、scan、to、transmit）與三大正交執行指示器（async、parallel、tx）建構完整的 I/O 系統。',
  badges: [
    { kind: 'info', text: 'SRP 三語義' },
    { kind: 'ok', text: '正交組合代數' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想直接使用 fast_io？</strong>請先閱讀面向使用者的教學指南（<a href="#/quickstart">快速開始</a>、<a href="#/tut-output">基礎輸出</a>、<a href="#/tut-positioned">隨機位置讀寫</a>、<a href="#/tut-combining">組合使用</a>）。本頁面向函式庫開發者與貢獻者，說明內部正交架構設計。</div>

<p><strong>問題背景：</strong>傳統 C++ I/O 框架一旦將存取模型（緩衝檔案、隨機偏移檔案、記憶體區間）與非同步、多執行緒池或交易提交正交搭配，便會產生 <code>O(N&sup2;)</code> 的配接器類別膨脹。而在實際應用程式碼中，無論切換哪個維度，呼叫介面始終簡潔一致：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("app.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(out, "stream row=", 1);                             // 串流模型 (S)
fast_io::io::pprint(data, 64, "offset row=", 2);                         // 定位模型 (P)
fast_io::io::print(fast_io::mnp::tx::atomic_record(out), "committed\n"); // 串流 + 事務指示器
</script>
<p>在簡潔入口之後，<code>fast_io</code> 藉由兩個正交編譯期域、三種存取語義（S&middot;P&middot;R）、四大基礎操作與三大執行指示器，從結構上消除配接器類別膨脹。</p>

<h2 id="two-domains">1. 基礎層：兩個正交域</h2>
<p>在概念導向實例化程式設計（CDP）中，參與 <code>fast_io</code> 的每個物件皆屬於兩個互不相交、以字元/碼元型別 <code>Char</code> 參數化的編譯期域（參閱 <a class="src" data-src="include/fast_io_concept.h" data-line="9">fast_io_concept.h</a>）：</p>
<ul>
  <li><strong>值 / 運算元域（<span class="math">V</span>）</strong>：被輸出、被解析或被建構的物件——<code>V_out(C)</code>（可列印產生者）、<code>V_in(C)</code>（可掃描消費者）與 <code>V_str(C)</code>（<code>concat</code> / <code>to</code> 的連續字串目標）。</li>
  <li><strong>裝置 / 存取域（<span class="math">D = S ∪ P ∪ R</span>）</strong>：嚴格依「位元組位址如何指定」劃分的端點——<strong>Stream 串流（S）</strong>、<strong>Positioned 定位（P）</strong> 與 <strong>Region 區域（R）</strong>。</li>
</ul>

<figure class="diagram">
<svg viewBox="0 0 820 280" width="820" height="280" role="img" aria-label="SRP 與四大操作與三大指示器正交架構">
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1L10 5L0 9z" fill="var(--fg-muted)"/>
    </marker>
  </defs>
  <rect x="14" y="16" width="230" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="129" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">值域 (V)</text>
  <rect x="30" y="58" width="198" height="52" rx="8" fill="var(--accent-soft)" stroke="var(--accent)"/>
  <text x="129" y="80" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--accent)">V_out(C) · 可列印</text>
  <text x="129" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">reserve · scatter · context</text>
  <rect x="30" y="122" width="198" height="52" rx="8" fill="var(--info-soft)" stroke="var(--info)"/>
  <text x="129" y="144" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--info)">V_in(C) · 可掃描</text>
  <text x="129" y="162" text-anchor="middle" font-size="11" fill="var(--fg-muted)">contiguous · padding · context</text>
  <rect x="30" y="186" width="198" height="52" rx="8" fill="var(--ok-soft)" stroke="var(--ok)"/>
  <text x="129" y="208" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--ok)">V_str(C) · 類字串</text>
  <text x="129" y="226" text-anchor="middle" font-size="11" fill="var(--fg-muted)">to&lt;T&gt; · concat_std / fast_io</text>

  <rect x="274" y="16" width="244" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="396" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">三種存取語義 (SRP)</text>
  <rect x="290" y="58" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-stream) 12%, var(--bg-elev))" stroke="var(--l-stream)"/>
  <text x="396" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-stream)">S · 串流 (隱式游標 σ)</text>
  <text x="396" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">print · println · scan · transmit</text>
  <rect x="290" y="124" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-positioned) 12%, var(--bg-elev))" stroke="var(--l-positioned)"/>
  <text x="396" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-positioned)">P · 定位 (顯式位移 offset)</text>
  <text x="396" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">pprint · pprintln · pscan · pread</text>
  <rect x="290" y="190" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-region) 12%, var(--bg-elev))" stroke="var(--l-region)"/>
  <text x="396" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-region)">R · 區域 (有界 [0, size))</text>
  <text x="396" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">rprint · rprintln · rscan · subregion</text>

  <rect x="548" y="16" width="258" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="677" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">正交執行指示器 (mnp)</text>
  <rect x="564" y="58" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-async) 12%, var(--bg-elev))" stroke="var(--l-async)"/>
  <text x="677" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-async)">mnp::async(ep)</text>
  <text x="677" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">OS 提交環 / 執行緒池 → task&lt;R&gt;</text>
  <rect x="564" y="124" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-parallel) 14%, var(--bg-elev))" stroke="var(--l-parallel)"/>
  <text x="677" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-parallel)">mnp::parallel*(pool, ep)</text>
  <text x="677" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">工作竊取 · NUMA · 兩趟前綴和</text>
  <rect x="564" y="190" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-tx) 12%, var(--bg-elev))" stroke="var(--l-tx)"/>
  <text x="677" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-tx)">mnp::tx::*(ep)</text>
  <text x="677" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">atomic_record · torn_safe · dsync</text>

  <line x1="230" y1="84" x2="288" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="230" y1="150" x2="288" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="84" x2="562" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="150" x2="562" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="216" x2="562" y2="216" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
</svg>
<figcaption>雙域分離、SRP 三種存取語義、四大核心態射與三個可交換端點指示器。</figcaption>
</figure>

<h2 id="srp-models">2. 三種存取語義：Stream (S)、Positioned (P)、Region (R)</h2>
<p>傳統 I/O 函式庫常將循序串流、隨機檔案位移與記憶體區域混為一談，共用同一個可變游標。在 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a> 中，<code>fast_io</code> 從概念層嚴格區分三種模型，並透過 <code>fast_io::io</code> 統一匯出公開介面：</p>
<table>
  <thead><tr><th>語義模型</th><th>定址方式</th><th>核心裝置概念</th><th><code>fast_io::io</code> 高階介面</th><th>並行與邊界特性</th></tr></thead>
  <tbody>
    <tr>
      <td><span class="badge layer-stream">S · 串流</span></td>
      <td>每次讀寫推進隱式游標 <span class="math">σ</span></td>
      <td><code>stream_input_device</code>、<code>stream_output_device</code>、<code>stream_io_device</code></td>
      <td><code>print</code>、<code>println</code>、<code>perr</code>、<code>scan</code>、<code>transmit</code></td>
      <td>不滿足交換律；多執行緒共享寫入需互斥鎖或暫存分離</td>
    </tr>
    <tr>
      <td><span class="badge layer-positioned">P · 定位</span></td>
      <td>顯式座標 <code>Pos</code>（<code>intfpos_t</code>、<code>fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>）或 <code>(Off, Anchor)</code>（<code>pread</code>/<code>pwrite</code>）</td>
      <td><code>positioned_input_device</code>、<code>positioned_output_device</code>、<code>positioned_io_device</code></td>
      <td><code>pprint</code>、<code>pprintln</code>、<code>pscan</code>、<code>pfill</code>、<code>ptranscode</code></td>
      <td>無共享游標；天然支援多執行緒互斥位移寫入與融合 <code>pwritev2</code> 旗標</td>
    </tr>
    <tr>
      <td><span class="badge layer-region">R · 區域</span></td>
      <td>於有限區間 <code>[0, size)</code> 內之有界座標 <code>Pos</code> 或 <code>(Off, Anchor)</code>（僅 <code>beg</code>/<code>end</code>，<code>cur</code> 禁編）</td>
      <td><code>region_input_device</code>、<code>region_output_device</code>、<code>contiguous_*_region</code></td>
      <td><code>rprint</code>、<code>rprintln</code>、<code>rscan</code>、<code>subregion</code>、<code>commit</code></td>
      <td>零系統呼叫子區域切片、無鎖並行、超過 L3 門檻自動切換非時態寫入</td>
    </tr>
  </tbody>
</table>

<h2 id="four-ops">3. 跨 SRP 的四大基礎操作</h2>
<p><code>fast_io</code> 的所有高階操作都是值域 <span class="math">V</span> 與裝置域 <span class="math">D</span> 之間的四種標準態射之一：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>基礎操作</th><th>數學態射</th><th>串流 (S)</th><th>定位 (P)</th><th>區域 (R)</th></tr></thead>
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
      <td colspan="3">純值域轉換：<code>io::to&lt;T&gt;(args...)</code>、<code>io::inplace_to(t, args...)</code>、<code>concat_std</code> / <code>concat_fast_io</code></td>
    </tr>
    <tr>
      <td><strong>transmit</strong></td>
      <td><span class="math">D_src → D_dst</span></td>
      <td colspan="3">9 路跨模型傳輸：<code>transmit</code> (S&rarr;S)、<code>sptransmit</code>、<code>srtransmit</code>、<code>pstransmit</code>、<code>pptransmit</code>、<code>prtransmit</code>、<code>rstransmit</code>、<code>rptransmit</code>、<code>rrtransmit</code>（含 <code>_some</code>/<code>_all</code>）</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="three-indicators">4. 三大核心正交執行指示器</h2>
<p><code>fast_io</code> 不將函式拆解為 <code>async_print</code> / <code>parallel_rprint</code> 組合爆炸，而是透過 <code>fast_io::manipulators</code>（<code>mnp</code>）中的輕量端點包裝器在編譯期宣告執行語義，且外層巢狀順序在 C++ 型別層面嚴格可交換：</p>
<div class="grid-3">
  <div class="card layer-card async">
    <h4><code>mnp::async</code>（同步/非同步）</h4>
    <p>將同步 I/O 提升為惰性可等待協程任務（<code>fast_io::async::task&lt;R&gt;</code>），底層自動調度至 OS 提交環（<code>io_uring</code>、<code>IoRing</code>、<code>kqueue</code>）或使用者態平行執行緒池，透過 <code>.get()</code> 或 <code>co_await</code> 匯合。</p>
    <p><a href="#/sync-async">同步與非同步指示器詳解 &rarr;</a></p>
  </div>
  <div class="card layer-card parallel">
    <h4><code>mnp::parallel*</code>（多執行緒）</h4>
    <p>將範圍格式化（<code>mnp::parallel_range</code>）、轉碼與區域填充路由至工作竊取執行緒池並執行兩趟前綴和排布。支援 <code>parallel</code>、<code>parallel_static</code>、<code>parallel_affinity</code>、<code>parallel_numa</code>、<code>parallel_streaming</code> 與 <code>parallel_grained</code>。</p>
    <p><a href="#/parallel">多執行緒指示器詳解 &rarr;</a></p>
  </div>
  <div class="card layer-card tx">
    <h4><code>mnp::tx::*</code>（交易性 I/O）</h4>
    <p>為端點附加編譯期 <code>tx_spec</code> 語義契約：<code>atomic_record</code>（全有或全無）、<code>torn_safe</code>（<code>RWF_ATOMIC</code>）、持久屏障（<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>），並配套 CRC32C 保護的 <code>tx::write_batch</code> WAL 提交。</p>
    <p><a href="#/transactional">交易性 I/O 指示器詳解 &rarr;</a></p>
  </div>
</div>

<h2 id="interactive-composer">5. 互動式 SRP × 指示器組合器</h2>
<p>選擇存取模型、基礎操作及任意指示器組合，修改參數或點擊「切換巢狀順序」，即時觀察所需概念約束、規範化 C++ 型別不變性以及模擬視窗中的位元組變化。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","async":true,"tx":["dsync"]}'></div>

<h2 id="verified-walkthrough">6. 端到端實測範例（S · P · R + 正交指示器）</h2>
<p>以下範例源自 <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a>，在同一程式中示範三種存取語義、跨模型 <code>transmit</code> 以及 <code>mnp::async</code> &times; <code>mnp::parallel</code> 的正交組合：</p>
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

    // 1. Stream (S)：具隱式游標的記憶體串流視圖
    char stream_storage[64]{};
    fast_io::obuffer_view stream_out{stream_storage, stream_storage + sizeof(stream_storage)};
    io::print(stream_out, "stream:", 42);

    // 2. Positioned (P)：顯式位元組位移，不變動檔案內部游標
    fast_io::native_file pos_file{fast_io::io_temp};
    auto const p1{io::pprint(pos_file, 16, "alpha ", 123)}; // p1 == 25
    std::uint_least64_t parsed_u{};
    auto const p2{io::pscan(pos_file, 22, parsed_u)};       // parsed_u == 123, p2 == 25

    // 3. Region (R)：有界 [0, size) 視窗與互斥子區域切片
    std::array<char, 64> raw_region{};
    fast_io::ioregion_view mem_reg{raw_region.data(), raw_region.size()};
    auto header_sub{fast_io::operations::subregion(mem_reg, 0u, 16u)};
    auto body_sub{fast_io::operations::subregion(mem_reg, 16u, 32u)};
    (void)io::rprint(header_sub, 0u, "HDR=01");
    (void)io::rprint(body_sub, 0u, "BODY=", 777u);

    // 4. 跨模型傳輸 (S->P 與 P->R)
    fast_io::ibuffer_view stream_in{stream_storage, stream_storage + stream_out.size()};
    auto const sp{io::sptransmit(stream_in, pos_file, 100)};
    auto const pr{io::prtransmit_all(pos_file, 16, mem_reg, 48u, 9u)};

    // 5. Region 上的正交非同步 × 平行組合 (R->R)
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
