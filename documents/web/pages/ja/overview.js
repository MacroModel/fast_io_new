FIO.page('ja', 'overview', {
  title: 'fast_io ドキュメント',
  lead: '日常的なライブラリ利用者と拡張・内部実装開発者のために明確に整理された C++ I/O ドキュメント。',
  badges: [
    { text: 'C++20', kind: 'info' },
    { text: 'ヘッダーオンリー', kind: 'ok' }
  ],
  html: String.raw`
<div class="hero">
  <h1 class="hero-title">直接的で高速・明快な <span class="grad">fast_io</span> ドキュメント</h1>
  <p>ヘッダーオンリーの C++20 I/O ライブラリ。OS ハンドルを直接呼び出し、コンソール・ファイル・基準位置指定・メモリ領域・非同期・並列・トランザクション書込まで一貫して扱えます。</p>
  <div class="hero-actions">
    <a class="btn primary" href="#/quickstart">ユーザーガイドから始める →</a>
    <a class="btn" href="#/cdp-intro">開発者ドキュメントへ →</a>
  </div>
</div>

<div class="stats">
  <div class="stat"><b>ヘッダーオンリー</b><span>事前ビルドやリンク不要、include だけで利用可能</span></div>
  <div class="stat"><b>OS 直結</b><span>余計なグローバルロックや二重バッファを回避</span></div>
  <div class="stat"><b>統一された書き方</b><span>端末・ファイル・メモリ・文字列で共通の呼び出し</span></div>
</div>

<h2 id="entry">目的に合わせて入り口を選ぶ</h2>
<p>このサイトは 2 つのセクションに分かれています。ファイル読み書きや書式設定など普段のアプリ開発に使う場合は<strong>ユーザーガイド</strong>から、独自型の対応や内部設計を学びたい場合は<strong>開発者ドキュメント</strong>からご覧ください。</p>

<div class="entry-grid">
  <a class="entry-card" href="#/quickstart">
    <div class="ec-top"><span class="ec-badge">ユーザーガイド · 利用者向け</span></div>
    <div class="ec-title">fast_io を使ってアプリを書く</div>
    <p>ライブラリ内部のテンプレート機構を前提とせず、よく使う関数と具体的なタスクから順に学べます。</p>
    <ul>
      <li><code>io::println</code> と <code>io::scan</code> によるシンプルな標準入出力</li>
      <li><code>mnp::*</code> での進数・精度・幅指定と <code>concat_std</code> による文字列構築</li>
      <li>ファイル操作、基準位置アンカー付き <code>pprint</code>、メモリ領域ビュー</li>
      <li>用途に応じた非同期・並列処理と耐障害トランザクション書込</li>
    </ul>
    <span class="ec-cta">ユーザーガイドを開く (#/quickstart) →</span>
  </a>

  <a class="entry-card dev" href="#/cdp-intro">
    <div class="ec-top"><span class="ec-badge">開発者ドキュメント · 拡張・設計理解向け</span></div>
    <div class="ec-title">設計思想と拡張メカニズム</div>
    <p>内部動作の理解、独自構造体の出力・読取拡張、新しいデバイスやバックエンドの接続方法を知りたい方向けです。</p>
    <ul>
      <li>仮想関数に頼らないコンセプト駆動設計と 5 層ヘッダー構造</li>
      <li>コンセプト階層、コンパイル時ディスパッチ網、高速書式化経路</li>
      <li>独自の型や独自デバイスを追加する手順</li>
      <li>S·P·R モデル、6 層ファイルスタック、数値アルゴリズム・Lean 4 検証</li>
    </ul>
    <span class="ec-cta">開発者ドキュメントを開く (#/cdp-intro) →</span>
  </a>
</div>

<h2 id="hello">15 行で試す出力と文字列連結</h2>
<p>ホスト環境では標準文字列ヘッダーを <code>&lt;fast_io.h&gt;</code> より先にインクルードします。下の例は <code>g++ -std=c++26 -O2 -pthread</code> でコンパイル・実行確認済みです。</p>

<script type="text/x-code" data-lang="cpp" data-title="hello.cc">
#include <string>
#include <string_view>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name{"fast_io"};
	int year{2026};
	println("Hello, ", name, "! (", year, ")");
	auto text = fast_io::concat_std("lines=", 3, ", ready=true");
	println(text);
}
</script>

<script type="text/x-code" data-lang="text" data-title="実際の出力">
Hello, fast_io! (2026)
lines=3, ready=true
</script>

<h2 id="choose-path">やりたいことから直接探す</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>やりたいこと</th><th>おすすめページ</th><th>区分</th></tr></thead>
  <tbody>
    <tr><td>C++20 コンパイラ・CMake・インクルード設定を整える</td><td><a href="#/install">導入・コンパイラ・CMake</a></td><td>ユーザーガイド</td></tr>
    <tr><td>整数・16進数・小数・桁揃えを見やすく出力する</td><td><a href="#/tut-output">出力 (io::print)</a> · <a href="#/tut-format">書式修飾子 (mnp::*)</a></td><td>ユーザーガイド</td></tr>
    <tr><td>ファイルの先頭・現在位置・末尾基準で読み書きする</td><td><a href="#/tut-positioned">位置指定アクセスと基準位置</a> · <a href="#/memory-file-anim">アニメーション</a></td><td>ユーザーガイド</td></tr>
    <tr><td>修飾子や呼び出し例をブラウザ上で対話的に試す</td><td><a href="#/playground">I/O プレイグラウンド</a></td><td>ユーザーガイド</td></tr>
    <tr><td>コンパイル時ディスパッチや独自型拡張の仕組みを学ぶ</td><td><a href="#/cdp-intro">コンセプト駆動設計</a> · <a href="#/custom-types">独自型拡張</a></td><td>開発者ドキュメント</td></tr>
  </tbody>
</table>
</div>

<h2 id="basics">使い始める前に知っておきたい 4 点</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>よくある疑問</th><th>fast_io での扱い</th><th>参照ページ</th></tr></thead>
  <tbody>
    <tr><td>事前ビルドやリンクは必要ですか？</td><td>不要です。完全ヘッダーオンリーのため、<code>include/</code> をパスへ追加するだけで C++20 以降でコンパイルできます。</td><td><a href="#/install">導入・CMake</a></td></tr>
    <tr><td>なぜ <code>&lt;string&gt;</code> を先に include するのですか？</td><td>利用者が選んだ標準文字列ヘッダーだけを自動認識し、不要なヘッダー依存を増やさないためです。</td><td><a href="#/quickstart">クイックスタート</a></td></tr>
    <tr><td>なぜ <code>fast_io::concat_std</code> を使うのですか？</td><td>旧 <code>fast_io::concat</code> は非推奨であり、文字列結合には <code>concat_std</code> または <code>concat_fast_io</code> を使います。</td><td><a href="#/tut-strings">文字列連結</a></td></tr>
    <tr><td>入出力エラーはどう通知されますか？</td><td>I/O エラー時は <code>fast_io::error</code> を送出し、<code>io::scan</code> は成否を真偽値として検査することもできます。</td><td><a href="#/tut-input">入力の読み取り</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="platforms">対応コンパイラと動作環境</h2>
<p><code>fast_io</code> は C++20 以降向けに設計されており、Linux / Windows のホスト環境に加えて OS ランタイムを持たないフリースタンディング環境でも動作します。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>項目</th><th>推奨・対応環境</th><th>補足</th></tr></thead>
  <tbody>
    <tr><td>C++ 標準</td><td>C++20 以降</td><td>GCC <code>&ge; 15</code>、Clang <code>&ge; 21</code>、または MSVC を推奨</td></tr>
    <tr><td>動作環境</td><td>Linux・Windows（ホスト）および Freestanding</td><td>基本の書式化とメモリ領域操作はヒープや標準ランタイム不要</td></tr>
    <tr><td>ビルド方法</td><td>CMake <code>&ge; 3.15</code> またはインクルード指定のみ</td><td>ヘッダーオンリーのため <code>include/</code> を指定するだけで利用可能</td></tr>
  </tbody>
</table>
</div>

<h2 id="next-steps">推奨する読み進め方</h2>
<div class="grid-3">
  <a class="card link" href="#/tut-output">
    <h4>1. 入出力と書式設定</h4>
    <p><code>println</code>・<code>scan</code> と <code>mnp::hex</code> / <code>fixed</code> / <code>width</code> で、書式状態を残さず出力できます。</p>
  </a>
  <a class="card link" href="#/tut-files">
    <h4>2. ファイル・基準位置・領域</h4>
    <p>ファイルを開き、<code>mnp::beg</code>/<code>cur</code>/<code>end</code> 基準位置やメモリビューで任意箇所を安全に更新します。</p>
  </a>
  <a class="card link" href="#/tut-async">
    <h4>3. 非同期・並列・Tx</h4>
    <p><code>mnp::async</code>・<code>mnp::parallel</code>・<code>mnp::tx::durable</code> を引数へ添えるだけで高機能化できます。</p>
  </a>
</div>
<ol class="steps">
  <li><strong>開発環境の確認：</strong><a href="#/install">導入・CMake</a> を確認し、<a href="#/quickstart">クイックスタート</a> を動かします（既存コードからの移行は <a href="#/migrating">移行ガイド</a> を参照）。</li>
  <li><strong>日常的なテキスト入出力を習得：</strong><a href="#/tut-output">出力</a>、<a href="#/tut-input">入力</a>、<a href="#/tut-format">mnp::* 書式</a>、<a href="#/tut-strings">文字列連結</a> の順に読みます。</li>
  <li><strong>ファイル・メモリ・応用機能へ：</strong><a href="#/tut-files">ファイル操作</a> と <a href="#/tut-positioned">位置指定と基準位置</a> に続き、必要に応じて <a href="#/tut-async">非同期</a>・<a href="#/tut-parallel">並列</a>・<a href="#/tut-transactions">トランザクション</a> を参照してください。</li>
  <li><strong>内部設計を知りたくなったら：</strong>左サイドバー上部の切替タブで「開発者ドキュメント」へいつでも切り替えられます。</li>
</ol>
`
});
