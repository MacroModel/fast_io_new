/* =========================================================================
   decay-flow widget: step-by-step interactive visualization of fast_io's
   pointer convergence ("往指针靠拢的模板") across ref/decay CPOs,
   (begin, curr, end) put-area triple, fast vs overflow paths, 6 file layers
   (static_cast to io_observer), and OS syscall / zero-syscall region paths.
   ========================================================================= */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FIO = (root.FIO = root.FIO || {});
  FIO.widgets = FIO.widgets || {};
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) { FIO.widgets[name] = def; };
  }

  const SCENARIOS = ['obuf', 'native', 'region', 'c_file', 'to_string'];
  const FILE_LAYERS = ['filebuf_file', 'c_file', 'posix_file', 'win32_file', 'nt_file', 'wine_file'];

  const S = {
    en: {
      scenLbl: 'Endpoint Scenario',
      scen_obuf: 'obuf_file (buffered)',
      scen_native: 'native_file (unbuffered)',
      scen_region: 'oregion_view (0 syscall)',
      scen_c_file: 'c_file (FILE* ptr hack)',
      scen_to_string: 'io::to<std::string>',
      payloadLbl: 'Payload',
      freeLbl: 'Buffer Free (B)',
      pathFast: 'Fast Path · Direct char* Write (0 syscalls)',
      pathOverflow: 'Overflow Path · Flush + OS Syscall',
      pathDirect: 'Unbuffered Direct · Stack/Scatter -> OS Syscall',
      pathRegion: 'Region Pointer · Direct char* Copy (0 syscalls)',
      pathStrlike: 'Strlike Put Area · Grow/Commit (0 syscalls)',
      bufTitle: 'Buffer / Memory Pointer Triple (begin, curr, end)',
      layersTitle: 'Six File Device Layers (static_cast -> io_observer)',
      codeTitle: 'Synchronized Header Template Code',
      bypassLayers: 'Zero-syscall memory path (bypasses OS file layers)',
      syscallTag: 'Syscalls',
      step1Title: '1. Public Operation Entry',
      step1Desc_obuf: 'io::print enters operations::print_freestanding via basic_output_operation_guard.',
      step1Desc_native: 'io::print enters print_freestanding with an unbuffered native_file.',
      step1Desc_region: 'io::rprint enters rprint_region_impl with bounded [0, size) offset check.',
      step1Desc_c_file: 'io::print enters print_freestanding with a C FILE* wrapper (c_file).',
      step1Desc_to_string: 'io::to<std::string> enters to_compiler_constant_checked_entry -> io_strlike_reference_wrapper.',
      step2Title: '2. Reference Normalization (output_stream_ref_define)',
      step2Desc_obuf: 'output_stream_ref_define projects basic_io_buffer to lightweight basic_io_buffer_ref (pointer to buffer triple).',
      step2Desc_native: 'io_stream_ref_define decays native_file to posix_io_observer (or win32/nt_io_observer) holding just an fd/handle.',
      step2Desc_region: 'region_size_define and region_output_data_define expose raw base Val* and byte capacity with 0 ref wrapper overhead.',
      step2Desc_c_file: 'io_stream_ref_define + io_stream_mutex_ref_define acquire flockfile lock and decay to unlocked c_io_observer_unlocked.',
      step2Desc_to_string: 'io_strlike_reference_wrapper borrows std::string* and bridges strlike_runtime_* CPOs to obuffer_* CPOs.',
      step3Title: '3. Capability Probe & Pointer Triple (begin, curr, end)',
      step3Desc_obuf: 'has_obuffer_basic_operations proves obuffer_begin/curr/end return char* and computes avail = end - curr.',
      step3Desc_native: 'has_obuffer_basic_operations is false on posix_io_observer; dispatcher selects materialized stack/scatter write.',
      step3Desc_region: 'contiguous_output_region proves raw_base + offset fits in [0, rsize); pointer target = raw_base + offset.',
      step3Desc_c_file: 'glibc.h pointer hack exposes fp->_IO_write_base, fp->_IO_write_ptr, fp->_IO_write_end directly as char*.',
      step3Desc_to_string: 'obuffer_curr / obuffer_end inspect std::string spare capacity between size() and capacity().',
      step4TitleFast: '4. Fast Path: Direct char* Write & obuffer_set_curr',
      step4TitleOverflow: '4. Overflow Path: Flush / Reserve Before Write',
      step4TitleDirect: '4. Materialize Range & Dispatch write_all_decay',
      step4TitleRegion: '4. Direct Region Pointer Materialization (0 Syscalls)',
      step4DescFast: 'Payload ({len} B) <= free ({free} B): print_reserve_define writes straight to curr and updates obuffer_set_curr in registers.',
      step4DescOverflow_obuf: 'Payload ({len} B) > free ({free} B): obuffer_minimum_size_flush_prepare_define / write_all_overflow_define flushes pending bytes.',
      step4DescOverflow_c_file: 'Payload ({len} B) > free ({free} B): falls back to write_all_cold_impl -> write_some_bytes_overflow_define (fwrite_unlocked).',
      step4DescOverflow_to_string: 'Payload ({len} B) > spare ({free} B): obuffer_flush_reserve_define calls strlike_runtime_reserve to grow std::string.',
      step4DescDirect: 'Unbuffered stream materializes reserve output into a stack buffer [buf, end) and enters write_all_decay_dispatch.',
      step4DescRegion: 'try_rprint_direct_contiguous / rprint_bounded_contiguous_cold_impl writes directly to raw_base + offset and returns end offset.',
      step5Title: '5. File Layer Convergence (static_cast -> io_observer)',
      step5Desc_obuf: 'On flush/overflow, basic_io_buffer_ref::handle decays via output_stream_ref -> posix_io_observer / win32 / nt_io_observer.',
      step5Desc_native: 'Every file layer (filebuf_file -> c_file -> posix_file -> win32_file -> nt_file -> wine_file) casts down to its lower io_observer.',
      step5Desc_c_file: 'c_io_observer_unlocked writes into FILE* buffer or flushes via fwrite_unlocked / lower posix_io_observer fd.',
      step5Desc_zero: 'Memory-only target: no OS file handle or lower io_observer syscall layer is ever entered.',
      step6TitleSys: '6. Bottom CPO -> OS Kernel Syscall',
      step6TitleNoSys: '6. Committed in Memory (0 OS Syscalls)',
      step6DescSys_posix: 'write_some_bytes_overflow_define calls system_call<__NR_write> (or WriteFile / NtWriteFile) on raw [first, last) byte pointers.',
      step6DescSys_c_file: 'c_file overflow invokes c_fwrite_unlocked_impl -> libc __overflow / write(2) syscall on the underlying fd.',
      step6DescNoSys_fast: 'Fast path succeeded completely in user-space buffer! obuffer_set_curr advances curr with 0 OS syscalls.',
      step6DescNoSys_region: 'rprint returns offset + written bytes immediately. Zero buffering, zero heap, zero syscalls.',
      step6DescNoSys_to_string: 'obuffer_set_curr updates std::string logical size via strlike_runtime_set_curr and returns the new std::string.'
    },
    'zh-CN': {
      scenLbl: '端点场景',
      scen_obuf: 'obuf_file (用户态缓冲)',
      scen_native: 'native_file (无缓冲)',
      scen_region: 'oregion_view (0 系统调用)',
      scen_c_file: 'c_file (FILE* 指针黑客)',
      scen_to_string: 'io::to<std::string>',
      payloadLbl: '输出载荷',
      freeLbl: '缓冲剩余空间 (B)',
      pathFast: '快路径 · 直接 char* 写入 (0 次系统调用)',
      pathOverflow: '溢出路径 · 冲刷并触发 OS 系统调用',
      pathDirect: '无缓冲直写 · 栈/分散物化 -> OS 系统调用',
      pathRegion: '区域指针 · 直接 char* 拷贝 (0 次系统调用)',
      pathStrlike: 'Strlike 写区 · 扩容与游标提交 (0 次系统调用)',
      bufTitle: '缓冲 / 内存指针三元组 (begin, curr, end)',
      layersTitle: '六层文件设备模型 (static_cast 向下转型为 io_observer)',
      codeTitle: '同步联动头文件模板代码',
      bypassLayers: '纯内存零系统调用路径（绕过 OS 文件设备层）',
      syscallTag: '系统调用次数',
      step1Title: '1. 公共操作入口',
      step1Desc_obuf: 'io::print 通过 basic_output_operation_guard 进入 operations::print_freestanding。',
      step1Desc_native: 'io::print 携带无缓冲 native_file 进入 print_freestanding。',
      step1Desc_region: 'io::rprint 进入 rprint_region_impl 并执行有界 [0, size) 偏移校验。',
      step1Desc_c_file: 'io::print 携带 C FILE* 封装 (c_file) 进入 print_freestanding。',
      step1Desc_to_string: 'io::to<std::string> 经由 to_compiler_constant_checked_entry 进入 io_strlike_reference_wrapper。',
      step2Title: '2. 引用归一化（向指针靠拢边界 output_stream_ref_define）',
      step2Desc_obuf: 'output_stream_ref_define 将 basic_io_buffer 投影为轻量的 basic_io_buffer_ref。',
      step2Desc_native: 'io_stream_ref_define 将 native_file 衰减为仅持有一个 fd/handle 的 posix_io_observer（或 win32/nt_io_observer）。',
      step2Desc_region: 'region_size_define 与 region_output_data_define 直接暴露基址指针 Val* 与字节容量，零包装开销。',
      step2Desc_c_file: 'io_stream_ref_define 与 io_stream_mutex_ref_define 获取 flockfile 锁并解锁衰减为 c_io_observer_unlocked。',
      step2Desc_to_string: 'io_strlike_reference_wrapper 借用 std::string*，将 strlike_runtime_* 原语桥接为 obuffer_* 接口。',
      step3Title: '3. 能力探测与指针三元组 (begin, curr, end)',
      step3Desc_obuf: 'has_obuffer_basic_operations 验证 obuffer_begin/curr/end 均为 char*，计算剩余容量 end - curr。',
      step3Desc_native: 'posix_io_observer 不满足 has_obuffer_basic_operations，分派器选用栈缓冲或分散物化写入。',
      step3Desc_region: 'contiguous_output_region 证明 raw_base + offset 落在 [0, rsize) 内，目标写指针即为 raw_base + offset。',
      step3Desc_c_file: 'glibc.h 指针黑客直接将 fp->_IO_write_base / _ptr / _end 作为 char* 三元组暴露出来。',
      step3Desc_to_string: 'obuffer_curr / obuffer_end 检查 std::string 在 size() 与 capacity() 之间的空闲写区。',
      step4TitleFast: '4. 快路径：直接向 char* 格式化并推进 obuffer_set_curr',
      step4TitleOverflow: '4. 溢出路径：冲刷 / 扩容后写回',
      step4TitleDirect: '4. 栈缓冲物化并进入 write_all_decay_dispatch',
      step4TitleRegion: '4. 区域指针直接写入（0 次系统调用）',
      step4DescFast: '载荷 ({len} B) <= 剩余 ({free} B)：print_reserve_define 直接写入 curr，并在寄存器中通过 obuffer_set_curr 提交新指针。',
      step4DescOverflow_obuf: '载荷 ({len} B) > 剩余 ({free} B)：调用 obuffer_minimum_size_flush_prepare_define / write_all_overflow_define 冲刷旧缓冲。',
      step4DescOverflow_c_file: '载荷 ({len} B) > 剩余 ({free} B)：回退至 write_all_cold_impl -> write_some_bytes_overflow_define (fwrite_unlocked)。',
      step4DescOverflow_to_string: '载荷 ({len} B) > 空闲 ({free} B)：obuffer_flush_reserve_define 调用 strlike_runtime_reserve 为 std::string 扩容。',
      step4DescDirect: '无缓冲流将内容格式化到栈缓冲区 [buf, end)，随后以裸指针区间进入 write_all_decay_dispatch。',
      step4DescRegion: 'try_rprint_direct_contiguous / rprint_bounded_contiguous_cold_impl 直接写向 raw_base + offset 并返回新偏移。',
      step5Title: '5. 六层文件模型向下收敛（static_cast 至底层 io_observer）',
      step5Desc_obuf: '缓冲溢出时，basic_io_buffer_ref::handle 经 output_stream_ref 衰减为 posix_io_observer / win32 / nt_io_observer。',
      step5Desc_native: '自顶向下（filebuf_file -> c_file -> posix_file -> win32_file -> nt_file -> wine_file）可通过 static_cast 转为更底层观察者。',
      step5Desc_c_file: 'c_io_observer_unlocked 写满 stdio 缓冲后由 fwrite_unlocked / 底层 fd 向下刷盘。',
      step5Desc_zero: '纯内存目标：完全不进入 OS 文件句柄层或底层 io_observer 系统调用。',
      step6TitleSys: '6. 最底层字节原语 -> OS 内核系统调用',
      step6TitleNoSys: '6. 纯内存提交完成（0 次 OS 系统调用）',
      step6DescSys_posix: 'write_some_bytes_overflow_define 直接向 system_call<__NR_write>（或 WriteFile / NtWriteFile）传递裸字节指针 [first, last)。',
      step6DescSys_c_file: 'c_file 溢出调用 c_fwrite_unlocked_impl -> libc __overflow / 底层 write(2) 系统调用。',
      step6DescNoSys_fast: '快路径全程在用户态缓冲区完成！obuffer_set_curr 仅修改指针，系统调用次数为 0。',
      step6DescNoSys_region: 'rprint 直接返回 offset + 写入字节数：零缓冲、零堆分配、零系统调用。',
      step6DescNoSys_to_string: 'obuffer_set_curr 通过 strlike_runtime_set_curr 更新 std::string 长度并直接返回目标字符串。'
    },
    'zh-TW': {
      scenLbl: '端點場景',
      scen_obuf: 'obuf_file (使用者態緩衝)',
      scen_native: 'native_file (無緩衝)',
      scen_region: 'oregion_view (0 系統呼叫)',
      scen_c_file: 'c_file (FILE* 指標技巧)',
      scen_to_string: 'io::to<std::string>',
      payloadLbl: '輸出載荷',
      freeLbl: '緩衝剩餘空間 (B)',
      pathFast: '快路徑 · 直接 char* 寫入 (0 次系統呼叫)',
      pathOverflow: '溢位路徑 · 沖刷並觸發 OS 系統呼叫',
      pathDirect: '無緩衝直寫 · 堆疊/分散具體化 -> OS 系統呼叫',
      pathRegion: '區域指標 · 直接 char* 拷貝 (0 次系統呼叫)',
      pathStrlike: 'Strlike 寫區 · 擴容與游標提交 (0 次系統呼叫)',
      bufTitle: '緩衝 / 記憶體指標三元組 (begin, curr, end)',
      layersTitle: '六層檔案裝置模型 (static_cast 向下轉型為 io_observer)',
      codeTitle: '同步連動標頭檔樣板程式碼',
      bypassLayers: '純記憶體零系統呼叫路徑（繞過 OS 檔案裝置層）',
      syscallTag: '系統呼叫次數',
      step1Title: '1. 公開操作入口',
      step1Desc_obuf: 'io::print 透過 basic_output_operation_guard 進入 operations::print_freestanding。',
      step1Desc_native: 'io::print 攜帶無緩衝 native_file 進入 print_freestanding。',
      step1Desc_region: 'io::rprint 進入 rprint_region_impl 並執行有界 [0, size) 位移校驗。',
      step1Desc_c_file: 'io::print 攜帶 C FILE* 封裝 (c_file) 進入 print_freestanding。',
      step1Desc_to_string: 'io::to<std::string> 經由 to_compiler_constant_checked_entry 進入 io_strlike_reference_wrapper。',
      step2Title: '2. 參考正規化（往指標收斂邊界 output_stream_ref_define）',
      step2Desc_obuf: 'output_stream_ref_define 將 basic_io_buffer 投影為輕量級的 basic_io_buffer_ref。',
      step2Desc_native: 'io_stream_ref_define 將 native_file 衰減為僅持有一個 fd/handle 的 posix_io_observer（或 win32/nt_io_observer）。',
      step2Desc_region: 'region_size_define 與 region_output_data_define 直接暴露基底位址指標 Val* 與位元組容量，零包裝開銷。',
      step2Desc_c_file: 'io_stream_ref_define 與 io_stream_mutex_ref_define 取得 flockfile 鎖並解鎖衰減為 c_io_observer_unlocked。',
      step2Desc_to_string: 'io_strlike_reference_wrapper 借用 std::string*，將 strlike_runtime_* 原語橋接為 obuffer_* 介面。',
      step3Title: '3. 能力探測與指標三元組 (begin, curr, end)',
      step3Desc_obuf: 'has_obuffer_basic_operations 驗證 obuffer_begin/curr/end 皆為 char*，計算剩餘容量 end - curr。',
      step3Desc_native: 'posix_io_observer 不滿足 has_obuffer_basic_operations，分派器選用堆疊緩衝或分散具體化寫入。',
      step3Desc_region: 'contiguous_output_region 證明 raw_base + offset 落在 [0, rsize) 內，目標寫入指標即為 raw_base + offset。',
      step3Desc_c_file: 'glibc.h 指標技巧直接將 fp->_IO_write_base / _ptr / _end 作為 char* 三元組暴露出來。',
      step3Desc_to_string: 'obuffer_curr / obuffer_end 檢查 std::string 在 size() 與 capacity() 之間的空閒寫區。',
      step4TitleFast: '4. 快路徑：直接向 char* 格式化並推進 obuffer_set_curr',
      step4TitleOverflow: '4. 溢位路徑：沖刷 / 擴容後寫回',
      step4TitleDirect: '4. 堆疊緩衝具體化並進入 write_all_decay_dispatch',
      step4TitleRegion: '4. 區域指標直接寫入（0 次系統呼叫）',
      step4DescFast: '載荷 ({len} B) <= 剩餘 ({free} B)：print_reserve_define 直接寫入 curr，並在暫存器中透過 obuffer_set_curr 提交新指標。',
      step4DescOverflow_obuf: '載荷 ({len} B) > 剩餘 ({free} B)：呼叫 obuffer_minimum_size_flush_prepare_define / write_all_overflow_define 沖刷舊緩衝。',
      step4DescOverflow_c_file: '載荷 ({len} B) > 剩餘 ({free} B)：回退至 write_all_cold_impl -> write_some_bytes_overflow_define (fwrite_unlocked)。',
      step4DescOverflow_to_string: '載荷 ({len} B) > 空閒 ({free} B)：obuffer_flush_reserve_define 呼叫 strlike_runtime_reserve 為 std::string 擴容。',
      step4DescDirect: '無緩衝串流將內容格式化到堆疊緩衝區 [buf, end)，隨後以裸指標區間進入 write_all_decay_dispatch。',
      step4DescRegion: 'try_rprint_direct_contiguous / rprint_bounded_contiguous_cold_impl 直接寫向 raw_base + offset 並回傳新位移。',
      step5Title: '5. 六層檔案模型向下收斂（static_cast 至底層 io_observer）',
      step5Desc_obuf: '緩衝溢位時，basic_io_buffer_ref::handle 經 output_stream_ref 衰減為 posix_io_observer / win32 / nt_io_observer。',
      step5Desc_native: '自頂向下（filebuf_file -> c_file -> posix_file -> win32_file -> nt_file -> wine_file）可透過 static_cast 轉為更底層觀察者。',
      step5Desc_c_file: 'c_io_observer_unlocked 寫滿 stdio 緩衝後由 fwrite_unlocked / 底層 fd 向下刷盤。',
      step5Desc_zero: '純記憶體目標：完全不進入 OS 檔案控制代碼層或底層 io_observer 系統呼叫。',
      step6TitleSys: '6. 最底層位元組原語 -> OS 核心系統呼叫',
      step6TitleNoSys: '6. 純記憶體提交完成（0 次 OS 系統呼叫）',
      step6DescSys_posix: 'write_some_bytes_overflow_define 直接向 system_call<__NR_write>（或 WriteFile / NtWriteFile）傳遞裸位元組指標 [first, last)。',
      step6DescSys_c_file: 'c_file 溢位呼叫 c_fwrite_unlocked_impl -> libc __overflow / 底層 write(2) 系統呼叫。',
      step6DescNoSys_fast: '快路徑全程在使用者態緩衝區完成！obuffer_set_curr 僅修改指標，系統呼叫次數為 0。',
      step6DescNoSys_region: 'rprint 直接回傳 offset + 寫入位元組數：零緩衝、零堆積配置、零系統呼叫。',
      step6DescNoSys_to_string: 'obuffer_set_curr 透過 strlike_runtime_set_curr 更新 std::string 長度並直接回傳目標字串。'
    },
    ja: {
      scenLbl: 'エンドポイント',
      scen_obuf: 'obuf_file (バッファ付)',
      scen_native: 'native_file (非バッファ)',
      scen_region: 'oregion_view (0 syscall)',
      scen_c_file: 'c_file (FILE* ポインタ)',
      scen_to_string: 'io::to<std::string>',
      payloadLbl: '出力データ',
      freeLbl: 'バッファ残量 (B)',
      pathFast: '高速パス · 直接 char* 書込 (0 syscall)',
      pathOverflow: 'オーバーフロー · フラッシュ + OS syscall',
      pathDirect: '非バッファ直書 · スタック実体化 -> OS syscall',
      pathRegion: '領域ポインタ · 直接 char* コピー (0 syscall)',
      pathStrlike: 'Strlike 領域 · 拡張とカーソル更新 (0 syscall)',
      bufTitle: 'バッファ / メモリ ポインタ三つ組 (begin, curr, end)',
      layersTitle: '6 層ファイルモデル (static_cast -> io_observer)',
      codeTitle: '連動ヘッダテンプレートコード',
      bypassLayers: '純メモリ 0 システムコール経路（OS ファイル層をバイパス）',
      syscallTag: 'システムコール',
      step1Title: '1. 公開操作エントリ',
      step1Desc_obuf: 'io::print は basic_output_operation_guard 経由で operations::print_freestanding へ入ります。',
      step1Desc_native: 'io::print は非バッファの native_file を伴い print_freestanding へ入ります。',
      step1Desc_region: 'io::rprint は rprint_region_impl に入り [0, size) 境界検査を実行します。',
      step1Desc_c_file: 'io::print は C FILE* ラッパ (c_file) を伴い print_freestanding へ入ります。',
      step1Desc_to_string: 'io::to<std::string> は to_compiler_constant_checked_entry から io_strlike_reference_wrapper へ渡ります。',
      step2Title: '2. 参照正規化 (output_stream_ref_define)',
      step2Desc_obuf: 'output_stream_ref_define が basic_io_buffer を軽量な basic_io_buffer_ref へ射影します。',
      step2Desc_native: 'io_stream_ref_define が native_file を fd/handle のみの posix_io_observer（または win32/nt）へ収束させます。',
      step2Desc_region: 'region_size_define と region_output_data_define が基底ポインタ Val* と容量を直接公開します。',
      step2Desc_c_file: 'io_stream_ref_define と mutex_ref が flockfile を取得し c_io_observer_unlocked へ収束させます。',
      step2Desc_to_string: 'io_strlike_reference_wrapper が std::string* を借り strlike_runtime_* を obuffer_* に接続します。',
      step3Title: '3. 能力判定とポインタ三つ組 (begin, curr, end)',
      step3Desc_obuf: 'has_obuffer_basic_operations が obuffer_begin/curr/end を検証し残容量 end - curr を算出します。',
      step3Desc_native: 'posix_io_observer は obuffer を持たないため、スタック/スキャッタ実体化経路が選ばれます。',
      step3Desc_region: 'contiguous_output_region が raw_base + offset の境界内を保証し、直接書込先を得ます。',
      step3Desc_c_file: 'glibc.h のポインタ操作が fp->_IO_write_base / _ptr / _end を char* として公開します。',
      step3Desc_to_string: 'obuffer_curr / obuffer_end が std::string の余剰キャパシティを確認します。',
      step4TitleFast: '4. 高速パス: 直接 char* 書込と obuffer_set_curr',
      step4TitleOverflow: '4. オーバーフロー: フラッシュ / 容量拡張',
      step4TitleDirect: '4. スタック実体化と write_all_decay_dispatch',
      step4TitleRegion: '4. 領域ポインタ直接書込 (0 syscall)',
      step4DescFast: 'データ ({len} B) <= 残量 ({free} B): print_reserve_define が curr へ直書きし obuffer_set_curr のみ実行します。',
      step4DescOverflow_obuf: 'データ ({len} B) > 残量 ({free} B): obuffer_minimum_size_flush_prepare_define / write_all_overflow_define が既存バッファを排出します。',
      step4DescOverflow_c_file: 'データ ({len} B) > 残量 ({free} B): write_all_cold_impl -> write_some_bytes_overflow_define (fwrite_unlocked) へ進みます。',
      step4DescOverflow_to_string: 'データ ({len} B) > 残量 ({free} B): obuffer_flush_reserve_define が strlike_runtime_reserve で容量を拡張します。',
      step4DescDirect: '非バッファ出力はスタック [buf, end) にフォーマットした上で write_all_decay_dispatch へ渡します。',
      step4DescRegion: 'try_rprint_direct_contiguous 等が raw_base + offset へ直接書き込み新オフセットを返します。',
      step5Title: '5. 6 層ファイルモデルの下層収束 (static_cast -> io_observer)',
      step5Desc_obuf: '排出時、basic_io_buffer_ref::handle が output_stream_ref 経由で posix_io_observer 等へ渡ります。',
      step5Desc_native: '上位から下位（filebuf_file -> c_file -> posix_file -> win32_file -> nt_file -> wine_file）へ static_cast で降下可能です。',
      step5Desc_c_file: 'c_io_observer_unlocked が stdio バッファ溢れ時に fwrite_unlocked / fd へ渡します。',
      step5Desc_zero: '純メモリ先: OS ファイル層および下位 io_observer は一切経由しません。',
      step6TitleSys: '6. 最下層 CPO -> OS カーネルシステムコール',
      step6TitleNoSys: '6. メモリ内コミット完了 (0 OS syscall)',
      step6DescSys_posix: 'write_some_bytes_overflow_define が生バイトポインタ [first, last) で system_call<__NR_write> 等を発行します。',
      step6DescSys_c_file: 'c_file の溢れは c_fwrite_unlocked_impl -> libc __overflow / write(2) を呼び出します。',
      step6DescNoSys_fast: 'ユーザー空間バッファ内で完結！ obuffer_set_curr のポインタ更新のみで syscall は 0 回です。',
      step6DescNoSys_region: 'rprint は offset + 書込バイト数を返して終了します。バッファ・ヒープ・syscall 全てゼロです。',
      step6DescNoSys_to_string: 'obuffer_set_curr が strlike_runtime_set_curr で std::string の長さを確定し返却します。'
    },
    de: {
      scenLbl: 'Endpunkt-Szenario',
      scen_obuf: 'obuf_file (gepuffert)',
      scen_native: 'native_file (ungepuffert)',
      scen_region: 'oregion_view (0 Syscalls)',
      scen_c_file: 'c_file (FILE*-Zeigertrick)',
      scen_to_string: 'io::to<std::string>',
      payloadLbl: 'Nutzlast',
      freeLbl: 'Puffer frei (B)',
      pathFast: 'Fast Path · Direktes char*-Schreiben (0 Syscalls)',
      pathOverflow: 'Overflow Path · Flush + OS-Syscall',
      pathDirect: 'Ungepuffert · Stack/Scatter -> OS-Syscall',
      pathRegion: 'Regionszeiger · Direkte char*-Kopie (0 Syscalls)',
      pathStrlike: 'Strlike Put-Area · Wachstum/Commit (0 Syscalls)',
      bufTitle: 'Puffer- / Speicher-Zeigertripel (begin, curr, end)',
      layersTitle: 'Sechs Dateischichten (static_cast -> io_observer)',
      codeTitle: 'Synchronisierter Header-Template-Code',
      bypassLayers: 'Reiner Speicherpfad ohne Syscalls (umgeht OS-Dateischichten)',
      syscallTag: 'Syscalls',
      step1Title: '1. Öffentlicher Einstiegspunkt',
      step1Desc_obuf: 'io::print tritt über basic_output_operation_guard in operations::print_freestanding ein.',
      step1Desc_native: 'io::print tritt mit einem ungepufferten native_file in print_freestanding ein.',
      step1Desc_region: 'io::rprint tritt in rprint_region_impl mit begrenzter [0, size)-Prüfung ein.',
      step1Desc_c_file: 'io::print tritt mit dem C-FILE*-Wrapper (c_file) in print_freestanding ein.',
      step1Desc_to_string: 'io::to<std::string> erreicht über to_compiler_constant_checked_entry den io_strlike_reference_wrapper.',
      step2Title: '2. Referenz-Normalisierung (output_stream_ref_define)',
      step2Desc_obuf: 'output_stream_ref_define projiziert basic_io_buffer auf einen leichtgewichtigen basic_io_buffer_ref.',
      step2Desc_native: 'io_stream_ref_define reduziert native_file auf einen posix_io_observer (bzw. win32/nt_io_observer).',
      step2Desc_region: 'region_size_define und region_output_data_define liefern direkt Basiszeiger Val* und Bytegröße.',
      step2Desc_c_file: 'io_stream_ref_define + mutex_ref sperren FILE* und reduzieren auf c_io_observer_unlocked.',
      step2Desc_to_string: 'io_strlike_reference_wrapper borgt std::string* und verbindet strlike_runtime_* mit obuffer_*.',
      step3Title: '3. Fähigkeitsprüfung & Zeigertripel (begin, curr, end)',
      step3Desc_obuf: 'has_obuffer_basic_operations prüft obuffer_begin/curr/end als char* und berechnet end - curr.',
      step3Desc_native: 'posix_io_observer hat keinen obuffer; der Dispatcher wählt Stack-/Scatter-Materialisierung.',
      step3Desc_region: 'contiguous_output_region prüft raw_base + offset innerhalb [0, rsize).',
      step3Desc_c_file: 'Der Pointer-Hack in glibc.h legt fp->_IO_write_base / _ptr / _end direkt als char* offen.',
      step3Desc_to_string: 'obuffer_curr / obuffer_end prüfen die freie Reservekapazität von std::string.',
      step4TitleFast: '4. Fast Path: Direkt nach char* schreiben & obuffer_set_curr',
      step4TitleOverflow: '4. Overflow Path: Flush / Reserve vor Schreiben',
      step4TitleDirect: '4. Stack-Materialisierung & write_all_decay_dispatch',
      step4TitleRegion: '4. Direktes Regions-Schreiben (0 Syscalls)',
      step4DescFast: 'Nutzlast ({len} B) <= frei ({free} B): print_reserve_define schreibt direkt auf curr und setzt obuffer_set_curr.',
      step4DescOverflow_obuf: 'Nutzlast ({len} B) > frei ({free} B): obuffer_minimum_size_flush_prepare_define / write_all_overflow_define leert den Puffer.',
      step4DescOverflow_c_file: 'Nutzlast ({len} B) > frei ({free} B): Rückfall auf write_all_cold_impl -> write_some_bytes_overflow_define (fwrite_unlocked).',
      step4DescOverflow_to_string: 'Nutzlast ({len} B) > frei ({free} B): obuffer_flush_reserve_define vergrößert std::string via strlike_runtime_reserve.',
      step4DescDirect: 'Ungepufferter Stream materialisiert in einen Stackpuffer [buf, end) und ruft write_all_decay_dispatch.',
      step4DescRegion: 'try_rprint_direct_contiguous schreibt direkt an raw_base + offset und liefert den neuen Offset zurück.',
      step5Title: '5. Konvergenz der 6 Dateischichten (static_cast -> io_observer)',
      step5Desc_obuf: 'Beim Flush reduziert basic_io_buffer_ref::handle via output_stream_ref auf posix/win32/nt_io_observer.',
      step5Desc_native: 'Jede Schicht (filebuf_file -> c_file -> posix_file -> win32_file -> nt_file -> wine_file) castet zum unteren io_observer.',
      step5Desc_c_file: 'c_io_observer_unlocked nutzt FILE*-Puffer oder leert über fwrite_unlocked / darunterliegendes fd.',
      step5Desc_zero: 'Reines Speicherziel: keine OS-Dateischicht und kein Syscall wird betreten.',
      step6TitleSys: '6. Unterstes Byte-CPO -> OS-Kernel-Syscall',
      step6TitleNoSys: '6. Im Speicher abgeschlossen (0 OS-Syscalls)',
      step6DescSys_posix: 'write_some_bytes_overflow_define ruft system_call<__NR_write> (oder WriteFile / NtWriteFile) mit rohen Bytezeigern auf.',
      step6DescSys_c_file: 'c_file-Overflow ruft c_fwrite_unlocked_impl -> libc __overflow / write(2) auf.',
      step6DescNoSys_fast: 'Fast Path vollständig im Userspace-Puffer abgeschlossen! Nur obuffer_set_curr, 0 Syscalls.',
      step6DescNoSys_region: 'rprint liefert direkt offset + geschriebene Bytes ohne Puffer, Heap oder Syscall.',
      step6DescNoSys_to_string: 'obuffer_set_curr aktualisiert std::string via strlike_runtime_set_curr und gibt das Ergebnis zurück.'
    }
  };

  /* Verified verbatim snippets & citations from include/ headers */
  const CODE_SNIPPETS = {
    entry_print: {
      file: 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h',
      line: 26789,
      hl: [5, 6, 8],
      code:
`// include/fast_io_core_impl/operations/printimpl/print_freestanding.h:26789
template <bool line, typename output, typename... Args>
inline constexpr void print_freestanding(output &&outstm, Args &&...args)
{
    ::fast_io::operations::basic_output_operation_guard<output &&> guard{outstm};
    decltype(auto) outref = guard.ref(); // calls output_stream_ref(outstm)
    ::fast_io::operations::decay::
        print_freestanding_compiler_constant_pre_normalization<line>(
            outref, ::std::forward<Args>(args)...);
    guard.commit();
}`
    },
    entry_rprint: {
      file: 'include/fast_io_core_impl/operations/region/impl.h',
      line: 5139,
      hl: [4, 7],
      code:
`// include/fast_io_core_impl/operations/region/impl.h:5139 & :2926
template <::std::integral DefaultChar = char, typename Reg, typename... Args>
inline constexpr ::std::size_t rprint(Reg &&reg, ::std::size_t offset, Args &&...args)
{
    ::std::size_t const rsize{region_size_define(out)}; // region_view.h:456
    if (offset > rsize) [[unlikely]] raise_region_overflow();
    // -> try_rprint_direct_contiguous / rprint_bounded_contiguous_cold_impl
    return details::rprint_region_impl<false, DefaultChar>(reg, offset, ...);
}`
    },
    entry_to: {
      file: 'include/fast_io_core_impl/to.h',
      line: 2853,
      hl: [3, 6],
      code:
`// include/fast_io_core_impl/to.h:2853 & :2716
template <typename T, typename... Args>
[[nodiscard]] inline constexpr T to(Args &&...args)
{
    return ::fast_io::basic_to<char, T>(::std::forward<Args>(args)...);
    // -> io_strlike_reference_wrapper<char, std::string>
}`
    },
    ref_base: {
      file: 'include/fast_io_core_impl/operations/refs/base.h',
      line: 432,
      hl: [4, 7, 11],
      code:
`// include/fast_io_core_impl/operations/refs/base.h:432
template <typename T>
    requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<T>)
inline constexpr decltype(auto) output_stream_ref(T &&t)
{
    if constexpr (::fast_io::operations::defines::has_output_stream_ref_define<T>)
    {
        using result_type = decltype(output_stream_ref_define(::fast_io::freestanding::forward<T>(t)));
        if constexpr (::fast_io::operations::defines::stream_ref_result_borrows_lvalue<result_type>)
            return output_stream_ref_define(::fast_io::freestanding::forward<T>(t));
        else
            return ::std::remove_cvref_t<result_type>(output_stream_ref_define(...));
    }
    else { return io_stream_ref_define(::fast_io::freestanding::forward<T>(t)); }
}`
    },
    ref_region: {
      file: 'include/fast_io_core_impl/region_view.h',
      line: 456,
      hl: [3, 7],
      code:
`// include/fast_io_core_impl/region_view.h:456, :462, :616
template <details::region_value_type Val>
[[nodiscard]] inline constexpr ::std::size_t region_size_define(basic_oregion_view<Val> v) noexcept
{ return v.size_bytes(); }

template <details::region_value_type Val>
[[nodiscard]] inline constexpr Val *region_output_data_define(basic_oregion_view<Val> v) noexcept
{ return v.begin_ptr; }`
    },
    probe_obuffer: {
      file: 'include/fast_io_core_impl/operations/refs/output_stream.h',
      line: 47,
      hl: [3, 4, 5, 6],
      code:
`// include/fast_io_core_impl/operations/refs/output_stream.h:47
template <typename T>
concept has_obuffer_basic_operations = requires(T instm) {
    { obuffer_begin(instm) } -> ::std::same_as<typename decltype(instm)::output_char_type *>;
    { obuffer_curr(instm) }  -> ::std::same_as<typename decltype(instm)::output_char_type *>;
    { obuffer_end(instm) }   -> ::std::same_as<typename decltype(instm)::output_char_type *>;
    { obuffer_set_curr(instm, obuffer_curr(instm)) } -> ::std::same_as<void>;
};`
    },
    probe_c_hack: {
      file: 'include/fast_io_legacy_impl/c/glibc.h',
      line: 33,
      hl: [2, 3, 4, 5],
      code:
`// include/fast_io_legacy_impl/c/glibc.h:33-51
inline constexpr char *obuffer_begin(c_io_observer_unlocked cio) noexcept { return cio.fp->_IO_write_base; }
inline constexpr char *obuffer_curr(c_io_observer_unlocked cio) noexcept  { return cio.fp->_IO_write_ptr; }
inline constexpr char *obuffer_end(c_io_observer_unlocked cio) noexcept   { return cio.fp->_IO_write_end; }
inline constexpr void obuffer_set_curr(c_io_observer_unlocked cio, char *ptr) noexcept
{ cio.fp->_IO_write_ptr = ptr; }`
    },
    probe_strlike: {
      file: 'include/fast_io_core_impl/operations/strlike_reference_wrapper.h',
      line: 186,
      hl: [3, 5, 7],
      code:
`// include/fast_io_core_impl/operations/strlike_reference_wrapper.h:186-248
template <::std::integral char_type, typename T>
inline constexpr char_type *obuffer_curr(io_strlike_reference_wrapper<char_type, T> bref)
{ return strlike_runtime_curr(::fast_io::io_strlike_type<char_type, T>, *bref.ptr); }

template <::std::integral char_type, typename T>
inline constexpr void obuffer_set_curr(io_strlike_reference_wrapper<char_type, T> bref, char_type *i)
{ return strlike_runtime_set_curr(::fast_io::io_strlike_type<char_type, T>, *bref.ptr, i); }`
    },
    fast_obuffer: {
      file: 'include/fast_io_core_impl/operations/printimpl/print_freestanding.h',
      line: 4543,
      hl: [2, 3, 4, 7, 8],
      code:
`// include/fast_io_core_impl/operations/printimpl/print_freestanding.h:4543-4582
char_type *bcurr{obuffer_curr(outstm)};
char_type *bend{obuffer_end(outstm)};
bool fits{size <= print_obuffer_remaining_size<char_type, output>(bcurr, bend)};
if (fits) [[likely]]
{
    bcurr = print_reserve_define(io_reserve_type<char_type, value_type>, bcurr, t);
    obuffer_set_curr(outstm, bcurr); // pointer advance only; 0 syscalls!
}`
    },
    overflow_obuffer: {
      file: 'include/fast_io_freestanding_impl/io_buffer/output.h',
      line: 222,
      hl: [3, 6, 8],
      code:
`// include/fast_io_freestanding_impl/io_buffer/output.h:222 & :184
if (!fits) [[unlikely]] {
    obuffer_minimum_size_flush_prepare_define(outstm); // flushes [begin, curr)
}
// -> write_all_overflow_define(basic_io_buffer_ref<T> iobref, first, last):
decltype(auto) outref = ::fast_io::operations::output_stream_ref(iobref.iobptr->handle);
::fast_io::details::io_buffer::write_all_typical_case<char_type>(
    outref, iobref.iobptr->output_buffer, first, last);`
    },
    overflow_strlike: {
      file: 'include/fast_io_core_impl/operations/strlike_reference_wrapper.h',
      line: 254,
      hl: [3, 5],
      code:
`// include/fast_io_core_impl/operations/strlike_reference_wrapper.h:254-274
inline constexpr void obuffer_flush_reserve_define(
    io_strlike_reference_wrapper<char_type, T> bref, ::std::size_t to_reserve)
{
    to_reserve = add_or_overflow_die(static_cast<::std::size_t>(obuffer_curr(bref) - obuffer_begin(bref)), to_reserve);
    return strlike_runtime_reserve(::fast_io::io_strlike_type<char_type, T>, *bref.ptr, to_reserve);
}`
    },
    direct_write: {
      file: 'include/fast_io_core_impl/operations/writeimpl/basis.h',
      line: 513,
      hl: [3, 5],
      code:
`// include/fast_io_core_impl/operations/writeimpl/basis.h:513-552
if constexpr (has_write_some_bytes_overflow_define<outstmtype>)
{
    while ((first = write_some_bytes_overflow_define(outsm, first, last)) != last)
        ; // decays all typed ranges into raw ::std::byte const* [first, last)
}`
    },
    direct_region: {
      file: 'include/fast_io_core_impl/operations/region/impl.h',
      line: 2998,
      hl: [2, 4],
      code:
`// include/fast_io_core_impl/operations/region/impl.h:2998-3009
if (try_rprint_direct_contiguous<Line, char_type>(out, offset, avail_bytes, direct_written, args...)) [[likely]]
    return offset + direct_written;
auto *raw_base{region_output_data_define(out)};
return rprint_bounded_contiguous_cold_impl<Line, char_type>(raw_base + offset, offset, avail_bytes, args...);`
    },
    layers_cast: {
      file: 'include/fast_io_hosted/platforms/posix.h',
      line: 501,
      hl: [2, 3, 5],
      code:
`// 6 File Layers: filebuf_file -> c_file -> posix_file -> win32_file -> nt_file -> wine_file
// include/fast_io_hosted/platforms/posix.h:501 & c/impl.h:633
inline explicit operator basic_win32_family_io_observer<fam, char_type>() const noexcept;
inline explicit operator basic_nt_family_io_observer<fam, char_type>() const noexcept;
inline explicit operator basic_posix_family_io_observer<fam, char_type>() const noexcept;`
    },
    syscall_posix: {
      file: 'include/fast_io_hosted/platforms/posix/common.h',
      line: 31,
      hl: [3, 4],
      code:
`// include/fast_io_hosted/platforms/posix/common.h:31 & :98
inline ::std::byte const *posix_write_bytes_impl(int fd, ::std::byte const *first, ::std::byte const *last)
{
    auto ret{system_call<__NR_write, ::std::ptrdiff_t>(fd, first, static_cast<::std::size_t>(last - first))};
    ::fast_io::linux_system_call_throw_error(ret);
    return first + ret;
}`
    },
    syscall_c_file: {
      file: 'include/fast_io_legacy_impl/c/done.h',
      line: 390,
      hl: [3, 5],
      code:
`// include/fast_io_legacy_impl/c/done.h:390 & :366
inline ::std::byte const *write_some_bytes_overflow_define(
    basic_c_family_io_observer<family, char_type> ciob, ::std::byte const *first, ::std::byte const *last)
{
    return c_fwrite_unlocked_impl(first, 1, static_cast<::std::size_t>(last - first), ciob.fp) + first;
}`
    }
  };

  /* -------------------------------------------------------------------------
     Pure path evaluator & step builder (exported as window.FIO_DECAY_FLOW_PURE)
     ------------------------------------------------------------------------- */
  function evaluateDecayPath(opts) {
    opts = opts || {};
    const scenario = SCENARIOS.includes(opts.scenario) ? opts.scenario : 'obuf';
    const payload = opts.payload != null ? String(opts.payload) : '42\n';
    const payloadBytes = Math.max(1, payload.length);
    const bufferCap = 32;
    const rawFree = opts.bufferFree != null ? Number(opts.bufferFree) : 16;
    const bufferFree = Math.max(0, Math.min(bufferCap, Number.isFinite(rawFree) ? rawFree : 16));

    const hasBuffer = scenario === 'obuf' || scenario === 'c_file' || scenario === 'to_string';
    const isRegionZeroSyscall = scenario === 'region';
    const isZeroSyscall = isRegionZeroSyscall || scenario === 'to_string';

    let pathKind = 'fast_path';
    let syscallsCount = 0;
    let refType = 'basic_io_buffer_ref<obuf_file>';
    let activeLayer = 'posix_file';

    if (scenario === 'obuf') {
      refType = 'basic_io_buffer_ref<obuf_file>';
      if (payloadBytes <= bufferFree) {
        pathKind = 'fast_path';
        syscallsCount = 0;
      } else {
        pathKind = 'overflow_path';
        syscallsCount = 1;
      }
      activeLayer = 'posix_file';
    } else if (scenario === 'c_file') {
      refType = 'c_io_observer_unlocked';
      if (payloadBytes <= bufferFree) {
        pathKind = 'fast_path';
        syscallsCount = 0;
      } else {
        pathKind = 'overflow_path';
        syscallsCount = 1;
      }
      activeLayer = 'c_file';
    } else if (scenario === 'native') {
      refType = 'posix_io_observer';
      pathKind = 'unbuffered_direct';
      syscallsCount = 1;
      activeLayer = 'posix_file';
    } else if (scenario === 'region') {
      refType = 'oregion_view';
      pathKind = 'region_zero_syscall';
      syscallsCount = 0;
      activeLayer = null;
    } else if (scenario === 'to_string') {
      refType = 'io_strlike_reference_wrapper<char, std::string>';
      pathKind = payloadBytes <= bufferFree ? 'fast_path' : 'overflow_path';
      syscallsCount = 0;
      activeLayer = null;
    }

    return {
      scenario,
      payload,
      payloadBytes,
      bufferCap,
      bufferFree,
      hasBuffer,
      isRegionZeroSyscall,
      isZeroSyscall,
      pathKind,
      syscallsCount,
      refType,
      activeLayer
    };
  }

  function buildDecaySteps(opts, dict) {
    const t = dict || S.en;
    const ev = evaluateDecayPath(opts);
    const usedBefore = ev.hasBuffer ? (ev.bufferCap - ev.bufferFree) : 0;
    const beginPtr = 0;
    const endPtr = ev.bufferCap;
    const currStart = usedBefore;

    const fmt = (str) => String(str || '')
      .replace(/\{len\}/g, String(ev.payloadBytes))
      .replace(/\{free\}/g, String(ev.bufferFree));

    /* Step 1: Entry */
    const s1Snippet = ev.scenario === 'region' ? CODE_SNIPPETS.entry_rprint
      : (ev.scenario === 'to_string' ? CODE_SNIPPETS.entry_to : CODE_SNIPPETS.entry_print);
    const s1 = {
      id: 'entry',
      title: t.step1Title,
      desc: t['step1Desc_' + ev.scenario] || t.step1Desc_obuf,
      file: s1Snippet.file,
      line: s1Snippet.line,
      hl: s1Snippet.hl,
      code: s1Snippet.code,
      ptrs: { begin: beginPtr, curr: currStart, end: endPtr },
      usedEnd: currStart,
      writeStart: -1,
      writeEnd: -1,
      flushed: false,
      activeLayer: null,
      syscallFired: false
    };

    /* Step 2: Reference decay */
    const s2Snippet = ev.scenario === 'region' ? CODE_SNIPPETS.ref_region : CODE_SNIPPETS.ref_base;
    const s2 = {
      id: 'ref_decay',
      title: t.step2Title,
      desc: t['step2Desc_' + ev.scenario] || t.step2Desc_obuf,
      file: s2Snippet.file,
      line: s2Snippet.line,
      hl: s2Snippet.hl,
      code: s2Snippet.code,
      ptrs: { begin: beginPtr, curr: currStart, end: endPtr },
      usedEnd: currStart,
      writeStart: -1,
      writeEnd: -1,
      flushed: false,
      activeLayer: null,
      syscallFired: false
    };

    /* Step 3: Pointer triple / capability probe */
    const s3Snippet = ev.scenario === 'c_file' ? CODE_SNIPPETS.probe_c_hack
      : (ev.scenario === 'to_string' ? CODE_SNIPPETS.probe_strlike
        : (ev.scenario === 'region' ? CODE_SNIPPETS.ref_region : CODE_SNIPPETS.probe_obuffer));
    const s3 = {
      id: 'ptr_triple',
      title: t.step3Title,
      desc: t['step3Desc_' + ev.scenario] || t.step3Desc_obuf,
      file: s3Snippet.file,
      line: s3Snippet.line,
      hl: s3Snippet.hl,
      code: s3Snippet.code,
      ptrs: { begin: beginPtr, curr: currStart, end: endPtr },
      usedEnd: currStart,
      writeStart: -1,
      writeEnd: -1,
      flushed: false,
      activeLayer: null,
      syscallFired: false
    };

    /* Step 4: Fast path vs Overflow / Direct / Region */
    let s4Title = t.step4TitleFast;
    let s4Desc = fmt(t.step4DescFast);
    let s4Snippet = CODE_SNIPPETS.fast_obuffer;
    let s4Curr = currStart;
    let s4WriteStart = currStart;
    let s4WriteEnd = Math.min(endPtr, currStart + ev.payloadBytes);
    let s4Flushed = false;

    if (ev.pathKind === 'fast_path') {
      s4Curr = s4WriteEnd;
    } else if (ev.pathKind === 'overflow_path') {
      s4Title = t.step4TitleOverflow;
      s4Desc = fmt(t['step4DescOverflow_' + ev.scenario] || t.step4DescOverflow_obuf);
      s4Snippet = ev.scenario === 'to_string' ? CODE_SNIPPETS.overflow_strlike : CODE_SNIPPETS.overflow_obuffer;
      s4Flushed = true;
      s4Curr = Math.min(endPtr, ev.payloadBytes);
      s4WriteStart = 0;
      s4WriteEnd = s4Curr;
    } else if (ev.pathKind === 'unbuffered_direct') {
      s4Title = t.step4TitleDirect;
      s4Desc = fmt(t.step4DescDirect);
      s4Snippet = CODE_SNIPPETS.direct_write;
      s4Curr = 0;
      s4WriteStart = 0;
      s4WriteEnd = Math.min(endPtr, ev.payloadBytes);
    } else {
      s4Title = t.step4TitleRegion;
      s4Desc = fmt(t.step4DescRegion);
      s4Snippet = CODE_SNIPPETS.direct_region;
      s4WriteStart = 4;
      s4WriteEnd = Math.min(endPtr, 4 + ev.payloadBytes);
      s4Curr = s4WriteEnd;
    }

    const s4 = {
      id: ev.pathKind === 'fast_path' ? 'fast_path' : (ev.pathKind === 'overflow_path' ? 'overflow_path' : ev.pathKind),
      title: s4Title,
      desc: s4Desc,
      file: s4Snippet.file,
      line: s4Snippet.line,
      hl: s4Snippet.hl,
      code: s4Snippet.code,
      ptrs: { begin: beginPtr, curr: s4Curr, end: endPtr },
      usedEnd: s4Flushed ? 0 : currStart,
      writeStart: s4WriteStart,
      writeEnd: s4WriteEnd,
      flushed: s4Flushed,
      activeLayer: null,
      syscallFired: false
    };

    /* Step 5: 6 File Layers */
    const s5Desc = ev.activeLayer
      ? (t['step5Desc_' + ev.scenario] || t.step5Desc_native)
      : t.step5Desc_zero;
    const s5 = {
      id: 'file_layers',
      title: t.step5Title,
      desc: s5Desc,
      file: CODE_SNIPPETS.layers_cast.file,
      line: CODE_SNIPPETS.layers_cast.line,
      hl: CODE_SNIPPETS.layers_cast.hl,
      code: CODE_SNIPPETS.layers_cast.code,
      ptrs: { ...s4.ptrs },
      usedEnd: s4Curr,
      writeStart: s4WriteStart,
      writeEnd: s4WriteEnd,
      flushed: s4Flushed,
      activeLayer: (ev.pathKind === 'fast_path') ? null : ev.activeLayer,
      syscallFired: false
    };

    /* Step 6: OS Syscall vs Memory Commit */
    const doesSyscall = ev.syscallsCount > 0;
    const s6Snippet = doesSyscall
      ? (ev.scenario === 'c_file' ? CODE_SNIPPETS.syscall_c_file : CODE_SNIPPETS.syscall_posix)
      : s4Snippet;
    const s6Desc = doesSyscall
      ? (ev.scenario === 'c_file' ? t.step6DescSys_c_file : t.step6DescSys_posix)
      : (ev.scenario === 'region' ? t.step6DescNoSys_region
        : (ev.scenario === 'to_string' ? t.step6DescNoSys_to_string : t.step6DescNoSys_fast));
    const s6 = {
      id: doesSyscall ? 'os_syscall' : 'mem_commit',
      title: doesSyscall ? t.step6TitleSys : t.step6TitleNoSys,
      desc: s6Desc,
      file: s6Snippet.file,
      line: s6Snippet.line,
      hl: s6Snippet.hl,
      code: s6Snippet.code,
      ptrs: { ...s4.ptrs },
      usedEnd: s4Curr,
      writeStart: s4WriteStart,
      writeEnd: s4WriteEnd,
      flushed: s4Flushed,
      activeLayer: doesSyscall ? ev.activeLayer : null,
      syscallFired: doesSyscall
    };

    return [s1, s2, s3, s4, s5, s6];
  }

  root.FIO_DECAY_FLOW_PURE = {
    SCENARIOS,
    FILE_LAYERS,
    CODE_SNIPPETS,
    evaluateDecayPath,
    buildDecaySteps
  };

  /* -------------------------------------------------------------------------
     Widget mount
     ------------------------------------------------------------------------- */
  FIO.widget('decay-flow', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const state = {
        scenario: SCENARIOS.includes(config && config.scenario) ? config.scenario : 'obuf',
        bufferFree: config && config.bufferFree != null ? Number(config.bufferFree) : 16,
        payload: config && config.payload != null ? String(config.payload) : '42\n'
      };

      const scenButtonsHtml = SCENARIOS.map((sc) =>
        '<button type="button" class="w-df-scen" data-sc="' + sc + '" aria-pressed="' + (state.scenario === sc) + '">' +
        ctx.esc(t['scen_' + sc]) + '</button>'
      ).join('');

      const layersHtml = FILE_LAYERS.map((ly, idx) =>
        '<div class="w-df-layer" data-ly="' + ly + '">' +
          '<span class="w-df-layer-idx">' + (6 - idx) + '</span>' +
          '<code>' + ctx.esc(ly) + '</code>' +
          '<span class="w-df-layer-cast">static_cast&lt;…_io_observer&gt;</span>' +
        '</div>'
      ).join('');

      el.innerHTML =
        '<div class="w-df-root">' +
          '<div class="w-toolbar w-df-bar">' +
            '<div class="w-df-group">' +
              '<span class="w-label">' + ctx.esc(t.scenLbl) + '</span>' +
              '<div class="w-df-seg">' + scenButtonsHtml + '</div>' +
            '</div>' +
            '<div class="w-df-inputs">' +
              '<label class="w-df-fld"><span>' + ctx.esc(t.payloadLbl) + '</span>' +
                '<input type="text" class="w-input w-df-payload" value="' + ctx.esc(state.payload) + '"></label>' +
              '<label class="w-df-fld w-df-free-wrap"><span>' + ctx.esc(t.freeLbl) + '</span>' +
                '<input type="range" class="w-range w-df-free" min="0" max="32" value="' + state.bufferFree + '">' +
                '<b class="w-mono w-df-free-val">' + state.bufferFree + '</b></label>' +
              '<span class="w-df-path-badge badge"></span>' +
            '</div>' +
          '</div>' +
          '<div class="w-df-ctrl-host"></div>' +
          '<div class="w-df-narrator">' +
            '<span class="w-df-step-badge badge info"></span>' +
            '<strong class="w-df-step-title"></strong>' +
            '<span class="w-df-step-desc"></span>' +
            '<a class="src w-df-src" target="_blank" rel="noopener"></a>' +
          '</div>' +
          '<div class="w-df-grid">' +
            '<div class="w-df-left">' +
              '<section class="w-df-card">' +
                '<div class="w-df-card-head"><span>' + ctx.esc(t.bufTitle) + '</span><span class="w-df-ptrs w-mono"></span></div>' +
                '<div class="w-df-card-body">' +
                  '<div class="w-df-ptr-bar"></div>' +
                  '<div class="w-df-bytegrid"></div>' +
                '</div>' +
              '</section>' +
              '<section class="w-df-card">' +
                '<div class="w-df-card-head"><span>' + ctx.esc(t.layersTitle) + '</span><span class="w-df-sys-badge badge"></span></div>' +
                '<div class="w-df-card-body">' +
                  '<div class="w-df-layers">' + layersHtml + '</div>' +
                '</div>' +
              '</section>' +
            '</div>' +
            '<section class="w-df-card w-df-right">' +
              '<div class="w-df-card-head"><span>' + ctx.esc(t.codeTitle) + '</span><code class="w-df-reftype"></code></div>' +
              '<div class="w-df-code-host"></div>' +
            '</section>' +
          '</div>' +
        '</div>';

      const ctrlHost = el.querySelector('.w-df-ctrl-host');
      const payloadInp = el.querySelector('.w-df-payload');
      const freeRange = el.querySelector('.w-df-free');
      const freeWrap = el.querySelector('.w-df-free-wrap');
      const freeVal = el.querySelector('.w-df-free-val');
      const pathBadge = el.querySelector('.w-df-path-badge');
      const stepBadge = el.querySelector('.w-df-step-badge');
      const stepTitle = el.querySelector('.w-df-step-title');
      const stepDesc = el.querySelector('.w-df-step-desc');
      const stepSrc = el.querySelector('.w-df-src');
      const ptrsEl = el.querySelector('.w-df-ptrs');
      const ptrBar = el.querySelector('.w-df-ptr-bar');
      const gridHost = el.querySelector('.w-df-bytegrid');
      const sysBadge = el.querySelector('.w-df-sys-badge');
      const refTypeEl = el.querySelector('.w-df-reftype');
      const codeHost = el.querySelector('.w-df-code-host');

      const grid = FIO.anim.byteGrid(gridHost, { cells: 32, cols: 16 });
      let codePanel = null;
      let steps = buildDecaySteps(state, t);
      let currentEval = evaluateDecayPath(state);

      const tl = FIO.anim.timeline(steps, {
        intervalMs: 1150,
        reducedMotion: ctx.reducedMotion,
        onStep: renderStep
      });
      const ctrls = FIO.anim.controls(ctrlHost, tl, ctx);

      function updateMeta() {
        currentEval = evaluateDecayPath(state);
        el.querySelectorAll('.w-df-scen').forEach((b) => {
          b.setAttribute('aria-pressed', String(b.dataset.sc === state.scenario));
        });
        freeWrap.style.display = currentEval.hasBuffer ? '' : 'none';
        freeVal.textContent = String(currentEval.bufferFree);
        refTypeEl.textContent = currentEval.refType;

        if (currentEval.pathKind === 'fast_path') {
          pathBadge.className = 'w-df-path-badge badge ok';
          pathBadge.textContent = t.pathFast;
        } else if (currentEval.pathKind === 'overflow_path') {
          pathBadge.className = 'w-df-path-badge badge warn';
          pathBadge.textContent = currentEval.scenario === 'to_string' ? t.pathStrlike : t.pathOverflow;
        } else if (currentEval.pathKind === 'unbuffered_direct') {
          pathBadge.className = 'w-df-path-badge badge info';
          pathBadge.textContent = t.pathDirect;
        } else {
          pathBadge.className = 'w-df-path-badge badge ok';
          pathBadge.textContent = t.pathRegion;
        }
      }

      function renderStep(step, idx, len) {
        if (!step) return;
        stepBadge.textContent = (idx + 1) + ' / ' + len;
        stepTitle.textContent = step.title;
        stepDesc.textContent = step.desc;
        stepSrc.dataset.src = step.file;
        stepSrc.dataset.line = String(step.line);
        stepSrc.href = (FIO.REPO || '') + step.file + '#L' + step.line;
        stepSrc.textContent = step.file.split('/').pop() + ':' + step.line;

        /* Update byteGrid & pointer bar */
        grid.clear(0);
        const preLen = step.flushed ? 0 : (currentEval.hasBuffer ? (currentEval.bufferCap - currentEval.bufferFree) : 0);
        for (let i = 0; i < preLen && i < 32; i++) {
          grid.setByte(i, '.', 'var(--info)');
        }
        if (step.writeStart >= 0 && step.writeEnd > step.writeStart) {
          const p = currentEval.payload;
          for (let i = step.writeStart; i < step.writeEnd && i < 32; i++) {
            const ch = p[i - step.writeStart] || ' ';
            grid.setByte(i, ch, step.flushed ? 'var(--warn)' : 'var(--ok)');
          }
          grid.highlight([step.writeStart, step.writeEnd]);
        } else {
          grid.highlight([-1, -1]);
        }

        if (currentEval.hasBuffer) {
          ptrsEl.textContent = 'begin=0x00  curr=0x' + step.ptrs.curr.toString(16).padStart(2, '0') + '  end=0x' + step.ptrs.end.toString(16).padStart(2, '0');
          ptrBar.innerHTML =
            '<span class="w-chip">begin=' + step.ptrs.begin + '</span>' +
            '<span class="w-chip">curr=' + step.ptrs.curr + '</span>' +
            '<span class="w-chip">end=' + step.ptrs.end + '</span>' +
            '<span class="w-chip">' + ctx.esc(t.syscallTag) + ': ' + (step.syscallFired ? currentEval.syscallsCount : 0) + '</span>';
        } else if (currentEval.isRegionZeroSyscall) {
          ptrsEl.textContent = 'raw_base + offset (bounded [0, 32))';
          ptrBar.innerHTML =
            '<span class="w-chip">data()=' + step.ptrs.begin + '</span>' +
            '<span class="w-chip">offset=' + step.ptrs.curr + '</span>' +
            '<span class="w-chip">size=32</span>' +
            '<span class="w-chip">' + ctx.esc(t.syscallTag) + ': 0</span>';
        } else {
          ptrsEl.textContent = 'unbuffered [stack_buf, end)';
          ptrBar.innerHTML =
            '<span class="w-chip">stack_buf=' + currentEval.payloadBytes + 'B</span>' +
            '<span class="w-chip">' + ctx.esc(t.syscallTag) + ': ' + (step.syscallFired ? 1 : 0) + '</span>';
        }

        /* File layers stack */
        el.querySelectorAll('.w-df-layer').forEach((node) => {
          const ly = node.dataset.ly;
          node.classList.toggle('active', ly === step.activeLayer);
          node.classList.toggle('bypassed', currentEval.isZeroSyscall || currentEval.pathKind === 'fast_path');
        });
        if (step.syscallFired) {
          sysBadge.className = 'w-df-sys-badge badge warn';
          sysBadge.textContent = t.syscallTag + ': ' + currentEval.syscallsCount;
        } else if (currentEval.isZeroSyscall || currentEval.pathKind === 'fast_path') {
          sysBadge.className = 'w-df-sys-badge badge ok';
          sysBadge.textContent = t.bypassLayers;
        } else {
          sysBadge.className = 'w-df-sys-badge badge info';
          sysBadge.textContent = t.syscallTag + ': pending';
        }

        /* Synchronized code panel */
        if (!codePanel) {
          codePanel = FIO.anim.codePanel(codeHost, step.code, 'cpp', { title: step.file.split('/').pop() + ':' + step.line, noLn: false });
        } else {
          codePanel = codePanel.update(step.code, 'cpp');
        }
        codePanel.setLine(step.hl || []);
      }

      function rebuild() {
        updateMeta();
        steps = buildDecaySteps(state, t);
        tl.setSteps(steps, false);
        renderStep(steps[tl.index], tl.index, steps.length);
      }

      el.querySelectorAll('.w-df-scen').forEach((b) => {
        b.addEventListener('click', () => {
          state.scenario = b.dataset.sc;
          rebuild();
        });
      });
      payloadInp.addEventListener('input', () => {
        state.payload = payloadInp.value;
        rebuild();
      });
      freeRange.addEventListener('input', () => {
        state.bufferFree = Number(freeRange.value) || 0;
        rebuild();
      });

      updateMeta();
      renderStep(steps[0], 0, steps.length);

      return {
        destroy() {
          tl.destroy();
          ctrls.destroy();
        }
      };
    }
  });
})();
