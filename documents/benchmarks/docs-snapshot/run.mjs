#!/usr/bin/env node
/**
 * Zero-dependency docs-snapshot benchmark runner for fast_io.
 * Compiles documents/benchmarks/docs-snapshot/bench.cc, executes 1 warmup +
 * 15 measured rounds under taskset -c 2 (when available), verifies outputs,
 * writes results-<short-sha>.json and documents/web/data/bench.js, and cleans
 * all /tmp and /dev/shm scratch artifacts in a finally block.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const BENCH_CC = path.join(__dirname, 'bench.cc');
const BIN_PATH = '/tmp/fio_docs_bench';
const BENCH_JS_OUT = path.join(REPO_ROOT, 'documents/web/data/bench.js');

const WARMUP = 1;
const ROUNDS = 15;
const COMPILE_FLAGS = ['-std=c++26', '-O3', '-march=native', '-I', 'include', '-pthread'];

const GROUP_META = {
  'print-int': {
    title: {
      'zh-CN': '整数行输出到内存文件 (10,000,000 × uint32)',
      'zh-TW': '整數列輸出至記憶體檔案 (10,000,000 × uint32)',
      en: 'Integer Line Output to tmpfs File (10,000,000 × uint32)',
      ja: '整数行の tmpfs ファイル出力 (10,000,000 × uint32)',
      de: 'Ganzzahl-Zeilenausgabe in tmpfs-Datei (10.000.000 × uint32)'
    },
    workload: {
      'zh-CN': '向 /dev/shm 文件顺序写入 10,000,000 个无符号 32 位整数及换行符（共 107,409,992 字节），包含文件打开、刷新与关闭，并校验字节数与 FNV-1a-64 哈希。',
      'zh-TW': '向 /dev/shm 檔案循序寫入 10,000,000 個無號 32 位元整數與換行字元（共 107,409,992 位元組），包含開檔、緩衝區排清與關檔，並驗證位元組總數與 FNV-1a-64 雜湊。',
      en: 'Write 10,000,000 deterministic uint32_t integers + newline (107,409,992 bytes) sequentially to a /dev/shm file, including open, flush, and close; verified by exact size and FNV-1a-64 checksum.',
      ja: '/dev/shm ファイルへ 10,000,000 個の uint32_t 整数＋改行（107,409,992 バイト）をオープン・フラッシュ・クローズ込みで順次出力し、サイズと FNV-1a-64 チェックサムを検証。',
      de: 'Schreibt 10.000.000 deterministische uint32_t-Werte + Zeilenumbruch (107.409.992 Bytes) inklusive Öffnen, Leeren und Schließen in eine /dev/shm-Datei; geprüft via Größe und FNV-1a-64.'
    }
  },
  'int-to-string': {
    title: {
      'zh-CN': '整数转字符串格式化 (10,000,000 × uint32)',
      'zh-TW': '整數轉字串格式化 (10,000,000 × uint32)',
      en: 'Integer-to-String Formatting (10,000,000 × uint32)',
      ja: '整数から文字列への変換 (10,000,000 × uint32)',
      de: 'Ganzzahl-zu-String-Formatierung (10.000.000 × uint32)'
    },
    workload: {
      'zh-CN': '将 10,000,000 个涵盖 1–10 位十进制宽度的 uint32_t 转换为文本或 std::string（共 97,409,992 字节），校验总字符数与混合校验和。',
      'zh-TW': '將 10,000,000 個涵蓋 1–10 位十進位寬度的 uint32_t 轉換至緩衝區或 std::string（共 97,409,992 位元組），驗證總字元長度與雜湊校驗和。',
      en: 'Format 10,000,000 uint32_t integers spanning 1–10 decimal digits into a caller buffer or std::string (97,409,992 output bytes), verifying exact length and content checksum.',
      ja: '1–10 桁にわたる 10,000,000 個の uint32_t を呼び出し側バッファまたは std::string に変換（97,409,992 バイト）し、合計文字数とチェックサムを検証。',
      de: 'Formatiert 10.000.000 uint32_t-Werte über 1–10 Dezimalstellen in Puffer oder std::string (97.409.992 Bytes) mit Längen- und Prüfsummenkontrolle.'
    }
  },
  'float-shortest': {
    title: {
      'zh-CN': '双精度浮点最短往返格式化 (2,000,000 × double)',
      'zh-TW': '雙精度浮點最短往返格式化 (2,000,000 × double)',
      en: 'Shortest Round-Trip Double Formatting (2,000,000 × double)',
      ja: '倍精度浮動小数点の最短ラウンドトリップ変換 (2,000,000 × double)',
      de: 'Kürzeste Round-Trip-Double-Formatierung (2.000.000 × double)'
    },
    workload: {
      'zh-CN': '将 2,000,000 个多样化有限 double（含正负零、次正规数、极值与十进制分数）格式化至复用缓冲区，每例均经 std::from_chars 逐位往返验证完全一致。',
      'zh-TW': '將 2,000,000 個多樣化有限 double（含正負零、次正規數、極值與十進位分數）格式化至既有緩衝區，每個數值皆經 std::from_chars 逐位元往返解析驗證。',
      en: 'Format 2,000,000 diverse finite IEEE-754 doubles (including ±0, subnormals, extremes, and decimal fractions) into a caller buffer; bit-exact round-trip verified via std::from_chars.',
      ja: '2,000,000 個の多様な有限 double（±0・非正規化数・極値・10進分数を含む）を既存バッファへ変換し、std::from_chars で全件ビット一致の往復検証を実施。',
      de: 'Formatiert 2.000.000 diverse endliche IEEE-754-Doubles (±0, Subnormals, Extremwerte, Dezimalbrüche) in einen Puffer; bitexakter Round-Trip per std::from_chars verifiziert.'
    }
  },
  'scan-int': {
    title: {
      'zh-CN': '从内存文件扫描并求和整数 (10,000,000 × uint32)',
      'zh-TW': '自記憶體檔案掃描並加總整數 (10,000,000 × uint32)',
      en: 'Integer Scanning & Sum from tmpfs File (10,000,000 × uint32)',
      ja: 'tmpfs ファイルからの整数スキャン＆総和 (10,000,000 × uint32)',
      de: 'Ganzzahl-Einlesen & Summierung aus tmpfs-Datei (10.000.000 × uint32)'
    },
    workload: {
      'zh-CN': '从预生成的 /dev/shm 文本文件读取 10,000,000 个十进制整数（107,409,992 字节）并累加 64 位总和，每次运行均校验精确总和。',
      'zh-TW': '自預先產生的 /dev/shm 文字檔案讀取 10,000,000 個十進位整數（107,409,992 位元組）並計算 64 位元總和，每輪皆驗證精確總和。',
      en: 'Read and sum 10,000,000 decimal uint32_t values (107,409,992 bytes) from a pre-generated /dev/shm file, verifying exact 64-bit sum on every round.',
      ja: '事前生成した /dev/shm テキストファイルから 10,000,000 個の整数（107,409,992 バイト）を読み取って総和を求め、毎ラウンド正確な合計値を検証。',
      de: 'Liest und summiert 10.000.000 dezimale uint32_t-Werte (107.409.992 Bytes) aus einer vorbereiteten /dev/shm-Datei und prüft in jeder Runde die exakte 64-Bit-Summe.'
    }
  },
  'file-copy': {
    title: {
      'zh-CN': '文件拷贝吞吐量 (256 MiB /dev/shm → /dev/shm)',
      'zh-TW': '檔案複製吞吐量 (256 MiB /dev/shm → /dev/shm)',
      en: 'File Copy Throughput (256 MiB /dev/shm → /dev/shm)',
      ja: 'ファイルコピー スループット (256 MiB /dev/shm → /dev/shm)',
      de: 'Dateikopie-Durchsatz (256 MiB /dev/shm → /dev/shm)'
    },
    workload: {
      'zh-CN': '在 /dev/shm 上拷贝 256 MiB 确定性伪随机模式文件到新截断目标文件，每轮均在计时外校验目标文件大小与 FNV-1a-64 哈希（数值越高越好）。',
      'zh-TW': '於 /dev/shm 上將 256 MiB 確定性位元組模式檔案複製至截斷重建的目標檔案，每輪皆於計時外驗證檔案大小與 FNV-1a-64 雜湊（數值越高效能越好）。',
      en: 'Copy a 256 MiB deterministic pattern file on /dev/shm to a freshly truncated destination; size and FNV-1a-64 hash verified after each round (higher GiB/s is better).',
      ja: '/dev/shm 上で 256 MiB の決定論的パターンファイルを新規切り詰め先ファイルへコピーし、毎ラウンド計測外でサイズと FNV-1a-64 ハッシュを検証（高いほど高速）。',
      de: 'Kopiert eine 256-MiB-Musterdatei auf /dev/shm in eine frisch gekürzte Zieldatei; Größe und FNV-1a-64-Hash werden nach jeder Runde geprüft (höher ist besser).'
    }
  },
  'pwrite-records': {
    title: {
      'zh-CN': '定宽格式化记录定位写入 (1,000,000 × 32 B pwrite)',
      'zh-TW': '定寬格式化紀錄定位寫入 (1,000,000 × 32 B pwrite)',
      en: 'Positioned Fixed-Width Record Formatting (1,000,000 × 32 B pwrite)',
      ja: '位置指定固定長レコード出力 (1,000,000 × 32 B pwrite)',
      de: 'Positionierte Festbreiten-Datensätze (1.000.000 × 32 B pwrite)'
    },
    workload: {
      'zh-CN': '向预分配的 32,000,000 字节 /dev/shm 文件按置换偏移量写入 1,000,000 条 32 字节定宽十六进制记录，每轮结束后校验全文件大小与 FNV-1a-64 哈希。',
      'zh-TW': '向預先配置 32,000,000 位元組的 /dev/shm 檔案依置換位移量寫入 1,000,000 筆 32 位元組定寬十六進位紀錄，每輪皆驗證完整檔案大小與 FNV-1a-64 雜湊。',
      en: 'Format and write 1,000,000 fixed 32-byte hex records at strided bijective offsets into a pre-sized 32,000,000-byte /dev/shm file; full-file FNV-1a-64 hash verified per round.',
      ja: '事前確保した 32,000,000 バイトの /dev/shm ファイルへ置換オフセット順で 1,000,000 件の 32 バイト固定長 16 進レコードを書き込み、毎ラウンド全ファイルの FNV-1a-64 ハッシュを検証。',
      de: 'Formatiert und schreibt 1.000.000 feste 32-Byte-Hex-Datensätze an permutierten Offsets in eine 32.000.000-Byte-/dev/shm-Datei; voller FNV-1a-64-Hash je Runde geprüft.'
    }
  }
};

function runText(cmd, args, cwd = REPO_ROOT) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8' }).trim();
}

function captureHostInfo() {
  const lscpuOut = runText('lscpu', []);
  const cpuLine = lscpuOut.split(/\r?\n/).find((l) => /^Model name:/i.test(l));
  const cpu = cpuLine ? cpuLine.replace(/^Model name:\s*/i, '').trim() : 'unknown';
  const kernel = runText('uname', ['-r']);
  const libc = runText('ldd', ['--version']).split(/\r?\n/)[0].trim();
  const compiler = runText('g++', ['--version']).split(/\r?\n/)[0].trim();
  const commit = runText('git', ['rev-parse', 'HEAD']);
  const shortSha = runText('git', ['rev-parse', '--short', 'HEAD']);
  const dirty = runText('git', ['status', '--porcelain', '--', 'include']).length > 0;
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { cpu, kernel, libc, compiler, commit, shortSha, dirty, date };
}

function detectTasksetPin() {
  const probe = spawnSync('taskset', ['-c', '2', 'true'], { encoding: 'utf8' });
  if (probe.status === 0) return ['taskset', '-c', '2'];
  return null;
}

function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function round3(v) {
  return Number(v.toFixed(3));
}

function cleanScratch() {
  for (const dir of ['/dev/shm', '/tmp']) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith('fio_docs_')) {
          try {
            fs.rmSync(path.join(dir, entry), { force: true, recursive: true });
          } catch {}
        }
      }
    } catch {}
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  cleanScratch();
  try {
    const hostInfo = captureHostInfo();
    console.log(`Commit: ${hostInfo.commit} (${hostInfo.shortSha})${hostInfo.dirty ? ' +dirty' : ''}`);
    console.log(`Host: ${hostInfo.cpu} | Linux ${hostInfo.kernel} | ${hostInfo.libc} | ${hostInfo.compiler}`);

    console.log(`Compiling ${path.relative(REPO_ROOT, BENCH_CC)}...`);
    execFileSync('g++', [...COMPILE_FLAGS, BENCH_CC, '-o', BIN_PATH], {
      cwd: REPO_ROOT,
      stdio: 'inherit'
    });

    const pinCmd = detectTasksetPin();
    const pinLabel = pinCmd ? pinCmd.join(' ') : 'none';
    console.log(`CPU pinning: ${pinLabel}`);

    const listRaw = execFileSync(BIN_PATH, ['--list'], { encoding: 'utf8' });
    const spec = JSON.parse(listRaw);

    const groups = [];
    const tStartAll = Date.now();

    for (let gi = 0; gi < spec.groups.length; gi++) {
      if (gi > 0) await sleep(2000);
      const g = spec.groups[gi];
      const meta = GROUP_META[g.id];
      if (!meta) throw new Error(`Missing metadata for group ${g.id}`);
      console.log(`\n=== Group: ${g.id} (${g.unit}) ===`);
      const cases = [];

      for (const c of g.cases) {
        const args = ['--group', g.id, '--case', String(c.idx), '--warmup', String(WARMUP), '--rounds', String(ROUNDS)];
        const cmd = pinCmd ? pinCmd[0] : BIN_PATH;
        const fullArgs = pinCmd ? [...pinCmd.slice(1), BIN_PATH, ...args] : args;
        const out = execFileSync(cmd, fullArgs, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
        const parsed = JSON.parse(out);

        const metrics = parsed.elapsed_ns.map((ns) => {
          if (g.id === 'file-copy') {
            const gib = parsed.bytes / (1024 * 1024 * 1024);
            return gib / (ns * 1e-9);
          }
          return ns / parsed.ops;
        });
        metrics.sort((a, b) => a - b);

        const p25 = round3(quantile(metrics, 0.25));
        const median = round3(quantile(metrics, 0.50));
        const p75 = round3(quantile(metrics, 0.75));
        console.log(`  [${c.lib}] ${c.label}: p25=${p25} median=${median} p75=${p75} ${g.unit}`);
        cases.push({ label: c.label, lib: c.lib, p25, median, p75 });
      }

      groups.push({
        id: g.id,
        title: meta.title,
        unit: g.unit,
        lowerIsBetter: g.lowerIsBetter,
        workload: meta.workload,
        cases
      });
    }

    const totalSec = ((Date.now() - tStartAll) / 1000).toFixed(1);
    console.log(`\nAll groups completed and verified in ${totalSec}s.`);

    const payload = {
      commit: hostInfo.commit,
      dirty: hostInfo.dirty,
      date: hostInfo.date,
      host: {
        cpu: hostInfo.cpu,
        kernel: hostInfo.kernel,
        libc: hostInfo.libc,
        compiler: hostInfo.compiler
      },
      method: {
        rounds: ROUNDS,
        warmup: WARMUP,
        pin: pinLabel,
        flags: '-std=c++26 -O3 -march=native -pthread'
      },
      groups,
      historical: {
        source: 'documents/benchmarks/linux-x86-64.json',
        date: '2026-11-20',
        host: 'Intel Core i9-14900HX, Ubuntu Linux 6.17.0-29-generic, glibc 2.43'
      }
    };

    const jsonOutPath = path.join(__dirname, `results-${hostInfo.shortSha}.json`);
    fs.writeFileSync(jsonOutPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${path.relative(REPO_ROOT, jsonOutPath)}`);

    const jsContent =
      '/* GENERATED by documents/benchmarks/docs-snapshot/run.mjs — do not edit by hand. */\n' +
      '(function (g) {\n' +
      '  g.FIO = g.FIO || {};\n' +
      '  g.FIO.data = g.FIO.data || {};\n' +
      '  g.FIO.data.bench = ' + JSON.stringify(payload, null, 2) + ';\n' +
      '})(typeof window !== "undefined" ? window : globalThis);\n';
    fs.mkdirSync(path.dirname(BENCH_JS_OUT), { recursive: true });
    fs.writeFileSync(BENCH_JS_OUT, jsContent, 'utf8');
    console.log(`Wrote ${path.relative(REPO_ROOT, BENCH_JS_OUT)}`);
  } finally {
    cleanScratch();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
