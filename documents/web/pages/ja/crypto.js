FIO.page('ja', 'crypto', {
  title: 'ハッシュと暗号',
  lead: 'fast_io ストリーム経由で SHA-2/SHA-3、BLAKE2/BLAKE3、CRC32C チェックサムを直接計算し、ChaCha20-Poly1305 や AES-GCM でペイロードを保護します。',
  badges: [
    { text: '<fast_io_crypto.h>', kind: 'info' },
    { text: 'ゼロアロケーション出力', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. ヘッダと内蔵ハッシュアルゴリズム</h2>
<p>純粋アルゴリズムのハッシュ・ストリーム暗号・AEAD プリミティブには <code>&lt;fast_io_crypto.h&gt;</code> を、<code>fast_io::native_hash_file</code> などの OS 支援暗号機能も使う場合は <code>&lt;fast_io_hosted_crypto.h&gt;</code> をインクルードします。すべてのダイジェストコンテキストは OpenSSL に依存せず、ベアメタル環境とホスト OS の両方で同一に動作します。</p>
<p>どのハッシュコンテキストも共通の 3 ステップ（<code>update</code>、<code>do_final</code>、<code>reset</code>）と <code>fast_io::mnp::hash_digest</code> 出力に対応しているため、型名を変えるだけでアルゴリズムを切り替えられます:</p>
<ul>
  <li><strong>SHA-2 ファミリー</strong>: <code>fast_io::sha224_context</code>、<code>fast_io::sha256_context</code>、<code>fast_io::sha384_context</code>、<code>fast_io::sha512_context</code>。</li>
  <li><strong>SHA-3 および XOF</strong>: <code>fast_io::sha3_224_context</code>、<code>fast_io::sha3_256_context</code>、<code>fast_io::sha3_384_context</code>、<code>fast_io::sha3_512_context</code>、<code>fast_io::shake128_context</code>、<code>fast_io::shake256_context</code>。</li>
  <li><strong>BLAKE ファミリー</strong>: <code>fast_io::blake2b_context</code>、<code>fast_io::blake2s_context</code>、<code>fast_io::blake2bp_context</code>、<code>fast_io::blake2sp_context</code>、さらに標準／鍵付き／KDF 用の <code>fast_io::blake3_context</code>、<code>fast_io::blake3_keyed_context</code>、<code>fast_io::blake3_derive_key_context</code>。</li>
  <li><strong>高速チェックサム（非暗号用途）</strong>: フレーミングやストレージ整合性検査向けの <code>fast_io::crc32_context</code> およびハードウェアアクセラレーション対応 <code>fast_io::crc32c_context</code>。</li>
  <li><strong>レガシーアルゴリズム</strong>: <code>sha1_context</code> と <code>md5_context</code> には非推奨属性が付与されており、既存の互換チェックサム照合のみに留めてください。</li>
</ul>

<h2 id="hashing-streams">2. バッファとストリームのハッシュ計算</h2>
<p><code>update(first, last)</code> で連続バイト列を直接投入できるほか、<code>fast_io::mnp::as_file(ctx)</code> でハッシュコンテキストを出力先としてラップすれば、<code>fast_io::operations::transmit_bytes_until_eof</code> や <code>fast_io::io::print</code> を通じてファイルやメモリビューをそのままハッシュエンジンへ流し込めます。</p>
<p><code>ctx.do_final()</code> を呼んだ後は、<code>fast_io::mnp::hash_digest(ctx)</code> で小文字 16 進、<code>fast_io::mnp::hash_digest_upper(ctx)</code> で大文字 16 進、<code>fast_io::mnp::hash_digest_raw_bytes(ctx)</code> で生バイナリのダイジェストを出力できます。必ずダイジェストを読み取るか出力した後に <code>ctx.reset()</code> を呼んでください。</p>

<h3 id="api-hash">ハッシュ API とパラメータ</h3>
<table class="params">
  <thead><tr><th>呼び出し / 式</th><th>パラメータ</th><th>意味と利用ルール</th></tr></thead>
  <tbody>
    <tr>
      <td><code>ctx.update(first, last)</code></td>
      <td><code>first, last</code></td>
      <td>次の入力チャンクを示す連続した <code>std::byte const *</code> の先頭と終端ポインタ。</td>
    </tr>
    <tr>
      <td><code>ctx.do_final()</code></td>
      <td><em>（なし）</em></td>
      <td>パディングを付与して最終ダイジェストを <code>ctx</code> 内に確定します。1 メッセージにつき出力前に 1 回呼び出します。</td>
    </tr>
    <tr>
      <td><code>ctx.digest_to_byte_ptr(dst)</code></td>
      <td><code>dst</code></td>
      <td>生ダイジェストバイト列（長さ <code>ctx.digest_byte</code>）を受け取る出力先 <code>std::byte *</code> バッファ。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::as_file(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>ハッシュコンテキストの左辺値参照。<code>transmit_bytes_until_eof</code> や <code>io::print</code> の出力先として利用可能にします。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::hash_digest(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>確定済みハッシュコンテキストの小文字 16 進出力（大文字は <code>hash_digest_upper</code>、生バイト列は <code>hash_digest_raw_bytes</code>）。</td>
    </tr>
  </tbody>
</table>

<h2 id="ciphers-aead">3. ストリーム暗号と認証付き暗号（AEAD）</h2>
<p>機密性と改ざん検知の両方が必要な場合は、バッファ単位かストリーム内フィールド単位かに応じて 2 種類の AEAD インターフェースを選べます:</p>
<ul>
  <li><strong>バッファ AEAD（<code>chacha20_poly1305_key</code> / <code>xchacha20_poly1305_key</code>）</strong>: 32 バイト鍵と 12 バイト（RFC 8439）または 24 バイト拡張ノンスを使用します。<code>try_seal</code> は暗号文の直後に 16 バイトの Poly1305 タグを出力し、<code>try_open</code> はタグ全体を検証してから復号出力へ書き込みます。</li>
  <li><strong>ストリーム内 AEAD（<code>mnp::aes128_gcm_encode</code> / <code>mnp::aes128_gcm_decoded_get</code>）</strong>: <code>io::print</code> / <code>concat_std</code> で暗号文＋16 バイト GCM タグを直接出力し、<code>fast_io::io::scan</code> でタグ検証と固定長フィールド復号を行います（タグ不一致時は例外を送出）。</li>
  <li><strong>非認証カウンタストリーム暗号（<code>fast_io::transcoders::aes_ctr&lt;KeyBytes&gt;</code>）</strong>: AES-128 / AES-192 / AES-256（<code>KeyBytes</code> = 16, 24, 32）に対応し、<code>transform(src, bytes, dst)</code> で変換します。改ざん検知が必要な用途では MAC と併用するか ChaCha20-Poly1305 / AES-GCM を選択してください。</li>
</ul>

<h3 id="api-aead">暗号・AEAD パラメータ</h3>
<table class="params">
  <thead><tr><th>呼び出し / 式</th><th>パラメータ</th><th>意味と利用ルール</th></tr></thead>
  <tbody>
    <tr>
      <td><code>chacha20_poly1305_key(key)</code></td>
      <td><code>key</code></td>
      <td>32 バイトの秘密鍵 <code>std::span&lt;std::byte const, 32&gt;</code>。内部へコピーされ、デストラクタで安全にゼロ消去されます。</td>
    </tr>
    <tr>
      <td><code>try_seal(nonce, aad, plain, out)</code></td>
      <td><code>nonce, aad, plain, out</code></td>
      <td>同一鍵で重複しない 12 バイト（XChaCha20 は 24 バイト）ノンス、任意の AAD スパン、平文スパン、および <strong>厳密に</strong> <code>plain.size() + 16</code> の出力スパン。サイズ不一致なら <code>false</code> を返します。</td>
    </tr>
    <tr>
      <td><code>try_open(nonce, aad, sealed, out)</code></td>
      <td><code>nonce, aad, sealed, out</code></td>
      <td>対応するノンス・AAD・暗号文＋タグスパン、および <code>sealed.size() - 16</code> 長の平文先スパン。タグ不一致時は <code>false</code> を返し <code>out</code> を変更しません。</td>
    </tr>
    <tr>
      <td><code>aes_ctr&lt;KeyBytes&gt;(key, iv)</code></td>
      <td><code>key, iv</code></td>
      <td>AES 鍵と 16 バイト初期カウンタブロックを保持する固定長 C 配列 <code>std::byte const (&amp;)[KeyBytes]</code> と <code>std::byte const (&amp;)[16]</code>。</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_encode(key, nonce, msg, aad)</code></td>
      <td><code>key, nonce, msg, aad</code></td>
      <td>16 バイト鍵 span、12 バイトノンス span、コンパイル時固定長バイト配列/span（<code>std::array</code> 等）の平文と任意固定長 AAD。</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_decoded_get(key, nonce, dst, aad)</code></td>
      <td><code>key, nonce, dst, aad</code></td>
      <td>同じ 16 バイト鍵と 12 バイトノンス、平文長に一致する変更可能 <code>std::span&lt;std::byte&gt;</code>、および任意の実行時 AAD スパン。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">4. コンパイル検証済み完全コード（C++26）</h2>
<p>次の独立プログラムは SHA-256 の直接計算と <code>mnp::as_file</code> ストリーム計算、BLAKE2b、BLAKE3、CRC32、CRC32C に加え、ChaCha20-Poly1305、AES-128-CTR、<code>aes128_gcm_encode</code> / <code>aes128_gcm_decoded_get</code> を実行します:</p>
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

    // mnp::as_file で入力ビューを直接ハッシュコンテキストへ流し込む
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

    // AEAD: ChaCha20-Poly1305（out は厳密に plaintext.size() + 16 バイト必要）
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

    // AES-CTR ストリーム暗号 + AES-128-GCM マニピュレータ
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
<p><code>g++ -std=c++26 -O2 -I include -pthread crypto_demo.cc</code> でコンパイルしローカル実行した結果:</p>
<pre><code>sha256=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
streamed(23B)=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
blake2b=d02b8ae5ee28374864b66bca636f390bbb4182126685bafcd51790dddd9a32048a0acb9e47c593a2ddf9b9aeeb3118eb4cb3eb8ae8bcced19f71153633be64d4
blake3=917c2bfb356404ff729dc3c43803a03df4884834cddf076090f188c60d089722
crc32=0a540597 crc32c=2D8FB8E8
aead=1/1 opened=fast_io crypto pipeline ctr=fast_io crypto pipeline gcm_out=ABCDEFGH</code></pre>

<h2 id="pitfalls">5. よくある落とし穴</h2>
<ul>
  <li><strong>ChaCha20-Poly1305 の出力スパンは事前に厳密サイズを確保する</strong>: <code>try_seal</code> は空コンテナを拒否し <code>out.size() == plain.size() + 16</code> を厳密に検証します。呼び出し前に出力バッファのサイズを合わせてください。</li>
  <li><strong>同じ鍵でノンスを再利用しない</strong>: AES-CTR/GCM と ChaCha20-Poly1305 のいずれでも <code>(key, nonce)</code> の再利用は機密性を損ないます。メッセージごとに乱数ノンスを生成する場合は 24 バイトノンスの <code>xchacha20_poly1305_key</code> を使ってください。</li>
  <li><strong><code>aes128_gcm_encode</code> の引数形式に注意する</strong>: <code>aes128_gcm_encode</code> は平文と任意の AAD にコンパイル時固定長（<code>std::array&lt;std::byte, N&gt;</code> など）を期待します。動的な <code>std::string_view</code> は固定長バイト span に包むか <code>secure::basic_gcm_input&lt;N&gt;</code> 経由で渡してください。</li>
</ul>

<div class="callout note">
  <strong>内部実装を知りたい方へ</strong> 開発者リファレンスの <a href="#/header-map">ヘッダ構成と依存関係</a> と <a href="#/numeric">高速数値フォーマット</a> で、モジュール構成とゼロアロケーション書式設計を確認できます。
</div>
`
});
