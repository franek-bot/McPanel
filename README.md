# McPanel

This is my first edition of a selfhosted minecraft server panel

Panel WWW do serwerów Minecraft: tworzy je z presetów (Paper, Purpur, Folia, Velocity, Fabric, Vanilla albo własny), uruchamia, pokazuje konsolę, pliki, graczy, ładne formularze zamiast configów i robi backupy. Sam łączy serwery przez Velocity. Ma też whitelistę, bany i historię graczy, komendy co kilka minut, powiadomienia na Discord ikonę i kolorowy opis serwera, własne przyciski komend, pobieranie logu, wiadomości i tryb gry dla graczy, nowy świat po backupie i wybór koloru panelu. Czat ekipy, profile i zawieszanie kont, bany czasowe, notatki o graczach, powitanie nowych, aktualizacja serwera gdy pusty, szukanie w plikach, jasny motyw, język angielski i aktualizacja panelu z GitHuba. Do tego wykresy graczy i TPS, ostrzeżenia o lagach i dysku, eksport i import serwera, kod z telefonu przy logowaniu, druga kopia backupów i instalacja jako apka na telefonie.

Zgubiony telefon z kodem: usuń pole `totp` swojego konta w `dane/uzytkownicy.json`. Bez żadnych bibliotek, sam Node.js.

## Potrzebne

- Node.js 18.15 lub nowszy
- Java 21 (dla serwerów Minecraft 1.21)

## Windows

1. Na GitHubie kliknij **Code → Download ZIP** i rozpakuj.
2. Kliknij dwa razy `START.bat`. Jeśli nie ma Node.js, zainstaluje go; potem uruchom `START.bat` jeszcze raz.
3. Wejdź na http://localhost:8090 i załóż konto. Tam też wybierasz nazwę panelu (domyślnie McPanel).

## Linux (Ubuntu / Debian)

```sh
git clone https://github.com/franek-bot/McPanel.git
cd McPanel
sudo sh install.sh
```

Pierwsze konto można założyć tylko z komputera, na którym działa panel. Jeśli serwer nie ma ekranu, zrób tunel ze swojego komputera i otwórz http://localhost:8090:

```sh
ssh -L 8090:localhost:8090 login@adres-serwera
```

## Dostęp z sieci i z internetu

W sieci domowej: `http://ADRES-KOMPUTERA:8090`. Nie przekierowuj portu 8090 na routerze, bo to HTTP bez szyfrowania. Do internetu włącz HTTPS: włóż `https.key` i `https.cert` do folderu `dane`, uruchom panel ponownie i przekieruj port 8443.

## Aktualizacja

`git pull` (albo nadpisz pliki z nowego ZIP-a) i uruchom panel ponownie. Foldery `serwery` i `dane` zostają.

Test: `node test.js`
