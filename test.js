// node test.js [folder-z-serwerami id]  - panel na osobnym porcie, tymczasowe konto i atrapa stron pobierania
const { spawn } = require('child_process')
const http = require('http')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-'))
const real = process.argv[2]
const root = real || path.join(tmp, 'serwery')
const id = process.argv[3] || 'fake'
const FAKE = `console.log('Done'); process.stdin.on('data', d => { for (const t of String(d).trim().split('\\n')) { console.log('got ' + t); if (t === 'stop') process.exit(0); if (t === 'crash') process.exit(1); if (t === 'join') { console.log('[10:00:00 INFO]: Steve joined the game'); console.log('[10:00:01 INFO]: <Steve> Alex joined the game') } } })`
if (!real) {
  fs.mkdirSync(path.join(root, id), { recursive: true })
  fs.writeFileSync(path.join(root, id, 'fake.js'), FAKE)
  fs.writeFileSync(path.join(root, id, 'panel.json'), JSON.stringify({ cmd: [process.execPath, 'fake.js'], autorestart: true }))
}

const base = 'http://127.0.0.1:8097'
// niezalezne liczenie kodu z telefonu, do porownania z panelem
function totp(secret) {
  const bits = [...secret].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const h = require('crypto').createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))).update(counter).digest()
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0')
}
async function cookieOf() {
  const r = await fetch(base + '/auth/login', { method: 'POST', body: JSON.stringify({ username: 'tester', password: 'haslo-testowe' }) })
  return r.headers.get('set-cookie').split(';')[0]
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
let fails = 0, out = ''
const check = (label, ok, extra = '') => { console.log((ok ? 'OK   ' : 'BLAD ') + label + (ok ? '' : ' | ' + extra)); if (!ok) fails++ }
async function until(fn, ms = 120000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) if (await fn()) return true
  return false
}
function client() {
  let cookie = ''
  return async (url, method = 'GET', body, headers = {}) => {
    const r = await fetch(base + url, { method, body: body && typeof body === 'object' ? JSON.stringify(body) : body, headers: { cookie, ...headers } })
    const set = r.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const text = await r.text()
    let data = {}
    try { data = JSON.parse(text) } catch {}
    return { code: r.status, text, data }
  }
}

// atrapa stron pobierania: "jar" to tylko naglowek zip
const discord = []
const mirror = http.createServer((req, res) => {
  if (req.url === '/discord.com/api/webhooks/1/abc') { let b = ''; req.on('data', d => b += d); return req.on('end', () => { discord.push(JSON.parse(b).content); res.end() }) }
  if (req.url === '/fill.papermc.io/v3/projects/paper') return res.end(JSON.stringify({ versions: { '1.21': ['1.21.11', '1.21.11-rc1'] } }))
  if (req.url === '/fill.papermc.io/v3/projects/paper/versions/1.21.11/builds/latest') return res.end(JSON.stringify({ downloads: { 'server:default': { url: 'https://files.test/paper.jar' } } }))
  if (req.url === '/fill.papermc.io/v3/projects/velocity/versions/3.4.0/builds/latest') return res.end(JSON.stringify({ downloads: { 'server:default': { url: 'https://files.test/paper.jar' } } }))
  if (req.url === '/files.test/paper.jar') return res.end('PK\x03\x04udawany-jar')
  res.statusCode = 404; res.end()
})

async function main() {
  await new Promise(r => mirror.listen(8098, '127.0.0.1', r))
  const panel = spawn(process.execPath, [path.join(__dirname, 'panel.js')], { env: { ...process.env, PORT: 8097, SERVERS: root, DATA: path.join(tmp, 'dane'), STATS_MS: 1000, TICK_MS: 1000, MIRROR: 'http://127.0.0.1:8098' } })
  panel.stdout.on('data', d => out += d); panel.stderr.on('data', d => out += d)
  try {
    await until(() => /Panel:/.test(out), 10000)
    const admin = client(), mod = client()
    const api = `/api/servers/${id}/`
    const log = async () => (await admin(api + 'console')).data.logs
    const server = async name => (await admin('/api/servers')).data.servers.find(s => s.id === name)

    check('bez logowania 401', (await admin('/api/servers')).code === 401)
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)
    if (lan) check('konto z sieci odrzucone', (await fetch(`http://${lan.address}:8097/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'obcy', password: 'haslo-testowe' }) })).status === 403)
    check('konto admina zalozone', (await admin('/auth/login', 'POST', { username: 'tester', password: 'haslo-testowe' })).code === 200)
    const panelName = async () => (await admin('/auth/state')).data.name
    check('domyslna nazwa McPanel', await panelName() === 'McPanel')
    check('zmiana nazwy panelu', (await admin('/api/name', 'POST', { name: 'Moj Serwer' })).code === 200 && await panelName() === 'Moj Serwer')
    check('zla nazwa panelu odrzucona', (await admin('/api/name', 'POST', { name: 'a"b<' })).code === 400)
    check('haslo nie lezy jawnie', !fs.readFileSync(path.join(tmp, 'dane', 'uzytkownicy.json'), 'utf8').includes('haslo-testowe'))
    check('obca strona odrzucona', (await admin('/api/servers', 'GET', undefined, { origin: 'http://evil.example' })).code === 403)

    check('dodanie moda', (await admin('/api/users', 'POST', { username: 'pomocnik', password: 'haslo-pomocnika', role: 'mod' })).code === 200)
    await mod('/auth/login', 'POST', { username: 'pomocnik', password: 'haslo-pomocnika' })
    check('mod widzi serwery', (await mod('/api/servers')).code === 200)
    const forbidden = await Promise.all([mod('/api/users'), mod(api + 'file/'), mod('/api/all/delete', 'POST', {}), mod(api + 'delete', 'POST'), mod('/api/servers', 'POST', { name: 'x' })])
    check('mod nie ma praw admina', forbidden.every(r => r.code === 403), forbidden.map(r => r.code))
    const grant = async data => { await admin('/api/users/pomocnik', 'POST', data); await mod('/auth/login', 'POST', { username: 'pomocnik', password: 'haslo-pomocnika' }) }
    await grant({ perms: ['files'], servers: '*' })
    check('nadane uprawnienie dziala', (await mod(api + 'file/')).code === 200)
    check('zabrane uprawnienie nie dziala', (await mod(api + 'start', 'POST')).code === 403 && (await mod(api + 'console', 'POST', 'op x')).code === 403 && (await mod('/api/all/stop', 'POST')).code === 403)
    await grant({ perms: ['console', 'files'], servers: [] })
    check('mod nie widzi obcego serwera', (await mod('/api/servers')).data.servers.length === 0 && (await mod(api + 'file/')).code === 404)
    await grant({ perms: ['players'], servers: [id] })
    check('gracze: tylko bezpieczne nazwy i bez op', (await mod(api + 'players', 'POST', { action: 'ban', name: 'a b' })).code === 400 && (await mod(api + 'players', 'POST', { action: 'op', name: 'x' })).code === 403)
    await admin(api + 'file/a.txt', 'PUT', 'tresc')
    await admin(api + 'file/a.txt?move=b.txt', 'POST')
    check('zmiana nazwy', (await admin(api + 'file/b.txt')).text === 'tresc')
    check('przeniesienie poza serwer odrzucone', (await admin(api + 'file/b.txt?move=..%2Fb.txt', 'POST')).code === 400)
    await admin(api + 'file/b.txt', 'DELETE')

    check('ucieczka z folderu zablokowana', (await admin(api + 'file/..%2F..%2Fdane%2Fuzytkownicy.json')).code === 400)
    await admin(api + 'file/test.txt', 'PUT', 'abc')
    check('plik wgrany i odczytany', (await admin(api + 'file/test.txt')).text === 'abc')
    await admin(api + 'file/test.txt', 'DELETE')
    check('plik usuniety', (await admin(api + 'file/test.txt')).code === 400)

    check('lista wersji bez rc', JSON.stringify((await admin('/api/versions?preset=paper')).data.versions) === '["1.21.11"]')
    check('bez EULA odmowa', (await admin('/api/servers', 'POST', { name: 'p', preset: 'paper', version: '1.21.11', count: 2 })).code === 400)
    const made = await admin('/api/servers', 'POST', { name: 'p', preset: 'paper', version: '1.21.11', count: 3, ram: '1G', port: 25600, eula: true })
    check('trzy serwery z presetu', made.code === 200 && made.data.ids.join() === 'p1,p2,p3', made.text)
    check('porty po kolei', (await server('p3'))?.port === 25602)
    fs.rmSync(path.join(root, 'p1', 'server.jar'))
    check('instalacja przywraca jar', (await admin('/api/servers/p1/install', 'POST')).code === 200 && fs.existsSync(path.join(root, 'p1', 'server.jar')))
    check('nieudane pobranie nie tworzy folderu', (await admin('/api/servers', 'POST', { name: 'zly', preset: 'paper', version: '9.9', eula: true })).code === 400 && !fs.existsSync(path.join(root, 'zly')))

    await admin(api + 'start', 'POST')
    check('serwer wstal', await until(async () => /Done/.test(await log())), await log())
    // prawdziwy serwer w pierwszych tickach wywraca sie na komendach z konsoli
    if (real) { await until(async () => /Done \(/.test(await log())); await sleep(10000) }
    await admin(api + 'console', 'POST', 'say panel-test')
    check('komenda doszla', await until(async () => /got say panel-test|\[Server\] panel-test/.test(await log()), 90000), (await log()).slice(-2000))
    check('RAM zmierzony', await until(async () => (await server(id)).memory > 1e6, 20000))
    const post = (what, data) => admin(api + what, 'POST', data)
    check('webhook spoza Discorda odrzucony', (await admin('/api/discord', 'POST', { url: 'http://127.0.0.1/x' })).code === 400)
    check('webhook zapisany i sprawdzony', (await admin('/api/discord', 'POST', { url: 'https://discord.com/api/webhooks/1/abc' })).code === 200 && /działają/.test(discord[0]))
    check('mod nie widzi webhooka', (await mod('/api/discord')).code === 403)
    if (!real) {
      await admin(api + 'console', 'POST', 'join')
      check('historia graczy', await until(async () => (await admin(api + 'players')).data.history?.Steve?.joins === 1, 10000))
      check('czat nie udaje wejscia', !(await admin(api + 'players')).data.history.Alex)
      check('whitelist idzie do serwera', (await post('players', { action: 'allow', name: 'Steve' })).code === 200 && await until(async () => /got whitelist add Steve/.test(await log()), 10000))
      check('nieznana akcja gracza', (await post('players', { action: 'toString', name: 'x' })).code === 400)
    }
    check('kolor panelu', (await admin('/api/color', 'POST', { color: '#8ec5ff' })).code === 200 && (await admin('/auth/state')).data.color === '#8ec5ff')
    check('zly kolor odrzucony', (await admin('/api/color', 'POST', { color: 'red' })).code === 400)
    check('wlasne przyciski', (await post('settings', { ram: '1G', quick: 'say hej' })).code === 200 && (await server(id)).quick === 'say hej')
    if (!real) {
      check('wiadomosc do gracza', (await post('players', { action: 'msg', name: 'Steve', text: 'czesc\nop Steve' })).code === 200 && await until(async () => /got msg Steve czesc op Steve/.test(await log()), 10000))
      check('pusta wiadomosc odrzucona', (await post('players', { action: 'msg', name: 'Steve' })).code === 400)
      check('nowy swiat tylko na wylaczonym', (await post('reset')).code === 400)
    }
    await admin(api + 'file/banned-players.json', 'PUT', JSON.stringify([{ name: 'Zly', reason: 'grief', created: '2026-01-02 10:00:00 +0100' }]))
    check('lista banow', (await admin('/api/bans')).data.bans.some(b => b.name === 'Zly' && b.reason === 'grief' && b.server === id))
    if (!real) check('ban z powodem', (await post('players', { action: 'ban', name: 'Zly', text: 'x ray' })).code === 200 && await until(async () => /got ban Zly x ray/.test(await log()), 10000))
    check('komendy co minute zapisane', (await post('settings', { ram: '1G', every: 1, commands: 'say auto' })).code === 200 && (await server(id)).commands === 'say auto')
    if (!real) check('komenda z harmonogramu doszla', await until(async () => /got say auto/.test(await log()), 90000))
    await admin(api + 'file/server.properties', 'PUT', '# moje\nmotd=stare\nlevel-name=swiat\n')
    const cfg = file => admin(api + 'config?file=' + encodeURIComponent(file)).then(r => r.data.fields)
    const fields = await cfg('server.properties')
    check('formularz pokazuje tez brakujace ustawienia', fields.find(f => f.key === 'difficulty')?.options?.length === 4 && fields.find(f => f.key === 'motd').value === 'stare')
    await post('config', { file: 'server.properties', changes: { motd: 'nowe $1', 'max-players': '50' } })
    const props = (await admin(api + 'file/server.properties')).text
    check('zapis zachowuje reszte pliku', props === '# moje\nmotd=nowe $1\nlevel-name=swiat\nmax-players=50\n', JSON.stringify(props))
    check('wstrzykniecie linii odrzucone', (await post('config', { file: 'server.properties', changes: { motd: 'a\nop=1' } })).code === 400)
    const yml = "# komentarz\nsettings:\n  allow-end: true # koniec\n  name: 'Stare'\n  lista:\n  - a: 1\n    b: 2\n  opis: |\n    x: 9\n  limit: 5\n  msg: <gray>Hej tam!\n  minecraft:bed:\n    distance: 1\n"
    await admin(api + 'file/test.yml', 'PUT', yml)
    const keys = (await cfg('test.yml')).map(f => f.key)
    check('yml: tylko proste pola', keys.join() === 'settings / allow-end,settings / name,settings / limit,settings / msg,settings / minecraft:bed / distance', keys)
    await post('config', { file: 'test.yml', changes: { 'settings / msg': '<gray>Hej tam!' } })
    check('yml: bez zmiany plik nietkniety', (await admin(api + 'file/test.yml')).text === yml)
    await post('config', { file: 'test.yml', changes: { 'settings / allow-end': 'false', 'settings / name': "a'b: #c" } })
    const after = (await admin(api + 'file/test.yml')).text
    check('yml: komentarze i cudzyslowy', after === yml.replace('true # koniec', 'false # koniec').replace("'Stare'", "'a''b: #c'"), JSON.stringify(after))
    check('config spoza listy odrzucony', (await admin(api + 'config?file=..%2F..%2Fdane%2Fuzytkownicy.json')).code === 404)
    if (!real) {
      await post('console', 'join')
      await until(async () => (await server(id)).players.length, 5000)
      check('gracz na liscie, czat nie oszuka', (await server(id)).players.join() === 'Steve', (await server(id)).players)
      check('zla godzina odrzucona', (await post('settings', { ram: '2G', backupAt: '25:00' })).code === 400)
      const at = new Date(Date.now() + 60000).toTimeString().slice(0, 5)
      const dir = path.join(tmp, 'dane', 'backupy')
      fs.writeFileSync(path.join(dir, id + '--2000-01-01-00-00-00-auto.tar.gz'), 'x')
      await post('settings', { ram: '2G', autorestart: true, backupAt: at, keep: 1 })
      check('harmonogram robi backup i sprzata stare', await until(() => { const f = fs.readdirSync(dir); return f.length === 1 && f[0].endsWith('-auto.tar.gz') && !f[0].includes('2000') }, 90000), fs.readdirSync(dir))
      await post('settings', { ram: '2G', autorestart: true })
      for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f))
    }
    check('ogloszenie dochodzi', (await admin('/api/all/say', 'POST', { text: 'czesc' })).code === 200 && await until(async () => /say czesc|\[Server\] czesc/.test(await log()), 30000))
    check('dzialajacego nie usunie', (await admin(api + 'delete', 'POST')).code === 400)
    if (!real) {
      await admin(api + 'console', 'POST', 'crash')
      check('po awarii wstaje sam', await until(async () => (await log()).split('Uruchamiam').length === 3 && (await server(id)).running, 20000), await log())
    }
    const all = await admin("/api/all/backup", "POST")
    check("backup wszystkiego", all.code === 200, all.text)
    const backups = (await admin('/api/backups')).data.backups
    check('backup kazdego serwera', backups.length === 4, backups.length)
    await admin(api + 'stop', 'POST')
    check('serwer zatrzymany', await until(async () => !(await server(id)).running, 60000))

    check('kopia serwera', (await admin('/api/servers/p1/clone', 'POST', { name: 'kopia', port: 25700 })).code === 200 && (await server('kopia'))?.port === 25700)
    fs.rmSync(path.join(root, 'kopia'), { recursive: true })
    if (!real) {
      fs.mkdirSync(path.join(tmp, 'zip', 'swiat'), { recursive: true })
      fs.writeFileSync(path.join(tmp, 'zip', 'swiat', 'level.dat'), 'x')
      const tarExe = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
      require('child_process').execFileSync(tarExe, ['-czf', 'w.tar.gz', 'swiat'], { cwd: path.join(tmp, 'zip') })
      fs.copyFileSync(path.join(tmp, 'zip', 'w.tar.gz'), path.join(root, 'p1', 'w.tar.gz'))
      check('rozpakowanie', (await admin('/api/servers/p1/file/w.tar.gz?unpack', 'POST')).code === 200 && fs.existsSync(path.join(root, 'p1', 'swiat', 'level.dat')))
    }
    const read = (s, f) => fs.readFileSync(path.join(root, s, f), 'utf8')
    const chained = await admin('/api/servers', 'POST', { name: 'proxy', preset: 'velocity', version: '3.4.0', port: 25577, chain: true })
    check('proxy samo laczy serwery', chained.code === 200 && (await server('proxy')).network.servers.join() === 'p1,p2,p3', chained.text)
    const secret = read('proxy', 'forwarding.secret')
    check('velocity.toml ma serwery', read('proxy', 'velocity.toml').includes('p2 = "127.0.0.1:25601"') && read('proxy', 'velocity.toml').includes('try = ["p1", "p2", "p3"]'))
    check('backend przyjmuje tylko z proxy', /enabled: true[\s\S]*secret: /.test(read('p1', 'config/paper-global.yml')) && read('p1', 'config/paper-global.yml').includes(secret) && /^online-mode=false$/m.test(read('p1', 'server.properties')) && /^server-ip=127\.0\.0\.1$/m.test(read('p1', 'server.properties')))
    await admin('/api/servers', 'POST', { name: 'nowy', preset: 'paper', version: '1.21.11', port: 25610, eula: true, chain: true })
    check('nowy serwer sam dolacza', (await server('nowy')).proxy === 'proxy' && read('proxy', 'velocity.toml').includes('nowy = "127.0.0.1:25610"'))
    await admin('/api/network', 'POST', { proxy: 'proxy', servers: ['p1', 'p2'], online: false })
    check('odlaczony wraca do premium', /^online-mode=true$/m.test(read('p3', 'server.properties')) && /enabled: false/.test(read('p3', 'config/paper-global.yml')) && !read('proxy', 'velocity.toml').includes('p3'))
    check('fabric/wlasny nie do sieci', (await admin('/api/network', 'POST', { proxy: 'proxy', servers: [id] })).code === 400)
    await admin('/api/servers/nowy/delete', 'POST')
    check('usuniety wypada z sieci', !read('proxy', 'velocity.toml').includes('nowy'))
    await admin('/api/servers/p2/file/world', 'POST')
    await admin('/api/servers/p2/file/world/level.dat', 'PUT', 'swiat')
    const reset = await admin('/api/servers/p2/reset', 'POST')
    check('nowy swiat: backup i skasowany folder', reset.code === 200 && !fs.existsSync(path.join(root, 'p2', 'world')) && (await admin('/api/backups')).text.includes('p2--'), reset.text)
    await admin('/api/servers/p3/file/banned-players.json', 'PUT', '[{"name":"Zly"}]')
    check('odbanowanie przy wylaczonym', (await admin('/api/servers/p3/players', 'POST', { action: 'pardon', name: 'zly' })).code === 200 && !(await admin('/api/bans')).data.bans.some(b => b.server === 'p3'))
    check('ikona i manifest bez logowania', (await client()('/icon.png')).text.includes('IHDR') && (await client()('/manifest.json')).data.icons.length === 1)
    fs.mkdirSync(path.join(tmp, 'druga'))
    check('druga kopia: zly folder', (await admin('/api/copydir', 'POST', { dir: 'wzgledny' })).code === 400)
    await admin('/api/copydir', 'POST', { dir: path.join(tmp, 'druga') })
    await admin('/api/servers/p3/backup', 'POST')
    check('druga kopia backupu', fs.readdirSync(path.join(tmp, 'druga')).some(f => f.startsWith('p3--')))
    await admin('/api/servers/p3/file/panel.json', 'PUT', JSON.stringify({ preset: 'paper', version: '1.21.11', ram: '1G', cmd: ['zlo'], java: 'zlo', commands: 'op x', autostart: true }))
    await admin('/api/servers/p3/backup', 'POST')
    const made3 = fs.readdirSync(path.join(tmp, 'dane', 'backupy')).filter(f => f.startsWith('p3--')).sort().at(-1)
    const exported = fs.readFileSync(path.join(tmp, 'dane', 'backupy', made3))
    const imported = await fetch(base + '/api/import?name=od-kolegi', { method: 'POST', body: exported, headers: { cookie: await cookieOf() } })
    const cleaned = JSON.parse(fs.readFileSync(path.join(root, 'od-kolegi', 'panel.json'), 'utf8'))
    check('import serwera bez cudzych komend', imported.status === 200 && JSON.stringify(cleaned) === '{"preset":"paper","version":"1.21.11","ram":"1G"}', JSON.stringify(cleaned))
    check('import: smieci odrzucone', (await fetch(base + '/api/import?name=smiec', { method: 'POST', body: 'to nie archiwum', headers: { cookie: await cookieOf() } })).status === 400 && !fs.existsSync(path.join(root, 'smiec')))

    if (!real) {
      fs.mkdirSync(path.join(root, 'tps'))
      fs.writeFileSync(path.join(root, 'tps', 'fake.js'), "console.log('Done'); process.stdin.on('data', d => { const t = String(d).trim(); if (t === 'tps') console.log('[10:00:00 INFO]: TPS from last 1m, 5m, 15m: 12.5, 20.0, 20.0'); if (t === 'stop') process.exit(0) })")
      fs.writeFileSync(path.join(root, 'tps', 'panel.json'), JSON.stringify({ cmd: [process.execPath, 'fake.js'], preset: 'paper' }))
      await admin('/api/servers/tps/start', 'POST')
      check('wykres zbiera TPS', await until(async () => (await admin('/api/servers/tps/stats')).data.stats?.some(x => x.tps === 12.5), 15000))
      check('odpowiedz tps nie smieci w konsoli', !(await admin('/api/servers/tps/console')).data.logs.includes('TPS from last'))
      check('ostrzezenie o lagach na Discord', await until(() => discord.some(t => /laguje/.test(t)), 5000), discord.join())
      await admin('/api/servers/tps/stop', 'POST')
    }

    const limited = client()
    await admin('/api/users', 'POST', { username: 'kodowy', password: 'haslo-kodowe', role: 'mod' })
    await admin('/api/users/kodowy', 'POST', { perms: ['players'], servers: [id] })
    await limited('/auth/login', 'POST', { username: 'kodowy', password: 'haslo-kodowe' })
    const { secret: phone } = (await limited('/api/totp', 'POST', { action: 'start' })).data
    check('kod: zly odrzucony', (await limited('/api/totp', 'POST', { action: 'on', code: '000000x' })).code === 400)
    check('kod: wlaczenie', (await limited('/api/totp', 'POST', { action: 'on', code: totp(phone) })).code === 200)
    check('kod: samo haslo nie wystarczy', (await client()('/auth/login', 'POST', { username: 'kodowy', password: 'haslo-kodowe' })).code === 400)
    check('kod: haslo i kod wpuszcza', (await client()('/auth/login', 'POST', { username: 'kodowy', password: 'haslo-kodowe', code: totp(phone) })).code === 200)
    await limited('/api/password', 'POST', { old: 'haslo-kodowe', password: 'haslo-kodowe-2' })
    const kept = (await admin('/api/users')).data.users.find(u => u.name === 'kodowy')
    check('zmiana hasla nie zdejmuje ograniczen', JSON.stringify(kept.perms) === '["players"]' && JSON.stringify(kept.servers) === JSON.stringify([id]), JSON.stringify(kept))
    check('czat ekipy', (await admin('/api/chat', 'POST', { text: 'siema' })).code === 200 && (await limited('/api/chat')).data.messages.at(-1).text === 'siema')
    await limited('/api/profile', 'POST', { color: '#8ec5ff', about: 'mod nocny' })
    const row = async () => (await admin('/api/users')).data.users.find(u => u.name === 'kodowy')
    await limited('/auth/login', 'POST', { username: 'kodowy', password: 'haslo-kodowe-2', code: totp(phone) })
    await limited('/api/me')
    check('profil i kto jest w panelu', (await row()).about === 'mod nocny' && (await row()).online === true)
    check('historia uzytkownika', (await admin('/api/journal?user=kodowy')).data.entries.every(e => e.who === 'kodowy'))
    await admin('/api/users/kodowy', 'POST', { suspended: true })
    check('zawieszone konto', (await limited('/api/me')).code === 401 && (await client()('/auth/login', 'POST', { username: 'kodowy', password: 'haslo-kodowe-2', code: totp(phone) })).code === 403)
    await admin('/api/users/kodowy', 'POST', { suspended: false })
    check('odwieszone', (await row()).suspended === false)

    await admin('/api/servers/p3/file/motd.yml', 'PUT', 'a: 1\nszukany-tekst: tak\n')
    check('szukanie w plikach', (await admin('/api/servers/p3/search?q=SZUKANY')).data.hits.some(h => h.file === 'motd.yml' && h.line === 2))
    await admin('/api/servers/p3/note', 'POST', { name: 'Steve', text: 'mily' })
    check('notatka o graczu', (await admin('/api/servers/p3/players')).data.notes.steve.text === 'mily')
    await admin('/api/servers/p3/file/banned-players.json', 'PUT', '[{"name":"Czasowy"}]')
    fs.writeFileSync(path.join(tmp, 'dane', 'kary.json'), JSON.stringify([{ server: 'p3', name: 'Czasowy', until: Date.now() - 1000 }]))
    check('koniec bana czasowego', await until(async () => !(await admin('/api/bans')).data.bans.some(b => b.name === 'Czasowy'), 8000))
    fs.rmSync(path.join(root, 'p3', 'server.jar'))
    check('aktualizacja pustego serwera', (await admin('/api/servers/p3/update', 'POST', { version: '1.21.11' })).code === 200 && await until(async () => fs.existsSync(path.join(root, 'p3', 'server.jar')) && (await server('p3')).update === '', 20000))
    check('lang.js dostepny', (await client()('/lang.js')).text.includes('localStorage'))
    if (!real) {
      await post('settings', { ram: '1G', welcome: 'czesc {nick}' })
      await admin(api + 'stop', 'POST'); await until(async () => !(await server(id)).running, 10000)
      fs.writeFileSync(path.join(root, id, 'fake.js'), "console.log('Done'); console.log('[10:00:00 INFO]: Nowy1 joined the game'); process.stdin.on('data', d => { for (const t of String(d).trim().split('\\n')) { console.log('got ' + t); if (t === 'stop') process.exit(0) } })")
      await admin(api + 'start', 'POST')
      check('powitanie nowego gracza', await until(async () => /got msg Nowy1 czesc Nowy1/.test(await log()), 10000))
      await post('players', { action: 'ban', name: 'Nowy1', minutes: 60 })
      check('ban czasowy zapisany', JSON.parse(fs.readFileSync(path.join(tmp, 'dane', 'kary.json'), 'utf8')).some(b => b.name === 'Nowy1' && b.until > Date.now()))
      await admin(api + 'stop', 'POST')
    }
    check('usun wszystko wymaga hasla', (await admin('/api/all/delete', 'POST', { confirm: 'USUŃ', password: 'zle' })).code === 400)
    check('usun wszystko', (await admin('/api/all/delete', 'POST', { confirm: 'USUŃ', password: 'haslo-testowe' })).code === 200)
    check('serwerow nie ma, sa w koszu', (await admin('/api/servers')).data.servers.length === 0 && (await admin('/api/trash')).data.trash.length === (real ? 7 : 8))
    const inTrash = (await admin('/api/trash')).data.trash.find(t => t.id === 'p2')
    await admin(`/api/trash/${inTrash.name}/restore`, 'POST')
    check('przywrocenie z kosza', fs.existsSync(path.join(root, 'p2', 'server.jar')))
    const archive = backups.find(b => b.id === 'p3')
    const restored = await admin(`/api/backups/${archive.name}/restore`, 'POST')
    check('przywrocenie z backupu', restored.code === 200 && fs.existsSync(path.join(root, 'p3', 'server.jar')), restored.text)
    check('dziennik zapisuje', (await admin('/api/journal')).data.entries.some(e => e.who === 'tester' && /USUŃ|delete|utworzył/i.test(e.what)))

    await admin('/api/users/pomocnik', 'DELETE')
    check('usuniety mod traci dostep', (await mod('/api/servers')).code === 401)
    for (let i = 0; i < 5; i++) await mod('/auth/login', 'POST', { username: 'tester', password: 'zle-haslo-1' })
    check('blokada po 5 probach', (await mod('/auth/login', 'POST', { username: 'tester', password: 'haslo-testowe' })).code === 429)
  } finally {
    panel.kill()
    mirror.close()
    await sleep(500)
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  console.log(fails ? 'BLEDY: ' + fails : 'WSZYSTKO OK')
  process.exit(fails ? 1 : 0)
}
main()
