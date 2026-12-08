FIO.page('de', 'custom-types', {
  title: 'Eigene Typen & Geräte konzeptkonform machen',
  lead: 'Wie benutzerdefinierte Werttypen und eigene I/O-Geräte ohne Vererbung oder virtuelle Funktionen über ADL-basierte *_define-CPOs am Zero-Overhead-Dispatch von fast_io teilnehmen.',
  badges: [
    { kind: 'accent', text: 'ADL-Anpassung' },
    { kind: 'info', text: 'Wert- & Gerätedomäne' },
    { kind: 'ok', text: 'Statisch geprüft' }
  ],
  html: String.raw`
<div class="callout note"><strong>Die meisten Anwendungsentwickler müssen fast_io nicht erweitern.</strong> Für alltägliche Ausgaben, Zahlenformatierung oder String-Bau nutzen Sie direkt den Leitfaden (<a href="#/quickstart">Schnellstart</a>, <a href="#/tut-format">Formatierung</a>, <a href="#/tut-strings">Strings</a>). Diese Seite richtet sich an Autoren eigener Bibliotheks-Typen oder benutzerdefinierter Senken.</div>

<p><strong>Ziel:</strong> Angenommen, Sie besitzen ein eigenes Struct <code>struct Point { int x, y; };</code> und möchten, dass <code>fast_io::io::println(out, Point{3, 4})</code>, <code>io::rprint</code> und <code>fast_io::concat_std</code> <strong>ohne Heap-Allokationen</strong> und ohne Basisklassen-Vererbung funktionieren:</p>
<script type="text/x-code" data-lang="cpp">
// Aufrufseite bleibt genauso schlicht wie bei eingebauten Integern:
fast_io::io::println(out, Point{3, 4});
</script>
<p>Zur Übersetzungszeit prüft <code>fast_io</code> per ADL, ob <code>Point</code> eine feste Pufferreservierung (<code>print_reserve_define</code>), Zero-Copy-Scatter-Slices oder allgemeines <code>print_define</code> anbietet, und wählt automatisch die schnellste Stufe.</p>

<h2 id="overview">1. ADL-Erweiterungspunkte in beiden Domänen</h2>
<p>In Concept-Driven Instantiation Programming (CDP) erben weder Fachwerttypen noch eigene Senken von Basisklassen. Stattdessen findet <code>fast_io</code> per Argument-Dependent Lookup (ADL) freie Funktionen im Namensraum Ihres Typs, markiert mit <code>fast_io::io_reserve_type&lt;CharT, T&gt;</code> (Werte &amp; Scan-Ziele) oder <code>output_stream_ref_define</code> / <code>input_stream_ref_define</code> (Geräte). Wählen Sie stets das höchstwertige unterstützte Protokoll:</p>
<table>
  <thead><tr><th>Protokollkonzept</th><th>Erforderliche freie Funktionen</th><th>Allokation / Syscalls</th><th>Header-Quelle</th></tr></thead>
  <tbody>
    <tr><td><code>reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size</code> (konstant) + <code>print_reserve_define</code></td><td>0 Heap-Allokationen; direktes Zeigerschreiben nach einer Gesamtprüfung</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a></td></tr>
    <tr><td><code>dynamic_reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size(tag, val)</code> + <code>print_reserve_define</code></td><td>1 Laufzeit-Obergrenzenabfrage; zusammenhängender Zeigerschritt</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">operation.h</a></td></tr>
    <tr><td><code>scatter_printable&lt;CharT, T&gt;</code></td><td><code>print_scatter_define</code></td><td>Zero-Copy-Slice direkt in Vektor-I/O (<code>writev</code>)</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h</a></td></tr>
    <tr><td><code>printable&lt;CharT, T&gt;</code></td><td><code>print_define(tag, out, val)</code></td><td>Allgemeiner Fallback mit direkter Ausgabe auf das Gerät</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a></td></tr>
    <tr><td><code>context_scannable&lt;CharT, T&gt;</code></td><td><code>scan_context_type</code> + <code>scan_context_define</code> + <code>scan_context_eof_define</code></td><td>Unterbrechbarer Zustandsautomat über beliebige Puffer-Refills hinweg</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a></td></tr>
    <tr><td><code>stream_output_device&lt;Dev&gt;</code></td><td><code>output_char_type</code> + <code>output_stream_ref_define</code> + <code>write_all_overflow_define</code> (opt. Puffer-Tripel)</td><td>Direkte Zeigerkonvergenz auf Ihre Senke</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h</a></td></tr>
  </tbody>
</table>

<h2 id="reserve-printable">2. Feste Obergrenze <code>reserve_printable</code></h2>
<p>Besitzt die serialisierte Darstellung eine enge Compile-Zeit-Obergrenze <code>N &gt; 0</code> (z. B. Ganzzahlen, Koordinaten, UUIDs), verschmilzt <code>io::print</code> diesen Bedarf mit allen Nachbarargumenten in genau einer Pufferprüfung.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(
    fast_io::io_reserve_type_t<char_type, MyType>) noexcept;

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(
    fast_io::io_reserve_type_t<char_type, MyType>,
    char_type *iter, MyType const &val) noexcept;
</script>
<div class="api-body">
  <p>Spezifikation in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a>. <code>print_reserve_size</code> muss als <code>integral_constant</code> strikt in <code>(0, PTRDIFF_MAX)</code> auswertbar sein.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MyType&gt;</code></td><td>ADL-Tag für Zeichenbreite und Werttyp.</td><td>Zustandslos; dient nur der Überladungsauflösung.</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>Schreibbarer Pufferzeiger mit mindestens <code>print_reserve_size(...)</code> Elementen Platz.</td><td>Niemals hinter <code>iter + print_reserve_size(...)</code> schreiben.</td></tr>
      <tr><td>val</td><td><code>MyType</code> / <code>MyType const&amp;</code></td><td>Zu formatierender Wert in <code>[iter, returned_end)</code>.</td><td>Die tatsächliche Länge darf kleiner als die Obergrenze sein.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>std::size_t</code> aus <code>print_reserve_size</code>; neuer Endzeiger <code>char_type*</code> aus <code>print_reserve_define</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Sollte <code>noexcept</code> sein, um die Ausnahmefreiheit des Aufrufers zu erhalten.</div>
</div>
</div>

<h2 id="scatter-printable">3. Zero-Copy-Streubereich <code>scatter_printable</code></h2>
<p>Hält Ihr Typ bereits ein zusammenhängendes Zeichenfeld im Speicher vor, geben Sie ein <code>basic_io_scatter_t&lt;char_type&gt;</code> ohne Kopieren in Zwischenpuffer zurück.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr fast_io::basic_io_scatter_t<char_type> print_scatter_define(
    fast_io::io_reserve_type_t<char_type, MySlice>, MySlice val) noexcept;
</script>
<div class="api-body">
  <p>Konzept <code>scatter_printable&lt;char_type, T&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2266">operation.h</a>). Stabile fremdbesessene Slices können zusätzlich <code>print_borrowed_scatter_source</code> bereitstellen.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySlice&gt;</code></td><td>Zeichen- und Slice-Typ-Tag.</td><td>Typischerweise per <code>std::same_as&lt;char_type, char&gt;</code> eingeschränkt.</td></tr>
      <tr><td>val</td><td><code>MySlice</code></td><td>Objekt, dessen Speicher während des gesamten <code>print</code>-Aufrufs gültig bleibt.</td><td>Keine Zeiger auf zerstörte Temporaries zurückgeben.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_io_scatter_t&lt;char_type&gt;{base_ptr, element_count}</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Üblicherweise <code>noexcept</code>.</div>
</div>
</div>

<h2 id="print-define">4. Allgemeiner <code>print_define</code>-Fallback</h2>
<p>Für zusammengesetzte oder dynamisch lange Strukturen ohne feste Obergrenze eignet sich <code>print_define</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename Output>
inline constexpr void print_define(
    fast_io::io_reserve_type_t<char_type, MySeq>,
    Output &out, MySeq const &val);
</script>
<div class="api-body">
  <p>Im Dispatcher direkt gegen das echte Zielgerät über <code>direct_printable_to</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a>) verifiziert.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySeq&gt;</code></td><td>Zeichen- und Werttyp-Tag.</td><td>Wird per ADL im Namensraum von <code>MySeq</code> gefunden.</td></tr>
      <tr><td>out</td><td><code>Output&amp;</code></td><td>Normalisierte Ziel-Stream-Referenz.</td><td>Kann rekursiv <code>io::print(out, ...)</code> verwenden.</td></tr>
      <tr><td>val</td><td><code>MySeq const&amp;</code></td><td>Stückweise auszugebender Wert.</td><td>Nur nutzen, wenn Reserve- oder Scatter-Protokoll nicht passen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Leitet Schreibfehler von <code>out</code> weiter.</div>
</div>
</div>

<h2 id="context-scannable">5. Unterbrechbarer Zustandsautomat <code>context_scannable</code></h2>
<p>Bei <code>io::scan</code> können Eingabetoken über beliebige Puffer-Refills hinweg zerschnitten werden. Ein kompakter Werttyp-Automat erfüllt <code>context_scannable</code> allokationsfrei. Beachten Sie, dass <code>io::scan</code> Lvalue-Ziele in <code>fast_io::parameter&lt;MyTarget&amp;&gt;</code> verpackt (alternativ über <code>scan_alias_define</code>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *> scan_context_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, char_type const *first, char_type const *last,
    fast_io::parameter<MyTarget &> out) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_code scan_context_eof_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, fast_io::parameter<MyTarget &> out) noexcept;
</script>
<div class="api-body">
  <p>Vertrag in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a> und <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2674">scan_freestanding.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>st</td><td><code>State&amp;</code> (nicht-Referenz-, nicht-Array-Objekttyp)</td><td>Über <code>io_type&lt;State&gt;</code> deklarierter Zustand zwischen Pufferblöcken.</td><td>Wird pro gescanntem Wert frisch angelegt.</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>Aktueller Eingabebereich <code>[first, last)</code>.</td><td>Rückgabe-Iterator muss stets im abgeschlossenen Intervall <code>[first, last]</code> liegen.</td></tr>
      <tr><td>out</td><td><code>fast_io::parameter&lt;MyTarget&amp;&gt;</code></td><td>Normalisierter Zielverweis (<code>out.reference</code>).</td><td>Erst bei <code>parse_code::ok</code> beschreiben.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>io_type_t&lt;State&gt;</code>, <code>parse_result{next_ptr, parse_code}</code> sowie terminaler <code>parse_code</code> bei EOF.</div>
  <div class="throws"><strong>Exceptions:</strong> Üblicherweise <code>noexcept</code>; bei Fehlstatus wirft <code>io::scan</code> <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="custom-device">6. Minimalistisches eigenes Stream-Ausgabegerät</h2>
<p>Damit eigene Puffer, Logger oder Netzwerkschichten <code>fast_io::stream_output_device</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="449">region_io.h</a>) erfüllen, genügen <code>output_char_type</code>, <code>output_stream_ref_define</code> und <code>write_all_overflow_define</code> (optional ergänzt um das Pufferzeiger-Quadrupel <code>obuffer_begin/curr/end/set_curr</code> wie in <a class="src" data-src="tests/0002.printscan/context_printable_state.cc" data-line="19">context_printable_state.cc</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last);
</script>
<div class="api-body">
  <p>Geprüft durch <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>s</td><td><code>string_sink</code> (leichter Observer-Handle)</td><td>Von <code>output_stream_ref_define</code> geliefertes Geräte-Handle.</td><td><code>output_char_type</code> muss zu den Zeigertypen passen.</td></tr>
      <tr><td>first, last</td><td><code>char const*</code></td><td>Vollständig zu schreibender Bereich <code>[first, last)</code>.</td><td>Bei Schreibfehlern <code>fast_io::error</code> werfen; Bytes niemals stillschweigend verwerfen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Normalisiertes Stream-Handle bzw. <code>void</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Wirft bei Speicher- oder Systemfehler.</div>
</div>
</div>

<h2 id="compiled-example">7. Kompiliertes &amp; verifiziertes Gesamtbeispiel</h2>
<p>Alle fünf Protokolle werden gemeinsam per <code>static_assert</code> geprüft und mit <code>g++ -std=c++26 -O2 -I include -pthread</code> ausgeführt:</p>
<script type="text/x-code" data-lang="cpp" data-title="Alle 5 Custom-Typ- & Geräteprotokolle verifiziert (C++26)">
#include <concepts>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace my
{
struct point2d { int x{}; int y{}; };

template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char_type, point2d>) noexcept
{
    return 3 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<char_type, int>);
}

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(fast_io::io_reserve_type_t<char_type, point2d>,
                                                 char_type *iter, point2d p) noexcept
{
    *iter++ = '(';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.x);
    *iter++ = ',';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.y);
    *iter++ = ')';
    return iter;
}

struct tag_label { std::string_view text; };

template <std::integral char_type>
requires std::same_as<char_type, char>
inline constexpr fast_io::basic_io_scatter_t<char_type>
print_scatter_define(fast_io::io_reserve_type_t<char_type, tag_label>, tag_label lbl) noexcept
{
    return {lbl.text.data(), lbl.text.size()};
}

struct stars { std::size_t count{}; };

template <std::integral char_type, typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char_type, stars>, Output &out, stars s)
{
    for (std::size_t i{}; i != s.count; ++i)
        fast_io::io::print(out, fast_io::mnp::chvw('*'));
}

struct paren_int { int value{}; };
struct paren_int_ctx
{
    enum class phase { want_lparen, sign_or_digit, digits, done } st{phase::want_lparen};
    bool neg{};
    unsigned acc{};
    bool has_digit{};
};

template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>) noexcept
{
    return fast_io::io_type<paren_int_ctx>;
}

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *>
scan_context_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                    paren_int_ctx &ctx, char_type const *first, char_type const *last,
                    fast_io::parameter<paren_int &> out) noexcept
{
    for (auto it{first}; it != last; ++it)
    {
        char_type const ch{*it};
        switch (ctx.st)
        {
        case paren_int_ctx::phase::want_lparen:
            if (ch == '(') ctx.st = paren_int_ctx::phase::sign_or_digit;
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::sign_or_digit:
            if (ch == '-') { ctx.neg = true; ctx.st = paren_int_ctx::phase::digits; }
            else if (ch >= '0' && ch <= '9') { ctx.acc = static_cast<unsigned>(ch - '0'); ctx.has_digit = true; ctx.st = paren_int_ctx::phase::digits; }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::digits:
            if (ch >= '0' && ch <= '9') { ctx.acc = ctx.acc * 10u + static_cast<unsigned>(ch - '0'); ctx.has_digit = true; }
            else if (ch == ')' && ctx.has_digit)
            {
                int const v = static_cast<int>(ctx.acc);
                out.reference.value = ctx.neg ? -v : v;
                ctx.st = paren_int_ctx::phase::done;
                return {it + 1, fast_io::parse_code::ok};
            }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::done:
            return {it, fast_io::parse_code::ok};
        }
    }
    return {last, fast_io::parse_code::partial};
}

template <std::integral char_type>
inline constexpr fast_io::parse_code
scan_context_eof_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                        paren_int_ctx &, fast_io::parameter<paren_int &>) noexcept
{
    return fast_io::parse_code::end_of_file;
}

struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last)
{
    s.target->append(first, last);
}

static_assert(fast_io::reserve_printable<char, point2d>);
static_assert(fast_io::scatter_printable<char, tag_label>);
static_assert(fast_io::printable<char, stars>);
static_assert(fast_io::context_scannable<char, fast_io::parameter<paren_int &>>);
static_assert(fast_io::stream_output_device<string_sink>);
} // namespace my

int main()
{
    std::string out;
    my::string_sink sink{&out};
    fast_io::io::print(sink, my::tag_label{"PT="}, my::point2d{-7, 42}, " ", my::stars{3});

    std::string chunk1 = "(12", chunk2 = "34)";
    my::paren_int pi{};
    my::paren_int_ctx ctx{};
    fast_io::parameter<my::paren_int &> ref{pi};
    auto r1 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk1.data(), chunk1.data() + chunk1.size(), ref);
    auto r2 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk2.data(), chunk2.data() + chunk2.size(), ref);

    std::string_view sv{"(-987)"};
    fast_io::ibuffer_view ibv{sv};
    my::paren_int pi2{};
    fast_io::io::scan(ibv, pi2);

    fast_io::io::println("sink=", out,
                         " r1=", static_cast<unsigned>(r1.code),
                         " r2=", static_cast<unsigned>(r2.code),
                         " pi=", pi.value,
                         " scan_pi2=", pi2.value);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Beobachtetes stdout (g++ 15.2 -std=c++26 -O2)">
sink=PT=(-7,42) *** r1=2 r2=0 pi=1234 scan_pi2=-987
</script>
`
});
