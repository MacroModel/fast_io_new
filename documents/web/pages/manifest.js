/* Navigation tree of the fast_io documentation (59 pages × 5 languages),
   split into two top-level parts:
     - part: 'guide' — 开始教程 / User Guide (task-oriented library usage)
     - part: 'dev'   — 开发者文档 / Developer Docs (CDP, concepts, CPOs, internals, Lean, bench)
   Every page id listed here must have pages/<lang>/<id>.js for all five languages:
   zh-CN, zh-TW, en, ja, de. */
FIO.manifest = [
  /* ============================== USER GUIDE ============================== */
  {
    id: 'g-start', part: 'guide', icon: 'rocket',
    title: { 'zh-CN': '入门与安装', 'zh-TW': '入門與安裝', en: 'Getting Started', ja: 'はじめに', de: 'Einstieg' },
    pages: [
      { id: 'overview', title: { 'zh-CN': '文档首页', 'zh-TW': '文件首頁', en: 'Home', ja: 'ホーム', de: 'Startseite' } },
      { id: 'install', title: { 'zh-CN': '安装、编译器与 CMake', 'zh-TW': '安裝、編譯器與 CMake', en: 'Install, Compilers & CMake', ja: '導入・コンパイラ・CMake', de: 'Installation & CMake' } },
      { id: 'quickstart', title: { 'zh-CN': '快速上手：第一个程序', 'zh-TW': '快速上手：第一個程式', en: 'Quick Start: First Program', ja: 'クイックスタート', de: 'Schnellstart' } },
      { id: 'migrating', title: { 'zh-CN': '从 iostream / stdio / fmtlib 迁移', 'zh-TW': '從 iostream / stdio / fmtlib 遷移', en: 'Migrating from iostream / stdio / fmt', ja: 'iostream / stdio / fmt からの移行', de: 'Migration von iostream / stdio / fmt' } }
    ]
  },
  {
    id: 'g-io', part: 'guide', icon: 'stream',
    title: { 'zh-CN': '日常输入、输出与格式化', 'zh-TW': '日常輸入、輸出與格式化', en: 'Daily I/O & Formatting', ja: '基本的な入出力と書式', de: 'Alltägliche E/A & Formatierung' },
    pages: [
      { id: 'tut-output', title: { 'zh-CN': '用 io::print 输出', 'zh-TW': '使用 io::print 輸出', en: 'Printing Output (io::print)', ja: '出力 (io::print)', de: 'Ausgabe mit io::print' } },
      { id: 'tut-input', title: { 'zh-CN': '用 io::scan 读取输入', 'zh-TW': '使用 io::scan 讀取輸入', en: 'Reading Input (io::scan)', ja: '入力の読み取り (io::scan)', de: 'Eingabe mit io::scan' } },
      { id: 'tut-format', title: { 'zh-CN': '格式修饰器 (mnp::*)', 'zh-TW': '格式修飾器 (mnp::*)', en: 'Formatting with mnp::*', ja: '書式修飾子 (mnp::*)', de: 'Formatierung mit mnp::*' } },
      { id: 'tut-strings', title: { 'zh-CN': '字符串拼接与文本转换', 'zh-TW': '字串串接與文字轉換', en: 'Strings, Concatenation & to', ja: '文字列連結と変換 (to)', de: 'Strings, Verkettung & to' } }
    ]
  },
  {
    id: 'g-files', part: 'guide', icon: 'positioned',
    title: { 'zh-CN': '文件、内存、缓冲与转码', 'zh-TW': '檔案、記憶體、緩衝與轉碼', en: 'Files, Memory & Buffers', ja: 'ファイル・メモリ・バッファ', de: 'Dateien, Speicher & Puffer' },
    pages: [
      { id: 'tut-files', title: { 'zh-CN': '打开、读写与管理文件', 'zh-TW': '開啟、讀寫與管理檔案', en: 'Opening & Managing Files', ja: 'ファイルの開閉と管理', de: 'Dateien öffnen & verwalten' } },
      { id: 'tut-positioned', title: { 'zh-CN': '随机读写与基准位置', 'zh-TW': '隨機讀寫與基準位置', en: 'Positioned Access & Anchors', ja: '位置指定アクセスと基準位置', de: 'Positionierter Zugriff & Anker' } },
      { id: 'tut-memory', title: { 'zh-CN': '内存缓冲区与区域视图', 'zh-TW': '記憶體緩衝區與區域檢視', en: 'Memory Buffers & Regions', ja: 'メモリバッファと領域ビュー', de: 'Speicherpuffer & Regionen' } },
      { id: 'tut-copy', title: { 'zh-CN': '在设备之间高速拷贝', 'zh-TW': '在裝置之間高速複製', en: 'Fast Copying (transmit)', ja: '高速コピー (transmit)', de: 'Schnelles Kopieren (transmit)' } },
      { id: 'buffers', title: { 'zh-CN': '使用带缓冲的文件与流', 'zh-TW': '使用帶緩衝的檔案與串流', en: 'Buffered Files & Streams', ja: 'バッファ付きファイルとストリーム', de: 'Gepufferte Dateien & Ströme' } },
      { id: 'transcode', title: { 'zh-CN': '字符编码转换与换行符', 'zh-TW': '字元編碼轉換與換行符號', en: 'Encoding Conversion & Line Endings', ja: '文字コード変換と改行', de: 'Kodierung & Zeilenenden' } }
    ]
  },
  {
    id: 'g-adv', part: 'guide', icon: 'indicators',
    title: { 'zh-CN': '进阶任务：异步、并行与事务', 'zh-TW': '進階任務：非同步、平行與交易', en: 'Async, Parallel & Transactions', ja: '応用：非同期・並列・トランザクション', de: 'Async, Parallel & Transaktionen' },
    pages: [
      { id: 'tut-async', title: { 'zh-CN': '异步 I/O 使用指南', 'zh-TW': '非同步 I/O 使用指南', en: 'Using Async I/O', ja: '非同期 I/O ガイド', de: 'Asynchrone E/A nutzen' } },
      { id: 'tut-parallel', title: { 'zh-CN': '并行 I/O 与多线程调度', 'zh-TW': '平行 I/O 與多執行緒排程', en: 'Parallel I/O & Multithreading', ja: '並列 I/O とマルチスレッド', de: 'Parallele E/A & Threads' } },
      { id: 'tut-transactions', title: { 'zh-CN': '事务性 I/O 与持久化', 'zh-TW': '交易性 I/O 與持久化', en: 'Transactional I/O & Durability', ja: 'トランザクション I/O と永続化', de: 'Transaktionale E/A & Persistenz' } },
      { id: 'tut-combining', title: { 'zh-CN': '组合异步、并行与事务', 'zh-TW': '組合非同步、平行與交易', en: 'Combining Async, Parallel & Tx', ja: '非同期・並列・Tx の統合', de: 'Async, Parallel & Tx kombinieren' } }
    ]
  },
  {
    id: 'g-eco', part: 'guide', icon: 'box',
    title: { 'zh-CN': '网络、标准库兼容与生态工具', 'zh-TW': '網路、標準函式庫相容與生態工具', en: 'Networking, Legacy & Ecosystem', ja: 'ネットワーク・互換・エコシステム', de: 'Netzwerk, Legacy & Ökosystem' },
    pages: [
      { id: 'net-ipc', title: { 'zh-CN': '网络套接字、管道与子进程', 'zh-TW': '網路通訊端、管道與子行程', en: 'Sockets, Pipes & Processes', ja: 'ソケット・パイプ・プロセス', de: 'Sockets, Pipes & Prozesse' } },
      { id: 'legacy', title: { 'zh-CN': '与 FILE* / iostream 互操作', 'zh-TW': '與 FILE* / iostream 互通', en: 'Interop with FILE* / iostream', ja: 'FILE* / iostream 連携', de: 'Interop mit FILE* / iostream' } },
      { id: 'crypto', title: { 'zh-CN': '密码学哈希与流加密', 'zh-TW': '密碼學雜湊與串流加密', en: 'Hashing & Cryptography', ja: 'ハッシュと暗号', de: 'Hashing & Kryptografie' } },
      { id: 'i18n', title: { 'zh-CN': '国际化与本地化输出', 'zh-TW': '國際化與在地化輸出', en: 'Internationalization & Locale', ja: '国際化とロケール', de: 'Internationalisierung & Locale' } },
      { id: 'dsal', title: { 'zh-CN': '自带零依赖容器 (DSAL)', 'zh-TW': '內建零相依容器 (DSAL)', en: 'DSAL Containers', ja: 'DSAL コンテナ', de: 'DSAL-Container' } },
      { id: 'drivers', title: { 'zh-CN': '第三方框架适配 (Qt / Asio / LLVM)', 'zh-TW': '第三方框架適配 (Qt / Asio / LLVM)', en: 'Third-Party Integrations', ja: 'サードパーティ連携', de: 'Drittanbieter-Integration' } }
    ]
  },
  {
    id: 'g-lab', part: 'guide', icon: 'lab',
    title: { 'zh-CN': '在线实验与动画演示', 'zh-TW': '線上實驗與動畫展示', en: 'Interactive Lab', ja: 'インタラクティブ・ラボ', de: 'Interaktives Labor' },
    pages: [
      { id: 'playground', title: { 'zh-CN': '代码调用与效果沙盒', 'zh-TW': '程式碼呼叫與效果沙盒', en: 'Interactive I/O Playground', ja: 'I/O プレイグラウンド', de: 'Interaktive E/A-Spielwiese' } },
      { id: 'memory-file-anim', title: { 'zh-CN': '内存、文件与锚点读写动画', 'zh-TW': '記憶體、檔案與錨點讀寫動畫', en: 'Memory, File & Anchor Animation', ja: 'メモリ・ファイル・基準位置アニメ', de: 'Speicher-, Datei- & Anker-Animation' } }
    ]
  },
  {
    id: 'g-ref', part: 'guide', icon: 'book',
    title: { 'zh-CN': '快速查阅', 'zh-TW': '快速查閱', en: 'Quick Reference', ja: 'クイックリファレンス', de: 'Kurzreferenz' },
    pages: [
      { id: 'glossary', title: { 'zh-CN': '术语表', 'zh-TW': '術語表', en: 'Glossary', ja: '用語集', de: 'Glossar' } },
      { id: 'api-index', title: { 'zh-CN': 'API 与参数索引', 'zh-TW': 'API 與參數索引', en: 'API & Parameter Index', ja: 'API・パラメータ索引', de: 'API- & Parameter-Index' } },
      { id: 'header-map', title: { 'zh-CN': '头文件速查地图', 'zh-TW': '標頭檔速查地圖', en: 'Header Map', ja: 'ヘッダーマップ', de: 'Header-Übersicht' } }
    ]
  },

  /* ============================= DEVELOPER DOCS =========================== */
  {
    id: 'd-design', part: 'dev', icon: 'grid',
    title: { 'zh-CN': '为什么这样设计 (CDP)', 'zh-TW': '為何如此設計 (CDP)', en: 'Design & CDP Architecture', ja: '設計思想と CDP', de: 'Design & CDP-Architektur' },
    pages: [
      { id: 'cdp-intro', title: { 'zh-CN': '面向概念实例化编程 (CDP)', 'zh-TW': '面向概念實例化程式設計 (CDP)', en: 'Concept-Driven Programming (CDP)', ja: 'コンセプト駆動プログラミング (CDP)', de: 'Konzeptgetriebene Programmierung (CDP)' } },
      { id: 'architecture', title: { 'zh-CN': '五层头文件与模块架构', 'zh-TW': '五層標頭檔與模組架構', en: 'Layered Header Architecture', ja: '5 層ヘッダー構造', de: 'Schichtarchitektur der Header' } }
    ]
  },
  {
    id: 'd-concepts', part: 'dev', icon: 'tree',
    title: { 'zh-CN': '概念、分派网络与自定义扩展', 'zh-TW': '概念、分派網路與自訂擴充', en: 'Concepts, CPO Dispatch & Extension', ja: 'コンセプト・CPO・独自型拡張', de: 'Konzepte, CPO-Netz & Erweiterung' },
    pages: [
      { id: 'concept-tree', title: { 'zh-CN': '基础概念树与最小基元', 'zh-TW': '基礎概念樹與最小基元', en: 'Concept Hierarchy & Primitives', ja: 'コンセプト階層と基本プリミティブ', de: 'Konzepthierarchie & Primitive' } },
      { id: 'cpo-network', title: { 'zh-CN': '概念 CPO 分派网络图', 'zh-TW': '概念 CPO 分派網路圖', en: 'CPO Dispatch Network Graph', ja: 'CPO ディスパッチネットワーク図', de: 'CPO-Dispatch-Netzwerkgraph' } },
      { id: 'print-dispatch', title: { 'zh-CN': 'print 与 reserve 路径静态选择', 'zh-TW': 'print 與 reserve 路徑靜態選擇', en: 'Compile-Time Print Dispatch', ja: 'print / reserve 経路の静的選択', de: 'Statische Print-Dispatch-Auswahl' } },
      { id: 'custom-types', title: { 'zh-CN': '为自定义类型实现 print / scan 扩展', 'zh-TW': '為自訂型別實作 print / scan 擴充', en: 'Extending Custom Types (print / scan)', ja: '独自型の print / scan 拡張', de: 'Eigene Typen erweitern (print / scan)' } },
      { id: 'manipulators', title: { 'zh-CN': '修饰器协议与自定义扩展', 'zh-TW': '修飾器協定與自訂擴充', en: 'Manipulator Protocol & Custom Wrappers', ja: '修飾子プロトコルと独自ラッパー', de: 'Manipulator-Protokoll & Erweiterung' } }
    ]
  },
  {
    id: 'd-ops', part: 'dev', icon: 'ops', layer: 'stream',
    title: { 'zh-CN': '四层基础操作与转换管线', 'zh-TW': '四層基礎操作與轉換管線', en: 'Four Operation Layers', ja: '4 層の基本操作パイプライン', de: 'Vier Grundoperationen' },
    pages: [
      { id: 'print', title: { 'zh-CN': 'Print 分派与散射格式化', 'zh-TW': 'Print 分派與散射格式化', en: 'Print Dispatch & Scatter Formatting', ja: 'Print ディスパッチと散乱書式化', de: 'Print-Dispatch & Scatter-Formatierung' } },
      { id: 'scan', title: { 'zh-CN': 'Scan 状态机与字符类别', 'zh-TW': 'Scan 狀態機與字元類別', en: 'Scan State Machines & Categories', ja: 'Scan 状態機械と文字カテゴリ', de: 'Scan-Zustandsautomaten & Kategorien' } },
      { id: 'to-concat', title: { 'zh-CN': 'To / Concat 零堆测长与原位写', 'zh-TW': 'To / Concat 零堆積測長與原位寫', en: 'To / Concat Exact Sizing & Inplace', ja: 'To / Concat 厳密サイジングと原地書込', de: 'To / Concat Längenberechnung & Inplace' } },
      { id: 'transmit', title: { 'zh-CN': 'Transmit 3×3 零拷贝传输矩阵', 'zh-TW': 'Transmit 3×3 零拷貝傳輸矩陣', en: 'Transmit 3×3 Transfer Matrix', ja: 'Transmit 3×3 ゼロコピー転送行列', de: 'Transmit 3×3 Transfermatrix' } }
    ]
  },
  {
    id: 'd-models', part: 'dev', icon: 'stream', layer: 'stream',
    title: { 'zh-CN': 'S · P · R 三层模型与六层文件栈', 'zh-TW': 'S · P · R 三層模型與六層檔案棧', en: 'S · P · R Models & File Layers', ja: 'S · P · R 3 層モデルと 6 層ファイル', de: 'S · P · R-Modelle & Dateischichten' },
    pages: [
      { id: 'stream', layer: 'stream', title: { 'zh-CN': 'S · 流式语义与衰变协议', 'zh-TW': 'S · 串流語義與衰變協定', en: 'S · Stream Concepts & Decay', ja: 'S · ストリーム概念とディケイ', de: 'S · Stream-Konzepte & Decay' } },
      { id: 'positioned', layer: 'positioned', title: { 'zh-CN': 'P · 定位语义与锚点约束', 'zh-TW': 'P · 定位語義與錨點約束', en: 'P · Positioned Concepts & Anchors', ja: 'P · 位置指定概念と基準制約', de: 'P · Positionierte Konzepte & Anker' } },
      { id: 'region', layer: 'region', title: { 'zh-CN': 'R · 区域语义与 beg/end 编译期校验', 'zh-TW': 'R · 區域語義與 beg/end 編譯期校驗', en: 'R · Region Concepts & Compile-Time Bounds', ja: 'R · 領域概念と静的基準検証', de: 'R · Regionskonzepte & Statische Grenzen' } },
      { id: 'device-layers', layer: 'stream', title: { 'zh-CN': '六层文件栈：Win32 / NT / POSIX / FILE*', 'zh-TW': '六層檔案棧：Win32 / NT / POSIX / FILE*', en: 'Six File Layers & Handle Conversion', ja: '6 層ファイルスタックとハンドル変換', de: 'Sechs Dateischichten & Handle-Cast' } }
    ]
  },
  {
    id: 'd-indicators', part: 'dev', icon: 'indicators', layer: 'async',
    title: { 'zh-CN': '执行指示器协议与实现细节', 'zh-TW': '執行指示器協定與實作細節', en: 'Indicator Protocols & Internals', ja: '実行指示子プロトコルと内部実装', de: 'Indikator-Protokolle & Internals' },
    pages: [
      { id: 'sync-async', layer: 'async', title: { 'zh-CN': '异步点图与 mnp::async 语义', 'zh-TW': '非同步點圖與 mnp::async 語義', en: 'Async Point Graph & mnp::async', ja: '非同期ポイントグラフと mnp::async', de: 'Async-Point-Graph & mnp::async' } },
      { id: 'async-backends', layer: 'async', title: { 'zh-CN': 'OS 原生环与用户态协程/纤程桥接', 'zh-TW': 'OS 原生環與使用者態協程/纖程橋接', en: 'OS Async Rings & User-Space Bridges', ja: 'OS リングとユーザー空間ブリッジ', de: 'OS-Async-Ringe & Userspace-Bridge' } },
      { id: 'parallel', layer: 'parallel', title: { 'zh-CN': '并行概念与工作分解协议', 'zh-TW': '平行概念與工作分解協定', en: 'Parallel Concepts & Chunk Protocol', ja: '並列概念とチャンク分割プロトコル', de: 'Parallel-Konzepte & Chunk-Protokoll' } },
      { id: 'parallel-algorithms', layer: 'parallel', title: { 'zh-CN': '调度器格、工作窃取与 NUMA 感知', 'zh-TW': '排程器格、工作竊取與 NUMA 感知', en: 'Scheduler Lattice, Work Stealing & NUMA', ja: 'スケジューラ束・WS・NUMA', de: 'Scheduler-Verband, Work Stealing & NUMA' } },
      { id: 'transactional', layer: 'tx', title: { 'zh-CN': '事务概念：原子写、硬件 CRC32C 与持久化', 'zh-TW': '交易概念：原子寫、硬體 CRC32C 與持久化', en: 'Tx Concepts: Atomic Write, CRC32C & Persist', ja: 'Tx 概念：原子書込・CRC32C・永続化', de: 'Tx-Konzepte: Atomic Write, CRC32C & Persist' } },
      { id: 'tx-batch', layer: 'tx', title: { 'zh-CN': 'WAL 批提交状态机、保存点与恢复', 'zh-TW': 'WAL 批次提交狀態機、儲存點與恢復', en: 'WAL Batch State Machine & Recovery', ja: 'WAL バッチ状態機械とリカバリ', de: 'WAL-Batch-Automat & Recovery' } },
      { id: 'composition', layer: 'tx', title: { 'zh-CN': '正交降级格：Async × Parallel × Tx', 'zh-TW': '正交降級格：Async × Parallel × Tx', en: 'Orthogonal Composition & Fallback Lattice', ja: '直交合成とフォールバック束', de: 'Orthogonale Komposition & Fallback' } }
    ]
  },
  {
    id: 'd-algo', part: 'dev', icon: 'cpu',
    title: { 'zh-CN': '核心数值算法', 'zh-TW': '核心數值演算法', en: 'Core Numeric Algorithms', ja: 'コア数値アルゴリズム', de: 'Numerische Kernalgorithmen' },
    pages: [
      { id: 'numeric', title: { 'zh-CN': '整数查表、Ryu 与 Dragonbox 实现', 'zh-TW': '整數查表、Ryu 與 Dragonbox 實作', en: 'Integer LUTs, Ryu & Dragonbox', ja: '整数テーブル・Ryu・Dragonbox', de: 'Integer-LUTs, Ryu & Dragonbox' } }
    ]
  },
  {
    id: 'd-formal', part: 'dev', icon: 'proof',
    title: { 'zh-CN': '形式化验证 (Lean 4)', 'zh-TW': '形式化驗證 (Lean 4)', en: 'Formal Verification (Lean 4)', ja: '形式検証 (Lean 4)', de: 'Formale Verifikation (Lean 4)' },
    pages: [
      { id: 'formal-overview', title: { 'zh-CN': '验证方法与 Lean 工程', 'zh-TW': '驗證方法與 Lean 專案', en: 'Method & Lean Project', ja: '検証方法と Lean プロジェクト', de: 'Methode & Lean-Projekt' } },
      { id: 'formal-cdp', title: { 'zh-CN': '概念与分派的证明', 'zh-TW': '概念與分派的證明', en: 'Proofs: Concepts & Dispatch', ja: '証明：コンセプトとディスパッチ', de: 'Beweise: Konzepte & Dispatch' } },
      { id: 'formal-numeric', title: { 'zh-CN': '数值算法的证明', 'zh-TW': '數值演算法的證明', en: 'Proofs: Numeric Algorithms', ja: '証明：数値アルゴリズム', de: 'Beweise: Numerische Algorithmen' } },
      { id: 'formal-streams', title: { 'zh-CN': '流、缓冲与转码的证明', 'zh-TW': '串流、緩衝與轉碼的證明', en: 'Proofs: Streams, Buffers & Transcoding', ja: '証明：ストリーム・バッファ・トランスコード', de: 'Beweise: Streams, Puffer & Transkodierung' } },
      { id: 'formal-models-indicators', title: { 'zh-CN': 'SRP、并行、异步与事务的证明', 'zh-TW': 'SRP、平行、非同步與交易的證明', en: 'Proofs: SRP, Parallel, Async & Tx', ja: '証明：SRP・並列・非同期・トランザクション', de: 'Beweise: SRP, Parallel, Async & Tx' } }
    ]
  },
  {
    id: 'd-perf', part: 'dev', icon: 'chart',
    title: { 'zh-CN': '性能基准测试', 'zh-TW': '效能基準測試', en: 'Benchmarks & Performance', ja: 'ベンチマークと性能', de: 'Benchmarks & Leistung' },
    pages: [
      { id: 'benchmarks', title: { 'zh-CN': '当前提交的基准测试', 'zh-TW': '目前提交的基準測試', en: 'Benchmarks at This Commit', ja: '現在のコミットのベンチマーク', de: 'Benchmarks dieses Commits' } },
      { id: 'bench-method', title: { 'zh-CN': '测量方法与复现', 'zh-TW': '量測方法與重現', en: 'Methodology & Reproduction', ja: '測定方法と再現', de: 'Methodik & Reproduktion' } }
    ]
  }
];
