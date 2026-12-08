FIO.page('zh-CN', 'crypto', {
  title: '密码学哈希与流加密',
  lead: '直接通过 fast_io 流管道计算 SHA-2/SHA-3、BLAKE2/BLAKE3 与 CRC32C 校验和，并使用 ChaCha20-Poly1305 与 AES-GCM 保护消息机密性与完整性。',
  badges: [
    { text: '<fast_io_crypto.h>', kind: 'info' },
    { text: '零堆分配摘要输出', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 头文件与内置哈希算法</h2>
<p>包含 <code>&lt;fast_io_crypto.h&gt;</code> 即可使用纯算法的摘要、流加密和认证加密原语；若还需要系统托管密码学接口（如 <code>fast_io::native_hash_file</code>），可额外包含 <code>&lt;fast_io_hosted_crypto.h&gt;</code>。所有摘要上下文均可在裸机与宿主操作系统上独立编译运行，不依赖 OpenSSL。</p>
<p>所有哈希上下文遵循统一的三步生命周期（<code>update</code>、<code>do_final</code>、<code>reset</code>），并可直接配合 <code>fast_io::mnp::hash_digest</code> 打印输出，因此切换算法只需更换类型名：</p>
<ul>
  <li><strong>SHA-2 系列</strong>：<code>fast_io::sha224_context</code>、<code>fast_io::sha256_context</code>、<code>fast_io::sha384_context</code>、<code>fast_io::sha512_context</code>。</li>
  <li><strong>SHA-3 与可扩展输出 (XOF)</strong>：<code>fast_io::sha3_224_context</code>、<code>fast_io::sha3_256_context</code>、<code>fast_io::sha3_384_context</code>、<code>fast_io::sha3_512_context</code>、<code>fast_io::shake128_context</code>、<code>fast_io::shake256_context</code>。</li>
  <li><strong>BLAKE 系列</strong>：<code>fast_io::blake2b_context</code>、<code>fast_io::blake2s_context</code>、<code>fast_io::blake2bp_context</code>、<code>fast_io::blake2sp_context</code>，以及无密钥 / 带密钥 / 密钥派生版 <code>fast_io::blake3_context</code>、<code>fast_io::blake3_keyed_context</code>、<code>fast_io::blake3_derive_key_context</code>。</li>
  <li><strong>高速校验和（非密码学用途）</strong>：<code>fast_io::crc32_context</code> 与支持硬件指令加速的 <code>fast_io::crc32c_context</code>，适用于分帧与存储完整性校验。</li>
  <li><strong>已弃用历史算法</strong>：<code>sha1_context</code> 与 <code>md5_context</code> 已标记弃用属性，仅建议用于核对旧系统历史校验值，切勿用于安全边界。</li>
</ul>

<h2 id="hashing-streams">2. 对内存与流进行哈希计算</h2>
<p>既可通过 <code>update(first, last)</code> 直接吸收连续字节切片，也可以用 <code>fast_io::mnp::as_file(ctx)</code> 把哈希上下文包装成输出目标，让 <code>fast_io::operations::transmit_bytes_until_eof</code> 或 <code>fast_io::io::print</code> 把文件、内存视图或格式化字段流式送入摘要引擎。</p>
<p>调用 <code>ctx.do_final()</code> 后，传递 <code>fast_io::mnp::hash_digest(ctx)</code> 打印小写十六进制摘要，<code>fast_io::mnp::hash_digest_upper(ctx)</code> 打印大写十六进制摘要，或使用 <code>fast_io::mnp::hash_digest_raw_bytes(ctx)</code> 直接输出原始二进制摘要字节。请务必先读取或打印摘要，再调用 <code>ctx.reset()</code> 开始下一条消息。</p>

<h3 id="api-hash">哈希接口与参数说明</h3>
<table class="params">
  <thead><tr><th>调用 / 表达式</th><th>参数</th><th>含义与调用规则</th></tr></thead>
  <tbody>
    <tr>
      <td><code>ctx.update(first, last)</code></td>
      <td><code>first, last</code></td>
      <td>一对指向连续输入字节区间首尾的 <code>std::byte const *</code> 指针。</td>
    </tr>
    <tr>
      <td><code>ctx.do_final()</code></td>
      <td><em>（无参数）</em></td>
      <td>写入填充并完成当前消息的最终摘要计算；每条消息读取输出前调用一次。</td>
    </tr>
    <tr>
      <td><code>ctx.digest_to_byte_ptr(dst)</code></td>
      <td><code>dst</code></td>
      <td>用于接收原始摘要字节的目标 <code>std::byte *</code> 缓冲区（长度等于 <code>ctx.digest_byte</code>）。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::as_file(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>传入哈希上下文左值引用，使其可直接作为 <code>transmit_bytes_until_eof</code> 或 <code>io::print</code> 的输出端。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::hash_digest(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>按小写十六进制格式化已完成 <code>do_final()</code> 的摘要（大写用 <code>hash_digest_upper</code>，二进制原字节用 <code>hash_digest_raw_bytes</code>）。</td>
    </tr>
  </tbody>
</table>

<h2 id="ciphers-aead">3. 流加密与认证加密（AEAD）</h2>
<p>当需要同时保证机密性与防篡改校验时，可根据整块缓冲还是流内字段选择两种 AEAD 接口：</p>
<ul>
  <li><strong>缓冲区 AEAD（<code>chacha20_poly1305_key</code> / <code>xchacha20_poly1305_key</code>）</strong>：使用 32 字节密钥搭配 12 字节（RFC 8439）或 24 字节扩展 Nonce。<code>try_seal</code> 输出密文并紧跟 16 字节 Poly1305 标签；<code>try_open</code> 会先验证完整标签，校验失败时绝不写入明文输出缓冲。</li>
  <li><strong>流内嵌套字段 AEAD（<code>mnp::aes128_gcm_encode</code> / <code>mnp::aes128_gcm_decoded_get</code>）</strong>：可在 <code>io::print</code> / <code>concat_std</code> 时直接编码密文与 16 字节 GCM 标签，并在 <code>fast_io::io::scan</code> 时校验标签并原地解码固定长度字段（标签错误时抛异常）。</li>
  <li><strong>无认证计数器流加密（<code>fast_io::transcoders::aes_ctr&lt;KeyBytes&gt;</code>）</strong>：支持 AES-128 / AES-192 / AES-256（<code>KeyBytes</code> 为 16、24 或 32），通过 <code>transform(src, bytes, dst)</code> 处理流式数据。若需检测篡改，请搭配认证标签或直接使用 ChaCha20-Poly1305 / AES-GCM。</li>
</ul>

<h3 id="api-aead">加密与 AEAD 参数说明</h3>
<table class="params">
  <thead><tr><th>调用 / 表达式</th><th>参数</th><th>含义与调用规则</th></tr></thead>
  <tbody>
    <tr>
      <td><code>chacha20_poly1305_key(key)</code></td>
      <td><code>key</code></td>
      <td>32 字节密钥 <code>std::span&lt;std::byte const, 32&gt;</code>；内部拷贝密钥日程并在析构时安全清零。</td>
    </tr>
    <tr>
      <td><code>try_seal(nonce, aad, plain, out)</code></td>
      <td><code>nonce, aad, plain, out</code></td>
      <td>同一密钥下唯一的 12 字节（XChaCha20 为 24 字节）Nonce、可选关联数据视图、明文切片及<strong>精确</strong>长度为 <code>plain.size() + 16</code> 的输出切片；尺寸不匹配时返回 <code>false</code>。</td>
    </tr>
    <tr>
      <td><code>try_open(nonce, aad, sealed, out)</code></td>
      <td><code>nonce, aad, sealed, out</code></td>
      <td>对应的 Nonce、AAD、密文加标签切片，以及长度恰好等于 <code>sealed.size() - 16</code> 的明文目标切片；标签失效返回 <code>false</code> 且保持 <code>out</code> 原样不动。</td>
    </tr>
    <tr>
      <td><code>aes_ctr&lt;KeyBytes&gt;(key, iv)</code></td>
      <td><code>key, iv</code></td>
      <td>分别存放 AES 密钥和 16 字节初始计数器块的定长 C 数组 <code>std::byte const (&amp;)[KeyBytes]</code> 与 <code>std::byte const (&amp;)[16]</code>。</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_encode(key, nonce, msg, aad)</code></td>
      <td><code>key, nonce, msg, aad</code></td>
      <td>16 字节密钥 span、12 字节 Nonce span、静态定长字节数组/span 明文（如 <code>std::array</code> 或固定长度 <code>std::span</code>）与可选定长 AAD。</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_decoded_get(key, nonce, dst, aad)</code></td>
      <td><code>key, nonce, dst, aad</code></td>
      <td>16 字节密钥与 12 字节 Nonce、长度等于待解明文字节数的可变 <code>std::span&lt;std::byte&gt;</code>，以及可选运行期 AAD 视图。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">4. 完整可编译示例（C++26）</h2>
<p>下方独立程序演示了直接计算及 <code>mnp::as_file</code> 流式计算 SHA-256、BLAKE2b、BLAKE3、CRC32 与 CRC32C，并接着验证 ChaCha20-Poly1305、AES-128-CTR 与 <code>aes128_gcm_encode</code> / <code>aes128_gcm_decoded_get</code> 加解密往返：</p>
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

    // 使用 mnp::as_file 将输入视图直接流式传输进哈希上下文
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

    // AEAD：ChaCha20-Poly1305（out 长度必须严格等于 plaintext.size() + 16 字节）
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

    // AES-CTR 流密码 + AES-128-GCM 流操纵符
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
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread crypto_demo.cc</code> 编译并在本地执行输出：</p>
<pre><code>sha256=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
streamed(23B)=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
blake2b=d02b8ae5ee28374864b66bca636f390bbb4182126685bafcd51790dddd9a32048a0acb9e47c593a2ddf9b9aeeb3118eb4cb3eb8ae8bcced19f71153633be64d4
blake3=917c2bfb356404ff729dc3c43803a03df4884834cddf076090f188c60d089722
crc32=0a540597 crc32c=2D8FB8E8
aead=1/1 opened=fast_io crypto pipeline ctr=fast_io crypto pipeline gcm_out=ABCDEFGH</code></pre>

<h2 id="pitfalls">5. 常见陷阱</h2>
<ul>
  <li><strong>提前分配准确的 ChaCha20-Poly1305 输出长度</strong>：<code>try_seal</code> 会拒绝空向量并严格检查 <code>out.size() == plain.size() + 16</code>，调用前请先分配好准确长度的缓冲。</li>
  <li><strong>同一密钥严禁重复使用 Nonce</strong>：无论在 AES-CTR/GCM 还是 ChaCha20-Poly1305 中重复使用相同的 <code>(key, nonce)</code> 组合都会破坏机密性；需要随机生成 Nonce 时建议选用 24 字节 Nonce 的 <code>xchacha20_poly1305_key</code>。</li>
  <li><strong>注意 <code>aes128_gcm_encode</code> 的实参形态</strong>：<code>aes128_gcm_encode</code> 要求明文和可选 AAD 在编译期具有静态定长（如 <code>std::array&lt;std::byte, N&gt;</code>）；动态长度字符串或切片请包成定长字节 span 或使用 <code>secure::basic_gcm_input&lt;N&gt;</code>。</li>
</ul>

<div class="callout note">
  <strong>想了解底层实现原理？</strong> 请阅读开发者参考文档中的 <a href="#/header-map">头文件分层与依赖</a> 与 <a href="#/numeric">高性能数字格式化</a>，了解模块分层与无分配格式转换实现。
</div>
`
});
