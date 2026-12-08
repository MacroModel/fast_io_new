FIO.page('en', 'crypto', {
  title: 'Hashing & Cryptography',
  lead: 'Stream SHA-2/SHA-3, BLAKE2/BLAKE3, and CRC32C checksums directly through fast_io streams, and seal or open payloads with ChaCha20-Poly1305 and AES-GCM.',
  badges: [
    { text: '<fast_io_crypto.h>', kind: 'info' },
    { text: 'Zero-Allocation Digest Formatting', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Header &amp; Hash Algorithms</h2>
<p>Include <code>&lt;fast_io_crypto.h&gt;</code> for pure algorithmic hashing, stream ciphers, and AEAD primitives, or <code>&lt;fast_io_hosted_crypto.h&gt;</code> when you also want OS-backed cryptographic helpers such as <code>fast_io::native_hash_file</code>. All digest contexts work identically on bare-metal targets and hosted operating systems without pulling in OpenSSL.</p>
<p>Because every hash context exposes the same three-step lifecycle (<code>update</code>, <code>do_final</code>, <code>reset</code>) and prints cleanly through <code>fast_io::mnp::hash_digest</code>, switching algorithms only changes the context type name:</p>
<ul>
  <li><strong>SHA-2 family</strong>: <code>fast_io::sha224_context</code>, <code>fast_io::sha256_context</code>, <code>fast_io::sha384_context</code>, <code>fast_io::sha512_context</code>.</li>
  <li><strong>SHA-3 &amp; extendable output (XOF)</strong>: <code>fast_io::sha3_224_context</code>, <code>fast_io::sha3_256_context</code>, <code>fast_io::sha3_384_context</code>, <code>fast_io::sha3_512_context</code>, <code>fast_io::shake128_context</code>, <code>fast_io::shake256_context</code>.</li>
  <li><strong>BLAKE family</strong>: <code>fast_io::blake2b_context</code>, <code>fast_io::blake2s_context</code>, <code>fast_io::blake2bp_context</code>, <code>fast_io::blake2sp_context</code>, plus unkeyed/keyed/KDF <code>fast_io::blake3_context</code>, <code>fast_io::blake3_keyed_context</code>, and <code>fast_io::blake3_derive_key_context</code>.</li>
  <li><strong>Fast checksums (non-cryptographic)</strong>: <code>fast_io::crc32_context</code> and hardware-accelerated <code>fast_io::crc32c_context</code> for framing and storage integrity checks.</li>
  <li><strong>Legacy algorithms</strong>: <code>sha1_context</code> and <code>md5_context</code> carry deprecation attributes; keep them solely for verifying legacy checksums, never for security boundaries.</li>
</ul>

<h2 id="hashing-streams">2. Hashing Buffers &amp; Files</h2>
<p>You can feed raw byte ranges directly into a hash context via <code>update(first, last)</code>, or wrap any hash context with <code>fast_io::mnp::as_file(ctx)</code> so <code>fast_io::operations::transmit_bytes_until_eof</code> and <code>fast_io::io::print</code> pipe files, memory views, or formatted records straight into the digest state.</p>
<p>After calling <code>ctx.do_final()</code>, pass <code>fast_io::mnp::hash_digest(ctx)</code> for lowercase hex output, <code>fast_io::mnp::hash_digest_upper(ctx)</code> for uppercase hex, or <code>fast_io::mnp::hash_digest_raw_bytes(ctx)</code> when writing binary protocol frames. Always inspect or print the digest before calling <code>ctx.reset()</code>.</p>

<h3 id="api-hash">Hash API &amp; Parameters</h3>
<table class="params">
  <thead><tr><th>Call / Expression</th><th>Parameter</th><th>Meaning &amp; Caller Rules</th></tr></thead>
  <tbody>
    <tr>
      <td><code>ctx.update(first, last)</code></td>
      <td><code>first, last</code></td>
      <td>Contiguous <code>std::byte const *</code> delimiters marking the next input chunk to absorb.</td>
    </tr>
    <tr>
      <td><code>ctx.do_final()</code></td>
      <td><em>(none)</em></td>
      <td>Finalizes padding and computes the final digest inside <code>ctx</code>; call once per message before reading output.</td>
    </tr>
    <tr>
      <td><code>ctx.digest_to_byte_ptr(dst)</code></td>
      <td><code>dst</code></td>
      <td>Destination <code>std::byte *</code> buffer receiving the raw digest bytes (size equals <code>ctx.digest_byte</code>).</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::as_file(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>Lvalue reference to a hash context, turning it into a sink usable with <code>transmit_bytes_until_eof</code> and <code>io::print</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::hash_digest(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>Finalized hash context formatted as lowercase hexadecimal (<code>hash_digest_upper</code> emits uppercase, <code>hash_digest_raw_bytes</code> emits raw octets).</td>
    </tr>
  </tbody>
</table>

<h2 id="ciphers-aead">3. Stream Ciphers &amp; Authenticated Encryption</h2>
<p>When confidentiality and tamper resistance are needed, choose one of two AEAD interfaces depending on whether you encrypt whole buffers or embed encrypted fields inside <code>io::print</code> / <code>io::scan</code> pipelines:</p>
<ul>
  <li><strong>Buffer AEAD (<code>chacha20_poly1305_key</code> / <code>xchacha20_poly1305_key</code>)</strong>: Uses 32-byte keys with 12-byte (RFC 8439) or 24-byte extended nonces. <code>try_seal</code> writes ciphertext followed by a 16-byte Poly1305 tag, and <code>try_open</code> verifies the full tag before touching plaintext output.</li>
  <li><strong>Inline record AEAD (<code>mnp::aes128_gcm_encode</code> / <code>mnp::aes128_gcm_decoded_get</code>)</strong>: Formats ciphertext + 16-byte GCM tag directly into an output stream or buffer, and verifies + decrypts fixed-length payloads during <code>fast_io::io::scan</code> (throwing an error if the tag fails).</li>
  <li><strong>Unauthenticated counter stream (<code>fast_io::transcoders::aes_ctr&lt;KeyBytes&gt;</code>)</strong>: Supports AES-128, AES-192, and AES-256 (<code>KeyBytes</code> = 16, 24, or 32) for streaming block transforms via <code>transform(src, bytes, dst)</code>. Pair stream ciphers with a MAC or use ChaCha20-Poly1305 / AES-GCM whenever tampering must be detected.</li>
</ul>

<h3 id="api-aead">Cipher &amp; AEAD Parameters</h3>
<table class="params">
  <thead><tr><th>Call / Expression</th><th>Parameter</th><th>Meaning &amp; Caller Rules</th></tr></thead>
  <tbody>
    <tr>
      <td><code>chacha20_poly1305_key(key)</code></td>
      <td><code>key</code></td>
      <td><code>std::span&lt;std::byte const, 32&gt;</code> secret key; copied internally and securely wiped on destruction.</td>
    </tr>
    <tr>
      <td><code>try_seal(nonce, aad, plain, out)</code></td>
      <td><code>nonce, aad, plain, out</code></td>
      <td>Unique 12-byte (or 24-byte for XChaCha20) nonce, optional associated data span, plaintext bytes, and output span sized to <strong>exact</strong> <code>plain.size() + 16</code>. Returns <code>false</code> if <code>out</code> size mismatches.</td>
    </tr>
    <tr>
      <td><code>try_open(nonce, aad, sealed, out)</code></td>
      <td><code>nonce, aad, sealed, out</code></td>
      <td>Matching nonce and AAD, sealed ciphertext+tag span, and plaintext destination sized to <code>sealed.size() - 16</code>. Returns <code>false</code> and leaves <code>out</code> untouched on tag mismatch.</td>
    </tr>
    <tr>
      <td><code>aes_ctr&lt;KeyBytes&gt;(key, iv)</code></td>
      <td><code>key, iv</code></td>
      <td>C arrays <code>std::byte const (&amp;)[KeyBytes]</code> and <code>std::byte const (&amp;)[16]</code> holding the AES key and 16-byte initial counter block.</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_encode(key, nonce, msg, aad)</code></td>
      <td><code>key, nonce, msg, aad</code></td>
      <td>16-byte key span, 12-byte nonce span, fixed-extent byte array/span message (<code>std::array</code> or fixed <code>std::span</code>), and optional fixed-extent AAD.</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_decoded_get(key, nonce, dst, aad)</code></td>
      <td><code>key, nonce, dst, aad</code></td>
      <td>Matching 16-byte key and 12-byte nonce, mutable <code>std::span&lt;std::byte&gt;</code> whose length equals the ciphertext length, and optional runtime AAD span.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">4. Complete Compiled Example</h2>
<p>This standalone program computes SHA-256 directly and via <code>mnp::as_file</code> streaming, BLAKE2b, BLAKE3, CRC32, and CRC32C, then seals and opens payloads with ChaCha20-Poly1305, AES-128-CTR, and <code>aes128_gcm_encode</code> / <code>aes128_gcm_decoded_get</code>:</p>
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

    // Stream an input view directly into a hash context with mnp::as_file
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

    // AEAD: ChaCha20-Poly1305 (out must match plaintext.size() + 16 exact tag bytes)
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

    // AES-CTR stream cipher + AES-128-GCM manipulator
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
<p>Compiled with <code>g++ -std=c++26 -O2 -I include -pthread crypto_demo.cc</code> and executed locally:</p>
<pre><code>sha256=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
streamed(23B)=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
blake2b=d02b8ae5ee28374864b66bca636f390bbb4182126685bafcd51790dddd9a32048a0acb9e47c593a2ddf9b9aeeb3118eb4cb3eb8ae8bcced19f71153633be64d4
blake3=917c2bfb356404ff729dc3c43803a03df4884834cddf076090f188c60d089722
crc32=0a540597 crc32c=2D8FB8E8
aead=1/1 opened=fast_io crypto pipeline ctr=fast_io crypto pipeline gcm_out=ABCDEFGH</code></pre>

<h2 id="pitfalls">5. Common Pitfalls</h2>
<ul>
  <li><strong>Pre-size ChaCha20-Poly1305 output spans</strong>: <code>try_seal</code> rejects an empty vector and checks <code>out.size() == plain.size() + 16</code>. Size the destination buffer up front before sealing.</li>
  <li><strong>Never reuse a nonce under the same key</strong>: Reusing a <code>(key, nonce)</code> pair breaks confidentiality in both AES-CTR/GCM and ChaCha20-Poly1305. Use <code>xchacha20_poly1305_key</code> (24-byte nonce) when generating random nonces per message.</li>
  <li><strong>Exact arguments for AES-GCM encoding</strong>: <code>aes128_gcm_encode</code> checks that both plaintext and optional AAD have static compile-time extents (for instance <code>std::array&lt;std::byte, N&gt;</code>), whereas dynamic <code>std::string_view</code> values should be wrapped into a fixed-size byte span or passed via <code>secure::basic_gcm_input&lt;N&gt;</code>.</li>
</ul>

<div class="callout note">
  <strong>Want to know how it works?</strong> Read the developer reference pages <a href="#/header-map">Header Map &amp; Dependencies</a> and <a href="#/numeric">Fast Numeric Formatting</a> for internal module layout and formatting architecture.
</div>
`
});
