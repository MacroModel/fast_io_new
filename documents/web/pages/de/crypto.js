FIO.page('de', 'crypto', {
  title: 'Hashing & Kryptografie',
  lead: 'Berechnen Sie SHA-2/SHA-3-, BLAKE2/BLAKE3- und CRC32C-Prüfsummen direkt über fast_io-Streams und schützen Sie Nutzdaten mit ChaCha20-Poly1305 sowie AES-GCM.',
  badges: [
    { text: '<fast_io_crypto.h>', kind: 'info' },
    { text: 'Zero-Allocation-Digest-Ausgabe', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Header &amp; integrierte Hash-Algorithmen</h2>
<p>Binden Sie <code>&lt;fast_io_crypto.h&gt;</code> für rein algorithmisches Hashing, Stromchiffren und AEAD-Verfahren ein, oder <code>&lt;fast_io_hosted_crypto.h&gt;</code>, wenn Sie zusätzlich OS-gestützte Krypto-Helfer wie <code>fast_io::native_hash_file</code> verwenden möchten. Alle Hash-Kontexte arbeiten auf Bare-Metal-Systemen ebenso wie auf Hosted-Betriebssystemen ganz ohne OpenSSL-Abhängigkeit.</p>
<p>Da jeder Hash-Kontext demselben dreistufigen Lebenszyklus (<code>update</code>, <code>do_final</code>, <code>reset</code>) folgt und sich direkt über <code>fast_io::mnp::hash_digest</code> ausgeben lässt, genügt für einen Algorithmenwechsel der Austausch des Typnamens:</p>
<ul>
  <li><strong>SHA-2-Familie</strong>: <code>fast_io::sha224_context</code>, <code>fast_io::sha256_context</code>, <code>fast_io::sha384_context</code>, <code>fast_io::sha512_context</code>.</li>
  <li><strong>SHA-3 &amp; erweiterbare Ausgabe (XOF)</strong>: <code>fast_io::sha3_224_context</code>, <code>fast_io::sha3_256_context</code>, <code>fast_io::sha3_384_context</code>, <code>fast_io::sha3_512_context</code>, <code>fast_io::shake128_context</code>, <code>fast_io::shake256_context</code>.</li>
  <li><strong>BLAKE-Familie</strong>: <code>fast_io::blake2b_context</code>, <code>fast_io::blake2s_context</code>, <code>fast_io::blake2bp_context</code>, <code>fast_io::blake2sp_context</code> sowie <code>fast_io::blake3_context</code>, <code>fast_io::blake3_keyed_context</code> und <code>fast_io::blake3_derive_key_context</code>.</li>
  <li><strong>Schnelle Prüfsummen (nicht kryptografisch)</strong>: <code>fast_io::crc32_context</code> und hardwarebeschleunigtes <code>fast_io::crc32c_context</code> für Framing- und Speicherintegritätsprüfungen.</li>
  <li><strong>Veraltete Altalgorithmen</strong>: <code>sha1_context</code> und <code>md5_context</code> tragen Veraltungsattribute und sollten ausschließlich zur Prüfung bestehender Alt-Prüfsummen dienen.</li>
</ul>

<h2 id="hashing-streams">2. Puffer &amp; Dateien hashen</h2>
<p>Sie können rohe Bytebereiche direkt per <code>update(first, last)</code> einspeisen oder einen Hash-Kontext mit <code>fast_io::mnp::as_file(ctx)</code> umschließen, sodass <code>fast_io::operations::transmit_bytes_until_eof</code> und <code>fast_io::io::print</code> Dateien, Speicheransichten oder formatierte Datensätze direkt in die Hash-Berechnung leiten.</p>
<p>Nach <code>ctx.do_final()</code> formatiert <code>fast_io::mnp::hash_digest(ctx)</code> als hexadezimale Kleinbuchstaben, <code>fast_io::mnp::hash_digest_upper(ctx)</code> als Großbuchstaben und <code>fast_io::mnp::hash_digest_raw_bytes(ctx)</code> als rohe Binärbytes. Lesen oder drucken Sie den Digest immer vor dem Aufruf von <code>ctx.reset()</code>.</p>

<h3 id="api-hash">Hash-API &amp; Parameter</h3>
<table class="params">
  <thead><tr><th>Aufruf / Ausdruck</th><th>Parameter</th><th>Bedeutung &amp; Regeln</th></tr></thead>
  <tbody>
    <tr>
      <td><code>ctx.update(first, last)</code></td>
      <td><code>first, last</code></td>
      <td>Zusammenhängende <code>std::byte const *</code>-Begrenzer des nächsten Eingabeabschnitts.</td>
    </tr>
    <tr>
      <td><code>ctx.do_final()</code></td>
      <td><em>(keine)</em></td>
      <td>Schließt Padding ab und berechnet den endgültigen Digest in <code>ctx</code>; pro Nachricht vor dem Auslesen einmal aufrufen.</td>
    </tr>
    <tr>
      <td><code>ctx.digest_to_byte_ptr(dst)</code></td>
      <td><code>dst</code></td>
      <td>Zielpuffer <code>std::byte *</code> für rohe Digest-Bytes (Länge entspricht <code>ctx.digest_byte</code>).</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::as_file(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>Lvalue-Referenz auf einen Hash-Kontext; macht ihn zur Senke für <code>transmit_bytes_until_eof</code> und <code>io::print</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::hash_digest(ctx)</code></td>
      <td><code>ctx</code></td>
      <td>Abgeschlossener Hash-Kontext als Kleinbuchstaben-Hex (<code>hash_digest_upper</code> für Großbuchstaben, <code>hash_digest_raw_bytes</code> für Roh-Oktette).</td>
    </tr>
  </tbody>
</table>

<h2 id="ciphers-aead">3. Stromchiffren &amp; authentifizierte Verschlüsselung (AEAD)</h2>
<p>Für Vertraulichkeit und Manipulationsschutz stehen zwei AEAD-Schnittstellen je nach Puffer- oder Stream-Einsatz bereit:</p>
<ul>
  <li><strong>Puffer-AEAD (<code>chacha20_poly1305_key</code> / <code>xchacha20_poly1305_key</code>)</strong>: Arbeitet mit 32-Byte-Schlüsseln und 12-Byte- (RFC 8439) bzw. 24-Byte-Nonces. <code>try_seal</code> schreibt Geheimtext plus 16-Byte-Poly1305-Tag; <code>try_open</code> prüft zuerst das vollständige Tag, bevor ein Byte des Klartextziels beschrieben wird.</li>
  <li><strong>Inline-Datensatz-AEAD (<code>mnp::aes128_gcm_encode</code> / <code>mnp::aes128_gcm_decoded_get</code>)</strong>: Formatiert Geheimtext + 16-Byte-GCM-Tag direkt in Ausgabestreams oder -puffer und verifiziert/entschlüsselt Felder fester Länge in <code>fast_io::io::scan</code> (wirft bei ungültigem Tag).</li>
  <li><strong>Unauthentifizierte Zähler-Stromchiffre (<code>fast_io::transcoders::aes_ctr&lt;KeyBytes&gt;</code>)</strong>: Unterstützt AES-128, AES-192 und AES-256 (<code>KeyBytes</code> = 16, 24 oder 32) über <code>transform(src, bytes, dst)</code>. Kombinieren Sie bei Manipulationsrisiko stets einen MAC oder nutzen Sie direkt ChaCha20-Poly1305 bzw. AES-GCM.</li>
</ul>

<h3 id="api-aead">Chiffre- &amp; AEAD-Parameter</h3>
<table class="params">
  <thead><tr><th>Aufruf / Ausdruck</th><th>Parameter</th><th>Bedeutung &amp; Regeln</th></tr></thead>
  <tbody>
    <tr>
      <td><code>chacha20_poly1305_key(key)</code></td>
      <td><code>key</code></td>
      <td>32-Byte-Geheimschlüssel <code>std::span&lt;std::byte const, 32&gt;</code>; wird intern kopiert und beim Abbau sicher genullt.</td>
    </tr>
    <tr>
      <td><code>try_seal(nonce, aad, plain, out)</code></td>
      <td><code>nonce, aad, plain, out</code></td>
      <td>Eindeutige 12-Byte- (XChaCha20: 24-Byte-)Nonce, optionale AAD, Klartext-Span und Ausgabespan der <strong>exakten</strong> Größe <code>plain.size() + 16</code>. Liefert bei falscher Länge <code>false</code>.</td>
    </tr>
    <tr>
      <td><code>try_open(nonce, aad, sealed, out)</code></td>
      <td><code>nonce, aad, sealed, out</code></td>
      <td>Passende Nonce und AAD, Geheimtext+Tag-Span sowie Zielspan der Länge <code>sealed.size() - 16</code>. Bei Tag-Fehler liefert es <code>false</code> und lässt <code>out</code> unangetastet.</td>
    </tr>
    <tr>
      <td><code>aes_ctr&lt;KeyBytes&gt;(key, iv)</code></td>
      <td><code>key, iv</code></td>
      <td>C-Arrays <code>std::byte const (&amp;)[KeyBytes]</code> und <code>std::byte const (&amp;)[16]</code> für Schlüssel und 16-Byte-Startzähler.</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_encode(key, nonce, msg, aad)</code></td>
      <td><code>key, nonce, msg, aad</code></td>
      <td>16-Byte-Schlüsselspan, 12-Byte-Noncespan, statisch dimensionierter Klartext (z. B. <code>std::array</code> oder festes <code>std::span</code>) und optionale feste AAD.</td>
    </tr>
    <tr>
      <td><code>aes128_gcm_decoded_get(key, nonce, dst, aad)</code></td>
      <td><code>key, nonce, dst, aad</code></td>
      <td>Passender 16-Byte-Schlüssel und 12-Byte-Nonce, veränderbares <code>std::span&lt;std::byte&gt;</code> in Klartextlänge und optionale Laufzeit-AAD.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">4. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Dieses eigenständige Programm berechnet SHA-256 direkt und per <code>mnp::as_file</code>-Streaming, BLAKE2b, BLAKE3, CRC32 und CRC32C und versiegelt bzw. öffnet anschließend Nutzdaten mit ChaCha20-Poly1305, AES-128-CTR und <code>aes128_gcm_encode</code> / <code>aes128_gcm_decoded_get</code>:</p>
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

    // Eingabeansicht mit mnp::as_file direkt in einen Hash-Kontext streamen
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

    // AEAD: ChaCha20-Poly1305 (out muss exakt plaintext.size() + 16 Bytes fassen)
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

    // AES-CTR Stromchiffre + AES-128-GCM Manipulator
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
<p>Kompiliert mit <code>g++ -std=c++26 -O2 -I include -pthread crypto_demo.cc</code> und lokal ausgeführt:</p>
<pre><code>sha256=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
streamed(23B)=054ca0dcf8e3a70e6cbdde2ad2e7e364eea4b11f826e170bfa6d228d9e6d6dfd
blake2b=d02b8ae5ee28374864b66bca636f390bbb4182126685bafcd51790dddd9a32048a0acb9e47c593a2ddf9b9aeeb3118eb4cb3eb8ae8bcced19f71153633be64d4
blake3=917c2bfb356404ff729dc3c43803a03df4884834cddf076090f188c60d089722
crc32=0a540597 crc32c=2D8FB8E8
aead=1/1 opened=fast_io crypto pipeline ctr=fast_io crypto pipeline gcm_out=ABCDEFGH</code></pre>

<h2 id="pitfalls">5. Häufige Fallstricke</h2>
<ul>
  <li><strong>Ausgabepuffer für ChaCha20-Poly1305 passend anlegen</strong>: <code>try_seal</code> lehnt leere Container ab und verlangt exakt <code>out.size() == plain.size() + 16</code>.</li>
  <li><strong>Niemals eine Nonce unter demselben Schlüssel wiederverwenden</strong>: Wiederholte <code>(key, nonce)</code>-Paare brechen die Vertraulichkeit bei AES-CTR/GCM ebenso wie bei ChaCha20-Poly1305. Nutzen Sie <code>xchacha20_poly1305_key</code> (24-Byte-Nonce) für zufällige Nonces.</li>
  <li><strong>Statische Länge bei <code>aes128_gcm_encode</code> beachten</strong>: Sowohl Klartext als auch optionale AAD benötigen statische Ausdehnung zur Übersetzungszeit (etwa <code>std::array&lt;std::byte, N&gt;</code>); dynamische Ansichten verpacken Sie als festes Span oder <code>secure::basic_gcm_input&lt;N&gt;</code>.</li>
</ul>

<div class="callout note">
  <strong>Möchten Sie wissen, wie es intern funktioniert?</strong> Lesen Sie in der Entwicklerreferenz <a href="#/header-map">Header-Karte &amp; Abhängigkeiten</a> und <a href="#/numeric">Schnelle Zahlenformatierung</a> für Modulaufbau und Zero-Allocation-Design.
</div>
`
});
