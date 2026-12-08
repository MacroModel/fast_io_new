FIO.page('ja', 'glossary', {
  title: '用語集',
  lead: 'fast_io の主要用語 100 項目をロケール順（アルファベット・五十音順）にまとめた索引です。日常的な入出力、ファイル、マニピュレータ、文字列変換、位置・領域 I/O と [Dev] 内部用語への案内を含みます。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: '100 用語', kind: 'info' }
  ],
  html: String.raw`
<h2 id="quick-jump">1. よく使う基本用語クイックジャンプ</h2>
<div class="callout tip">
  <p class="callout-title">バッジの見方と並び順</p>
  <p><strong>ガイド</strong> バッジは日常利用の API・用語で、対応チュートリアルへリンクします。<strong>[Dev]</strong> バッジは内部設計用語を平易に要約し、開発者ドキュメントへ案内します。一覧は各言語の照合規則でソートされています。</p>
</div>
<p><code>fast_io</code> を初めて使う場合は、まず次の頻出項目から確認すると全体像がつかみやすくなります：</p>
<p style="display:flex;flex-wrap:wrap;gap:8px;line-height:1.9"><a class="badge ok" href="#/glossary/term-print">io::print / println</a> <a class="badge ok" href="#/glossary/term-scan">io::scan</a> <a class="badge ok" href="#/glossary/term-manipulator">mnp::*</a> <a class="badge ok" href="#/glossary/term-obuf-file">obuf_file / ibuf_file</a> <a class="badge ok" href="#/glossary/term-native-file">native_file</a> <a class="badge ok" href="#/glossary/term-open-mode">open_mode</a> <a class="badge ok" href="#/glossary/term-concat-std">concat_std / concat_fast_io</a> <a class="badge ok" href="#/glossary/term-to">io::to / inplace_to</a> <a class="badge ok" href="#/glossary/term-error">fast_io::error</a> <a class="badge ok" href="#/glossary/term-parse-by-scan">io::parse_by_scan</a> <a class="badge ok" href="#/glossary/term-positioned-io">pprint / pscan</a> <a class="badge ok" href="#/glossary/term-region-io">rprint / rscan</a> <a class="badge ok" href="#/glossary/term-anchor">seek_beg / cur / end</a> <a class="badge ok" href="#/glossary/term-transmit">io::transmit</a></p>

<h2 id="alphabetical-terms">2. 用語一覧（ロケール順）</h2>
<dl class="defs">
  <dt id="term-dev-to-concat-impl">2 パス厳密サイズ文字列構築 <span class="badge info">[Dev]</span></dt>
  <dd><code>concat_std</code> が事前に正確な総長を算出して 1 回の領域確保で書き込む仕組みと、<code>io::to</code> の <code>constexpr</code> 実行構造です。 <a href="#/to-concat">関連ページ： to-concat</a></dd>
  <dt id="term-layer-cast">6 層ファイル階層 <span class="badge ok">ガイド</span></dt>
  <dd><code>wine_file</code> → <code>nt_file</code> → <code>win32_file</code> → <code>posix_file</code> → <code>c_file</code> → <code>filebuf_file</code> の 6 層構造。上層へはムーブで所有権を移し、下層へは <code>*_io_observer</code> へ <code>static_cast</code> して参照します。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-dev-adl">ADL カスタマイズポイント（<code>print_define</code> / <code>scan_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>実引数依存の名前探索（ADL）を利用し、自作型と同じ名前空間にフックを定義して印刷・スキャンへ参加する仕組みです。 <a href="#/custom-types">関連ページ： custom-types</a></dd>
  <dt id="term-c-stdin">C 標準ストリームラッパー（<code>c_stdin</code> / <code>wc_stdout</code>） <span class="badge ok">ガイド</span></dt>
  <dd>C の <code>stdin</code>/<code>stdout</code>/<code>stderr</code> を狭文字・ワイド文字（<code>wc_stdout()</code>）・UTF-8 で直接扱うゼロオーバーヘッドのラッパーです。 <a href="#/legacy">関連ページ： legacy</a></dd>
  <dt id="term-modules">C++20 モジュール（<code>share/fast_io/</code>） <span class="badge ok">ガイド</span></dt>
  <dd><code>share/fast_io/</code> 配下に配置された C++20 モジュール定義群で、<code>fast_io::fpos</code> や <code>seek_beg</code>/<code>cur</code>/<code>end</code> 等をエクスポートします。 <a href="#/install">関連ページ： install</a></dd>
  <dt id="term-dev-cpo-network">CPO フォールバック／ディスパッチ網 <span class="badge info">[Dev]</span></dt>
  <dd>上位 API 呼び出しをデバイスが実装する最速の下位プリミティブ（直接バッファ書込・スキャッタ書込等）へ自動変換する経路網です。 <a href="#/cpo-network">関連ページ： cpo-network</a></dd>
  <dt id="term-dsal">DSAL（<code>fast_io::dsal</code>） <span class="badge ok">ガイド</span></dt>
  <dd>フリースタンディング環境でも利用可能なデータ構造群（<code>fast_io::vector</code>、<code>fast_io::string</code>、<code>fast_io::deque</code> など）です。 <a href="#/dsal">関連ページ： dsal</a></dd>
  <dt id="term-c-file"><code>fast_io::c_file</code> <span class="badge ok">ガイド</span></dt>
  <dd>C 標準の <code>FILE*</code> を管理し、内部バッファへ直接高速アクセスできるラッパーです（<code>c_file_unlocked</code> / <code>c_io_observer</code> を含む）。 <a href="#/legacy">関連ページ： legacy</a></dd>
  <dt id="term-concat-fast-io"><code>fast_io::concat_fast_io</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>&lt;fast_io_dsal/string.h&gt;</code> の <code>fast_io::string</code> を正確な事前サイズ計算で構築し、空白をすべて保持します。非推奨の <code>concat</code> の代わりにこちらか <code>concat_std</code> を使用してください。 <a href="#/tut-strings">関連ページ： tut-strings</a></dd>
  <dt id="term-concat-std"><code>fast_io::concat_std</code> / <code>concatln_std</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>&lt;string&gt;</code> を先にインクルードした状態で <code>std::string</code> を 1 回の領域確保で構築し、空白や改行をそのまま保持します（<code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 版あり）。 <a href="#/tut-strings">関連ページ： tut-strings</a></dd>
  <dt id="term-error"><code>fast_io::error</code> <span class="badge ok">ガイド</span></dt>
  <dd>I/O やスキャン失敗時に送出される軽量な例外型です。文字列割り当てなしで <code>io::perrln(e)</code> により出力でき、<code>fast_io::parse_code</code> と直接比較できます。 <a href="#/quickstart">関連ページ： quickstart</a></dd>
  <dt id="term-fpos"><code>fast_io::fpos</code> / <code>mnp::fpos</code> <span class="badge ok">ガイド</span></dt>
  <dd>オフセット値と <code>seekdir</code> アンカーを組み合わせた座標型で、<code>pprint</code> や <code>pscan</code> などの位置指定 I/O で使用します。 <a href="#/tut-positioned">関連ページ： tut-positioned</a></dd>
  <dt id="term-ibuf-file"><code>fast_io::ibuf_file</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>native_file</code> に自動入力バッファを備えた読み込み専用ファイル型で、<code>io::scan</code> による順次スキャンに最適です。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-io-temp"><code>fast_io::io_temp</code> <span class="badge ok">ガイド</span></dt>
  <dd>OS が管理する匿名の一時ファイル（<code>io_temp()</code>）を作成し、読み書き後に破棄されると自動的に回収されます。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-inplace-to"><code>fast_io::io::inplace_to</code> <span class="badge ok">ガイド</span></dt>
  <dd>既存の可変変数やスキャン補助オブジェクト（事前確保済み <code>std::string</code> など）をその場で上書きし、ループ内のヒープ再割り当てを防ぎます。 <a href="#/tut-strings">関連ページ： tut-strings</a></dd>
  <dt id="term-to"><code>fast_io::io::to&lt;T&gt;</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>constexpr</code> 対応の値変換関数（<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code> あり）。<code>io::to&lt;std::string&gt;</code> は空白で止まるため、文字列連結には必ず <code>concat_std</code> を使ってください。 <a href="#/tut-strings">関連ページ： tut-strings</a></dd>
  <dt id="term-iobuf-file"><code>fast_io::iobuf_file</code> <span class="badge ok">ガイド</span></dt>
  <dd>入力バッファと出力バッファの両方を備えた双方向バッファ付きファイルです。 <a href="#/buffers">関連ページ： buffers</a></dd>
  <dt id="term-native-file"><code>fast_io::native_file</code> <span class="badge ok">ガイド</span></dt>
  <dd>POSIX の <code>posix_file</code> や Windows の <code>win32_file</code> 等を表す非バッファ化ネイティブファイル型で、C stdio を経由せず直接システムコールを呼びます。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-obuf-file"><code>fast_io::obuf_file</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>native_file</code> に書き込みバッファを組み合わせたファイル型。バッファが満杯になるか <code>io::flush</code> またはデストラクタ時に書き出します。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-open-mode"><code>fast_io::open_mode</code> <span class="badge ok">ガイド</span></dt>
  <dd>ファイル開閉モードを指定する型安全なビットフラグ（<code>in</code>、<code>out</code>、<code>app</code>、<code>trunc</code>、<code>creat</code>、<code>excl</code>、<code>sync</code>、<code>direct</code>、<code>noreplace</code>）です。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-parse-code"><code>fast_io::parse_code</code> <span class="badge ok">ガイド</span></dt>
  <dd>解析結果を表す列挙型（<code>ok</code>、<code>end_of_file</code>、<code>invalid</code>、<code>overflow</code>、<code>partial</code>）。<code>parse_by_scan</code> の結果や捕捉した <code>fast_io::error</code> との比較に使います。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-posix-file"><code>fast_io::posix_file</code> <span class="badge ok">ガイド</span></dt>
  <dd>POSIX ファイル記述子（<code>int fd</code>）を所有し、<code>read</code> / <code>write</code> / <code>pread</code> / <code>pwrite</code> を直接呼び出すクラスです。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-debug-print"><code>io::debug_print</code> / <code>io::debug_println</code> <span class="badge ok">ガイド</span></dt>
  <dd>デバッグビルド用の診断出力です。<code>FAST_IO_DISABLE_DEBUG_PRINT</code> を定義するとコンパイル時に完全に無効化（ゼロコスト）されます。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-flush"><code>io::flush</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>obuf_file</code> などのユーザ空間バッファに残っている未送信データを、デバイスを閉じずに下位 OS デバイスへ即座に書き出します。 <a href="#/buffers">関連ページ： buffers</a></dd>
  <dt id="term-panic"><code>io::panic</code> / <code>io::panicln</code> <span class="badge ok">ガイド</span></dt>
  <dd>バッファを介さず標準エラーへ致命的なメッセージを出力し、そのまま即座にプロセスを終了させます。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-parse-by-scan"><code>io::parse_by_scan</code> <span class="badge ok">ガイド</span></dt>
  <dd>例外を投げずに連続メモリから値を解析し、<code>{iter, code}</code>（<code>fast_io::parse_code</code>）を返す非例外スキャナです。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-perr"><code>io::perr</code> / <code>io::perrln</code> <span class="badge ok">ガイド</span></dt>
  <dd>バッファを介さず標準エラー <code>fast_io::err()</code> へ直接書き出し、出力バッファに依存せずエラーを即座に表示します。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-pfill-rfill"><code>io::pfill</code> / <code>io::rfill</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>Pos</code> または <code>(off, anchor)</code> を使って位置指定（<code>pfill</code>）や領域内（<code>rfill</code>）を反復パターンで埋めます。 <a href="#/tut-positioned">関連ページ： tut-positioned</a></dd>
  <dt id="term-print"><code>io::print</code> / <code>io::println</code> <span class="badge ok">ガイド</span></dt>
  <dd>型安全な可変長出力関数です。出力先デバイスまたは既定の <code>fast_io::out()</code> へ高速に書き込み、<code>println</code> は末尾に改行を付けます。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-ptranscode-rtranscode"><code>io::ptranscode</code> / <code>io::rtranscode</code> <span class="badge ok">ガイド</span></dt>
  <dd>入出力の双方で位置指定（<code>Pos</code>）または領域座標を取りながら文字コード変換を行う関数群です。 <a href="#/transcode">関連ページ： transcode</a></dd>
  <dt id="term-scan"><code>io::scan</code> <span class="badge ok">ガイド</span></dt>
  <dd>主要な型安全入力スキャナです。先頭の空白を読み飛ばして変数や補助型へ格納し、EOF や構文不正時は <code>fast_io::error</code> を送出します。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-transmit"><code>io::transmit</code> / <code>sptransmit</code> / <code>srtransmit</code> <span class="badge ok">ガイド</span></dt>
  <dd>ストリーム間・位置指定・領域指定で直接データ転送を行い、対応環境では OS のゼロコピー経路を自動選択します。 <a href="#/tut-copy">関連ページ： tut-copy</a></dd>
  <dt id="term-dev-formal">Lean 4 形式検証 <span class="badge info">[Dev]</span></dt>
  <dd>バッファ安全性・数値丸め境界・コンセプト階層の整合性を Lean 4 で機械検証した形式仕様群です。 <a href="#/formal-overview">関連ページ： formal-overview</a></dd>
  <dt id="term-bin"><code>mnp::bin</code> / <code>mnp::bin0b</code> <span class="badge ok">ガイド</span></dt>
  <dd>2進数整数フォーマット用マニピュレータ。<code>mnp::bin(n)</code> はプレフィックスなし、<code>mnp::bin0b(n)</code> は <code>0b</code> 付きで出力します。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-boolalpha"><code>mnp::boolalpha</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>bool</code> 値を既定の <code>1</code> / <code>0</code> ではなく <code>true</code> / <code>false</code> として出力します。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-chvw"><code>mnp::chvw</code> <span class="badge ok">ガイド</span></dt>
  <dd>文字や整数値を数値としてではなく、1 文字の文字コードそのままとして出力させるマニピュレータです。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-cond"><code>mnp::cond</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>mnp::cond(flag, a, b)</code> の形で、2 つの引数の型が異なっていても条件に応じて片方をそのまま出力できます。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-hex"><code>mnp::hex</code> / <code>hex0x</code> / <code>hexupper</code> <span class="badge ok">ガイド</span></dt>
  <dd>16 進および任意基数（2〜36）フォーマット用マニピュレータ（<code>hex</code>、<code>hex0x</code>、<code>hexupper</code>、<code>base&lt;bs, shbase&gt;</code> / <code>baseupper</code>）。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-hex-get"><code>mnp::hex_get</code> / <code>mnp::hex0x_get</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>io::scan</code> や <code>io::inplace_to</code> でプレフィックスなし 16 進数（<code>hex_get</code>）や <code>0x</code> 付き 16 進数（<code>hex0x_get</code>）を読み取る入力マニピュレータです。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-line-get"><code>mnp::line_get</code> / <code>mnp::whole_get</code> <span class="badge ok">ガイド</span></dt>
  <dd>空白文字を保持する入力マニピュレータ。<code>line_get(str)</code> は改行まで 1 行全体を読み、<code>whole_get(str)</code> は EOF までの残りすべてを読み込みます。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-oct"><code>mnp::oct</code> / <code>mnp::oct0o</code> / <code>mnp::oct0</code> <span class="badge ok">ガイド</span></dt>
  <dd>8 進数出力マニピュレータ。接頭辞なし（<code>oct</code>）、<code>0o</code> 付き（<code>oct0o</code>）、先頭 <code>0</code>（<code>oct0</code>）を選べます。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-strvw"><code>mnp::os_c_str</code> / <code>mnp::strvw</code> <span class="badge ok">ガイド</span></dt>
  <dd>NUL 終端 C 文字列ポインタ（<code>os_c_str(ptr)</code>）や反復子範囲（<code>strvw(beg, end)</code>）を明示的に文字列として出力するラッパーです。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-pointervw"><code>mnp::pointervw</code> / <code>mnp::addrvw</code> <span class="badge ok">ガイド</span></dt>
  <dd>ポインタ（<code>pointervw(p)</code>）や整数アドレス（<code>addrvw(val)</code>）を誤って文字列として扱わず、固定幅の <code>0x...</code> 形式で出力します。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-barriers"><code>pcommit_batch</code> / <code>rcommit_batch</code> <span class="badge ok">ガイド</span></dt>
  <dd>位置指定や領域座標とともに複数更新を一括書き込み・コミットするバッチ操作です。 <a href="#/tut-transactions">関連ページ： tut-transactions</a></dd>
  <dt id="term-persist-region"><code>persist_region</code> / <code>tx::sync_range</code> <span class="badge ok">ガイド</span></dt>
  <dd>指定された範囲・領域のダーティページを不揮発ストレージへ確実に同期する範囲永続化プリミティブです。 <a href="#/tut-transactions">関連ページ： tut-transactions</a></dd>
  <dt id="term-posix-error">POSIX / Win32 エラーコード <span class="badge ok">ガイド</span></dt>
  <dd><code>fast_io::error</code> 内にネイティブの POSIX <code>errno</code> や Win32/NT エラーコードを保持し、<code>std::system_error</code> なしで診断メッセージを出力します。 <a href="#/quickstart">関連ページ： quickstart</a></dd>
  <dt id="term-cxx-stream-interop"><code>std::streambuf</code> 連携（<code>filebuf_file</code>） <span class="badge ok">ガイド</span></dt>
  <dd>6 層ファイル構造の最上位にあり、既存の <code>&lt;iostream&gt;</code> や <code>std::filebuf</code> とハンドルを開き直さずに相互変換できます。 <a href="#/legacy">関連ページ： legacy</a></dd>
  <dt id="term-subregion"><code>subregion</code> <span class="badge ok">ガイド</span></dt>
  <dd>既存の領域デバイスから境界付きの部分領域を切り出すメンバ関数です（<code>subregion(pos, len)</code> など）。 <a href="#/tut-positioned">関連ページ： tut-positioned</a></dd>
  <dt id="term-atomic-pwrite"><code>tx::atomic_pwrite_all_bytes</code> / <code>tx::atomic_rwrite_all_bytes</code> <span class="badge ok">ガイド</span></dt>
  <dd><code>Pos</code> または <code>(off, anchor)</code> を受け取り、位置・領域単位でバイト列を堅牢に書き込むトランザクション補助関数です（<code>rwrite</code> は領域制約に準拠）。 <a href="#/tut-transactions">関連ページ： tut-transactions</a></dd>
  <dt id="term-utf-streams">UTF-8 / ワイド / UTF-16 / UTF-32 ファミリー <span class="badge ok">ガイド</span></dt>
  <dd><code>char</code>（無印）・<code>wchar_t</code>（<code>w</code>）・<code>char8_t</code>（<code>u8</code>）・<code>char16_t</code>（<code>u16</code>）・<code>char32_t</code>（<code>u32</code>）に一貫対応する命名規則です。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-win32-nt-file"><code>win32_file</code> / <code>nt_file</code> <span class="badge ok">ガイド</span></dt>
  <dd>Windows 向けネイティブファイル型。<code>win32_file</code> は Win32 HANDLE API、<code>nt_file</code> は低レベルな NT システムサービスを直接利用します。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-anchor">アンカー（<code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code>） <span class="badge ok">ガイド</span></dt>
  <dd>位置指定・領域 I/O でオフセットと組みにする基準点（<code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code> および <code>mnp::beg</code> / <code>mnp::cur</code> / <code>mnp::end</code>）。<code>pprint</code>/<code>pscan</code> では <code>mnp::cur(n)</code> は現在のストリームカーソル基準で移動させません。<code>rprint</code>/<code>rscan</code> では <code>beg</code> と <code>end</code> のみ有効で <code>cur</code> は拒否されます。 <a href="#/tut-positioned">関連ページ： tut-positioned</a></dd>
  <dt id="term-playground">インタラクティブプレイグラウンド <span class="badge ok">ガイド</span></dt>
  <dd>ドキュメント内蔵の対話シミュレータで、ストリーム出力・位置座標・領域制約・スキャン結果・文字列変換の挙動を試せます。 <a href="#/playground">関連ページ： playground</a></dd>
  <dt id="term-dev-overflow-guard">オーバーフロー防止加算 <span class="badge info">[Dev]</span></dt>
  <dd>符号付き整数オーバーフローによる未定義動作を起こさず <code>parse_code::overflow</code> を検出する安全なしきい値判定です。 <a href="#/scan">関連ページ： scan</a></dd>
  <dt id="term-observer">オブザーバハンドル（<code>io_observer</code>） <span class="badge ok">ガイド</span></dt>
  <dd>オープン済みの OS ハンドルや <code>FILE*</code> を所有せずに参照する軽量ビュー（<code>native_io_observer</code>、<code>c_io_observer</code> など）です。破棄時に閉じません。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-custom-type-user">カスタム型の出力 <span class="badge ok">ガイド</span></dt>
  <dd>自作の構造体でも <code>operator&lt;&lt;</code> なしで <code>io::print</code> や <code>concat_std</code> に対応させられます。実装方法は対応する <code>[Dev]</code> 項目を参照してください。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-sync-async">コルーチン非同期 I/O（<code>async_print</code> / <code>task</code>） <span class="badge ok">ガイド</span></dt>
  <dd><code>io_uring</code>・IOCP・kqueue などの OS 完了キュー上で動作する C++20 コルーチン非同期 I/O（<code>co_await</code>）です。 <a href="#/tut-async">関連ページ： tut-async</a></dd>
  <dt id="term-dev-cdp">コンセプト駆動ポリモーフィズム（CDP） <span class="badge info">[Dev]</span></dt>
  <dd>仮想関数テーブルの代わりに C++20 コンセプトを用い、デバイスやデコレータをコンパイル時に最適経路へ静的に解決する設計思想です。 <a href="#/cdp-intro">関連ページ： cdp-intro</a></dd>
  <dt id="term-compile-time-fmt">コンパイル時フォーマット文字列（<code>fast_io::fmt::print</code>） <span class="badge ok">ガイド</span></dt>
  <dd><code>&lt;fast_io_format/format.h&gt;</code> に含まれる任意のフロントエンドで、<code>{}</code> や <code>%</code> 記法をコンパイル時検証します。実行時配列はコンパイルエラーになります。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-drivers">サードパーティドライバ（<code>&lt;fast_io_driver/*.h&gt;</code>） <span class="badge ok">ガイド</span></dt>
  <dd>Qt・Boost.Asio・OpenSSL・zlib・LLVM・Python・WinRT などのストリームを直接 <code>fast_io</code> の入出力に対応させる統合ヘッダ群です。 <a href="#/drivers">関連ページ： drivers</a></dd>
  <dt id="term-dev-io-scatter">スキャッタ・ギャザー（<code>io_scatter_t</code>） <span class="badge info">[Dev]</span></dt>
  <dd>非連続の複数メモリ断片を <code>writev</code> や <code>WSASend</code> の 1 回のシステムコールでまとめて送信する記述子配列です。 <a href="#/stream">関連ページ： stream</a></dd>
  <dt id="term-stream-io">ストリーム I/O <span class="badge ok">ガイド</span></dt>
  <dd>現在のカーソル位置から順次読み書きを行い、操作のたびにカーソルが前方へ進むシーケンシャル I/O モデルです。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-dev-concept-tree">ストリーム・デバイスコンセプト階層 <span class="badge info">[Dev]</span></dt>
  <dd>入力・出力・バッファ・位置指定・領域指定・非同期などの能力ごとにデバイスを分類するコンセプト階層です。 <a href="#/concept-tree">関連ページ： concept-tree</a></dd>
  <dt id="term-dev-transmit-impl">ゼロコピー転送ディスパッチ（<code>sendfile</code> / <code>copy_file_range</code>） <span class="badge info">[Dev]</span></dt>
  <dd>入出力双方のデバイス能力に応じて <code>copy_file_range</code> / <code>sendfile</code> またはバッファ間直接転送を自動選択する層です。 <a href="#/transmit">関連ページ： transmit</a></dd>
  <dt id="term-dir-file">ディレクトリハンドル（<code>dir_file</code> / <code>at()</code>） <span class="badge ok">ガイド</span></dt>
  <dd>ディレクトリ記述子を基準にした相対オープン（<code>at(dir)</code>）により、カレントディレクトリ競合や TOCTOU を防ぎます。 <a href="#/tut-files">関連ページ： tut-files</a></dd>
  <dt id="term-decorator">デコレータデバイス <span class="badge ok">ガイド</span></dt>
  <dd>元のファイルやストリームを包み込み、文字コード変換やハッシュ計算などの変換を透過的に適用する合成可能なラッパー層です。 <a href="#/tut-combining">関連ページ： tut-combining</a></dd>
  <dt id="term-dev-transactional">トランザクション永続化プロトコル <span class="badge info">[Dev]</span></dt>
  <dd>一時ファイル書き込み、カーネルフラッシュ障壁、ディレクトリ原子置換の順序を保証する永続化プロトコルです。 <a href="#/transactional">関連ページ： transactional</a></dd>
  <dt id="term-ipc-socket">パイプとソケット（<code>native_pipe</code> / <code>native_socket_file</code>） <span class="badge ok">ガイド</span></dt>
  <dd>OS パイプや TCP/UDP ソケット、子プロセスストリームも通常ファイルと同様に <code>io::print</code> / <code>io::scan</code> が使えます。 <a href="#/net-ipc">関連ページ： net-ipc</a></dd>
  <dt id="term-zlib-crypto">ハッシュ・圧縮ストリーム（<code>sha256</code> / <code>zlib</code>） <span class="badge ok">ガイド</span></dt>
  <dd>暗号学的ハッシュ計算機（<code>sha1</code> / <code>sha256</code> / <code>sha512</code> / <code>hmac</code>）や圧縮ドライバを通常の出力デバイスとして扱えます。 <a href="#/crypto">関連ページ： crypto</a></dd>
  <dt id="term-dev-tx-batch">バッチコミットスケジューリング（<code>pcommit_batch</code>） <span class="badge info">[Dev]</span></dt>
  <dd>複数の位置・領域書き込みを共通の永続化障壁のもとでまとめ、<code>fsync</code> のオーバーヘッドを削減する設計です。 <a href="#/tx-batch">関連ページ： tx-batch</a></dd>
  <dt id="term-buffered-device">バッファ付き I/O（<code>ibuf_file</code> / <code>obuf_file</code> / <code>iobuf_file</code>） <span class="badge ok">ガイド</span></dt>
  <dd>非バッファ化 OS ハンドルに内部メモリバッファを組み合わせ、細かな出力・読取をまとめて効率的にシステムコール発行するラッパーです。 <a href="#/buffers">関連ページ： buffers</a></dd>
  <dt id="term-file-loader">ファイル一括読み込み（<code>native_file_loader</code> / <code>whole_get</code>） <span class="badge ok">ガイド</span></dt>
  <dd>ファイル全体を連続メモリへ一度に読み込み（<code>native_file_loader</code> または <code>mnp::whole_get(str)</code>）、その後の高速メモリ解析を可能にします。 <a href="#/tut-memory">関連ページ： tut-memory</a></dd>
  <dt id="term-freestanding">フリースタンディングモード <span class="badge ok">ガイド</span></dt>
  <dd>OS カーネルや組み込み環境（<code>-ffreestanding -fno-exceptions -fno-rtti</code>）向けに、標準ライブラリや OS なしで <code>&lt;fast_io_core.h&gt;</code> / <code>&lt;fast_io_freestanding.h&gt;</code> を用いる構成です。 <a href="#/install">関連ページ： install</a></dd>
  <dt id="term-cmake">ヘッダオンリー CMake 設定 <span class="badge ok">ガイド</span></dt>
  <dd><code>fast_io</code> はヘッダオンリーのため既定のビルド済みライブラリターゲットを持たず、<code>-I include</code> または自作の <code>INTERFACE</code> ターゲットで導入します。 <a href="#/install">関連ページ： install</a></dd>
  <dt id="term-header-order">ヘッダのインクルード順序 <span class="badge ok">ガイド</span></dt>
  <dd><code>&lt;string&gt;</code> や <code>&lt;string_view&gt;</code> を <code>&lt;fast_io.h&gt;</code> <strong>より前</strong> にインクルードする規約です。これにより <code>concat_std</code> などが有効になります。 <a href="#/install">関連ページ： install</a></dd>
  <dt id="term-hosted">ホスト環境（Hosted） <span class="badge ok">ガイド</span></dt>
  <dd><code>&lt;fast_io.h&gt;</code> / <code>&lt;fast_io_hosted.h&gt;</code> によって有効になる OS フル機能モードで、ファイル・コンソール・ソケット・プロセス・メモリマップを利用できます。 <a href="#/install">関連ページ： install</a></dd>
  <dt id="term-manipulator">マニピュレータ（<code>fast_io::mnp::*</code>） <span class="badge ok">ガイド</span></dt>
  <dd>引数単位で基数・精度・幅・行読取・座標などを指示する軽量ラッパーです。ストリーム全体の状態を書き換えずにフォーマットやスキャンを制御します。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-memory-file">メモリバッファ／ビュー（<code>ibuffer_view</code> / <code>obuffer_view</code>） <span class="badge ok">ガイド</span></dt>
  <dd>生配列・スパン・文字列参照上で動作するゼロアロケーションのメモリストリーム（<code>ibuffer_view</code> / <code>obuffer_view</code> / <code>ostring_ref</code>）です。 <a href="#/tut-memory">関連ページ： tut-memory</a></dd>
  <dt id="term-mmap-file">メモリマップトファイル（<code>memory_map_file</code>） <span class="badge ok">ガイド</span></dt>
  <dd>OS のファイルページを仮想アドレス空間へ直接マッピングし（<code>native_memory_map_file</code>）、大容量ファイルをゼロコピーで読み取ります。 <a href="#/tut-memory">関連ページ： tut-memory</a></dd>
  <dt id="term-dev-composition">レイヤ合成とアダプタ積層 <span class="badge info">[Dev]</span></dt>
  <dd>バッファや文字コード変換デコレータを重ねてもデバイス能力の伝播と最適化を維持する設計規則です。 <a href="#/composition">関連ページ： composition</a></dd>
  <dt id="term-i18n">ロケールと国際化（<code>&lt;fast_io_i18n.h&gt;</code>） <span class="badge ok">ガイド</span></dt>
  <dd>必要な箇所にだけ明示的に適用する国際化モジュール（<code>native_l10n</code>）で、既定のコア I/O にロック負荷を与えません。 <a href="#/i18n">関連ページ： i18n</a></dd>
  <dt id="term-dev-positioned-impl">位置オフセット解決とリトライ <span class="badge info">[Dev]</span></dt>
  <dd><code>Pos</code> / <code>(off, sdir)</code> を絶対オフセットへ解決し、OS の部分読み書き発生時に完全転送までループする仕組みです。 <a href="#/positioned">関連ページ： positioned</a></dd>
  <dt id="term-positioned-io">位置指定 I/O（<code>pprint</code> / <code>pprintln</code> / <code>pscan</code>） <span class="badge ok">ガイド</span></dt>
  <dd><code>Pos</code> または <code>(off, sdir)</code>（<code>mnp::beg</code>/<code>cur</code>/<code>end</code>、<code>fpos</code>、<code>seekdir</code>）を指定してランダムアクセスを行い、終端の絶対オフセットを返します。<code>mnp::cur(n)</code> は現在のカーソル位置を基準にしますがカーソル自体は移動しません。 <a href="#/tut-positioned">関連ページ： tut-positioned</a></dd>
  <dt id="term-dev-print-dispatch">可変長 print パイプライン <span class="badge info">[Dev]</span></dt>
  <dd>複数の引数をコンパイル時に統合し、1 回のバッファ境界チェックやスキャッタ配列へまとめる最適化パイプラインです。 <a href="#/print-dispatch">関連ページ： print-dispatch</a></dd>
  <dt id="term-ws-skip">空白スキップと厳密読取 <span class="badge ok">ガイド</span></dt>
  <dd>既定の <code>io::scan</code> は数値や単語の前に空白を読み飛ばします。空白を保持する場合は <code>mnp::line_get</code> / <code>mnp::whole_get</code> / <code>mnp::ch_get</code> を使います。 <a href="#/tut-input">関連ページ： tut-input</a></dd>
  <dt id="term-char-arrays">固定長文字配列と文字列リテラルの出力 <span class="badge ok">ガイド</span></dt>
  <dd>文字列リテラルはそのまま安全に出力されますが、<code>char*</code> ポインタや可変 <code>char[N]</code> 配列を文字列として出すには <code>mnp::os_c_str</code> や <code>mnp::strvw</code> を明示します。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-dev-numeric">高速数値テーブル・Dragonbox/Ryū 核 <span class="badge info">[Dev]</span></dt>
  <dd>高速な整数・浮動小数出力を支える多桁ルックアップ表、SIMD 分解、最短正確な IEEE-754 変換アルゴリズムです。 <a href="#/numeric">関連ページ： numeric</a></dd>
  <dt id="term-dev-scan-ctx">再開可能スキャン状態機械 <span class="badge info">[Dev]</span></dt>
  <dd>入力バッファが途中で尽きて再充填が必要になっても状態を保持したまま継続できる 2 段階スキャン設計です。 <a href="#/scan">関連ページ： scan</a></dd>
  <dt id="term-dev-contiguous">事前容量見積もり直書き（<code>print_reserve_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>最大出力バイト数が決まっている型（整数・浮動小数・ポインタ等）をヒープ確保なしで出力バッファへ直接書き込む仕組みです。 <a href="#/print">関連ページ： print</a></dd>
  <dt id="term-dev-decay">転送・型減衰ルール（<code>io_print_forward</code>） <span class="badge info">[Dev]</span></dt>
  <dd>参照や配列などの型差異をディスパッチ前に正規化し、テンプレートの重複実体化を防ぐ仕組みです。 <a href="#/print-dispatch">関連ページ： print-dispatch</a></dd>
  <dt id="term-dev-status-define">動的出力フック（<code>status_io_print_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>出力サイズを事前に計算できない可変長オブジェクト向けに出力先ストリームへ直接書き出す拡張フックです。 <a href="#/custom-types">関連ページ： custom-types</a></dd>
  <dt id="term-dev-async-backend">非同期完了バックエンド（<code>io_uring</code> / IOCP / kqueue） <span class="badge info">[Dev]</span></dt>
  <dd>カーネルのイベントリングへ非同期操作を投入し、完了通知で中断中のコルーチンを再開させるバックエンド層です。 <a href="#/async-backends">関連ページ： async-backends</a></dd>
  <dt id="term-standard-streams">標準ストリーム（<code>out()</code> / <code>err()</code> / <code>in()</code> / <code>u8out()</code>） <span class="badge ok">ガイド</span></dt>
  <dd>標準入出力・エラー出力を取得する関数群（<code>out()</code>、<code>err()</code>、<code>in()</code>、<code>u8out()</code> 等）。<code>wout()</code> は存在しないためワイド出力には <code>wc_stdout()</code> または <code>native_stdout&lt;wchar_t&gt;()</code> を使用します。 <a href="#/tut-output">関連ページ： tut-output</a></dd>
  <dt id="term-fixed-sci">浮動小数点マニピュレータ（<code>mnp::fixed</code> / <code>scientific</code> / <code>general</code> / <code>hexfloat</code>） <span class="badge ok">ガイド</span></dt>
  <dd>最短・正確な 10 進および 16 進浮動小数点フォーマッタです。<code>mnp::fixed(x, prec)</code> は既定で末尾の 0 を省略するため、残す場合は <code>mnp::floating_precision::fractional_preserve_trailing_zero</code> を指定します。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-width">幅と位置合わせ（<code>mnp::left</code> / <code>right</code> / <code>middle</code> / <code>internal</code>） <span class="badge ok">ガイド</span></dt>
  <dd>フィールド幅・揃え位置・埋め文字の指定用マニピュレータ（例：<code>mnp::right(42, 6, '0')</code> は <code>000042</code>、<code>internal</code> は符号の後ろを埋めます）。 <a href="#/tut-format">関連ページ： tut-format</a></dd>
  <dt id="term-codecvt">文字コード変換（<code>mnp::code_cvt</code>） <span class="badge ok">ガイド</span></dt>
  <dd>UTF-8 / UTF-16 / UTF-32 / <code>wchar_t</code> / GB18030 間の変換を中間バッファなしで即座に行います。 <a href="#/transcode">関連ページ： transcode</a></dd>
  <dt id="term-async-parallel">並列チャンク I/O <span class="badge ok">ガイド</span></dt>
  <dd>ファイル内の重ならないオフセット範囲を複数スレッドに分割し、並列に読み書きや転送を行う手法（POSIX 環境では <code>-pthread</code> のリンクが必要）。 <a href="#/tut-parallel">関連ページ： tut-parallel</a></dd>
  <dt id="term-dev-parallel-algo">並列領域パーティショニング <span class="badge info">[Dev]</span></dt>
  <dd>並列ファイル処理で用いられるチャンクサイズ決定・スレッド負荷分割・完了集約アルゴリズムです。 <a href="#/parallel-algorithms">関連ページ： parallel-algorithms</a></dd>
  <dt id="term-region-io">領域 I/O（<code>rprint</code> / <code>rprintln</code> / <code>rscan</code> / <code>subregion</code>） <span class="badge ok">ガイド</span></dt>
  <dd>境界付きウィンドウへの I/O。座標は <code>region_coordinate</code> または <code>beg</code>/<code>end</code> の <code>(off, anchor)</code> のみ有効です。<code>cur</code> および正の末尾オフセット（<code>mnp::end(+n)</code> は <code>fast_io::error</code> Invalid argument）は拒否されます。 <a href="#/tut-positioned">関連ページ： tut-positioned</a></dd>
  <dt id="term-dev-region-impl">領域座標バリデーション <span class="badge info">[Dev]</span></dt>
  <dd>静的検査（<code>cur</code>・負定数・正の <code>end</code> 定数を禁止）と実行時検査（負値や <code>seekdir::cur</code> は <code>parse_code::invalid</code>、<code>mnp::end(+n)</code> は <code>fast_io::error</code> Invalid argument）の二段防御です。 <a href="#/region">関連ページ： region</a></dd>
</dl>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p><a href="#/api-index">API 一覧</a>・<a href="#/header-map">ヘッダ構成マップ</a>を確認するか、開発者ドキュメントの <a href="#/cdp-intro">コンセプト駆動ポリモーフィズム</a> や <a href="#/architecture">アーキテクチャ概要</a> へお進みください。</p>
</div>
`
});
