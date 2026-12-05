/* Navigation tree of the fast_io documentation.
   Every page id listed here has pages/<lang>/<id>.js for all five languages:
   zh-CN, zh-TW, en, ja, de. */
FIO.manifest = [
  {
    id: 'start', icon: 'rocket',
    title: { 'zh-CN': '入门', 'zh-TW': '入門', en: 'Getting Started', ja: 'はじめに', de: 'Einstieg' },
    pages: [
      { id: 'overview', title: { 'zh-CN': 'fast_io 概览', 'zh-TW': 'fast_io 概覽', en: 'Overview', ja: 'fast_io の概要', de: 'Überblick' } },
      { id: 'install', title: { 'zh-CN': '安装与构建', 'zh-TW': '安裝與建置', en: 'Installation & Build', ja: 'インストールとビルド', de: 'Installation & Build' } },
      { id: 'quickstart', title: { 'zh-CN': '快速上手', 'zh-TW': '快速上手', en: 'Quick Start', ja: 'クイックスタート', de: 'Schnellstart' } },
      { id: 'migrating', title: { 'zh-CN': '从 iostream / stdio / oneTBB 迁移', 'zh-TW': '從 iostream / stdio / oneTBB 遷移', en: 'Migrating from iostream / stdio / oneTBB', ja: 'iostream / stdio / oneTBB からの移行', de: 'Umstieg von iostream / stdio / oneTBB' } }
    ]
  },
  {
    id: 'cdp', icon: 'tree',
    title: { 'zh-CN': '概念层：面向概念实例化编程', 'zh-TW': '概念層：概念導向實例化程式設計', en: 'Concept Layer: CDP', ja: 'コンセプト層：CDP', de: 'Konzeptschicht: CDP' },
    pages: [
      { id: 'cdp-intro', title: { 'zh-CN': '什么是 CDP', 'zh-TW': '什麼是 CDP', en: 'What is CDP?', ja: 'CDP とは', de: 'Was ist CDP?' } },
      { id: 'layers', title: { 'zh-CN': '正交体系：io · mnp · parallel · async', 'zh-TW': '正交體系：io · mnp · parallel · async', en: 'Orthogonal Architecture: io · mnp · parallel · async', ja: '直交アーキテクチャ：io · mnp · parallel · async', de: 'Orthogonale Architektur: io · mnp · parallel · async' } },
      { id: 'concept-tree', title: { 'zh-CN': '概念格与判定谓词', 'zh-TW': '概念格與判定謂詞', en: 'The Concept Lattice', ja: 'コンセプト束と述語', de: 'Der Konzeptverband' } },
      { id: 'cpo-network', title: { 'zh-CN': 'CPO 网络与指针收敛', 'zh-TW': 'CPO 網路與指標收斂', en: 'CPO Network & Pointer Convergence', ja: 'CPO ネットワークとポインタ収束', de: 'CPO-Netz & Zeigerkonvergenz' } },
      { id: 'print-dispatch', title: { 'zh-CN': 'io::print 四象限最优分派', 'zh-TW': 'io::print 四象限最佳分派', en: '4-Quadrant Optimal print Dispatch', ja: 'io::print の 4 象限最適ディスパッチ', de: '4-Quadranten-Dispatch für io::print' } },
      { id: 'custom-types', title: { 'zh-CN': '让自定义类型接入概念', 'zh-TW': '讓自訂型別接入概念', en: 'Customizing User Types & Transcoders', ja: '独自型・トランスコーダのコンセプト対応', de: 'Eigene Typen & Transkoder anpassen' } },
      { id: 'manipulators', title: { 'zh-CN': '操纵器代数 (mnp：值、async 与 parallel_*)', 'zh-TW': '操縱器代數 (mnp：值、async 與 parallel_*)', en: 'Manipulator Algebra (mnp: Values, async & parallel_*)', ja: 'マニピュレータ代数 (mnp：値・async・parallel_*)', de: 'Manipulator-Algebra (mnp: Werte, async & parallel_*)' } }
    ]
  },
  {
    id: 'io', icon: 'stream', layer: 'io',
    title: { 'zh-CN': '统一流式 I/O (fast_io::io)', 'zh-TW': '統一串流 I/O (fast_io::io)', en: 'Unified Stream I/O (fast_io::io)', ja: '統一ストリーム I/O (fast_io::io)', de: 'Vereinheitlichte Stream-E/A (fast_io::io)' },
    pages: [
      { id: 'io-overview', title: { 'zh-CN': '统一 fast_io::io 概述', 'zh-TW': '統一 fast_io::io 概述', en: 'Unified fast_io::io Overview', ja: '統一 fast_io::io 概要', de: 'Überblick über fast_io::io' } },
      { id: 'print', title: { 'zh-CN': 'print / println / fmt', 'zh-TW': 'print / println / fmt', en: 'print / println / fmt', ja: 'print / println / fmt', de: 'print / println / fmt' } },
      { id: 'scan', title: { 'zh-CN': 'scan 与 parse_by_scan', 'zh-TW': 'scan 與 parse_by_scan', en: 'scan & parse_by_scan', ja: 'scan と parse_by_scan', de: 'scan & parse_by_scan' } },
      { id: 'transmit', title: { 'zh-CN': 'transmit：零拷贝与并行流传输', 'zh-TW': 'transmit：零拷貝與平行串流傳輸', en: 'transmit: Zero-Copy & Parallel Transfer', ja: 'transmit：ゼロコピーと並列転送', de: 'transmit: Zero-Copy & paralleler Transfer' } },
      { id: 'to-concat', title: { 'zh-CN': 'to / inplace_to / concat', 'zh-TW': 'to / inplace_to / concat', en: 'to / inplace_to / concat', ja: 'to / inplace_to / concat', de: 'to / inplace_to / concat' } },
      { id: 'buffers', title: { 'zh-CN': '缓冲 I/O 与 obuffer_view', 'zh-TW': '緩衝 I/O 與 obuffer_view', en: 'Buffered I/O & obuffer_view', ja: 'バッファ I/O と obuffer_view', de: 'Gepufferte E/A & obuffer_view' } },
      { id: 'device-layers', title: { 'zh-CN': '六层文件模型', 'zh-TW': '六層檔案模型', en: 'The Six File Layers', ja: '6 層ファイルモデル', de: 'Die sechs Dateischichten' } },
      { id: 'files', title: { 'zh-CN': '文件、目录与文件系统', 'zh-TW': '檔案、目錄與檔案系統', en: 'Files, Directories & Filesystem', ja: 'ファイル・ディレクトリ・ファイルシステム', de: 'Dateien, Verzeichnisse & Dateisystem' } },
      { id: 'transcode', title: { 'zh-CN': '多线程转码器：UTF · GBK · Base64 · EOL', 'zh-TW': '多執行緒轉碼器：UTF · GBK · Base64 · EOL', en: 'Multi-Threaded Transcoders: UTF · GBK · Base64 · EOL', ja: '並列トランスコーダ：UTF・GBK・Base64・EOL', de: 'Multithreaded-Transkoder: UTF · GBK · Base64 · EOL' } },
      { id: 'net-ipc', title: { 'zh-CN': '网络、管道与进程', 'zh-TW': '網路、管道與行程', en: 'Networking, Pipes & Processes', ja: 'ネットワーク・パイプ・プロセス', de: 'Netzwerk, Pipes & Prozesse' } },
      { id: 'legacy', title: { 'zh-CN': '与 FILE* / streambuf 互操作', 'zh-TW': '與 FILE* / streambuf 互通', en: 'Interop with FILE* / streambuf', ja: 'FILE* / streambuf との相互運用', de: 'Interop mit FILE* / streambuf' } }
    ]
  },
  {
    id: 'random', icon: 'grid', layer: 'io-at',
    title: { 'zh-CN': '统一随机访问 I/O (fast_io::io + mnp::at)', 'zh-TW': '統一隨機存取 I/O (fast_io::io + mnp::at)', en: 'Unified Random-Access I/O (fast_io::io + mnp::at)', ja: '統一ランダムアクセス I/O (fast_io::io + mnp::at)', de: 'Wahlfreie E/A in fast_io::io (+ mnp::at)' },
    pages: [
      { id: 'random-overview', title: { 'zh-CN': '随机访问并入 fast_io::io：*_at 与 mnp::at', 'zh-TW': '隨機存取併入 fast_io::io：*_at 與 mnp::at', en: 'Random Access in fast_io::io: *_at & mnp::at', ja: 'fast_io::io への統合：*_at と mnp::at', de: 'Wahlfreie E/A in fast_io::io: *_at & mnp::at' } },
      { id: 'random-arenas', title: { 'zh-CN': 'R0：视图、Arena 与非时态写出', 'zh-TW': 'R0：視圖、Arena 與非時態寫出', en: 'R0: Views, Arenas & Non-Temporal Stores', ja: 'R0：ビュー・アリーナ・非時間的ストア', de: 'R0: Views, Arenen & Non-Temporal Stores' } },
      { id: 'random-positioned', title: { 'zh-CN': 'R1/R2：pread/pwrite 与统一定位端点', 'zh-TW': 'R1/R2：pread/pwrite 與統一定位端點', en: 'R1/R2: pread/pwrite & Unified Endpoints', ja: 'R1/R2：pread/pwrite と統一エンドポイント', de: 'R1/R2: pread/pwrite & vereinheitlichte Endpunkte' } },
      { id: 'random-files', title: { 'zh-CN': '文件加载器与随机写入器 (mold 实战)', 'zh-TW': '檔案載入器與隨機寫入器 (mold 實戰)', en: 'File Loaders & Random File Writers (mold Case Study)', ja: 'ファイルローダーとランダムライター (mold 実証)', de: 'Datei-Loader & Random Writer (mold-Fallstudie)' } }
    ]
  },
  {
    id: 'parallel', icon: 'cpu', layer: 'parallel',
    title: { 'zh-CN': '并行调度与 mnp::parallel_*', 'zh-TW': '平行排程與 mnp::parallel_*', en: 'Parallel Schedulers & mnp::parallel_*', ja: '並列スケジューラと mnp::parallel_*', de: 'Parallele Scheduler & mnp::parallel_*' },
    pages: [
      { id: 'parallel-overview', title: { 'zh-CN': '职责边界：mnp::parallel_* 装饰器 vs fast_io::parallel', 'zh-TW': '職責邊界：mnp::parallel_* 裝飾器 vs fast_io::parallel', en: 'Clean Split: mnp::parallel_* Hints vs fast_io::parallel', ja: '責務分離：mnp::parallel_* と fast_io::parallel', de: 'Klare Trennung: mnp::parallel_* vs. fast_io::parallel' } },
      { id: 'parallel-scheduler', title: { 'zh-CN': '三级局部性工作窃取池：NTAPI / Win32 / POSIX', 'zh-TW': '三級局部性工作竊取池：NTAPI / Win32 / POSIX', en: '3-Tier Locality Work-Stealing Pool: NTAPI / Win32 / POSIX', ja: '3 階層局所性ワークスティーリング：NTAPI / Win32 / POSIX', de: '3-Stufen-Work-Stealing-Pool: NTAPI / Win32 / POSIX' } },
      { id: 'parallel-algorithms', title: { 'zh-CN': 'mnp::parallel_pipeline、前缀和与纯 CPU 并行算法', 'zh-TW': 'mnp::parallel_pipeline、前綴和與純 CPU 平行演算法', en: 'mnp::parallel_pipeline, Prefix-Sum & CPU Algorithms', ja: 'mnp::parallel_pipeline・プレフィックス和・並列アルゴリズム', de: 'mnp::parallel_pipeline, Präfixsumme & CPU-Algorithmen' } }
    ]
  },
  {
    id: 'async', icon: 'async', layer: 'async',
    title: { 'zh-CN': '正交异步协程 (mnp::async + fast_io::async)', 'zh-TW': '正交非同步協程 (mnp::async + fast_io::async)', en: 'Orthogonal Coroutine Async (mnp::async + fast_io::async)', ja: '直交コルーチン非同期 (mnp::async + fast_io::async)', de: 'Orthogonales Async (mnp::async + fast_io::async)' },
    pages: [
      { id: 'async-model', title: { 'zh-CN': 'mnp::async 观测点偏序与协程分段', 'zh-TW': 'mnp::async 觀測點偏序與協程分段', en: 'mnp::async Observation DAG & Segments', ja: 'mnp::async 観測点 DAG とセグメント', de: 'mnp::async Beobachtungs-DAG & Segmente' } },
      { id: 'async-os', title: { 'zh-CN': '内核提交环：io_uring · IoRing · IOCP · kqueue', 'zh-TW': '核心提交環：io_uring · IoRing · IOCP · kqueue', en: 'Kernel Rings: io_uring · IoRing · IOCP · kqueue', ja: 'カーネルリング：io_uring · IoRing · IOCP · kqueue', de: 'Kernel-Ringe: io_uring · IoRing · IOCP · kqueue' } },
      { id: 'async-user', title: { 'zh-CN': '协程池桥接：schedule_on 与 schedule_coroutines_batch', 'zh-TW': '協程池橋接：schedule_on 與 schedule_coroutines_batch', en: 'Coroutine Pool Bridging: schedule_on & Batch', ja: 'コルーチン・プール連携：schedule_on と一括投入', de: 'Koroutinen-Pool-Brücke: schedule_on & Batch' } },
      { id: 'async-random', title: { 'zh-CN': '第四象限 (1,1)：mnp::async × mnp::parallel* 组合', 'zh-TW': '第四象限 (1,1)：mnp::async × mnp::parallel* 組合', en: 'Quadrant (1,1): Composing mnp::async × mnp::parallel*', ja: '第 4 象限 (1,1)：mnp::async × mnp::parallel* 合成', de: 'Quadrant (1,1): Komposition von mnp::async × mnp::parallel*' } }
    ]
  },
  {
    id: 'libs', icon: 'box',
    title: { 'zh-CN': '算法、密码学与配套库', 'zh-TW': '演算法、密碼學與配套函式庫', en: 'Algorithms, Crypto & Libraries', ja: 'アルゴリズム・暗号・付属ライブラリ', de: 'Algorithmen, Kryptografie & Bibliotheken' },
    pages: [
      { id: 'numeric', title: { 'zh-CN': '整数与浮点算法', 'zh-TW': '整數與浮點演算法', en: 'Integer & Floating-Point Algorithms', ja: '整数・浮動小数点アルゴリズム', de: 'Ganzzahl- & Gleitkomma-Algorithmen' } },
      { id: 'crypto', title: { 'zh-CN': '并行密码学：BLAKE3 两级子树、XOF 与 AES-CTR', 'zh-TW': '平行密碼學：BLAKE3 兩級子樹、XOF 與 AES-CTR', en: 'Parallel Crypto: 2-Tier BLAKE3, XOF & AES-CTR', ja: '並列暗号：2 階層 BLAKE3・XOF・AES-CTR', de: 'Parallele Kryptografie: 2-Stufen-BLAKE3, XOF & AES-CTR' } },
      { id: 'i18n', title: { 'zh-CN': '国际化与区域设置', 'zh-TW': '國際化與地區設定', en: 'Internationalization & Locale', ja: '国際化とロケール', de: 'Internationalisierung & Locale' } },
      { id: 'dsal', title: { 'zh-CN': 'DSAL 容器', 'zh-TW': 'DSAL 容器', en: 'DSAL Containers', ja: 'DSAL コンテナ', de: 'DSAL-Container' } },
      { id: 'drivers', title: { 'zh-CN': '第三方驱动与 C++20 模块', 'zh-TW': '第三方驅動與 C++20 模組', en: 'Third-Party Drivers & C++20 Modules', ja: 'サードパーティ連携と C++20 モジュール', de: 'Drittbibliotheken & C++20-Module' } }
    ]
  },
  {
    id: 'lab', icon: 'lab',
    title: { 'zh-CN': '交互实验室', 'zh-TW': '互動實驗室', en: 'Interactive Lab', ja: 'インタラクティブ・ラボ', de: 'Interaktives Labor' },
    pages: [
      { id: 'playground', title: { 'zh-CN': '四象限 mnp 组合与代码生成沙盒', 'zh-TW': '四象限 mnp 組合與程式碼生成沙盒', en: '4-Quadrant mnp Composer & Code Sandbox', ja: '4 象限 mnp 合成＆コード生成サンドボックス', de: '4-Quadranten-mnp-Baukasten & Code-Sandbox' } },
      { id: 'memory-file-anim', title: { 'zh-CN': '工作窃取、并行管线与非时态内存动画', 'zh-TW': '工作竊取、平行管線與非時態記憶體動畫', en: 'Work-Stealing, Pipeline & Non-Temporal Animations', ja: 'ワークスティーリング・パイプライン・非時間的メモリアニメ', de: 'Work-Stealing-, Pipeline- & Speicher-Animationen' } }
    ]
  },
  {
    id: 'formal', icon: 'proof',
    title: { 'zh-CN': '形式化验证 (Lean 4)', 'zh-TW': '形式化驗證 (Lean 4)', en: 'Formal Verification (Lean 4)', ja: '形式検証 (Lean 4)', de: 'Formale Verifikation (Lean 4)' },
    pages: [
      { id: 'formal-overview', title: { 'zh-CN': '验证方法与 Lean 4.36 工程 (30 定理 0 sorry)', 'zh-TW': '驗證方法與 Lean 4.36 專案 (30 定理 0 sorry)', en: 'Method & Lean 4.36 Suite (30 Theorems, 0 sorry)', ja: '検証方法と Lean 4.36 スイート (全 30 定理・0 sorry)', de: 'Methodik & Lean-4.36-Suite (30 Sätze, 0 sorry)' } },
      { id: 'formal-cdp', title: { 'zh-CN': '概念偏序、指针收敛与四象限正交证明', 'zh-TW': '概念偏序、指標收斂與四象限正交證明', en: 'Proofs: CDP, Pointer Convergence & 4-Quadrant Partition', ja: '証明：CDP・ポインタ収束・4 象限直交分割', de: 'Beweise: CDP, Zeigerkonvergenz & 4-Quadranten-Partition' } },
      { id: 'formal-numeric', title: { 'zh-CN': '数值格式与系统调用合并证明', 'zh-TW': '數值格式與系統呼叫合併證明', en: 'Proofs: Numeric Cohort & Syscall Coalescing', ja: '証明：数値コホートとシステムコール合体', de: 'Beweise: Numerik & Syscall-Koaleszenz' } },
      { id: 'formal-streams', title: { 'zh-CN': '随机访问转码器、边界同步与 BLAKE3 子树证明', 'zh-TW': '隨機存取轉碼器、邊界同步與 BLAKE3 子樹證明', en: 'Proofs: Parallel Transcoders & BLAKE3 Subtree Invariant', ja: '証明：並列トランスコーダと BLAKE3 部分木不変条件', de: 'Beweise: Parallele Transkoder & BLAKE3-Teilbaum-Invariante' } },
      { id: 'formal-async-parallel', title: { 'zh-CN': '三级局部性窃取、缓存行无伪共享与无死锁活性', 'zh-TW': '三級局部性竊取、快取行無偽共享與無死鎖活性', en: 'Proofs: 3-Tier Locality, Cachelines & Deadlock Freedom', ja: '証明：3 階層局所性・偽共有防止・デッドロック自由性', de: 'Beweise: 3-Stufen-Lokalität, Cachelines & Deadlock-Freiheit' } }
    ]
  },
  {
    id: 'perf', icon: 'chart',
    title: { 'zh-CN': '性能基准', 'zh-TW': '效能基準', en: 'Performance', ja: 'パフォーマンス', de: 'Leistung' },
    pages: [
      { id: 'benchmarks', title: { 'zh-CN': '实测基准：7 战全胜 oneTBB 与 mold v2.40.4 加速', 'zh-TW': '實測基準：7 戰全勝 oneTBB 與 mold v2.40.4 加速', en: 'Measured Benchmarks: 7/7 vs oneTBB & mold v2.40.4', ja: '実測ベンチマーク：対 oneTBB 7 戦全勝＆mold v2.40.4 高速化', de: 'Messergebnisse: 7/7 gegen oneTBB & mold v2.40.4' } },
      { id: 'bench-method', title: { 'zh-CN': '测量方法、硬件环境与一键复现', 'zh-TW': '量測方法、硬體環境與一鍵重現', en: 'Methodology, Hardware & Reproduction', ja: '測定方法・ハードウェア・再現手順', de: 'Methodik, Hardware & Reproduktion' } }
    ]
  },
  {
    id: 'ref', icon: 'book',
    title: { 'zh-CN': '参考手册', 'zh-TW': '參考手冊', en: 'Reference', ja: 'リファレンス', de: 'Referenz' },
    pages: [
      { id: 'header-map', title: { 'zh-CN': '头文件、命名空间与模块地图', 'zh-TW': '標頭檔、命名空間與模組地圖', en: 'Header, Namespace & Module Map', ja: 'ヘッダー・名前空間・モジュールマップ', de: 'Header-, Namensraum- & Modul-Übersicht' } },
      { id: 'glossary', title: { 'zh-CN': '术语表', 'zh-TW': '術語表', en: 'Glossary', ja: '用語集', de: 'Glossar' } }
    ]
  }
];
