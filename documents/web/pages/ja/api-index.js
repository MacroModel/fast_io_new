FIO.page('ja', 'api-index', {
  title: '公開 API 完全索引',
  lead: 'fast_io の C++20 モジュールエクスポート分割ファイルから自動抽出された 1,399 件の公開関数・マニピュレータ・実行指示子・コンセプト・CPO フック・型の検索可能リファレンスです。',
  badges: [
    { kind: 'accent', text: '1,399 シンボル' },
    { kind: 'info', text: '23 個の .inc 分割' },
    { kind: 'ok', text: '自動生成' }
  ],
  html: String.raw`
<h2 id="interactive-explorer">1. インタラクティブ API エクスプローラ</h2>
<p>下記の検索可能テーブルは <a class="src" data-src="documents/web/tools/gen-api-index.mjs" data-line="1">gen-api-index.mjs</a> が <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">share/fast_io/fast_io_inc/</a> 以下のモジュールエクスポート定義から直接抽出した全 <code>1,399</code> シンボルを読み込みます。シンボル名部分一致・種別（<code>function</code> / <code>manip</code> / <code>concept</code> / <code>cpo</code> / <code>type</code> / <code>alias</code>）・名前空間で絞り込み、各解説ページへ直接移動できます：</p>
<div class="fio-widget" data-widget="api-index" data-config='{}'></div>

<h2 id="pre-filtered-print">2. プリセット絞り込み例：<code>print</code> 系出力シンボル</h2>
<p><code>data-config='{"q":"print"}'</code>（および任意の <code>kind</code> / <code>ns</code>）を指定することで、次のように特定の操作群（<code>print</code>・<code>pprint</code>・<code>rprint</code>・<code>print_reserve_size</code> 等）へ初期フォーカスを当てることもできます：</p>
<div class="fio-widget" data-widget="api-index" data-config='{"q":"print"}'></div>

<h2 id="generation-pipeline">3. 自動抽出と種別判定パイプライン</h2>
<ol class="steps">
  <li><strong>.inc 分割ファイル走査</strong>：<code>gen-api-index.mjs</code> が <code>share/fast_io/fast_io_inc/</code> 内の全 <code>23</code> ファイルを走査し、<code>using ::fast_io::...</code> 宣言とファイル名・行番号を収集します。</li>
  <li><strong>コンセプト／CPO 照合</strong>：<code>data/concepts.js</code> と照合することで、コンセプト（146 件）および ADL カスタマイゼーション点（83 件）を関数（247 件）・マニピュレータ（151 件）・型/テンプレート（767 件）・別名（5 件）と正確に分類します。</li>
  <li><strong>ドキュメントページ割当て</strong>：すべてのエクスポート項目を全 48 ページの該当章へ紐付け、完全にオフライン動作する <code>data/api.js</code> を生成します（未割当 0 件）。</li>
</ol>

<h2 id="module-partitions">4. モジュール分割 <code>.inc</code> グループ一覧</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>パーティション</th><th>ファイル群</th><th>公開される機能・主要シンボル</th><th>関連ページ</th></tr></thead>
  <tbody>
    <tr><td><code>core</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">core.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/core/allocation.inc" data-line="1">allocation.inc</a></td><td>フリースタンディング演算、<code>io_reserve_type</code>、<code>mnp::*</code> 代数、<code>parallel::*</code>、<code>mnp::tx::*</code>、アロケータ、<code>parse_code</code>。</td><td><a href="#/manipulators">マニピュレータ</a>、<a href="#/custom-types">独自型適合</a>、<a href="#/parallel">マルチスレッド</a></td></tr>
    <tr><td><code>freestanding</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/freestanding.inc" data-line="1">freestanding.inc</a></td><td>バッファビュー（<code>ibuffer_view</code> 等）、領域ビュー（<code>basic_*region_view</code>）、トランスコーダ、<code>fast_io::tx::write_batch</code>。</td><td><a href="#/region">Region (R)</a>、<a href="#/tx-batch">WAL バッチ</a>、<a href="#/transcode">文字コード変換</a></td></tr>
    <tr><td><code>io</code> &amp; <code>io_buffer</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="1">io.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/io_buffer.inc" data-line="1">io_buffer.inc</a></td><td>高水準ファサード（<code>print</code>/<code>pprint</code>/<code>rprint</code>/<code>scan</code>/<code>to</code>/<code>concat_fast_io</code>/<code>transmit</code>）、<code>mnp::async</code>、<code>basic_io_buffer</code>、<code>ibuf_file</code>、<code>obuf_file</code>。</td><td><a href="#/print">print</a>、<a href="#/scan">scan</a>、<a href="#/to-concat">to &amp; concat</a>、<a href="#/transmit">transmit</a>、<a href="#/buffers">バッファ</a></td></tr>
    <tr><td><code>hosted</code> &amp; <code>host/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/hosted.inc" data-line="1">hosted.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/posix.inc" data-line="1">posix.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/win32.inc" data-line="1">win32.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/nt.inc" data-line="1">nt.inc</a></td><td>OS ハンドル、POSIX/Win32/NT オブザーバ、ディレクトリ API、ローダー、<code>establish_file_region</code>、並列パイプライン記述子、非同期スケジューラ。</td><td><a href="#/device-layers">デバイス階層</a>、<a href="#/tut-files">ファイルとローダー</a>、<a href="#/async-backends">非同期バックエンド</a></td></tr>
    <tr><td><code>device</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/device.inc" data-line="1">device.inc</a></td><td>具象デバイス型：<code>native_file</code>・<code>native_pipe</code>・<code>native_socket_file</code>・<code>dir_file</code>・標準入出力。</td><td><a href="#/tut-files">ファイル</a>、<a href="#/net-ipc">ネットワーク・IPC</a></td></tr>
    <tr><td><code>crypto</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/crypto.inc" data-line="1">crypto.inc</a></td><td><code>sha1</code>・<code>sha256</code>・<code>sha512</code>・<code>md5</code>・<code>blake3</code>・<code>hmac</code>・AES-GCM/CTR・<code>hash_digest</code>・<code>native_hash_file</code>。</td><td><a href="#/crypto">暗号・ハッシュ</a></td></tr>
    <tr><td><code>dsal/*</code></td><td><code>array</code>, <code>list</code>, <code>queue</code>, <code>stack</code>, <code>string</code>, <code>string_view</code>, <code>tuple</code>, <code>vector</code> <code>.inc</code></td><td>データ構造抽象レイヤ（<code>fast_io::vector</code>・<code>fast_io::string</code>・<code>fast_io::deque</code>）および <code>concat_fast_io</code>。</td><td><a href="#/dsal">DSAL コンテナ</a></td></tr>
    <tr><td><code>legacy/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/legacy/c.inc" data-line="1">c.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/legacy/filebuf.inc" data-line="1">filebuf.inc</a></td><td><code>c_file</code>・<code>c_io_observer</code>・<code>filebuf_file</code>・<code>filebuf_io_observer</code>・旧ストリーム互換相互運用。</td><td><a href="#/legacy">従来 API 連携</a>、<a href="#/migrating">移行ガイド</a></td></tr>
    <tr><td><code>detail</code> &amp; <code>intrinsics</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/detail.inc" data-line="1">detail.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/intrinsics.inc" data-line="1">intrinsics.inc</a></td><td>コンパイラ組込み命令（<code>byte_swap</code> 等）・低レベルシステムコールラッパ・数値基本演算。</td><td><a href="#/numeric">数値アルゴリズム</a>、<a href="#/header-map">ヘッダ構成図</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="config-reference">5. ウィジェット <code>data-config</code> パラメータ仕様</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// ウィジェット埋め込み時の設定キー仕様:
// <div class="fio-widget" data-widget="api-index" data-config='{"q":"...","kind":"...","ns":"..."}'></div>
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td><code>q</code></td><td><code>string</code></td><td>シンボル名 <code>n</code>・名前空間 <code>ns</code>・<code>.inc</code> ファイル名に対する大文字小文字不問の部分一致フィルタ。</td><td><code>""</code>（初期状態では先頭 180 行を表示し、「すべて表示」ボタンで全件展開可）。</td></tr>
      <tr><td><code>kind</code></td><td><code>string</code></td><td><code>"all"</code>・<code>"function"</code>・<code>"manip"</code>・<code>"concept"</code>・<code>"cpo"</code>・<code>"type"</code>・<code>"alias"</code> のいずれか。</td><td><code>"all"</code>。</td></tr>
      <tr><td><code>ns</code></td><td><code>string</code></td><td>厳密な名前空間（例：<code>"fast_io::io"</code>・<code>"fast_io::manipulators"</code>）または <code>"all"</code>。</td><td><code>"all"</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>出力：</strong>オフラインの <code>data/api.js</code> から即時描画される絞り込みテーブル（外部通信ゼロ）。</div>
  <div class="throws"><strong>更新手順：</strong><code>share/fast_io/fast_io_inc/</code> にシンボルを追加した際は <code>node documents/web/tools/gen-api-index.mjs</code> を再実行してください。</div>
</div>
</div>
`
});
