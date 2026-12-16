// Angielski: tlumaczy gotowe napisy na stronie, wlaczany w "Moje konto". Konsola, pliki i czat zostaja bez zmian.
if (localStorage.theme === 'light') document.documentElement.classList.add('light')
if (localStorage.lang === 'en') {
  const EN = {}
  ;`Zaloguj się=Log in
Zaloguj=Log in
Zaloguj się ponownie=Log in again
Załóż konto=Create account
Załóż konto admina: nazwa i hasło, co najmniej 8 znaków=Create the admin account: name and password, at least 8 characters
Nazwa panelu (McPanel)=Panel name (McPanel)
Nazwa użytkownika=Username
Hasło=Password
Kod z telefonu=Code from your phone
Przegląd=Overview
Sieć=Network
Czat ekipy=Team chat
Bany=Bans
Backupy=Backups
Użytkownicy=Users
Dziennik=Activity log
Kosz=Trash
Serwery=Servers
Nowy serwer=New server
Wyloguj=Log out
Konsola=Console
Gracze=Players
Wykresy=Charts
Konfiguracja=Settings files
Pliki=Files
Ustawienia=Settings
Start i stop=Start and stop
Backup=Backup
Zapisz=Save
Anuluj=Cancel
Cofnij=Undo
Tak=Yes
Zamknij=Close
Utwórz=Create
Dodaj=Add
Usuń=Delete
Kopiuj=Copy
Skopiuj=Copy
Instaluj=Install
Wyślij=Send
Szukaj=Search
Pobierz=Download
Zmień=Change
Włącz=Enable
Wyłącz=Disable
Procesor=CPU
Pamięć=Memory
Dysk=Disk
pamięć=memory
Działa=Running
Wyłączony=Stopped
Niezainstalowany=Not installed
Obciążenie, ostatnie 6 minut=Load, last 6 minutes
Wszystkie serwery=All servers
Ogłoszenie=Announcement
Backup wszystkiego=Back up all
Wgraj plugin=Upload plugin
Usuń wszystko=Delete all
Nie ma jeszcze żadnego serwera=No servers yet
Zrób pierwszy serwer z presetu, albo od razu kilka=Make your first server from a preset, or several at once
Wersja=Version
Połącz przez Velocity=Connect through Velocity
Ładuję...=Loading...
własny=custom
Nazwa=Name
Ile serwerów=How many servers
RAM każdego=RAM each
Port pierwszego=First port
Przy kilku serwerach nazwy dostają numery: survival1, survival2=With several servers the names get numbers: survival1, survival2
Tworzę, pobieranie może chwilę potrwać=Creating, the download may take a while
Ogłoszenie na wszystkich serwerach=Announcement on all servers
Treść=Text
Wysłano=Sent
Wysłane=Sent
Usunąć wszystkie serwery?=Delete all servers?
Wpisz USUŃ=Type USUŃ
Twoje hasło=Your password
Robię backup=Backing up
Backup gotowy=Backup done
Ostatnie 6 godzin, próbka co minutę, od uruchomienia panelu. TPS tylko dla Paper i Purpur=Last 6 hours, one sample a minute, since the panel started. TPS only for Paper and Purpur
Lista z logu serwera od momentu jego uruchomienia=From the server log since it started
Pusto=Empty
Whitelista=Whitelist
Zbanowani=Banned
Odbanuj=Unban
Operatorzy=Operators
Zabierz OP=Remove OP
Dać OP=Give OP
Historia graczy=Player history
Notatka=Note
Notatka *=Note *
Treść (pusta usuwa)=Text (empty deletes)
Zapisane=Saved
Zapisano=Saved
Nikt jeszcze nie wchodził=Nobody has joined yet
Wyrzucić=Kick
Zbanować=Ban
Napisz=Message
Tryb gry=Game mode
Nikogo nie ma na serwerze=Nobody is on the server
Serwer jest wyłączony=The server is stopped
Komenda, strzałka w górę cofa=Command, arrow up for history
Szukaj w konsoli=Search console
Pobierz log=Download log
Wyczyść widok=Clear view
Rozpakuj=Unpack
Rozpakowano=Unpacked
Zmień nazwę=Rename
Nowa nazwa albo ścieżka=New name or path
Plik zniknie na stałe=The file will be gone for good
Folder z całą zawartością zniknie na stałe=The folder and everything in it will be gone for good
Pusty folder. Przeciągnij tu pliki=Empty folder. Drag files here
Szukaj tekstu we wszystkich plikach=Search text in all files
Nic nie znaleziono=Nothing found
Nowy plik=New file
Nowy folder=New folder
Wgraj=Upload
Wgrano=Uploaded
Zapisz opis=Save description
Ogólne=General
Pozostałe=Other
Szukaj ustawienia=Search settings
Nie ma jeszcze configów. Uruchom serwer raz, to je stworzy=No config files yet. Start the server once to create them
Panel i harmonogram=Panel and schedule
Wersja (po zmianie kliknij Instaluj)=Version (click Install after changing)
Java (puste = domyślna)=Java (empty = default)
Codzienny backup o=Daily backup at
Codzienny restart o=Daily restart at
Ile automatycznych backupów trzymać=Automatic backups to keep
Komendy co ile minut (0 = wyłączone)=Run commands every N minutes (0 = off)
Komendy po kolei, jedna w linii, np. say Wejdź na Discorda=Commands in turn, one per line, e.g. say Join our Discord
Twoje przyciski w konsoli, jedna komenda w linii=Your console buttons, one command per line
Powitanie nowego gracza ({nick} to jego nick)=Welcome message for new players ({nick} is their name)
Włączaj razem z panelem=Start with the panel
Uruchom ponownie po awarii=Restart after a crash
Backup tego serwera=Back up this server
Aktualizuj, gdy pusty=Update when empty
Zaplanuj=Schedule
Eksportuj dla kolegi=Export for a friend
Eksportuj=Export
Nowy świat=New world
Najpierw robi backup, potem kasuje świat. Serwer musi być wyłączony=Backs up first, then deletes the world. The server must be stopped
Kasuj świat=Delete world
Usuń serwer=Delete server
Trafi do kosza, możesz go przywrócić=Goes to trash, you can restore it
Serwer musi być wyłączony=The server must be stopped
Do kosza=Move to trash
Wygląd na liście serwerów=Server list appearance
Wybierz ikonę=Choose icon
Opis (kolory: &6 złoty, &a zielony, &l pogrubienie)=Description (colors: &6 gold, &a green, &l bold)
Importuj serwer=Import server
Importuj=Import
Nazwa serwera=Server name
Nie ma jeszcze backupów=No backups yet
Przywróć=Restore
Przywrócono=Restored
Co wolno=Permissions
Na których serwerach=On which servers
Wszystkie, także przyszłe=All, including future ones
Rola (admin może wszystko)=Role (admin can do everything)
Dodaj użytkownika=Add user
Nowy użytkownik=New user
Hasło (co najmniej 8 znaków)=Password (at least 8 characters)
wszystko=everything
Historia=History
Odwieś=Unsuspend
Zawieś=Suspend
zawieszony=suspended
Uprawnienia=Permissions
Teraz w panelu=In the panel now
Nieobecny=Away
Hasło zmienione=Password changed
Straci dostęp od razu=They lose access immediately
Nic się jeszcze nie działo=Nothing has happened yet
Nic jeszcze nie zrobił=Nothing done yet
Napisz do ekipy=Message your team
Wiadomość=Message
Jeszcze nikt nic nie napisał=No messages yet
Powód=Reason
na zawsze=forever
1 godzina=1 hour
1 dzień=1 day
7 dni=7 days
30 dni=30 days
Zbanuj=Ban
Nikt nie jest zbanowany=Nobody is banned
Banować można, gdy działa jakiś serwer=Start a server to ban players
Kosz jest pusty=Trash is empty
Na zawsze=Forever
Usuń na zawsze=Delete forever
Moje konto=My account
Obecne hasło=Current password
Nowe hasło=New password
Zmień hasło=Change password
Nazwa panelu=Panel name
Zmień nazwę=Rename
Twój profil=Your profile
Opis obok nazwy=Text next to your name
Kolor awatara=Avatar color
domyślny=default
żółty=yellow
zielony=green
niebieski=blue
różowy=pink
fioletowy=purple
pomarańczowy=orange
Zapisz profil=Save profile
Wygląd i język=Look and language
Ciemny motyw=Dark theme
Jasny motyw=Light theme
Aktualizacja McPanela=Update McPanel
Aktualizuj panel=Update panel
Aktualizuj=Update
Panel na telefonie=Panel on your phone
Otwórz panel w przeglądarce telefonu i z menu wybierz „Dodaj do ekranu głównego”=Open the panel in your phone browser and choose "Add to Home Screen"
Kod z telefonu przy logowaniu=Phone code at login
Włączony=On
Dodatkowe zabezpieczenie, potrzebna apka np. Google Authenticator=Extra security, needs an app such as Google Authenticator
Włącz kod=Enable code
Wyłącz kod=Disable code
Druga kopia backupów (folder na innym dysku, puste = wyłączone)=Second copy of backups (folder on another drive, empty = off)
Kolor panelu=Panel color
Powiadomienia na Discord (adres webhooka, puste = wyłączone)=Discord notifications (webhook address, empty = off)
Bez premium każdy może wejść pod dowolnym nickiem. Zainstaluj na serwerach plugin logowania, np. AuthMe=Without premium anyone can join with any name. Install a login plugin such as AuthMe
Tylko konta premium=Premium accounts only
Nowe serwery dołączają same=New servers join automatically
Połącz i zapisz=Connect and save
tu wchodzą gracze=players enter here
podłączony=connected
kliknij, by podłączyć=click to connect
Ustaw jako wejście=Set as entry
Zła nazwa lub hasło=Wrong name or password
Podaj kod z aplikacji w telefonie=Enter the code from your phone app
Konto jest zawieszone=This account is suspended
Za dużo prób, poczekaj minutę=Too many attempts, wait a minute
Nie masz do tego uprawnień=You do not have permission for that
Tylko dla admina=Admins only`.split('\n').forEach(line => { const i = line.indexOf('=', line.startsWith('Java (') ? line.indexOf(')') : line.startsWith('Komendy co') ? line.indexOf(')') : line.startsWith('Treść (') ? line.indexOf(')') : line.startsWith('Druga') ? line.indexOf(')') : line.startsWith('Powiadomienia') ? line.indexOf(')') : 0); EN[line.slice(0, i)] = line.slice(i + 1) })
  const PATTERNS = [
    [/^Cześć, /, 'Hi, '], [/, rola: /, ', role: '], [/ \(ty\)$/, ' (you)'], [/^graczy: /, 'players: '], [/^przydział /, 'limit '], [/^serwery: /, 'servers: '], [/ wątków$/, ' threads'], [/^Trwa /, 'In progress: '],
    [/^wejść (\d+), grał (.+), ostatnio (.+)$/, 'joins $1, played $2, last $3'], [/^Notatka o /, 'Note about '], [/^Wiadomość do /, 'Message to '],
    [/^Historia: /, 'History: '], [/^Uprawnienia: /, 'Permissions: '], [/^Nowe hasło dla /, 'New password for '], [/^Usunąć /, 'Delete '], [/^Usuń /, 'Delete '],
    [/^Przywrócić /, 'Restore '], [/^Odbanować /, 'Unban '], [/^Serwer: /, 'Server: '], [/^Zbanowano /, 'Banned '], [/^do (\d)/, 'until $1'],
    [/^Kopia serwera /, 'Copy of '], [/^Aktualizacja /, 'Update '], [/^Eksportować /, 'Export '], [/^Zainstalować /, 'Install '], [/^Błąd: /, 'Error: ']
  ]
  const translate = text => {
    const trimmed = text.trim()
    if (!trimmed) return text
    if (Object.hasOwn(EN, trimmed)) return text.replace(trimmed, () => EN[trimmed])
    for (const [from, to] of PATTERNS) if (from.test(trimmed)) return text.replace(trimmed, () => trimmed.replace(from, to))
    return text
  }
  // tresc od ludzi i z serwera zostaje taka, jaka jest
  const skip = node => (node.nodeType === 1 ? node : node.parentElement)?.closest('#log, textarea, .raw, script, style')
  const walk = node => {
    if (skip(node)) return
    if (node.nodeType === 3) { const out = translate(node.data); if (out !== node.data) node.data = out; return }
    if (node.nodeType !== 1) return
    for (const name of ['placeholder', 'aria-label', 'title']) {
      const value = node.getAttribute(name), out = value && translate(value)
      if (out && out !== value) node.setAttribute(name, out)
    }
    node.childNodes.forEach(walk)
  }
  addEventListener('DOMContentLoaded', () => {
    document.documentElement.lang = 'en'
    walk(document.body)
    new MutationObserver(changes => changes.forEach(c => c.type === 'childList' ? c.addedNodes.forEach(walk) : walk(c.target)))
      .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'aria-label', 'title'] })
  })
}
