FIO.page('ja', 'dsal', {
  title: 'DSAL コンテナ',
  lead: '重い STL ヘッダを引き込まずに、フリースタンディングとホスト環境の両方で fast_io::vector、string、array、deque、list、span、index_span をそのまま利用します。',
  badges: [
    { text: '<fast_io_dsal/*.h>', kind: 'info' },
    { text: 'フリースタンディング対応', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 利用できる DSAL コンテナヘッダ</h2>
<p><code>fast_io</code> の Data Structure Abstraction Layer（DSAL）は、<code>&lt;fast_io_dsal/*.h&gt;</code> 配下に高速コンパイル・軽量なコンテナ群を提供します。カーネルや組み込み向けフリースタンディング環境から通常の C++20/26 ホストアプリまで同一コードで使えます。数千行におよぶロケール・イテレータデバッグ・例外関連コードを連鎖的に読み込む標準ライブラリコンテナと異なり、各 DSAL ヘッダはそのコンテナ単体に必要な最小実装だけを含みます:</p>
<ul>
  <li><strong>文字列とビュー</strong>: <code>&lt;fast_io_dsal/string.h&gt;</code>（<code>fast_io::string</code>、<code>u8string</code>、<code>u16string</code>、<code>u32string</code>、<code>wstring</code>）および <code>&lt;fast_io_dsal/string_view.h&gt;</code>（<code>fast_io::string_view</code>、<code>fast_io::cstring_view</code>）。</li>
  <li><strong>シーケンスコンテナ</strong>: <code>&lt;fast_io_dsal/vector.h&gt;</code>（<code>fast_io::vector&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/array.h&gt;</code>（<code>fast_io::array&lt;T, N&gt;</code>）、<code>&lt;fast_io_dsal/deque.h&gt;</code>（<code>fast_io::deque&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/list.h&gt;</code>（<code>fast_io::list&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/forward_list.h&gt;</code>。</li>
  <li><strong>非所有スライス</strong>: <code>&lt;fast_io_dsal/span.h&gt;</code>（<code>fast_io::span&lt;T&gt;</code>）と固定長境界検査付きの <code>&lt;fast_io_dsal/index_span.h&gt;</code>（<code>fast_io::index_span&lt;T, N&gt;</code>）。</li>
  <li><strong>アダプタとユーティリティ</strong>: <code>&lt;fast_io_dsal/stack.h&gt;</code>、<code>&lt;fast_io_dsal/queue.h&gt;</code>、<code>&lt;fast_io_dsal/priority_queue.h&gt;</code>、<code>&lt;fast_io_dsal/bitvec.h&gt;</code>、<code>&lt;fast_io_dsal/tuple.h&gt;</code>、<code>&lt;fast_io_dsal/str_btree_set.h&gt;</code>。</li>
</ul>
<p>動的メモリ確保を行うすべてのコンテナには、マルチスレッド環境で競合を抑えられるスレッドローカルキャッシュ（TLC）アロケータ版が <code>fast_io::tlc::*</code>（例: <code>fast_io::tlc::vector</code>、<code>fast_io::tlc::string</code>）として用意されています。</p>

<h2 id="construction-printing">2. 構築と fast_io による直接出力</h2>
<p><code>fast_io::string</code>、<code>fast_io::string_view</code>、<code>fast_io::cstring_view</code> はそのまま <code>fast_io::io::print</code> / <code>io::println</code> へ渡して出力できます。また <code>fast_io::concat_fast_io(args...)</code> を使うと、<code>&lt;string&gt;</code> を一切インクルードせずに必要サイズを一発確保した <code>fast_io::string</code> を生成できます。</p>
<p>シーケンスコンテナやスパン（<code>vector</code>、<code>array</code>、<code>deque</code>、<code>list</code>、<code>span</code>、<code>index_span</code>）を一覧出力するには、レンジビュー用マニピュレータ <code>fast_io::mnp::rgvw(container, separator)</code> を渡すだけで 1 パスで区切り文字付きフォーマットが完了します。</p>

<h3 id="api-dsal">主要型とパラメータ</h3>
<table class="params">
  <thead><tr><th>型 / ヘルパー</th><th>パラメータ</th><th>意味と利用ルール</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::concat_fast_io(args...)</code></td>
      <td><code>args...</code></td>
      <td>出力可能な値を 1 回の確保で <code>fast_io::string</code> へ連結します。非推奨の <code>concat</code> ではなく <code>concat_fast_io</code> または <code>concat_std</code> を使ってください。</td>
    </tr>
    <tr>
      <td><code>fast_io::string_view(ptr, len)</code></td>
      <td><code>ptr, len</code></td>
      <td>文字ポインタと文字数（<code>fast_io::string</code> から作る場合は <code>str.data(), str.size()</code> を明示的に渡します）。</td>
    </tr>
    <tr>
      <td><code>fast_io::span&lt;T&gt;(ptr, count)</code></td>
      <td><code>ptr, count</code></td>
      <td>連続領域へのポインタと要素数。部分参照 <code>.subspan(offset, count)</code> に対応します。</td>
    </tr>
    <tr>
      <td><code>fast_io::index_span&lt;T, N&gt;(from_range, rng)</code></td>
      <td><code>fast_io::freestanding::from_range, rng</code></td>
      <td>少なくとも <code>N</code> 要素を持つ連続入力範囲。要素数が不足している場合は例外またはトラップを発生させます。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::rgvw(rng, sep)</code></td>
      <td><code>rng, sep</code></td>
      <td>任意の反復可能コンテナ／span と要素間区切り文字列（末尾には区切りを出しません）。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. コンパイル検証済み完全コード（C++26）</h2>
<p><code>concat_fast_io</code> による文字列構築から <code>vector</code>、<code>array</code>、<code>deque</code>、<code>list</code> の操作、<code>span</code> と <code>index_span</code> によるスライス、そして <code>io::println</code> による直接出力までをまとめたプログラムです:</p>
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
<p><code>g++ -std=c++26 -O2 -I include -pthread dsal_demo.cc</code> でコンパイルしローカル実行した結果:</p>
<pre><code>title=DSAL-2026 vw=DSAL-2026
vec=10, 20, 30, 40
arr=7, 8, 9
deq=1, 2, 3
lst=100, 200
span=10|20|30|40 idx_span=20|30</code></pre>

<h2 id="pitfalls">4. よくある落とし穴</h2>
<ul>
  <li><strong><code>fast_io::string</code> からの <code>fast_io::string_view</code> 構築</strong>: <code>{str}</code> のように直接波括弧初期化するのではなく、<code>(str.data(), str.size())</code> または <code>fast_io::freestanding::from_range</code> を使ってください。</li>
  <li><strong>STL 文字列ヘッダを併用する場合のインクルード順</strong>: 同じ翻訳単位で <code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> と <code>&lt;fast_io.h&gt;</code> の両方を使う際は、必ず STL 文字列ヘッダを先に置いてください。</li>
  <li><strong><code>index_span</code> はタグ付き構築が必要</strong>: <code>std::span</code> と違い、<code>fast_io::index_span&lt;T, N&gt;</code> には境界検査付きの <code>(fast_io::freestanding::from_range, rng)</code> か無検査版の <code>(fast_io::index_unchecked, ptr)</code> を明示します。</li>
</ul>

<div class="callout note">
  <strong>内部実装を知りたい方へ</strong> <a href="#/to-concat">変換と文字列連結</a> および <a href="#/architecture">アーキテクチャ概要</a> で、DSAL がいかにして STL への推移的依存を絶っているかを確認できます。
</div>
`
});
