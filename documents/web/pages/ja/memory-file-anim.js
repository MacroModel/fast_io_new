FIO.page('ja', 'memory-file-anim', {
  title: 'メモリ・ファイル・バッファのアニメーション',
  lead: 'fast_io の RAM バッファポインタ（obuffer_begin / obuffer_curr / obuffer_end と ibuffer_*）および出力先ファイル/領域バイト列の同期変化を 1 バイトずつ追い、フラッシュ閾値・pprint カーソル不変性・領域境界トラップ・scan の消費バイト数を観察します。',
  badges: [
    { kind: 'info', text: 'RAM ポインタ × ファイルバイト' },
    { kind: 'ok', text: 'バイト単位ラボ' }
  ],
  html: String.raw`
<h2 id="buffer-pointers">1. 内部バッファポインタ進行（<code>begin</code> / <code>curr</code> / <code>end</code>）と遅延確保</h2>
<p><code>fast_io</code> のバッファリングストリーム（<code>obuf_file</code>, <code>ibuf_file</code>, <code>iobuf_file</code> — <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>）は <code>basic_io_buffer_pointers&lt;Char&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/mode.h" data-line="65">mode.h</a>）に 3 つの連続ポインタを保持します：</p>
<ul>
  <li><strong>遅延ヌル初期化</strong>：構築直後は <code>buffer_begin == buffer_curr == buffer_end == nullptr</code>（<code>cap = 0</code>）であり、読み書きが起きなければヒープ確保は発生しません。</li>
  <li><strong>出力 put エリア（<code>obuffer_begin</code> / <code>obuffer_curr</code> / <code>obuffer_end</code>）</strong>：<code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h</a>）と <code>obuffer_view</code>（<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="269">buffer_view.h</a>）が ADL で公開します。<code>end - curr</code> に余裕がある限り RAM 内の <code>*curr++</code> へ直接書き込み、フラッシュまでシステムコール数は <code>0</code> に保たれます。</li>
  <li><strong>フラッシュ閾値メカニズム</strong>：残り容量 <code>obuffer_end - obuffer_curr</code> を超える（または <code>curr == end</code>）と、<code>write_all_overflow_define</code> / <code>obuffer_minimum_size_flush_prepare_impl</code> が <code>[begin, curr)</code> を <code>write</code> / <code>writev</code>（<code>scatter_write_all_bytes_decay_dispatch</code>）で一括書き出しし、ファイルカーソル <span class="math">σ</span> を進め <code>curr = begin</code> へ戻します。</li>
  <li><strong>非バッファ経路との対比（<code>print-unbuffered</code>）</strong>：生の <code>native_file</code> は <code>obuffer</code> を持たないため、<code>print_freestanding</code> は <code>print_reserve_define</code> で小さなスタック予約配列 <code>stack_buf</code> へ整形し、直ちに <code>write</code> システムコールを発行します。</li>
</ul>

<h2 id="anim-buffered">2. ラボ 1：バッファリング出力とフラッシュ閾値</h2>
<p>8 バイト RAM バッファ上で <code>obuffer_curr - obuffer_begin</code> が 1 バイトずつ進み、満杯時にディスクへフラッシュされて <span class="math">σ</span> が前進する様子を再生してください。<strong>バッファサイズ</strong>や <code>print (バッファ無)</code> への切り替えでシステムコール数の差も比較できます：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="anim-positioned">3. ラボ 2：位置指定カーソル不変性と基準アンカー（<code>pprint</code>）</h2>
<p>ストリーム書き込みと異なり、<a href="#/positioned">Positioned (P)</a> 呼び出し（<code>io::pprint</code>, <code>io::pscan</code>）は整数や <code>mnp::beg</code>/<code>cur</code>/<code>end</code>（または <code>(off, sdir)</code>）を受け取り、<code>emit_pprint_static_stack_fast_path</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2691">region/impl.h</a>）から <code>pwrite</code> を呼び出します。下のラボでストリームカーソル <span class="math">σ = 4</span> が不変のまま解決後アンカー位置（例：<code>beg + 10</code>・<code>cur + 2</code>・<code>end - 6</code>）のみが更新されること、また範囲外オフセット（例：<code>beg - 1</code>）がシステムコール前に拒否されることを確認できます：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"PATCH","offset":10,"anchor":"beg","bufSize":16}'></div>

<h2 id="anim-region-scan">4. ラボ 3・4：領域境界トラップ（<code>rprint</code>）と入力スキャン（<code>scan</code>）</h2>
<p><a href="#/region">Region (R)</a> エンドポイント（<code>oregion_view</code>、<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="358">region_view.h</a>）は <code>curr_ptr</code> を<strong>持たず</strong>、<code>mnp::beg</code> / <code>mnp::end</code> のみに対応し（<code>cur</code> はコンパイル拒否）、有限境界 <code>[0, region_size)</code> を厳密に検査します。境界超過（または <code>end</code> に正のオフセット指定）の状態で <code>mnp::tx::atomic_record</code> をオン・オフし、<code>bounded_region_output_sink</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="1111">impl.h</a>）のクランプ部分書き込みと <code>rprint_tx_endpoint_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>）の汚染 0 バイト保証を比較してください：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"DATA=98765","offset":8,"anchor":"beg","bufSize":16,"atomicRecord":true}'></div>

<p>入力側では、<code>io::scan</code> が <code>[ibuffer_begin, ibuffer_curr, ibuffer_end)</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">input.h</a>）内で先頭空白をスキップし、数字を 1 文字ずつ解析して末尾区切り文字の<strong>直前</strong>で停止します。<strong>スキャンモデル</strong>を <code>P &middot; pscan</code>（<code>beg</code>/<code>cur</code>/<code>end</code> 対応）や <code>R &middot; rscan</code> に切り替えると、<code>positioned_scan_stream::exact_cursor_offset()</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="983">region/impl.h</a>）が先読みウィンドウ全体ではなく消費バイト数分だけ進むことが確認できます：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"scan","value":"  429 next","bufSize":16,"offset":0,"anchor":"beg"}'></div>

<h2 id="api-reference">5. バッファ操作 API とウィジェット設定リファレンス</h2>

<h3 id="api-buffer-cpos">5.1 出力 / 入力バッファポインタ CPO（<code>obuffer_*</code>, <code>ibuffer_*</code>, <code>output_stream_buffer_flush</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// fast_io::operations::output_stream_ref / input_stream_ref の返却オブザーバに対し ADL で解決
Char       *obuffer_begin(Ref out) noexcept;
Char       *obuffer_curr(Ref out) noexcept;
Char       *obuffer_end(Ref out) noexcept;
void        obuffer_set_curr(Ref out, Char *ptr) noexcept;

Char const *ibuffer_begin(Ref in) noexcept;
Char const *ibuffer_curr(Ref in) noexcept;
Char const *ibuffer_end(Ref in) noexcept;
void        ibuffer_set_curr(Ref in, Char const *ptr) noexcept;

// 明示フラッシュ (include/fast_io_core_impl/operations/seek.h L982)
template <typename T>
inline constexpr void fast_io::operations::output_stream_buffer_flush(T &&t);
</script>
<div class="api-body">
  <p>ヘッダ：<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">io_buffer/output.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">io_buffer/input.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="982">seek.h</a>。<code>print_freestanding</code>・<code>scan_explicit</code> および <code>curr - begin</code> の観測に使用されます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td>正規化ストリームオブザーバ（<code>basic_io_buffer_ref</code>, <code>basic_*buffer_view_ref</code>）</td><td><code>fast_io::operations::output_stream_ref(dev)</code> または <code>input_stream_ref(dev)</code> で取得。</td><td>初回 I/O 前の <code>basic_io_buffer</code> では 3 ポインタすべて <code>nullptr</code> です。</td></tr>
      <tr><td>ptr</td><td><code>Char*</code> / <code>Char const*</code></td><td><code>begin &le; ptr &le; end</code> を満たす新しいカーソル位置。</td><td><code>obuffer_set_curr</code> / <code>ibuffer_set_curr</code> が O(1) で進捗を確定します。</td></tr>
      <tr><td>t (flush)</td><td><code>output_device</code></td><td>未送信領域 <code>[obuffer_begin, obuffer_curr)</code> を OS ハンドルへフラッシュする出力ストリーム。</td><td><code>begin == curr</code> なら何もしません。完了後に <code>curr = begin</code> へ戻ります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> ポインタ取得は <code>Char*</code> / <code>Char const*</code>（<code>noexcept</code>）、セッタおよび <code>output_stream_buffer_flush</code> は <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong> カーソル操作は <code>noexcept</code>。<code>output_stream_buffer_flush</code> は OS 書き込み失敗時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h3 id="api-memory-anim-config">5.2 <code>memory-anim</code> <code>data-config</code> と <code>FIO_MEMORY_ANIM_PURE</code> リファレンス</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "mode": "print-buffered",
  "value": "FAST_IO=12345",
  "bufSize": 8,
  "offset": 0,
  "anchor": "beg",
  "atomicRecord": true
}
</script>
<div class="api-body">
  <p>ウィジェット：<code>memory-anim</code>（<a class="src" data-src="documents/web/assets/js/widgets/memory-anim.js" data-line="1">memory-anim.js</a>）。純粋ステップ生成器は <code>window.FIO_MEMORY_ANIM_PURE.buildMemoryAnimSteps(config)</code> としてエクスポートされています。</p>
  <table class="params">
    <thead><tr><th>キー</th><th>有効値</th><th>説明</th><th>既定値</th></tr></thead>
    <tbody>
      <tr><td>mode</td><td><code>"print-buffered"</code> | <code>"print-unbuffered"</code> | <code>"pprint"</code> | <code>"rprint"</code> | <code>"scan"</code></td><td>バッファ有/無・位置指定・領域・スキャンのアニメーションモードを選択します。</td><td><code>"print-buffered"</code></td></tr>
      <tr><td>value</td><td>文字列</td><td>整形・出力する文字列（<code>scan</code> モードでは解析対象の入力テキスト）。</td><td>モード依存の初期値</td></tr>
      <tr><td>bufSize</td><td>整数 <code>4..32</code></td><td>RAM バッファ長・スタック上限・<code>region_size</code>・スキャン窓長を指定します。</td><td><code>8</code> または <code>16</code></td></tr>
      <tr><td>offset / anchor</td><td>符号付き整数 + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td><code>pprint</code>・<code>rprint</code>・<code>pscan</code>/<code>rscan</code> 用のオフセットと基準アンカー（<code>region</code> では <code>cur</code> 無効）。</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>atomicRecord</td><td>真偽値</td><td><code>rprint</code> で <code>mnp::tx::atomic_record</code> による汚染 0 B ロールバックを有効化します。</td><td><code>true</code></td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>純粋モデルの戻り値：</strong> <code>{ steps, summary: { ok, error, flushes, syscalls, sigmaInitial, sigmaFinal, endOffset, dirtyBytes, consumed, parsedValue, finalCurrDelta } }</code>。</div>
  <div class="throws"><strong>シミュレートされる異常：</strong> 負の <code>pprint</code>/<code>pscan</code> オフセットは <code>neg_offset</code>、<code>rprint</code> 超過は <code>overflow</code>、不正なスキャン入力は <code>invalid</code> / <code>end_of_file</code> を返します。</div>
</div>
</div>

<h2 id="verified-cpp26">6. コンパイル＆実行検証済み C++26 プログラム（実測ポインタ差分とファイル位置）</h2>
<p>下記のプログラムは <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行され、8 バイトの <code>basic_io_buffer</code> 上で実際の <code>obuffer_curr - obuffer_begin</code>、ファイルオフセット（<code>io_stream_seek_bytes</code>）、<code>pprint</code> のカーソル不変性、<code>rprint</code> 境界動作、および <code>scan</code> / <code>pscan</code> の正確な消費量を出力しています：</p>
<script type="text/x-code" data-lang="cpp" data-title="実測バッファポインタ・pprint 不変性・rprint トラップ・scan 消費量 (C++26)">
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;
namespace mnp = fast_io::mnp;

using tiny_obuf_traits = fast_io::basic_io_buffer_traits<
    fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_obuf_traits>;

static std::ptrdiff_t obuf_used(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_curr(ref) - fast_io::obuffer_begin(ref);
}

static std::ptrdiff_t obuf_cap(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_end(ref) - fast_io::obuffer_begin(ref);
}

int main()
{
    fast_io::native_file backing{fast_io::io_temp};
    {
        tiny_obuf ob{backing};
        io::println("init: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "ABC");
        io::println("after ABC: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "DEFG");
        io::println("after DEFG: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "HIJ");
        io::println("after HIJ (overflow flush): used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        ops::output_stream_buffer_flush(ob);
        io::println("after flush: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
    }

    char readback[16]{};
    ops::pread_all(backing, 0, readback, 10);
    io::println("disk_bytes=", std::string_view{readback, 10});

    fast_io::native_file pos_file{fast_io::io_temp};
    io::print(pos_file, "0123456789abcdef");
    ops::io_stream_seek_bytes(pos_file, 4, fast_io::seekdir::beg);
    auto sigma_before = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    auto end_off = io::pprint(pos_file, 10, "PATCH");
    auto sigma_after = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    char pos_buf[16]{};
    ops::pread_all(pos_file, 0, pos_buf, 16);
    io::println("pprint: sigma_before=", sigma_before, " sigma_after=", sigma_after,
                " end_off=", end_off, " file=", std::string_view{pos_buf, 16});

    char rbuf[12]{'#','#','#','#','#','#','#','#','#','#','#','#'};
    fast_io::oregion_view reg{rbuf, 12};
    auto r_ok = io::rprint(mnp::tx::atomic_record(reg), 2u, "OK=", 42);
    io::println("rprint ok: end=", r_ok, " mem=", std::string_view{rbuf, 12});
    bool atomic_threw = false;
    try { (void)io::rprint(mnp::tx::atomic_record(reg), 8u, "TOOLONG"); } catch (...) { atomic_threw = true; }
    io::println("rprint atomic overflow: threw=", atomic_threw, " mem=", std::string_view{rbuf, 12});
    bool raw_threw = false;
    try { (void)io::rprint(reg, 8u, "TOOLONG"); } catch (...) { raw_threw = true; }
    io::println("rprint raw overflow: threw=", raw_threw, " mem=", std::string_view{rbuf, 12});

    char const input_txt[] = "  429 next";
    fast_io::ibuffer_view ibv{input_txt, input_txt + 10};
    int parsed{};
    io::scan(ibv, parsed);
    auto ib_ref = ops::input_stream_ref(ibv);
    io::println("ibuffer scan: val=", parsed,
                " curr-begin=", fast_io::ibuffer_curr(ib_ref) - fast_io::ibuffer_begin(ib_ref),
                " rem=", std::string_view{fast_io::ibuffer_curr(ib_ref), fast_io::ibuffer_end(ib_ref)});

    fast_io::native_file scan_file{fast_io::io_temp};
    io::print(scan_file, std::string_view{input_txt, 10});
    ops::io_stream_seek_bytes(scan_file, 2, fast_io::seekdir::beg);
    int pval{};
    auto pend = io::pscan(scan_file, 0, pval);
    io::println("pscan: val=", pval, " next_off=", pend,
                " sigma_unchanged=", ops::io_stream_seek_bytes(scan_file, 0, fast_io::seekdir::cur));
}
</script>
<script type="text/x-code" data-lang="sh" data-title="実測 stdout (g++ 15.2 -std=c++26 -O2)">
init: used=0 cap=0 disk_pos=0
after ABC: used=3 cap=8 disk_pos=0
after DEFG: used=7 cap=8 disk_pos=0
after HIJ (overflow flush): used=3 cap=8 disk_pos=7
after flush: used=0 cap=8 disk_pos=10
disk_bytes=ABCDEFGHIJ
pprint: sigma_before=4 sigma_after=4 end_off=15 file=0123456789PATCHf
rprint ok: end=7 mem=##OK=42#####
rprint atomic overflow: threw=1 mem=##OK=42#####
rprint raw overflow: threw=1 mem=##OK=42#TOOL
ibuffer scan: val=429 curr-begin=5 rem= next
pscan: val=429 next_off=5 sigma_unchanged=2
</script>
`
});
