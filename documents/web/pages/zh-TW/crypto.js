FIO.page('zh-TW', 'crypto', {
  title: '密碼學雜湊與串流加密',
  lead: '直接透過 fast_io 串流管線計算 SHA-2/SHA-3、BLAKE2/BLAKE3 與 CRC32C 校驗和，並以 ChaCha20-Poly1305 與 AES-GCM 保護資料機密性與完整性。',
  badges: [
    { text: '<fast_io_crypto.h>', kind: 'info' },
    { text: '零配置摘要輸出', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 標頭檔與內建雜湊演算法</h2>
<p>引入 <code>&lt;fast_io_crypto.h&gt;</code> 即可使用純演算法雜湊、串流加密與認證加密（AEAD）原語；若同時需要作業系統託管介面（如 <code>fast_io::native_hash_file</code>），可另行引入 <code>&lt;fast_io_hosted_crypto.h&gt;</code>。所有摘要上下文皆可獨立於裸機與宿主作業系統運行，完全不依賴 OpenSSL。</p>
<p>由於所有雜湊上下文共用統一的三步驟生命週期（<code>update</code>、<code>do_final</code>、<code>reset</code>），並能直接配合 <code>fast_io::mnp::hash_digest</code> 格式化輸出，切換演算法只需更動型別名稱：</p>
<ul>
  <li><strong>SHA-2 系列</strong>：<code>fast_io::sha224_context</code>、<code>fast_io::sha256_context</code>、<code>fast_io::sha384_context</code>、<code>fast_io::sha512_context</code>。</li>
  <li><strong>SHA-3 與可擴展輸出（XOF）</strong>：<code>fast_io::sha3_224_context</code>、<code>fast_io::sha3_256_context</code>、<code>fast_io::sha3_384_context</code>、<code>fast_io::sha3_512_context</code>、<code>fast_io::shake128_context</code>、<code>fast_io::shake256_context</code>。</li>
  <li><strong>BLAKE 系列</strong>：<code>fast_io::blake2b_context</code>、<code>fast_io::blake2s_context</code>、<code>fast_io::blake2bp_context</code>、<code>fast_io::blake2sp_context</code>，以及標準／金鑰／金鑰衍生版 <code>fast_io::blake3_context</code>、<code>fast_io::blake3_keyed_context</code> 與 <code>fast_io::blake3_derive_key_context</code>。</li>
  <li><strong>高速校驗和（非密碼學安全用途）</strong>：<code>fast_io::crc32_context</code> 與支援硬體指令加速的 <code>fast_io::crc32c_context</code>，適合訊框與儲存體完整性檢查。</li>
  <li><strong>已淘汰舊演算法</strong>：<code>sha1_context</code> 與 <code>md5_context</code> 皆標記為已棄用，僅可用於核對舊系統歷史雜湊值，切勿用於安全邊界驗證。</li>
</ul>

<h2 id="hashing-streams">2. 對記憶體與檔案串流計算雜湊</h2>
<p>除可透過 <code>update(first, last)</code> 直接吸收連續位元組區段外，亦能以 <code>fast_io::mnp::as_file(ctx)</code> 將雜湊上下文包裝為輸出裝置，搭配 <code>fast_io::operations::transmit_bytes_until_eof</code> 或 <code>fast_io::io::print</code> 將檔案、記憶體檢視或格式化欄位直接串流寫入摘要狀態機。</p>
<p>呼叫 <code>ctx.do_final()</code> 後，使用 <code>fast_io::mnp::hash_digest(ctx)</code> 輸出小寫十六進位摘要，<code>fast_io::mnp::hash_digest_upper(ctx)</code> 輸出大寫十六進位摘要，或以 <code>fast_io::mnp::hash_digest_raw_bytes(ctx)</code> 寫出原始二進位摘要位元組。務必在呼叫 <code>ctx.reset()</code> 重設狀態之前完成摘要讀取或輸出。</p>

<h3 id="api-hash">雜湊 API 與參數說明</h3>
<table class="params">
  <thead><tr><th>呼叫 / 運算式</th><th>參數</th><th>意義與呼叫規則</th></tr></thead>
  <tbody>
    <tr>
      <td><code>ctx.update(first, last)</code></td>
      <td><code>first, last</code></td>
      <td>指向連續輸入位元組範圍首尾的一對 <code>std::byte const *</code> 指標。</td>
    </tr>
    <tr>
      <td><code>ctx.do_final()</code></td>
      <td><em>（無參數）</em></td>
      <td>補齊填充位元組並完成目前訊息的最終摘要計算；每筆訊息輸出前呼叫一次。</td>
    </tr>
    <tr>
      <td><code>ctx.digest_to_byte_ptr(dst)</code></td>
      <td><code>dst</code></td>
      <td>接收原始摘要位元組的目的地 <code>std::byte *</code> 緩衝區（長度等於 <code>ctx.digest_byte</code>）。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::as_file(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>雜湊上下文左值參考，使其可直接充當 <code>transmit_bytes_until_eof</code> 與 <code>io::print</code> 的輸出目標。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::hash_digest(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>以小寫十六進位格式化已完成計算的摘要（大寫改用 <code>hash_digest_upper</code>，原始位元組改用 <code>hash_digest_raw_bytes</code>）。</td>
    </tr>
  </tbody>
</table>

<h2 id="ciphers-aead">3. 串流加密與認證加密（AEAD）</h2>
<p>需要兼顧資料機密性與防竄改驗證時，可視需求在整塊緩衝與串流欄位兩種 AEAD 介面之間擇一使用：</p>
<ul>
  <li><strong>緩衝區 AEAD（<code>chacha20_poly1305_key</code> / <code>xchacha20_poly1305_key</code>）</strong>：採用 32 位元組金鑰配對 12 位元組（RFC 8439）或 24 位元組擴充 Nonce。<code>try_seal</code> 輸出密文並附加 16 位元組 Poly1305 驗證標籤；<code>try_open</code> 會先完成完整標籤比對，驗證未通過前絕不會修改明文輸出緩衝區。</li>
  <li><strong>行內欄位 AEAD（<code>mnp::aes128_gcm_encode</code> / <code>mnp::aes128_gcm_decoded_get</code>）</strong>：可於 <code>io::print</code> / <code>concat_std</code> 直接編碼密文與 16 位元組 GCM 標籤，並在 <code>fast_io::io::scan</code> 時驗證標籤並解回固定長度欄位（標籤錯誤即擲出例外）。</li>
  <li><strong>無認證計數器串流加密（<code>fast_io::transcoders::aes_ctr&lt;KeyBytes&gt;</code>）</strong>：支援 AES-128 / AES-192 / AES-256（<code>KeyBytes</code> 為 16、24 或 32），以 <code>transform(src, bytes, dst)</code> 轉換資料串流。只要需防範竄改，請搭配訊息認證碼或直接改用 ChaCha20-Poly1305 / AES-GCM。</li>
</ul>

<h3 id="api-aead">加密與 AEAD 參數說明</h3>
<table class="params">
  <thead><tr><th>呼叫 / 運算式</th><th>參數</th><th>意義與呼叫規則</th></tr></thead>
  <tbody>
    <tr>
      <td><code>chacha20_poly1305_key(key)</code></td>
      <td><code>key</code></td>
      <td>32 位元組秘密金鑰 <code>std::span&lt;std::byte const, 32&gt;</code>；內部複製並在解構時安全清除金鑰記憶體。</td>
    </tr>
    <tr>
      <td><code>try_seal(nonce, aad, plain, out)</code></td>
      <td><code>nonce, aad, plain, out</code></td>
      <td>同金鑰下不可重複的 12 位元組（XChaCha20 為 24 位元組）Nonce、選用附加認證資料切片、明文切片與<strong>精確</strong>長度為 <code>plain.size() + 16</code> 之輸出切片；長度不符回傳 <code>false</code>。</td>
    </tr>
    <tr>
      <td><code>try_open(nonce, aad, sealed, out)</code></td>
      <td><code>nonce, aad, sealed, out</code></td>
      <td>對應的 Nonce、AAD、密文含標籤切片，以及長度恰好等於 <code>sealed.size() - 16</code> 的明文目的地切片；標籤不符時回傳 <code>false</code> 且保持 <code>out</code> 原封不動。</td>
    </tr>
    <tr>
      <td><code>aes_ctr&lt;KeyBytes&gt;(key, iv)</code></td>
      <td><code>key, iv</code></td>
      <td>存放 AES 金鑰與 16 位元組初始計數器區塊的定長 C 陣列 <code>std::byte const (&amp;)[KeyBytes]</code> 與 <code>std::byte const (&amp;)[16]</code>。</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_encode(key, nonce, msg, aad)</code></td>
      <td><code>key, nonce, msg, aad</code></td>
      <td>16 位元組金鑰 span、12 位元組 Nonce span、編譯期定長位元組陣列／span 明文（如 <code>std::array</code> 或定長 <code>std::span</code>）與選用定長 AAD。</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_decoded_get(key, nonce, dst, aad)</code></td>
      <td><code>key, nonce, dst, aad</code></td>
      <td>匹配的 16 位元組金鑰與 12 位元組 Nonce、長度等於密文明文字節數的可變 <code>std::span&lt;std::byte&gt;</code>，以及選用執行期 AAD 切片。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">4. 完整可編譯範例（C++26）</h2>
<p>下方獨立程式示範直接計算與透過 <code>mnp::as_file</code> 串流計算 SHA-256、BLAKE2b、BLAKE3、CRC32 與 CRC32C，並實測 ChaCha20-Poly1305、AES-128-CTR 以及 <code>aes128_gcm_encode</code> / <code>aes128_gcm_decoded_get</code> 的加密與驗證解密流程：</p>
<script type="text/x-code">
#include <array>
#include <cstddef>
#include <cstring>
#include <span>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_crypto.h>
#include <fast_io_dsal/vector.h>

int main() {
    constexpr std::string_view msg = "fast_io crypto pipeline";
    auto const *first = reinterpret_cast<std::byte const *>(msg.data());
    auto const *last = first + msg.size();

    fast_io::sha256_context s256;
    s256.update(first, last);
    s256.do_final();

    fast_io::blake2b_context b2b;
    b2b.update(first, last);
    b2b.do_final();

    fast_io::blake3_context b3;
    b3.update(first, last);
    b3.do_final();

    fast_io::crc32_context c32;
    c32.update(first, last);
    c32.do_final();

    fast_io::crc32c_context c32c;
    c32c.update(first, last);
    c32c.do_final();

    // 使用 mnp::as_file 將輸入檢視直接串流寫入雜湊上下文
    fast_io::sha256_context streamed;
    fast_io::ibuffer_view src_view(msg);
    auto streamed_bytes = fast_io::operations::transmit_bytes_until_eof(
        fast_io::mnp::as_file(streamed), src_view);
    streamed.do_final();

    fast_io::io::println(
        "sha256=", fast_io::mnp::hash_digest(s256), "\n",
        "streamed(", streamed_bytes, "B)=", fast_io::mnp::hash_digest(streamed), "\n",
        "blake2b=", fast_io::mnp::hash_digest(b2b), "\n",
        "blake3=", fast_io::mnp::hash_digest(b3), "\n",
        "crc32=", fast_io::mnp::hash_digest(c32),
        " crc32c=", fast_io::mnp::hash_digest_upper(c32c));

    // AEAD：ChaCha20-Poly1305（out 必須精確等於 plaintext.size() + 16 位元組）
    std::array<std::byte, 32> key{};
    std::array<std::byte, 12> nonce{};
    key[0] = std::byte{0x42};
    nonce[0] = std::byte{0x07};
    fast_io::chacha20_poly1305_key aead(key);
    fast_io::vector<std::byte> sealed(msg.size() + fast_io::chacha20_poly1305_key::tag_size, std::byte{});
    fast_io::vector<std::byte> opened(msg.size(), std::byte{});
    constexpr std::string_view aad_sv = "hdr-v1";
    std::array<std::byte, 6> aad{};
    std::memcpy(aad.data(), aad_sv.data(), aad.size());
    bool sealed_ok = aead.try_seal(nonce, std::span<std::byte const>(aad), std::span<std::byte const>(first, msg.size()), sealed);
    bool opened_ok = aead.try_open(nonce, std::span<std::byte const>(aad), std::span<std::byte const>(sealed.data(), sealed.size()), opened);

    // AES-CTR 串流加密 + AES-128-GCM 串流操控子
    std::byte aes_key[16]{};
    std::byte ctr_iv[16]{};
    std::byte gcm_nonce[12]{};
    aes_key[0] = std::byte{0x11};
    gcm_nonce[0] = std::byte{0x22};

    fast_io::transcoders::aes_ctr<16> ctr_enc(aes_key, ctr_iv);
    fast_io::transcoders::aes_ctr<16> ctr_dec(aes_key, ctr_iv);
    std::array<std::byte, msg.size()> ct_buf{};
    std::array<std::byte, msg.size()> pt_buf{};
    ctr_enc.transform(first, msg.size(), ct_buf.data());
    ctr_dec.transform(ct_buf.data(), msg.size(), pt_buf.data());

    std::array<std::byte, 8> gcm_plain{};
    std::memcpy(gcm_plain.data(), "ABCDEFGH", 8);
    auto gcm_wire = fast_io::concat_std(
        fast_io::mnp::aes128_gcm_encode(aes_key, gcm_nonce, gcm_plain, aad));
    std::array<std::byte, 8> gcm_out{};
    fast_io::ibuffer_view gcm_in(gcm_wire);
    fast_io::io::scan(gcm_in, fast_io::mnp::aes128_gcm_decoded_get(aes_key, gcm_nonce, gcm_out, aad));

    fast_io::io::println(
        "aead=", sealed_ok, "/", opened_ok,
        " opened=", std::string_view(reinterpret_cast<char const *>(opened.data()), opened.size()),
        " ctr=", std::string_view(reinterpret_cast<char const *>(pt_buf.data()), pt_buf.size()),
        " gcm_out=", std::string_view(reinterpret_cast<char const *>(gcm_out.data()), gcm_out.size()));
}
</script>
<p>透過 <code>g++ -std=c++26 -O2 -I include -pthread crypto_demo.cc</code> 編譯並於本地執行輸出：</p>
<pre><code>sha256=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
streamed(23B)=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
blake2b=d02b8ae5ee28374864b66bca636f390bbb4182126685bafcd51790dddd9a32048a0acb9e47c593a2ddf9b9aeeb3118eb4cb3eb8ae8bcced19f71153633be64d4
blake3=917c2bfb356404ff729dc3c43803a03df4884834cddf076090f188c60d089722
crc32=0a540597 crc32c=2D8FB8E8
aead=1/1 opened=fast_io crypto pipeline ctr=fast_io crypto pipeline gcm_out=ABCDEFGH</code></pre>

<h2 id="pitfalls">5. 常見陷阱</h2>
<ul>
  <li><strong>預先調整 ChaCha20-Poly1305 輸出緩衝區尺寸</strong>：<code>try_seal</code> 會拒絕空容器並嚴格比對 <code>out.size() == plain.size() + 16</code>，請在呼叫前預先配置精確大小。</li>
  <li><strong>切勿在同一金鑰下重複使用 Nonce</strong>：無論是 AES-CTR/GCM 或 ChaCha20-Poly1305，重複使用相同 <code>(key, nonce)</code> 皆會徹底破壞機密性；若隨機產生 Nonce，建議選用 24 位元組 Nonce 的 <code>xchacha20_poly1305_key</code>。</li>
  <li><strong>留意 <code>aes128_gcm_encode</code> 的引數型別</strong>：<code>aes128_gcm_encode</code> 會檢查明文與選用 AAD 須具備編譯期靜態定長（例如 <code>std::array&lt;std::byte, N&gt;</code>）；動態長度字串請改用定長位元組 span 或透過 <code>secure::basic_gcm_input&lt;N&gt;</code> 傳遞。</li>
</ul>

<div class="callout note">
  <strong>想了解底層運作原理？</strong> 請閱讀開發者參考文件中的 <a href="#/header-map">標頭檔分層與相依關係</a> 與 <a href="#/numeric">高效能數字格式化</a>，掌握內部模組配置與無配置格式化設計。
</div>
`
});
