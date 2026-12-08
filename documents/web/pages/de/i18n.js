FIO.page('de', 'i18n', {
  title: 'Internationalisierung & Locale',
  lead: 'Formatieren Sie Zahlen, Wahrheitswerte und Zeitstempel gezielt pro Stream mittels fast_io::native_l10n und fast_io::imbue gemäß regionalen Konventionen.',
  badges: [
    { text: '<fast_io_i18n.h>', kind: 'info' },
    { text: 'Explizites Imbue pro Stream', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Opt-in-Lokalisierung pro Stream statt globalem Zustand</h2>
<p>Anders als der globale <code>std::locale</code>-Zustand oder schwergewichtige <code>&lt;iostream&gt;</code>-Facetten hält <code>fast_io</code> reguläres <code>io::println</code> und <code>concat_std</code> standardmäßig komplett gebietsschemaunabhängig und schnell. Lokalisierung wird erst dort aktiv, wo Sie <code>&lt;fast_io_i18n.h&gt;</code> einbinden, ein <code>fast_io::native_l10n</code>-Objekt laden und einen Zielstream per <code>fast_io::imbue(loc, stream)</code> verknüpfen.</p>
<p>Weil das Locale direkt am Ausdruck <code>imbue(loc, stream)</code> hängt, kann derselbe Prozess gleichzeitig maschinenlesbares C-Locale-JSON in eine Logdatei schreiben und deutsche Dezimalkommata sowie Monatsnamen für einen Benutzerbericht formatieren – ganz ohne globale Mutex-Konkurrenz.</p>

<h2 id="loading-locales">2. Locale-Daten laden &amp; kompilieren</h2>
<p><code>fast_io::native_l10n</code> unterstützt zwei Konstruktionsformen:</p>
<ul>
  <li><strong>Standardkonstruktor <code>fast_io::native_l10n loc;</code> oder <code>""</code></strong>: Prüft unter POSIX die Umgebungsvariablen <code>L10N</code>, <code>LC_ALL</code>, <code>LC_MESSAGES</code> und <code>LANG</code> bzw. unter Windows das aktive Benutzergebietsschema und fällt sauber auf eingebaute <code>"C"</code>-Regeln zurück.</li>
  <li><strong>Expliziter Tag <code>fast_io::native_l10n loc("de_DE.UTF-8");</code></strong>: Lädt genau dieses Gebietsschema. Windows fragt direkt Win32 NLS ab ohne Zusatzdateien. Unter POSIX/Linux sucht es entlang <code>LD_LIBRARY_PATH</code> (sowie dem CMake-Locale-Verzeichnis) nach einer aus <code>src/i18n_data/locale/*.cc</code> gebauten Bibliothek <code>fast_io_i18n.locale.&lt;name&gt;.UTF-8.so</code> und verlinkt mit <code>-ldl</code>.</li>
</ul>
<p>Falls unter Linux keine fertigen <code>fast_io</code>-Locale-Bibliotheken installiert sind, bauen Sie jede benötigte Sprache direkt aus <code>src/i18n_data/locale/</code>:</p>
<pre><code>g++ -std=c++26 -O2 -I include -fPIC -shared src/i18n_data/locale/de_DE.cc \
  -DFAST_IO_LOCALE_ENCODING='"UTF-8"' \
  -DFAST_IO_LOCALE_u8ENCODING='u8"UTF-8"' \
  -DFAST_IO_LOCALE_LENCODING='L"UTF-8"' \
  -DFAST_IO_LOCALE_uENCODING='u"UTF-8"' \
  -DFAST_IO_LOCALE_UENCODING='U"UTF-8"' \
  -o fast_io_i18n.locale.de_DE.UTF-8.so</code></pre>

<h2 id="formatting-calls">3. Lokalisierte Zahlen, Booleans &amp; Zeitstempel</h2>
<p>Übergeben Sie <code>fast_io::imbue(loc, out)</code> als erstes Argument an <code>fast_io::io::print</code> oder <code>fast_io::io::println</code>, formatiert <code>fast_io</code> Ganzzahlen, Fließkommazahlen, <code>fast_io::mnp::boolalpha(flag)</code> und <code>fast_io::iso8601_timestamp</code>-Manipulatoren automatisch gemäß <code>loc</code>:</p>
<ul>
  <li><strong>Zahlen &amp; Tausendertrennzeichen</strong>: Ganzzahlen erhalten lokale Gruppierungszeichen (etwa <code>.</code> bei <code>de_DE</code>) und Fließkommazahlen das lokale Dezimalzeichen (wie <code>,</code>).</li>
  <li><strong>Lokalisierte Wahrheitswerte</strong>: <code>fast_io::mnp::boolalpha(true)</code> gibt ungebunden <code>"true"</code> aus, mit <code>imbue</code> dagegen die Ja-/Nein-Texte des Gebietsschemas (bei <code>de_DE</code> z. B. <code>"ja"</code> / <code>"nein"</code>).</li>
  <li><strong>Datums- &amp; Zeitmanipulatoren</strong>: <code>mnp::d_fmt(ts)</code>, <code>mnp::t_fmt(ts)</code>, <code>mnp::t_fmt_ampm(ts)</code>, <code>mnp::d_t_fmt(ts)</code>, <code>mnp::date_fmt(ts)</code> sowie Ära-Varianten (<code>era_*</code>) nutzen lokalisierte Wochentags- und Monatsnamen.</li>
</ul>

<h3 id="api-i18n">API &amp; Parameter</h3>
<table class="params">
  <thead><tr><th>Aufruf / Ausdruck</th><th>Parameter</th><th>Bedeutung &amp; Regeln</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::native_l10n(name)</code></td>
      <td><code>name</code></td>
      <td>Optionaler Locale-Tag (z. B. <code>"de_DE.UTF-8"</code>, <code>"en_US.UTF-8"</code> oder <code>"C"</code>); leer übernimmt Umgebung/Systemstandard.</td>
    </tr>
    <tr>
      <td><code>fast_io::imbue(loc, stream)</code></td>
      <td><code>loc, stream</code></td>
      <td>Lvalue-Referenz auf <code>native_l10n</code> sowie Zielstream (<code>fast_io::out()</code>, <code>c_stdout()</code>, <code>obuf_file</code>). <code>loc</code> über die Ausgabe hinweg gültig halten.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::boolalpha(v)</code></td>
      <td><code>v</code></td>
      <td>Boolescher Wert: normal <code>"true"</code>/<code>"false"</code>, unter <code>imbue</code> der lokalisierte Text.</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::d_fmt(ts)</code> / <code>t_fmt(ts)</code> / <code>date_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td><code>fast_io::iso8601_timestamp</code> gemäß Datums-, Zeit- bzw. vollständigem Zeitstempelformat des Locales.</td>
    </tr>
    <tr>
      <td><code>mnp::t_fmt_ampm(ts)</code> / <code>era_d_t_fmt(ts)</code></td>
      <td><code>ts</code></td>
      <td>12-Stunden-AM/PM-Format bzw. Ära-/Kalendervarianten für Regionen mit eigener Jahreszählung.</td>
    </tr>
  </tbody>
</table>
<p><strong>Unterstützung für UTF-8-/UTF-16-Streams:</strong> Jede kompilierte <code>.so</code>-Datei und jeder Win32-NLS-Abruf stellt gleichzeitig Tabellen für <code>char</code>, <code>char8_t</code>, <code>wchar_t</code>, <code>char16_t</code> und <code>char32_t</code> bereit; Sie können also direkt <code>fast_io::imbue(loc, fast_io::u8out())</code> oder <code>fast_io::u16out()</code> nutzen.</p>

<h2 id="verified-example">4. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Dieses Programm vergleicht neutrale Standardausgabe mit der deutschen Lokalisierung (<code>de_DE.UTF-8</code>) für negative Zahlen, Dezimalwerte, Booleans und Zeitstempel:</p>
<script type="text/x-code">
#include <string_view>
#include <fast_io.h>
#include <fast_io_i18n.h>

int main() {
    fast_io::native_l10n loc("de_DE.UTF-8");
    fast_io::iso8601_timestamp ts{
        .year = 2026, .month = 12, .day = 7,
        .hours = 10, .minutes = 30, .seconds = 45};

    fast_io::io::println(
        "Plain: int=", -1234567,
        " flt=", 12345.67,
        " bool=", fast_io::mnp::boolalpha(true));

    fast_io::io::println(
        fast_io::imbue(loc, fast_io::out()),
        "de_DE: int=", -1234567,
        " flt=", 12345.67,
        " bool=", fast_io::mnp::boolalpha(true),
        " date=", fast_io::mnp::d_fmt(ts),
        " time=", fast_io::mnp::t_fmt(ts),
        " full=", fast_io::mnp::date_fmt(ts));
}
</script>
<p>Kompiliert mit <code>g++ -std=c++26 -O2 -I include -pthread i18n_demo.cc -ldl</code> und ausgeführt mit <code>LD_LIBRARY_PATH</code> auf dem Verzeichnis von <code>fast_io_i18n.locale.de_DE.UTF-8.so</code>:</p>
<pre><code>Plain: int=-1234567 flt=12345.67 bool=true
de_DE: int=-1.234.567 flt=12.345,67 bool=ja date=07.12.2026 time=10:30:45 full=Mo 7. Dez 10:30:45 +00:00 2026</code></pre>

<h2 id="pitfalls">5. Häufige Fallstricke</h2>
<ul>
  <li><strong>Nur ein aktives POSIX-Locale-DSO pro Prozess</strong>: Kompilierte Locale-<code>.so</code>-Dateien exportieren identische Symbolnamen; zwei gleichzeitig geöffnete Locale-Shared-Objects können unter Linux bei der Symbolauflösung kollidieren.</li>
  <li><strong>Unter Linux <code>-ldl</code> beim Linken angeben</strong>: Auf älteren glibc-Toolchains schlägt <code>native_l10n</code> ohne <code>-ldl</code> beim Linken wegen <code>dlopen</code> fehl.</li>
  <li><strong>Maschinenlesbare Daten nicht lokalisieren</strong>: Nutzen Sie für JSON, CSV und Konfigurationsdateien ungebundenes <code>io::println</code> / <code>concat_std</code>, und setzen Sie <code>imbue</code> nur für menschliche Ausgaben ein.</li>
</ul>

<div class="callout note">
  <strong>Möchten Sie wissen, wie es intern funktioniert?</strong> Lesen Sie <a href="#/architecture">Architektur-Überblick</a> und <a href="#/numeric">Schnelle Zahlenformatierung</a> für Hintergründe zur Entkopplung von Locale-Tabellen und Zahlenkern.
</div>
`
});
