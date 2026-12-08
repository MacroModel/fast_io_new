FIO.page('de', 'numeric', {
  title: 'Numerische Formatierungs- & Parsing-Algorithmen',
  lead: 'Wie fast_io allokationsfreie Ganzzahl- und IEEE-/Extended-Gleitkomma-Konvertierung mittels JEAIII, Champagne-Lemire AVX-512, uprsv, DA, Dragonbox, Ryu-Fixed-Tabellen, Clinger-Fastpath und SWAR-Scannen umsetzt.',
  badges: [
    { kind: 'accent', text: 'Zero-Allocation Numeric Engine' },
    { kind: 'info', text: 'JEAIII · DA · Dragonbox · Ryu' },
    { kind: 'ok', text: 'binary16 .. binary128 + x87' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">Sie möchten Zahlen in Ihrer Anwendung einfach formatieren oder ausrichten?</p>
  <p>Diese Entwicklerseite erläutert die internen Konvertierungsalgorithmen. Praxisbeispiele zu Basispräfixen, Nachkommastellen und Ausrichtung bietet <a href="#/tut-format">Zahlenformatierung &amp; Ausrichtung</a> im Benutzerhandbuch.</p>
</div>

<h2 id="int-formatting">1. Ganzzahlformatierung: JEAIII, Champagne-Lemire SIMD, <code>uprsv</code> &amp; exakte Länge</h2>
<p>Die Ganzzahlausgabe in <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">integers/impl.h</a> arbeitet vollständig innerhalb statisch reservierter Puffer ohne Heap-Allokation und wählt je nach Basis, Zeichensatz und ISA den optimalen Pfad:</p>
<ul>
  <li><strong>Zweierpotenz-Basen (2, 4, 8, 16, 32)</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">impl.h:5000</a>, <a class="src" data-src="include/fast_io_core_impl/integers/uprsv/hex.h" data-line="12">uprsv/hex.h</a>): schreiben Ziffern direkt via Bitmasken und Tabellen ohne jede Divisionsinstruktion.</li>
  <li><strong>Skalare Basis-10-Engine (JEAIII)</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/jeaiii_method.h" data-line="11">jeaiii_method.h</a>): zerlegt große Ganzzahlen an <code>10^8</code>-Grenzen, ersetzt Hardware-<code>div</code> durch Fixkomma-Multiplikationen und kopiert je zwei Ziffern aus einer 100-Element-Compile-Zeit-Tabelle (<code>jeaiii_tables_cache</code>).</li>
  <li><strong>AVX-512-Dezimalvektorpfad (Champagne-Lemire)</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/champagne_lemire.h" data-line="13">champagne_lemire.h</a>): aktiviert sich bei vorhandenem AVX-512 <code>IFMA</code> + <code>VBMI</code> + <code>BW</code> + <code>VL</code> auf 64-Bit-ASCII/UTF-8-Zielen, bestimmt die Stellenanzahl exakt über <code>(bit_width * 1233) &gt;&gt; 12</code> und einen 10er-Potenzvergleich und emittiert bis zu 16 Ziffern parallel via <code>vpmadd52*</code> und <code>vpermi2varqi512</code> (<code>consteval</code> verbleibt auf JEAIII).</li>
  <li><strong><code>uprsv</code> &amp; exakte Längenberechnung</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/impl.h" data-line="12">uprsv/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/integers/itoa_precise_length.h" data-line="24">itoa_precise_length.h</a>): <code>uprsv</code> rollt 8-stellige Blöcke verzweigungsfrei aus, während <code>itoa_precise_layout</code> exakte <code>sign_size + prefix_size + digits_size</code>-Summen (z. B. <code>itoa_jeaiii_decimal_digits_u32</code>) für Einmal-Allokation in <code>concat_std</code> und <code>rprint</code> bereitstellt.</li>
</ul>

<h2 id="int-parsing">2. Ganzzahl-Parsing (<code>sto</code> SWAR &amp; nicht-werfendes <code>parse_by_scan</code>)</h2>
<p>Die Zahlenanalyse in <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="10">sto_contiguous.h</a> speist über denselben Kern zwei Aufrufmodelle:</p>
<ul>
  <li><strong><code>io::parse_by_scan(first, last, args...)</code></strong>: parst zusammenhängende Zeigerspannen komplett <code>noexcept</code> und liefert direkt <code>parse_result{iter, parse_code}</code> (<code>0</code> bei Erfolg, <code>parse_code::overflow == 4</code> bei Bereichsüberschreitung).</li>
  <li><strong><code>io::scan</code> / <code>pscan</code> / <code>rscan</code></strong>: nutzt fortsetzbare Kontext-Zustandsmaschinen über beliebige Pufferwechsel und meldet Fehler per <code>fast_io::error</code>.</li>
  <li><strong>SWAR &amp; Execution-Charset-Tabellen</strong>: ASCII-Basen nutzen eine 256-Einträge-Lookup-Tabelle (<code>sto_ascii_digit_table</code>), SWAR-Blockakkumulation, per-Ziffer-Überlaufprüfung in <code>sto_mul_base_add</code> (<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="666">L666</a>) sowie EBCDIC-Unterstützung über <code>sto_other_execution_digit_lookup</code>.</li>
</ul>

<h2 id="float-formatting">3. Gleitkommaformatierung: DA, Dragonbox, Ryu-Fixed &amp; erweiterte Typen</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="17">floating/impl.h</a> wählt ohne Laufzeit-<code>snprintf</code> oder Heap-Puffer je nach IEEE-Layout und Formatiermodus den passenden Konverter:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Modus / Format</th><th>Interne Engine</th><th>Header-Quelle</th><th>Garantien &amp; abgedeckte Formate</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Kürzester Round-Trip</strong><br/>(Standard / <code>mnp::general</code>)</td>
      <td><strong>DA</strong> + <strong>Dragonbox</strong> + <code>da::ascii</code></td>
      <td><a class="src" data-src="include/fast_io_unit/floating/da/compute.h" data-line="1">da/compute.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/impl.h" data-line="1">dragonbox/impl.h</a></td>
      <td>Garantiert die kürzeste Dezimaldarstellung innerhalb der Rundungszelle <code>R(x)</code> / <code>R2(x)</code> (Beweis auf Grob-/Feinraster <code>J*10^(d+1)</code> vs. <code>(10*I+D)*10^d</code>); <code>da/ascii.h</code> erzeugt 8/16 Ziffern divisionsfrei via Kehrwertkonstanten.</td>
    </tr>
    <tr>
      <td><strong>Feste / wissenschaftliche Präzision</strong><br/>(<code>mnp::fixed</code>, <code>scientific</code>)</td>
      <td><strong>Ryu Print</strong> + Präzisions-5er-Potenztabellen</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/ryu/float64fixed_full_table.h" data-line="1">ryu/float64fixed_full_table.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/precision_pow5_prefix.h" data-line="1">precision_pow5_prefix.h</a></td>
      <td>Exakte Dezimalblockberechnung für beliebige Nachkomma- oder signifikante Stellen mit Round-to-even-Überträgen.</td>
    </tr>
    <tr>
      <td><strong>Breite &amp; Sonderformate</strong><br/>(x87 80-Bit, 128-Bit, IBM dd)</td>
      <td>Exakte Dezimalexpansion &amp; dyadische Reduktion</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="72">floating/impl.h:72</a></td>
      <td>Umfasst <code>binary16</code>, <code>bfloat16</code>, <code>binary32</code>, <code>binary64</code>, Little-Endian-x87-<code>binary80</code>, IEEE <code>binary128</code> sowie PowerPC-IBM-Double-Double.</td>
    </tr>
    <tr>
      <td><strong>Hexfloat &amp; Gruppierung</strong><br/>(<code>mnp::hexfloat</code>, <code>comma_*</code>)</td>
      <td>Direkte Bit-Punning-Nibble-Ausgabe</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="1">hexfloat.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/lc_impl.h" data-line="1">lc_impl.h</a></td>
      <td>Verlustfreie hexadezimale Exponentendarstellung (z. B. <code>1p-1</code>) plus tausendertrennende / lokalisierte Varianten.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="float-parsing">4. Gleitkomma-Parsing (<code>decfloat.h</code> &amp; <code>hexfloat.h</code>)</h2>
<p><a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="14">decfloat.h</a> rekonstruiert exakt gerundet (Round-to-nearest-even) in alle unterstützten IEEE- und Erweiterungsformate (<code>binary16</code>, <code>bfloat16</code>, <code>binary32</code>, <code>binary64</code>, x87 <code>binary80</code>, <code>binary128</code>, IBM Double-Double):</p>
<ul>
  <li><strong>Clinger-Fastpath</strong> (<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="33">decfloat.h:33–50</a>): Passt Signifikand und Exponent in <code>scan_decfloat_clinger_max_mantissa_table</code>, liefert eine einzige Gleitkommaberechnung den exakten Wert.</li>
  <li><strong>Eisel-Lemire &amp; exakter Fallback</strong> (<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="4">decfloat.h</a>): 128-Bit-10er-Potenzen (<code>wide_ryu_cache.h</code>) lösen nahezu alle Eingaben ohne Allokation; nur exakte Mittelpunkte nutzen Langzahl-Vergleiche.</li>
  <li><strong>Sonderwerte &amp; Hexfloats</strong> (<a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="142">hexfloat.h:142–260</a>): Parst <code>inf</code>/<code>infinity</code>, <code>nan</code>, <code>nan(ind/snan)</code> sowie Literale wie <code>0x1.fp-1</code>.</li>
</ul>

<h2 id="numeric-api">5. Kern-Referenz: Numerische Manipulatoren &amp; Parser-APIs</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. Basis- & Ganzzahlmanipulatoren (Namensraum fast_io::mnp)
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto base(T t) noexcept;
// Konkrete Aliase: dec(t), hex(t), hexupper(t), hex0x(t), hex0xupper(t), bin(t), oct(t)

// 2. Gleitkomma-Manipulatoren (Namensraum fast_io::mnp)
// decimal(f), general(f[, prec]), fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec])

// 3. Nicht-werfendes Contiguous-Parsing (Namensraum fast_io::io)
template <typename CharT, typename... Args>
inline constexpr parse_result<CharT const *> parse_by_scan(CharT const *first, CharT const *last, Args &&...args) noexcept;
// Scan-Proxys: dec_get, hex_get, hex0x_get, base_get<B>, hexfloat_get
</script>
<div class="api-body">
  <p>Namensräume: <code>fast_io::mnp</code>, <code>fast_io::io</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="6127">integers/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>, <a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="2512">floating/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td>Compile-Zeit-Basis in <code>[2, 36]</code> für <code>mnp::base&lt;bs&gt;</code> und <code>mnp::base_get&lt;bs&gt;</code>.</td><td>Erzeugt bei Bedarf allgemeine Präfixe wie <code>0[36]...</code>.</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td>Optionale Stellenanzahl für <code>fixed</code>, <code>scientific</code>, <code>general</code> und <code>hexfloat</code>.</td><td>Ohne Präzision entsteht die kürzeste exakte Round-Trip-Darstellung.</td></tr>
      <tr><td>first, last</td><td><code>CharT const *</code></td><td>Zusammenhängender halboffener Quellbereich für <code>io::parse_by_scan</code>.</td><td>Liest niemals über <code>last</code> hinaus und meldet EOF/Überlauf über <code>parse_code</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Manipulatoren liefern leichtgewichtige <code>reserve_printable</code>/<code>scannable</code>-Wrapper; <code>parse_by_scan</code> liefert <code>{iter, code}</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Manipulatoren und <code>parse_by_scan</code> sind strikt <code>noexcept</code>; <code>io::scan</code> und <code>io::to&lt;T&gt;</code> werfen <code>fast_io::error</code> bei Überlauf oder Syntaxfehler.</div>
</div>
</div>

<h2 id="verified-example">6. Kompiliertes &amp; verifiziertes C++26-Numerikbeispiel</h2>
<p>Kompiliert und ausgeführt unter Linux x86-64 mit <code>g++ -std=c++26 -O2 -I include -pthread</code>: verifiziert Compile-Zeit-Ziffernzählung per JEAIII (<code>static_assert</code>), Basis-10/16/2/36-Ausgabe, Überlauf-Erkennung in <code>parse_by_scan</code> (<code>parse_code::overflow == 4</code>), DA/Dragonbox-Round-Trip-Gleichheit (<code>0.1 + 0.2</code>), Ryu Fixed/Scientific, Hexfloat und 80-Bit-<code>long double</code>:</p>

<script type="text/x-code" data-lang="cpp" data-title="Verified integer/float formatting & parsing (C++26)">
#include <string>
#include <string_view>
#include <cstdint>
#include <fast_io.h>
#include <fast_io_core_impl/integers/itoa_precise_length.h>

constexpr auto consteval_len_check() noexcept
{
    return fast_io::details::itoa_jeaiii_decimal_digits_u32(123456789u);
}
static_assert(consteval_len_check() == 9u);

int main()
{
    using namespace fast_io;
    namespace mnp = fast_io::mnp;

    std::uint64_t big{18446744073709551615ull};
    auto s_dec = fast_io::concat_std(big);
    auto s_hex = fast_io::concat_std(mnp::hex0xupper(0xdeadbeefu));
    auto s_bin = fast_io::concat_std(mnp::bin(0b101101u));
    auto s_b36 = fast_io::concat_std(mnp::base<36, true>(123456789u));

    std::uint32_t parsed_hex{};
    std::string_view hx{"0xCAFE42"};
    auto [end1, code1] = io::parse_by_scan(hx.data(), hx.data() + hx.size(), mnp::hex0x_get(parsed_hex));

    std::uint8_t tiny{};
    std::string_view ov{"999"};
    auto [end2, code2] = io::parse_by_scan(ov.data(), ov.data() + ov.size(), tiny);

    double pi_val{3.141592653589793};
    double sub_val{0.1 + 0.2};
    auto fp_short = fast_io::concat_std(sub_val);
    auto fp_rt = io::to<double>(fp_short);
    auto fp_fixed = fast_io::concat_std(mnp::fixed(pi_val, 4));
    auto fp_sci = fast_io::concat_std(mnp::scientific(1234.5, 3));
    auto fp_hex = fast_io::concat_std(mnp::hexfloat(0.5));
    long double ld{0.3L};
    auto ld_short = fast_io::concat_std(ld);

    io::println("dec=", s_dec, " hex=", s_hex, " bin=", s_bin, " b36=", s_b36);
    io::println("hex_val=", parsed_hex, " code1=", static_cast<unsigned>(code1),
                " ov_code=", static_cast<unsigned>(code2));
    io::println("short=", fp_short, " exact_rt=", (fp_rt == sub_val),
                " fixed=", fp_fixed, " sci=", fp_sci,
                " hexfloat=", fp_hex, " ld=", ld_short);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Tatsächliche Programmausgabe (GCC 15.2 -std=c++26)">
dec=18446744073709551615 hex=0XDEADBEEF bin=101101 b36=0[36]21i3v9
hex_val=13303362 code1=0 ov_code=4
short=0.30000000000000004 exact_rt=1 fixed=3.1416 sci=1.234e+03 hexfloat=1p-1 ld=0.3
</script>
`
});
