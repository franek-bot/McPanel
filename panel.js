// McPanel: sam tworzy, instaluje i uruchamia serwery Minecraft. Bez zaleznosci (Node 18.15+).
// node panel.js   (zmienne: PORT, SERVERS, DATA; MIRROR podmienia adresy pobierania w testach)
// Serwer to podfolder z panel.json: {"preset":"paper","version":"1.21.11","ram":"2G","jar":"server.jar",
//   "java":"java","stop":"stop","autostart":false,"autorestart":true,"backupAt":"04:00","restartAt":"05:00","keep":7} albo {"cmd":["program","argument"]}
const http = require('http')
const https = require('https')
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')
const { spawn, execFile } = require('child_process')
const conf = require('./config')
const { velocityToml, paperGlobal } = require('./network')

const PORT = Number(process.env.PORT || 8090)
const ROOT = path.resolve(process.env.SERVERS || path.join(__dirname, 'serwery'))
const DATA = path.resolve(process.env.DATA || path.join(__dirname, 'dane'))
const BACKUPS = path.join(DATA, 'backupy')
const TRASH = path.join(DATA, 'kosz')
const USERS = path.join(DATA, 'uzytkownicy.json')
const JOURNAL = path.join(DATA, 'dziennik.log')
const SETTINGS = path.join(DATA, 'ustawienia.json')
for (const d of [ROOT, DATA, BACKUPS, TRASH]) fs.mkdirSync(d, { recursive: true })

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return fallback; throw e } }
const journal = (who, what) => fs.appendFileSync(JOURNAL, JSON.stringify({ at: Date.now(), who, what }) + '\n')
class Refused extends Error { constructor(message, code = 400) { super(message); this.code_ = code } }

// nazwa trafia tez do MOTD proxy, stad waski zestaw znakow
const panelName = () => readJson(SETTINGS, {}).name || 'McPanel'
function cleanName(name) {
  const out = String(name || '').trim() || 'McPanel'
  if (!/^[\p{L}\p{N} _.-]{1,30}$/u.test(out)) throw new Refused('Nazwa panelu: do 30 znaków, litery, cyfry, spacje, _ . -')
  return out
}
const saveSettings = patch => fs.writeFileSync(SETTINGS, JSON.stringify({ ...readJson(SETTINGS, {}), ...patch }), { mode: 0o600 })

// tylko prawdziwy webhook Discorda, zeby panel nie slal zadan pod dowolny adres
const WEBHOOK = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/
function notify(text) {
  const url = readJson(SETTINGS, {}).discord
  if (!url) return Promise.resolve(false)
  const address = process.env.MIRROR ? url.replace(/^https:\/\//, process.env.MIRROR + '/') : url
  return fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `**${panelName()}**: ${text}`, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(10e3) })
    .then(r => r.ok, () => false)
}

const HISTORY = path.join(DATA, 'gracze.json')
function seen(id, name, joined) {
  const all = readJson(HISTORY, {}), server = all[id] ||= {}, p = server[name] ||= { joins: 0, seconds: 0 }
  if (joined) { p.joins++; p.since = Date.now() }
  else if (p.since) { p.seconds += Math.round((Date.now() - p.since) / 1000); delete p.since }
  p.last = Date.now()
  fs.writeFileSync(HISTORY, JSON.stringify(all))
  return joined && p.joins === 1
}

const ACCENTS = ['#f2dfa4', '#8fd6a5', '#8ec5ff', '#f5a9b8', '#c9b6ff', '#ffb86b']
const accent = () => readJson(SETTINGS, {}).color || ACCENTS[0]

const readData = (file, fallback) => readJson(path.join(DATA, file), fallback)
const writeData = (file, data) => fs.writeFileSync(path.join(DATA, file), JSON.stringify(data))

// ---- uzytkownicy i sesje ----

const sessions = new Map() // token -> {name, until}
const users = () => readJson(USERS, [])
const saveUsers = list => fs.writeFileSync(USERS, JSON.stringify(list, null, 1), { mode: 0o600 })
const hash = (password, salt) => crypto.scryptSync(String(password), salt, 32).toString('hex')
const matches = (user, password) => crypto.timingSafeEqual(Buffer.from(hash(password, user.salt)), Buffer.from(user.hash))
function makeUser(name, password, role) {
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(name || '')) throw new Refused('Nazwa: 3-32 znaki, litery, cyfry, _ . -')
  if (String(password || '').length < 8) throw new Refused('Hasło musi mieć co najmniej 8 znaków')
  const salt = crypto.randomBytes(16).toString('hex')
  return { name, role: role === 'admin' ? 'admin' : 'mod', salt, hash: hash(password, salt) }
}
// uprawnienia moda; admin ma wszystkie i kazdy serwer
const PERMS = ['console', 'power', 'players', 'files', 'settings', 'backups']
const access = u => u.role === 'admin' ? { perms: PERMS, servers: '*' } : { perms: u.perms || ['console', 'power', 'players'], servers: u.servers || '*' }
function cleanAccess({ perms, servers }) {
  const out = {}
  if (Array.isArray(perms)) out.perms = PERMS.filter(p => perms.includes(p))
  if (servers === '*') out.servers = '*'
  else if (Array.isArray(servers)) out.servers = servers.filter(validName)
  return out
}
// konto z poprzedniej wersji panelu
const old = readJson(path.join(DATA, 'konto.json'), null)
if (old && !fs.existsSync(USERS)) saveUsers([{ name: old.username, role: 'admin', salt: old.salt, hash: old.hash }])

// pierwsze konto mozna zalozyc tylko na komputerze z panelem, inaczej zajalby je pierwszy z sieci
const local = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')
const attempts = new Map() // adres -> {fails, until}

const tokenOf = req => /(?:^|; )panel=([a-f0-9]{48})/.exec(req.headers.cookie || '')?.[1]
function who(req) {
  const s = sessions.get(tokenOf(req))
  if (!s || s.until < Date.now()) return
  s.seen = Date.now()
  return users().find(u => u.name === s.name && !u.suspended)
}
function signIn(res, name) {
  const token = crypto.randomBytes(24).toString('hex')
  sessions.set(token, { name, until: Date.now() + 7 * 86400e3 })
  res.setHeader('Set-Cookie', `panel=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${res.req.socket.encrypted ? '; Secure' : ''}`)
}
const dropSessions = name => { for (const [t, s] of sessions) if (s.name === name) sessions.delete(t) }

// ---- presety: skad pobrac server.jar ----

async function fetchOk(url) {
  const address = process.env.MIRROR ? url.replace(/^https:\/\//, process.env.MIRROR + '/') : url
  const r = await fetch(address, { headers: { 'User-Agent': 'mcpanel' } })
  if (!r.ok) throw new Refused(`Pobieranie nieudane (${r.status}): ${new URL(url).host}`)
  return r
}
const getJson = async url => (await fetchOk(url)).json()

const papermc = project => ({
  versions: async () => Object.values((await getJson(`https://fill.papermc.io/v3/projects/${project}`)).versions).flat().filter(v => !/-(rc|pre)/.test(v)),
  jar: async v => (await getJson(`https://fill.papermc.io/v3/projects/${project}/versions/${v}/builds/latest`)).downloads['server:default'].url
})
const mojang = async () => (await getJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).versions.filter(v => v.type === 'release')
const PRESETS = {
  paper: papermc('paper'),
  folia: papermc('folia'),
  velocity: papermc('velocity'),
  purpur: {
    versions: async () => (await getJson('https://api.purpurmc.org/v2/purpur')).versions.reverse(),
    jar: async v => `https://api.purpurmc.org/v2/purpur/${v}/latest/download`
  },
  fabric: {
    versions: async () => (await getJson('https://meta.fabricmc.net/v2/versions/game')).filter(v => v.stable).map(v => v.version),
    jar: async v => {
      const loader = (await getJson('https://meta.fabricmc.net/v2/versions/loader')).find(x => x.stable).version
      const installer = (await getJson('https://meta.fabricmc.net/v2/versions/installer')).find(x => x.stable).version
      return `https://meta.fabricmc.net/v2/versions/loader/${v}/${loader}/${installer}/server/jar`
    }
  },
  vanilla: {
    versions: async () => (await mojang()).map(v => v.id),
    jar: async v => {
      const found = (await mojang()).find(x => x.id === v)
      if (!found) throw new Refused('Nie ma takiej wersji')
      return (await getJson(found.url)).downloads.server.url
    }
  },
  wlasny: { versions: async () => [] }
}

async function download(preset, version) {
  if (!PRESETS[preset]?.jar) throw new Refused('Ten serwer nie ma presetu, wgraj plik .jar ręcznie')
  if (!/^[A-Za-z0-9._-]{1,30}$/.test(version || '')) throw new Refused('Zła wersja')
  const data = Buffer.from(await (await fetchOk(await PRESETS[preset].jar(version))).arrayBuffer())
  if (data.length < 4 || data.readUInt16LE(0) !== 0x4b50) throw new Refused('Pobrany plik nie jest plikiem .jar')
  return data
}

// ---- serwery ----

const state = new Map() // id -> {proc, lines, seq, cpu, memory, history, crashes, busy}
const get = id => {
  if (!state.has(id)) state.set(id, { id, proc: null, lines: [], seq: 0, cpu: 0, memory: 0, history: [], crashes: [], players: new Set(), ran: {} })
  return state.get(id)
}
const validName = n => /^[A-Za-z0-9_-]{1,40}$/.test(n || '')
const list = () => fs.readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory() && validName(d.name)).map(d => d.name).sort((a, b) => a.localeCompare(b, 'pl', { numeric: true }))
const dirOf = id => path.join(ROOT, id)
const config = id => readJson(path.join(dirOf(id), 'panel.json'), {})
const saveConfig = (id, cfg) => fs.writeFileSync(path.join(dirOf(id), 'panel.json'), JSON.stringify(cfg, null, 1))
const readText = file => { try { return fs.readFileSync(file, 'utf8') } catch (e) { if (e.code === 'ENOENT') return ''; throw e } }
const portOf = id => Number(/^server-port=(\d+)/m.exec(readText(path.join(dirOf(id), 'server.properties')))?.[1] || /^bind\s*=\s*"[^"]*:(\d+)"/m.exec(readText(path.join(dirOf(id), 'velocity.toml')))?.[1]) || null

// wejscia i wyjscia z logu; czat ma postac "<nick> ...", wiec nie da sie ich podrobic
const JOIN = /^\[\d\d:\d\d:\d\d(?: INFO)?\](?: \[[^\]]*INFO\])?: ([A-Za-z0-9_.]{1,17}) (joined|left) the game\n$/

function greet(s, name) {
  const text = config(s.id).welcome
  if (text) setTimeout(() => send(s.id, `msg ${name} ${text.replaceAll('{nick}', name)}`), 2000)
}
const TPS = /^\[\d\d:\d\d:\d\d[^\]]*\](?: \[[^\]]*\])?: TPS from last[^:<]*: \*?([\d.]+)/
function print(s, text) {
  const tps = TPS.exec(text)
  if (tps) {
    s.tps = Number(tps[1])
    if (s.askedTps) { s.askedTps = false; return } // odpowiedz na pytanie panelu nie smieci w konsoli
  }
  const m = JOIN.exec(text)
  if (m) { s.players[m[2] === 'joined' ? 'add' : 'delete'](m[1]); const first = seen(s.id, m[1], m[2] === 'joined'); if (first) greet(s, m[1]) }
  s.lines.push([++s.seq, text])
  if (s.lines.length > 2000) s.lines.shift()
}

function launch(id) {
  const cfg = config(id)
  if (cfg.cmd) return { cmd: cfg.cmd, stop: cfg.stop || 'stop' }
  const jars = fs.readdirSync(dirOf(id)).filter(f => f.endsWith('.jar'))
  const jar = cfg.jar || jars.find(f => f === 'server.jar') || jars[0]
  if (!jar || !jars.includes(jar)) throw new Refused('Brak pliku .jar. Kliknij Instaluj albo wgraj go w Plikach')
  const ram = cfg.ram || '2G'
  const proxy = cfg.preset === 'velocity' || /velocity/i.test(jar)
  return { cmd: [cfg.java || 'java', `-Xms${ram}`, `-Xmx${ram}`, '-jar', jar, ...(proxy ? [] : ['nogui'])], stop: cfg.stop || (proxy ? 'shutdown' : 'stop') }
}

function start(id) {
  const s = get(id)
  if (s.proc) return
  if (s.busy) throw new Refused(`${id}: trwa ${s.busy}, poczekaj`)
  const { cmd, stop } = launch(id)
  Object.assign(s, { stop, wanted: true, restart: false, startedAt: Date.now() })
  print(s, `[panel] Uruchamiam: ${cmd.join(' ')}\n`)
  const proc = spawn(cmd[0], cmd.slice(1), { cwd: dirOf(id) })
  s.proc = proc
  s.players.clear()
  s.ran.timed = Date.now()
  notify(`${id} uruchomiony`)
  for (const stream of [proc.stdout, proc.stderr]) {
    stream.setEncoding('utf8')
    let rest = ''
    stream.on('data', d => {
      const parts = (rest + d).split(/\r?\n/)
      rest = parts.pop()
      for (const line of parts) print(s, line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '') + '\n')
    })
  }
  proc.stdin.on('error', () => {})
  const ended = (text, crashed) => {
    if (s.proc !== proc) return
    Object.assign(s, { proc: null, cpu: 0, memory: 0, last: null })
    for (const name of s.players) seen(id, name, false)
    s.players.clear()
    print(s, text)
    notify(crashed && s.wanted ? `${id} padł (awaria)` : `${id} zatrzymany`)
    let again = s.restart
    // po awarii podnosi sam, ale nie w kolko
    if (!again && crashed && s.wanted && fs.existsSync(dirOf(id)) && config(id).autorestart) {
      s.crashes = [...s.crashes.filter(t => Date.now() - t < 600e3), Date.now()]
      again = s.crashes.length <= 3
      print(s, again ? '[panel] WARN awaria, uruchamiam ponownie za 5 s\n' : '[panel] ERROR trzecia awaria w 10 minut, nie uruchamiam\n')
    }
    s.restart = false
    if (again) setTimeout(() => { if (s.wanted && fs.existsSync(dirOf(id))) try { start(id) } catch (e) { print(s, `[panel] ${e.message}\n`) } }, crashed ? 5000 : 500)
  }
  proc.on('error', e => ended(`[panel] ERROR nie mogę uruchomić: ${e.message}\n`, false))
  proc.on('close', code => ended(`[panel] Serwer zakończył pracę (kod ${code})\n`, code !== 0))
}

const send = (id, command) => get(id).proc?.stdin.write(command.replace(/[\r\n]+/g, ' ') + '\n')
function stopServer(id) { const s = get(id); s.wanted = false; s.restart = false; if (s.proc) send(id, s.stop) }

function power(id, action) {
  const s = get(id)
  if (action === 'start') start(id)
  else if (action === 'stop') stopServer(id)
  else if (action === 'kill') { s.wanted = false; s.restart = false; s.proc?.kill('SIGKILL') }
  else if (action === 'restart') {
    if (!s.proc) return start(id)
    send(id, s.stop); s.restart = true; s.wanted = true
  }
}

const offline = id => { if (get(id).proc) throw new Refused(`Najpierw zatrzymaj: ${id}`) }
async function exclusive(id, what, work) {
  const s = get(id)
  if (s.busy) throw new Refused(`${id}: trwa ${s.busy}, poczekaj`)
  s.busy = what
  try { return await work() } finally { s.busy = null }
}

async function install(id) {
  offline(id)
  const { preset, version } = config(id)
  await exclusive(id, 'instalacja', async () => {
    print(get(id), `[panel] Pobieram ${preset} ${version}\n`)
    const data = await download(preset, version)
    fs.writeFileSync(path.join(dirOf(id), 'server.jar'), data)
    print(get(id), `[panel] Zainstalowano (${(data.length / 1e6).toFixed(1)} MB)\n`)
  })
}

async function create({ name, preset, version, count = 1, ram = '2G', port = 25565, eula, chain }) {
  count = Number(count); port = Number(port)
  if (!validName(name)) throw new Refused('Nazwa: litery, cyfry, _ i -')
  if (!PRESETS[preset]) throw new Refused('Nie ma takiego presetu')
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new Refused('Liczba serwerów: od 1 do 50')
  if (!/^\d{1,3}[MG]$/.test(ram)) throw new Refused('RAM np. 2G albo 512M')
  if (!Number.isInteger(port) || port < 1024 || port + count > 65536) throw new Refused('Zły port')
  if (preset !== 'wlasny' && preset !== 'velocity' && !eula) throw new Refused('Zaznacz akceptację EULA Minecrafta')
  const ids = count === 1 ? [name] : Array.from({ length: count }, (_, i) => `${name}${i + 1}`)
  const taken = ids.find(id => !validName(id) || fs.existsSync(dirOf(id)))
  if (taken) throw new Refused('Ta nazwa jest zajęta: ' + taken)
  // najpierw pobranie (raz), zeby nieudane nie zostawilo pustych folderow
  const jar = preset === 'wlasny' ? null : await download(preset, version)
  ids.forEach((id, i) => {
    fs.mkdirSync(dirOf(id))
    saveConfig(id, { preset, version, ram, autostart: false, autorestart: true })
    if (jar) fs.writeFileSync(path.join(dirOf(id), 'server.jar'), jar)
    if (preset === 'velocity') fs.writeFileSync(path.join(dirOf(id), 'velocity.toml'), velocityToml('', { name: panelName(), port: port + i, servers: [], online: true }))
    else {
      fs.writeFileSync(path.join(dirOf(id), 'server.properties'), `server-port=${port + i}\nmotd=${id}\n`)
      if (eula) fs.writeFileSync(path.join(dirOf(id), 'eula.txt'), 'eula=true\n')
    }
  })
  if (chain) autoChain(preset, ids)
  return ids
}

// ---- siec Velocity ----

const FORWARDING = ['paper', 'purpur', 'folia']
const isProxy = id => config(id).preset === 'velocity'
const members = proxy => (config(proxy).network?.servers || []).filter(id => list().includes(id) && config(id).proxy === proxy)

// tylko Paper/Purpur/Folia: bez przekazywania serwer z online-mode=false przyjalby kazdego jako dowolny nick
function link(proxy, ids, { online = true, auto = true } = {}) {
  if (!list().includes(proxy) || !isProxy(proxy)) throw new Refused('To nie jest serwer Velocity')
  ids = [...new Set(ids)]
  const bad = ids.find(id => !list().includes(id) || !FORWARDING.includes(config(id).preset) || (config(id).proxy && config(id).proxy !== proxy && list().includes(config(id).proxy)))
  if (bad) throw new Refused(bad + ' nie da się podłączyć: potrzebny Paper, Purpur albo Folia, niepodłączony do innego proxy')
  const ports = [portOf(proxy) || 25565]
  for (const id of ids) {
    let port = portOf(id)
    if (!port) { port = Math.max(25565, ...list().map(portOf).filter(Boolean)) + 1; saveProperties(id, { 'server-port': String(port) }) }
    if (ports.includes(port)) throw new Refused(`${id}: port ${port} jest już zajęty w tej sieci`)
    ports.push(port)
  }
  const secretFile = path.join(dirOf(proxy), 'forwarding.secret')
  const secret = readText(secretFile).trim().replace(/'/g, '') || crypto.randomBytes(18).toString('base64url')
  fs.writeFileSync(secretFile, secret)
  const paper = (id, data) => {
    const file = path.join(dirOf(id), 'config', 'paper-global.yml')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, paperGlobal(readText(file), data))
  }
  for (const id of members(proxy).filter(id => !ids.includes(id))) {
    saveProperties(id, { 'online-mode': 'true', 'server-ip': '' })
    paper(id, { enabled: false, online: true, secret: '' })
    saveConfig(id, { ...config(id), proxy: undefined })
  }
  for (const id of ids) {
    // backend slucha tylko na tym komputerze, wejscie jest przez proxy
    saveProperties(id, { 'online-mode': 'false', 'server-ip': '127.0.0.1' })
    paper(id, { enabled: true, online, secret })
    saveConfig(id, { ...config(id), proxy })
  }
  const toml = path.join(dirOf(proxy), 'velocity.toml')
  fs.writeFileSync(toml, velocityToml(readText(toml), { name: panelName(), port: portOf(proxy) || 25565, servers: ids.map(id => ({ id, port: portOf(id) })), online }))
  saveConfig(proxy, { ...config(proxy), network: { servers: ids, online, auto } })
}

// nowe proxy zbiera wolne serwery, nowy serwer dolacza do proxy z wlaczonym auto
function autoChain(preset, ids) {
  const free = id => FORWARDING.includes(config(id).preset) && !(config(id).proxy && list().includes(config(id).proxy))
  if (preset === 'velocity') {
    const waiting = list().filter(free).sort((a, b) => /lobby|hub/i.test(b) - /lobby|hub/i.test(a))
    link(ids[0], waiting)
  } else if (FORWARDING.includes(preset)) {
    const proxy = list().find(id => isProxy(id) && config(id).network?.auto !== false)
    if (proxy) link(proxy, [...members(proxy), ...ids], config(proxy).network || {})
  }
}

// ---- kosz i backupy ----

// nic nie znika na stale: usuniety serwer laduje w koszu
function trash(id) {
  offline(id)
  if (get(id).busy) throw new Refused(`${id}: trwa ${get(id).busy}, poczekaj`)
  let name = `${id}--${stamp()}`
  for (let i = 2; fs.existsSync(path.join(TRASH, name)); i++) name = `${id}--${stamp()}-${i}`
  const proxy = config(id).proxy
  if (proxy && proxy !== id && list().includes(proxy)) {
    const network = config(proxy).network || {}
    const toml = path.join(dirOf(proxy), 'velocity.toml')
    const rest = members(proxy).filter(x => x !== id)
    fs.writeFileSync(toml, velocityToml(readText(toml), { name: panelName(), port: portOf(proxy) || 25565, servers: rest.map(x => ({ id: x, port: portOf(x) })), online: network.online !== false }))
    saveConfig(proxy, { ...config(proxy), network: { ...network, servers: rest } })
  }
  fs.renameSync(dirOf(id), path.join(TRASH, name))
  state.delete(id)
}

// kod 1 z "file changed" to nie blad: dzialajacy serwer dopisuje logi w trakcie pakowania
const tar = (args, cwd) => new Promise((resolve, reject) => execFile('tar', args, { cwd }, (e, out, err) =>
  !e || (e.code === 1 && /file changed/.test(err)) ? resolve() : reject(new Refused('tar: ' + String(err).trim().split('\n').slice(-3).join(' ')))))

async function backup(id, auto) {
  await exclusive(id, 'backup', async () => {
    const running = !!get(id).proc
    if (running) { send(id, 'save-off'); send(id, 'save-all flush'); await new Promise(r => setTimeout(r, 3000)) }
    const name = `${id}--${stamp()}${auto ? '-auto' : ''}.tar.gz`
    try {
      // sama nazwa pliku: GNU tar czyta "C:" w -f jako zdalny komputer
      await tar(['-czf', name + '.part', '--exclude=session.lock', '-C', ROOT, id], BACKUPS)
      fs.renameSync(path.join(BACKUPS, name + '.part'), path.join(BACKUPS, name))
      print(get(id), `[panel] Backup gotowy: ${name}\n`)
      const copies = readJson(SETTINGS, {}).copyDir
      if (copies) await fs.promises.copyFile(path.join(BACKUPS, name), path.join(copies, name))
        .then(() => prune(id, config(id).keep || 7, copies))
        .catch(e => { print(get(id), `[panel] ERROR druga kopia: ${e.message}\n`); warn('copy', 3600e3, `nie mogę skopiować backupu ${id}: ${e.message}`) })
    } catch (e) {
      fs.rmSync(path.join(BACKUPS, name + '.part'), { force: true })
      print(get(id), `[panel] ERROR backup: ${e.message}\n`)
      throw e
    } finally {
      if (running) send(id, 'save-on')
    }
  })
}

const backupFile = name => {
  const file = path.join(BACKUPS, name)
  if (!/^[A-Za-z0-9_-]+--[0-9-]+(-auto)?\.tar\.gz$/.test(name) || !fs.existsSync(file)) throw new Refused('Nie ma takiego backupu', 404)
  return file
}

async function restore(name) {
  backupFile(name)
  const id = name.split('--')[0]
  if (fs.existsSync(dirOf(id))) offline(id)
  // rozpakowanie obok: uszkodzone archiwum nie rusza obecnego serwera
  const temp = fs.mkdtempSync(path.join(DATA, 'przywracanie-'))
  try {
    await tar(['-xzf', path.relative(temp, path.join(BACKUPS, name))], temp)
    if (fs.existsSync(dirOf(id))) trash(id)
    fs.renameSync(path.join(temp, id), dirOf(id))
  } finally { fs.rmSync(temp, { recursive: true, force: true }) }
}

// ---- harmonogram ----

// kasuje tylko najstarsze automatyczne, reczne zostaja
function prune(id, keep, dir = BACKUPS) {
  const auto = fs.readdirSync(dir).filter(f => f.startsWith(id + '--') && f.endsWith('-auto.tar.gz')).sort()
  for (const old of auto.slice(0, Math.max(0, auto.length - keep))) fs.unlinkSync(path.join(dir, old))
}

function schedule() {
  expireBans()
  for (const id of list()) updateWhenEmpty(id)
  const now = new Date(), day = now.toDateString()
  const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
  for (const id of list()) {
    const s = get(id), cfg = config(id)
    const due = key => cfg[key] === time && s.ran[key] !== day + time && (s.ran[key] = day + time)
    if (due('backupAt')) backup(id, true).then(() => { prune(id, cfg.keep || 7); journal('harmonogram', id + ': backup') }).catch(e => journal('harmonogram', `${id}: backup nieudany: ${e.message}`))
    const lines = (cfg.commands || '').split('\n').filter(Boolean)
    if (s.proc && cfg.every && lines.length && Date.now() - s.ran.timed >= cfg.every * 60e3) {
      s.ran.timed = Date.now()
      send(id, lines[(s.turn = (s.turn ?? -1) + 1) % lines.length])
    }
    if (due('restartAt') && s.proc) {
      send(id, 'say Restart serwera za 60 sekund')
      setTimeout(() => { if (s.proc && s.wanted) { power(id, 'restart'); journal('harmonogram', id + ': restart') } }, 60e3)
    }
  }
}
setInterval(() => { try { schedule() } catch (e) { console.error('harmonogram: ' + e.message) } }, Number(process.env.TICK_MS || 10e3)).unref()

// ---- kary czasowe i aktualizacja przy pustym serwerze ----

function pardon(id, name) {
  if (get(id).proc) return send(id, 'pardon ' + name)
  const file = path.join(dirOf(id), 'banned-players.json')
  if (fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(readJson(file, []).filter(b => String(b.name).toLowerCase() !== name.toLowerCase()), null, 2))
}
function expireBans() {
  const bans = readData('kary.json', []), over = bans.filter(b => b.until < Date.now() && list().includes(b.server))
  if (!over.length) return
  for (const b of over) { pardon(b.server, b.name); journal('harmonogram', `${b.server}: koniec bana ${b.name}`) }
  writeData('kary.json', bans.filter(b => b.until >= Date.now()))
}
async function updateWhenEmpty(id) {
  const s = get(id), cfg = config(id)
  if (!cfg.update || s.busy || s.updating || (s.proc && s.players.size)) return
  s.updating = true
  try {
    const wasRunning = !!s.proc
    if (wasRunning) {
      stopServer(id)
      for (let i = 0; s.proc && i < 120; i++) await new Promise(r => setTimeout(r, 500))
      if (s.proc) throw new Refused('serwer nie chce się zatrzymać')
    }
    await backup(id)
    saveConfig(id, { ...config(id), version: cfg.update, update: undefined })
    try { await install(id) } catch (e) { saveConfig(id, { ...config(id), version: cfg.version }); throw e }
    journal('harmonogram', `${id}: zaktualizowany do ${cfg.update}`); notify(`${id} zaktualizowany do ${cfg.update}`)
    if (wasRunning) start(id)
  } catch (e) {
    saveConfig(id, { ...config(id), update: undefined })
    print(s, `[panel] ERROR aktualizacja: ${e.message}\n`); journal('harmonogram', `${id}: aktualizacja nieudana: ${e.message}`)
  } finally { s.updating = false }
}

// ---- wykresy i ostrzezenia ----

const warned = {}
function warn(key, every, text) {
  if (Date.now() - (warned[key] || 0) < every) return
  warned[key] = Date.now(); journal('panel', text); notify(text)
}
function sample() {
  for (const [id, s] of state) {
    if (!s.proc) continue
    const stats = s.stats ||= []
    stats.push({ t: Date.now(), players: s.players.size, tps: s.tps ?? null })
    if (stats.length > 360) stats.shift()
    if (s.tps != null && s.tps < 15) warn('tps ' + id, 600e3, `${id} laguje, TPS ${s.tps}`)
    if (['paper', 'purpur'].includes(config(id).preset)) { s.askedTps = true; send(id, 'tps') }
  }
  const disk = fs.statfsSync(ROOT)
  if (disk.bavail * disk.bsize < 5 * 2 ** 30) warn('disk', 6 * 3600e3, 'mało miejsca na dysku: ' + (disk.bavail * disk.bsize / 2 ** 30).toFixed(1) + ' GB')
}
setInterval(() => { try { sample() } catch (e) { console.error('wykresy: ' + e.message) } }, Number(process.env.STATS_MS || 60e3)).unref()

// ---- kod z telefonu (TOTP) ----

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const newSecret = () => [...crypto.randomBytes(32)].map(b => B32[b % 32]).join('')
function totp(secret, step) {
  const bits = [...secret].map(c => B32.indexOf(c).toString(2).padStart(5, '0')).join('')
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step))
  const h = crypto.createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))).update(counter).digest()
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0')
}
// shortcut: ten sam kod dziala przez okolo 90 s, jednorazowosc gdy panel bedzie publiczny
const codeOk = (secret, code) => [-1, 0, 1].some(d => totp(secret, Math.floor(Date.now() / 30e3) + d) === String(code || '').replace(/\s/g, ''))

// ---- ikona apki na telefon ----

let iconCache
function appIcon() {
  if (iconCache) return iconCache
  const zlib = require('zlib'), size = 192
  const rows = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const moon = (Math.floor(x / 16) - 5.5) ** 2 + (Math.floor(y / 16) - 5.5) ** 2 <= 17
    rows.set(moon ? [242, 223, 164] : [18, 20, 26], y * (size * 3 + 1) + 1 + x * 3)
  }
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  const crc = b => { let c = 0xffffffff; for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); return Buffer.concat([u32(data.length), body, u32(crc(body))]) }
  return iconCache = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

// ---- import serwera od kogos ----

async function importServer(req, name) {
  if (!validName(name) || fs.existsSync(dirOf(name))) throw new Refused('Zła albo zajęta nazwa')
  const temp = fs.mkdtempSync(path.join(DATA, 'import-')), out = path.join(temp, 'out')
  try {
    fs.mkdirSync(out)
    await new Promise((resolve, reject) => { const file = fs.createWriteStream(path.join(temp, 'a.tar.gz')); req.on('error', reject); file.on('error', reject); file.on('finish', resolve); req.pipe(file) })
    await tar(['-xzf', '../a.tar.gz'], out)
    const top = fs.readdirSync(out, { withFileTypes: true })
    if (top.length !== 1 || !top[0].isDirectory()) throw new Refused('To nie jest eksport serwera (ma być jeden folder)')
    const folder = path.join(out, top[0].name)
    // skrot wskazujacy poza serwer dalby dostep do reszty komputera
    if (fs.readdirSync(folder, { recursive: true }).some(f => fs.lstatSync(path.join(folder, f)).isSymbolicLink())) throw new Refused('Archiwum ma skróty (symlinki), nie importuję')
    // z cudzego panel.json zostaje tylko to, co nie uruchamia dowolnych programow ani komend
    const theirs = readJson(path.join(folder, 'panel.json'), {})
    const safe = Object.fromEntries(Object.entries({ preset: PRESETS[theirs.preset] ? theirs.preset : 'wlasny', version: String(theirs.version || '').replace(/[^A-Za-z0-9._-]/g, ''), ram: /^\d{1,3}[MG]$/.test(theirs.ram) ? theirs.ram : '2G' }))
    fs.writeFileSync(path.join(folder, 'panel.json'), JSON.stringify(safe, null, 1))
    fs.renameSync(folder, dirOf(name))
  } finally { fs.rmSync(temp, { recursive: true, force: true }) }
}

// ---- configi ----

function saveProperties(id, changes) {
  const file = path.join(dirOf(id), 'server.properties')
  fs.writeFileSync(file, conf.apply(readText(file), 'properties', changes))
}
const formatOf = file => file.endsWith('.properties') ? 'properties' : file.endsWith('.toml') ? 'toml' : 'yaml'
const CONFIG = /\.(properties|ya?ml|toml)$/i
function configFiles(id) {
  const found = new Set(config(id).preset === 'velocity' ? [] : ['server.properties'])
  const scan = folder => {
    let entries = []
    try { entries = fs.readdirSync(path.join(dirOf(id), folder), { withFileTypes: true }) } catch (e) { if (e.code !== 'ENOENT') throw e }
    for (const e of entries) if (e.isFile() && CONFIG.test(e.name) && found.size < 300) found.add(folder ? folder + '/' + e.name : e.name)
    return entries
  }
  scan(''); scan('config')
  for (const e of scan('plugins')) if (e.isDirectory()) scan('plugins/' + e.name)
  return [...found]
}
const SECRET = /secret|password|passwd|token|haslo/i
function readConfig(id, file, admin) {
  if (!configFiles(id).includes(file)) throw new Refused('Nie ma takiego configu', 404)
  const { full } = inside(id, file)
  const text = readText(full)
  if (text.length > 1e6) throw new Refused('Plik za duży, otwórz go w Plikach')
  let fields = conf.parse(text, formatOf(file)).map(({ key, name, group, value, type, comment }) => ({ key, name, group, value, type, comment }))
  if (file === 'server.properties') {
    const have = new Set(fields.map(f => f.key))
    for (const [key, [value]] of Object.entries(conf.KNOWN)) if (value !== null && !have.has(key)) fields.push({ key, name: key, value, type: 'text', comment: '', group: '' })
    // kolejnosc jak w KNOWN, nieznane na koncu; komentarz z naglowka pliku nic nie mowi o polu
    const order = Object.keys(conf.KNOWN), groups = [...new Set(Object.values(conf.KNOWN).map(k => k[2])), 'Pozostałe']
    fields = fields.map(f => { const known = conf.KNOWN[f.key]; return known ? { ...f, comment: '', label: known[1], group: known[2], options: known[3] } : { ...f, comment: '', group: 'Pozostałe' } })
    fields.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || order.indexOf(a.key) - order.indexOf(b.key))
  }
  // hasla i sekrety widzi tylko admin
  return admin ? fields : fields.filter(f => !SECRET.test(f.key))
}
function writeConfig(id, file, changes, admin) {
  if (!configFiles(id).includes(file)) throw new Refused('Nie ma takiego configu', 404)
  if (!admin && Object.keys(changes).some(k => SECRET.test(k))) throw new Refused('To pole zmienia tylko admin', 403)
  const { full } = inside(id, file)
  try { fs.writeFileSync(full, conf.apply(readText(full), formatOf(file), changes)) } catch (e) { throw new Refused(e.message) }
}

// ---- CPU i RAM ----

function measure(pid, cpuSeconds, memory) {
  for (const s of state.values()) {
    if (s.proc?.pid !== pid) continue
    const now = Date.now()
    if (s.last) s.cpu = Math.max(0, (cpuSeconds - s.last.cpu) / ((now - s.last.at) / 1000) * 100 / os.cpus().length)
    s.last = { cpu: cpuSeconds, at: now }
    s.memory = memory
  }
}
const times = () => os.cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.all += t.idle + t.user + t.sys + t.nice + t.irq; return a }, { idle: 0, all: 0 })
let lastTimes = times()
const host = { cpu: 0, history: [] }
setInterval(() => {
  const now = times()
  host.cpu = now.all > lastTimes.all ? 100 - (now.idle - lastTimes.idle) / (now.all - lastTimes.all) * 100 : 0
  lastTimes = now
  host.history = [...host.history, [host.cpu, (1 - os.freemem() / os.totalmem()) * 100]].slice(-90)
  for (const s of state.values()) s.history = [...s.history, s.proc ? s.cpu : 0].slice(-90)
  const pids = [...state.values()].map(s => s.proc?.pid).filter(Boolean)
  if (!pids.length) return
  if (process.platform === 'win32') {
    execFile('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id);$($_.TotalProcessorTime.TotalMilliseconds);$($_.WorkingSet64)" }`], (e, out) => {
      for (const line of String(out).trim().split(/\r?\n/)) {
        const [pid, ms, memory] = line.split(';').map(x => Number(x.replace(',', '.')))
        if (pid) measure(pid, ms / 1000, memory)
      }
    })
  } else {
    for (const pid of pids) {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')
        const pages = Number(fs.readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1])
        measure(pid, (Number(stat[11]) + Number(stat[12])) / 100, pages * 4096)
      } catch {}
    }
  }
}, 4000).unref()

function system() {
  const disk = fs.statfsSync(ROOT)
  return {
    cpu: host.cpu, cpus: os.cpus().length, history: host.history,
    memUsed: os.totalmem() - os.freemem(), memTotal: os.totalmem(),
    diskUsed: (disk.blocks - disk.bfree) * disk.bsize, diskTotal: disk.blocks * disk.bsize,
    name: os.hostname(), uptime: os.uptime()
  }
}

const describe = id => {
  const s = get(id), cfg = config(id)
  return {
    id, preset: cfg.preset || 'wlasny', version: cfg.version || '', ram: cfg.ram || '2G', java: cfg.java || '', autostart: !!cfg.autostart, autorestart: !!cfg.autorestart,
    port: portOf(id), installed: !!cfg.cmd || fs.readdirSync(dirOf(id)).some(f => f.endsWith('.jar')),
    proxy: cfg.proxy || '', network: cfg.network || null,
    running: !!s.proc, busy: s.busy || null, players: [...s.players], backupAt: cfg.backupAt || '', restartAt: cfg.restartAt || '', keep: cfg.keep || 7, every: cfg.every || 0, commands: cfg.commands || '', quick: cfg.quick || '', welcome: cfg.welcome || '', update: cfg.update || '', cpu: s.cpu, memory: s.memory, history: s.history, startedAt: s.proc ? s.startedAt : null
  }
}

// ---- pliki ----

// sciezka musi zostac w folderze serwera, takze po rozwinieciu dowiazan
function inside(id, relative) {
  const base = fs.realpathSync(dirOf(id))
  const full = path.resolve(base, './' + relative)
  let existing = full
  while (!fs.existsSync(existing)) existing = path.dirname(existing)
  const ok = p => p === base || p.startsWith(base + path.sep)
  if (!ok(full) || !ok(fs.realpathSync(existing))) throw new Refused('Niedozwolona ścieżka')
  return { base, full }
}

// ---- HTTP ----

const json = (res, code, data = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)) }
const read = (req, limit = 1e5) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0
  req.on('data', c => { size += c.length; if (size > limit) { reject(new Refused('Za duże dane')); req.destroy() } else chunks.push(c) })
  req.on('end', () => resolve(Buffer.concat(chunks).toString()))
  req.on('error', reject)
})
const body = async req => JSON.parse((await read(req)) || '{}')
const download_ = (res, file, name) => {
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'X-Content-Type-Options': 'nosniff' })
  fs.createReadStream(file).pipe(res)
}
const decode = parts => parts.split('/').map(decodeURIComponent).join('/')
// wykonuje na kazdym serwerze i zbiera bledy zamiast przerywac po pierwszym
async function each(work) {
  const failed = []
  for (const id of list()) try { await work(id) } catch (e) { failed.push(`${id} (${e.message})`) }
  if (failed.length) throw new Refused('Nie udało się: ' + failed.join(', '))
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x')
  const post = req.method === 'POST'
  if (url.pathname === '/icon.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(appIcon()) }
  if (url.pathname === '/lang.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return fs.createReadStream(path.join(__dirname, 'lang.js')).pipe(res) }
  if (url.pathname === '/manifest.json') return json(res, 200, { name: panelName(), short_name: panelName(), start_url: '/', display: 'standalone', background_color: '#12141a', theme_color: '#12141a', icons: [{ src: '/icon.png', sizes: '192x192', type: 'image/png' }] })
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' })
    return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res)
  }
  // inne strony nie moga sterowac panelem przez przegladarke zalogowanej osoby
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new Refused('Zły adres', 403)

  if (url.pathname === '/auth/state') return json(res, 200, { setup: !users().length, name: panelName(), color: accent() })
  if (url.pathname === '/auth/login' && post) {
    const from = attempts.get(req.socket.remoteAddress) || { fails: 0, until: 0 }
    if (Date.now() < from.until) throw new Refused('Za dużo prób, poczekaj minutę', 429)
    const { username, password, code, panelName: wanted } = await body(req)
    let user = users().find(u => u.name === username)
    if (!users().length) {
      if (!local(req)) throw new Refused('Konto załóż na komputerze z panelem: http://localhost:' + PORT, 403)
      const name = cleanName(wanted)
      user = makeUser(username, password, 'admin')
      saveSettings({ name })
      saveUsers([user])
    } else if (user?.totp && !code && matches(user, password)) {
      throw new Refused('Podaj kod z aplikacji w telefonie')
    } else if (!user || !matches(user, password) || (user.totp && !codeOk(user.totp, code))) {
      if (++from.fails >= 5) { from.fails = 0; from.until = Date.now() + 60e3 }
      attempts.set(req.socket.remoteAddress, from)
      throw new Refused(user?.totp ? 'Zła nazwa, hasło lub kod' : 'Zła nazwa lub hasło')
    }
    if (user.suspended) throw new Refused('Konto jest zawieszone', 403)
    attempts.delete(req.socket.remoteAddress); signIn(res, user.name); journal(user.name, 'logowanie')
    return json(res, 200)
  }

  const me = who(req)
  if (!me) throw new Refused('Zaloguj się', 401)
  const admin = () => { if (me.role !== 'admin') throw new Refused('Tylko dla admina', 403) }
  const mine = access(me)
  const need = perm => { if (!mine.perms.includes(perm)) throw new Refused('Nie masz do tego uprawnień', 403) }
  const sees = id => mine.servers === '*' || mine.servers.includes(id)
  const log = what => journal(me.name, what)
  const route = url.pathname

  if (route === '/auth/logout' && post) { sessions.delete(tokenOf(req)); return json(res, 200) }
  if (route === '/api/me') return json(res, 200, { name: me.name, role: me.role, perms: mine.perms, totp: !!me.totp, color: me.color || '', about: me.about || '' })
  if (route === '/api/name' && post) {
    admin()
    const name = cleanName((await body(req)).name)
    saveSettings({ name }); log('nazwa panelu: ' + name)
    return json(res, 200, { name })
  }
  if (route === '/api/color' && post) {
    admin()
    const { color } = await body(req)
    if (!ACCENTS.includes(color)) throw new Refused('Nie ma takiego koloru')
    saveSettings({ color }); log('kolor panelu: ' + color)
    return json(res, 200)
  }
  if (route === '/api/profile' && post) {
    const { color, about } = await body(req)
    if (color && !ACCENTS.includes(color)) throw new Refused('Nie ma takiego koloru')
    saveUsers(users().map(u => u.name === me.name ? { ...u, color: color || undefined, about: String(about || '').trim().slice(0, 80) } : u))
    return json(res, 200)
  }
  if (route === '/api/chat') {
    if (post) {
      const text = String((await body(req)).text || '').trim().slice(0, 500)
      if (!text) throw new Refused('Pusta wiadomość')
      writeData('czat.json', [...readData('czat.json', []), { at: Date.now(), who: me.name, text }].slice(-200))
      return json(res, 200)
    }
    const colors = Object.fromEntries(users().map(u => [u.name, u.color || '']))
    return json(res, 200, { messages: readData('czat.json', []).map(m => ({ ...m, color: colors[m.who] })) })
  }
  if (route === '/api/selfupdate' && post) {
    admin()
    if ([...state.values()].some(s => s.proc)) throw new Refused('Najpierw zatrzymaj wszystkie serwery')
    if (!fs.existsSync(path.join(__dirname, '.git'))) throw new Refused('Panel nie był pobrany przez git, pobierz nowe pliki ręcznie')
    const out = await new Promise((resolve, reject) => execFile('git', ['pull', '--ff-only'], { cwd: __dirname, timeout: 60e3 }, (e, stdout, stderr) =>
      e ? reject(new Refused('git: ' + String(stderr || e.message).trim().split('\n').pop())) : resolve(stdout)))
    if (/Already up.to.date/i.test(out)) return json(res, 200, { message: 'Masz najnowszą wersję' })
    log('aktualizacja panelu')
    // skrypt startowy uruchamia panel od nowa po kodzie 42
    if (!process.env.MCPANEL_LOOP) return json(res, 200, { message: 'Pobrane. Uruchom panel ponownie' })
    setTimeout(() => process.exit(42), 500)
    return json(res, 200, { message: 'Pobrane, panel uruchamia się ponownie' })
  }
  if (route === '/api/totp' && post) {
    const { action, code, password } = await body(req)
    const save = change => saveUsers(users().map(u => u.name === me.name ? { ...u, ...change } : u))
    if (action === 'start') {
      if (me.totp) throw new Refused('Kod jest już włączony')
      const secret = newSecret(); save({ totpPending: secret })
      return json(res, 200, { secret })
    }
    if (action === 'on') {
      if (!me.totpPending || !codeOk(me.totpPending, code)) throw new Refused('Kod się nie zgadza, sprawdź zegar w telefonie')
      save({ totp: me.totpPending, totpPending: undefined }); log('włączył kod z telefonu')
      return json(res, 200)
    }
    if (action === 'off') {
      if (!matches(me, password)) throw new Refused('Hasło się nie zgadza')
      save({ totp: undefined, totpPending: undefined }); log('wyłączył kod z telefonu')
      return json(res, 200)
    }
    throw new Refused('Nieznane polecenie')
  }
  if (route === '/api/copydir') {
    admin()
    if (!post) return json(res, 200, { dir: readJson(SETTINGS, {}).copyDir || '' })
    const dir = String((await body(req)).dir || '').trim()
    if (dir && !(path.isAbsolute(dir) && fs.existsSync(dir) && fs.statSync(dir).isDirectory())) throw new Refused('Podaj pełną ścieżkę do istniejącego folderu')
    saveSettings({ copyDir: dir }); log('kopie backupów: ' + (dir || 'wyłączone'))
    return json(res, 200)
  }
  if (route === '/api/import' && post) {
    admin()
    const name = url.searchParams.get('name')
    await importServer(req, name); log('zaimportował serwer ' + name)
    return json(res, 200)
  }
  if (route === '/api/discord') {
    admin()
    if (!post) return json(res, 200, { url: readJson(SETTINGS, {}).discord || '' })
    const url = String((await body(req)).url || '').trim()
    if (url && !WEBHOOK.test(url)) throw new Refused('To nie wygląda na webhook Discorda')
    saveSettings({ discord: url }); log('powiadomienia Discord: ' + (url ? 'włączone' : 'wyłączone'))
    if (url && !await notify('powiadomienia działają')) throw new Refused('Zapisane, ale Discord nie przyjął wiadomości testowej')
    return json(res, 200)
  }
  if (route === '/api/password' && post) {
    const { old, password } = await body(req)
    if (!matches(me, old)) throw new Refused('Obecne hasło się nie zgadza')
    saveUsers(users().map(u => u.name === me.name ? { ...u, ...makeUser(me.name, password, me.role) } : u))
    dropSessions(me.name); signIn(res, me.name); log('zmiana własnego hasła')
    return json(res, 200)
  }
  if (route === '/api/system') return json(res, 200, system())
  if (route === '/api/servers' && !post) return json(res, 200, { servers: list().filter(sees).map(describe) })

  if (route === '/api/versions') {
    admin()
    const preset = PRESETS[url.searchParams.get('preset')]
    if (!preset) throw new Refused('Nie ma takiego presetu')
    return json(res, 200, { versions: await preset.versions() })
  }
  if (route === '/api/servers' && post) {
    admin()
    const ids = await create(await body(req))
    log('utworzył: ' + ids.join(', '))
    return json(res, 200, { ids })
  }

  if (route === '/api/network' && post) {
    admin()
    const { proxy, servers, online, auto } = await body(req)
    if (!Array.isArray(servers)) throw new Refused('Złe dane')
    link(proxy, servers, { online: online !== false, auto: auto !== false })
    log(`sieć ${proxy}: ${servers.join(', ') || 'brak serwerów'}`)
    return json(res, 200)
  }

  const all = /^\/api\/all\/(start|stop|restart|kill|backup|delete|say)$/.exec(route)?.[1]
  if (all && post) {
    if (['kill', 'backup', 'delete', 'say'].includes(all)) admin()
    else need('power')
    if (all === 'say') {
      const { text } = await body(req)
      if (!String(text || '').trim()) throw new Refused('Pusta wiadomość')
      for (const id of list()) if (!isProxy(id)) send(id, 'say ' + String(text).slice(0, 200))
      log('ogłoszenie: ' + String(text).slice(0, 100))
      return json(res, 200)
    }
    if (all === 'delete') {
      const { password, confirm } = await body(req)
      if (confirm !== 'USUŃ' || !matches(me, password)) throw new Refused('Wpisz USUŃ i swoje hasło')
      const running = list().filter(id => get(id).proc)
      if (running.length) throw new Refused('Najpierw zatrzymaj: ' + running.join(', '))
    }
    log('wszystkie serwery: ' + all)
    if (all === 'backup') await each(backup)
    else if (all === 'delete') await each(trash)
    else await each(id => sees(id) && power(id, all))
    return json(res, 200)
  }

  if (route === '/api/backups') {
    admin()
    return json(res, 200, { backups: fs.readdirSync(BACKUPS).filter(f => f.endsWith('.tar.gz')).sort((a, b) => b.split('--')[1].localeCompare(a.split('--')[1])).map(name => ({ name, id: name.split('--')[0], size: fs.statSync(path.join(BACKUPS, name)).size, at: fs.statSync(path.join(BACKUPS, name)).mtimeMs })) })
  }
  let m = /^\/api\/backups\/([^/]+?)(\/restore)?$/.exec(route)
  if (m) {
    admin()
    const name = decodeURIComponent(m[1]), file = backupFile(name)
    if (m[2] && post) { await restore(name); log('przywrócił backup ' + name); return json(res, 200) }
    if (req.method === 'DELETE') { fs.unlinkSync(file); log('usunął backup ' + name); return json(res, 200) }
    return download_(res, file, name)
  }

  // bany z banned-players.json, bez zadnego pluginu
  if (route === '/api/bans' && !post) {
    need('players')
    const bans = list().filter(sees).flatMap(id => {
      try { return readJson(path.join(dirOf(id), 'banned-players.json'), []).map(b => ({ server: id, name: b.name, reason: b.reason || '', created: b.created || '', until: readData('kary.json', []).find(k => k.server === id && k.name.toLowerCase() === String(b.name).toLowerCase())?.until || 0 })) } catch { return [] }
    })
    return json(res, 200, { bans, servers: list().filter(sees).filter(id => get(id).proc) })
  }
  if (route === '/api/trash') {
    admin()
    return json(res, 200, { trash: fs.readdirSync(TRASH).sort().reverse().map(name => ({ name, id: name.split('--')[0], at: fs.statSync(path.join(TRASH, name)).ctimeMs })) })
  }
  m = /^\/api\/trash\/([^/]+?)(\/restore)?$/.exec(route)
  if (m) {
    admin()
    const name = decodeURIComponent(m[1])
    if (!fs.readdirSync(TRASH).includes(name)) throw new Refused('Nie ma tego w koszu', 404)
    if (m[2] && post) {
      const id = name.split('--')[0]
      if (fs.existsSync(dirOf(id))) throw new Refused('Serwer o nazwie ' + id + ' już istnieje')
      fs.renameSync(path.join(TRASH, name), dirOf(id)); log('przywrócił z kosza ' + id)
      return json(res, 200)
    }
    if (req.method === 'DELETE') { fs.rmSync(path.join(TRASH, name), { recursive: true, force: true }); log('usunął na stałe ' + name); return json(res, 200) }
  }

  if (route === '/api/users') {
    admin()
    if (post) {
      const data = await body(req)
      const { username, password, role } = data
      if (users().some(u => u.name.toLowerCase() === String(username).toLowerCase())) throw new Refused('Ta nazwa jest zajęta')
      saveUsers([...users(), { ...makeUser(username, password, role), ...cleanAccess(data) }]); log('dodał użytkownika ' + username)
      return json(res, 200)
    }
    return json(res, 200, { users: users().map(u => ({ name: u.name, role: u.role, ...access(u), color: u.color || '', about: u.about || '', suspended: !!u.suspended, online: [...sessions.values()].some(s => s.name === u.name && Date.now() - s.seen < 30e3) })) })
  }
  m = /^\/api\/users\/([^/]+)$/.exec(route)
  if (m) {
    admin()
    const name = decodeURIComponent(m[1]), target = users().find(u => u.name === name)
    if (!target) throw new Refused('Nie ma takiego użytkownika', 404)
    // swojego konta nie usunie ani nie zdegraduje, wiec zawsze zostaje jakis admin
    if (name === me.name) throw new Refused('Swoje hasło zmienisz w Moim koncie')
    if (req.method === 'DELETE') { saveUsers(users().filter(u => u.name !== name)); dropSessions(name); log('usunął użytkownika ' + name); return json(res, 200) }
    if (post) {
      const data = await body(req)
      const role = data.role || target.role
      const changed = { ...target, ...(data.password ? makeUser(name, data.password, role) : { role: role === 'admin' ? 'admin' : 'mod' }), ...cleanAccess(data) }
      if (typeof data.suspended === 'boolean') changed.suspended = data.suspended
      saveUsers(users().map(u => u.name === name ? changed : u)); dropSessions(name); log('zmienił użytkownika ' + name)
      return json(res, 200)
    }
  }

  if (route === '/api/journal') {
    admin()
    let lines = []
    const user = url.searchParams.get('user')
    try { lines = fs.readFileSync(JOURNAL, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(l => !user || l.who === user).slice(-200).reverse() } catch (e) { if (e.code !== 'ENOENT') throw e }
    return json(res, 200, { entries: lines })
  }

  m = /^\/api\/servers\/([^/]+)\/([a-z]+)(?:\/(.*))?$/.exec(route)
  if (!m || !validName(m[1]) || !list().includes(m[1]) || !sees(m[1])) throw new Refused('Nie ma takiego serwera', 404)
  const [, id, what, rest = ''] = m
  const s = get(id)

  if (what === 'stats') return json(res, 200, { stats: s.stats || [] })
  if (what === 'console' && !post) {
    const since = Number(url.searchParams.get('time')) || 0
    return json(res, 200, { epoch: s.seq, logs: s.lines.filter(l => l[0] > since).map(l => l[1]).join('') })
  }
  if (what === 'console') {
    need('console')
    if (!s.proc) throw new Refused('Serwer jest wyłączony')
    const text = await read(req)
    print(s, `> ${text}\n`); send(id, text); log(`${id}: komenda ${text.slice(0, 100)}`)
    return json(res, 200)
  }
  if (post && ['start', 'stop', 'restart', 'kill'].includes(what)) {
    need('power')
    power(id, what); log(`${id}: ${what}`)
    return json(res, 200)
  }

  if (what === 'players' && !post) {
    need('players')
    const names = file => { try { return readJson(path.join(dirOf(id), file), []).map(x => x.name).filter(Boolean) } catch { return [] } }
    return json(res, 200, { history: readJson(HISTORY, {})[id] || {}, whitelist: names('whitelist.json'), ops: names('ops.json'), banned: names('banned-players.json'), notes: readData('notatki.json', {}) })
  }
  if (post && what === 'players') {
    const { action, name, text, minutes } = await body(req)
    const commands = { survival: 'gamemode survival', creative: 'gamemode creative', spectator: 'gamemode spectator', msg: 'msg', kick: 'kick', ban: 'ban', pardon: 'pardon', op: 'op', deop: 'deop', allow: 'whitelist add', disallow: 'whitelist remove' }
    if (!Object.hasOwn(commands, action) || !/^[A-Za-z0-9_.]{1,17}$/.test(name || '')) throw new Refused('Złe dane')
    if (['op', 'deop', 'survival', 'creative', 'spectator'].includes(action)) admin(); else need('players')
    const extra = action === 'msg' ? String(text || '').trim().slice(0, 200) : ''
    if (action === 'msg' && !extra) throw new Refused('Pusta wiadomość')
    // przy wylaczonym serwerze odbanowanie to usuniecie wpisu z pliku
    if (!s.proc && action === 'pardon') {
      writeData('kary.json', readData('kary.json', []).filter(b => !(b.server === id && b.name.toLowerCase() === name.toLowerCase())))
      const file = path.join(dirOf(id), 'banned-players.json')
      fs.writeFileSync(file, JSON.stringify(readJson(file, []).filter(b => String(b.name).toLowerCase() !== name.toLowerCase()), null, 2))
      log(`${id}: pardon ${name}`)
      return json(res, 200)
    }
    if (!s.proc) throw new Refused('Serwer jest wyłączony')
    const reason = action === 'ban' ? String(text || '').trim().slice(0, 200) : extra
    const command = `${commands[action]} ${name}${reason ? ' ' + reason : ''}`
    if (action === 'ban' || action === 'pardon') {
      const others = readData('kary.json', []).filter(b => !(b.server === id && b.name.toLowerCase() === name.toLowerCase()))
      const length = action === 'ban' ? Math.max(0, Math.min(525600, Math.round(Number(minutes)) || 0)) : 0
      writeData('kary.json', length ? [...others, { server: id, name, until: Date.now() + length * 60e3 }] : others)
    }
    send(id, command); log(`${id}: ${command}`)
    return json(res, 200)
  }
  if (post && what === 'backup') { need('backups'); log(`${id}: backup`); await backup(id); return json(res, 200) }
  if (post && what === 'install') { admin(); log(`${id}: instalacja`); await install(id); return json(res, 200) }
  if (post && what === 'delete') { admin(); trash(id); log(`${id}: usunięty do kosza`); return json(res, 200) }
  if (post && what === 'reset') {
    admin(); offline(id)
    const level = /^level-name=(.*)$/m.exec(readText(path.join(dirOf(id), 'server.properties')))?.[1].trim() || 'world'
    if (!validName(level)) throw new Refused('Dziwna nazwa świata w server.properties, usuń go ręcznie w Plikach')
    const worlds = [level, level + '_nether', level + '_the_end'].filter(w => fs.existsSync(path.join(dirOf(id), w)))
    if (!worlds.length) throw new Refused('Ten serwer nie ma jeszcze świata')
    await backup(id)
    for (const w of worlds) fs.rmSync(path.join(dirOf(id), w), { recursive: true, force: true })
    log(`${id}: nowy świat (stary jest w backupie)`)
    return json(res, 200)
  }
  if (post && what === 'update') {
    admin()
    const { version } = await body(req)
    if (version && !/^[A-Za-z0-9._-]{1,30}$/.test(version)) throw new Refused('Zła wersja')
    if (version && !PRESETS[config(id).preset]?.jar) throw new Refused('Ten serwer nie ma presetu')
    saveConfig(id, { ...config(id), update: version || undefined }); log(`${id}: ${version ? 'aktualizacja do ' + version + ', gdy pusty' : 'aktualizacja anulowana'}`)
    return json(res, 200)
  }
  if (what === 'search' && !post) {
    need('files')
    const query = String(url.searchParams.get('q') || '').toLowerCase()
    if (query.length < 2) throw new Refused('Wpisz co najmniej 2 znaki')
    const hits = []
    for (const entry of fs.readdirSync(dirOf(id), { recursive: true, withFileTypes: true })) {
      if (hits.length >= 200) break
      if (!entry.isFile() || !/\.(ya?ml|properties|json|toml|txt|conf|cfg|log|sk)$/i.test(entry.name)) continue
      const full = path.join(entry.parentPath || entry.path, entry.name)
      if (fs.statSync(full).size > 1e6) continue
      for (const [i, line] of fs.readFileSync(full, 'utf8').split('\n').entries()) {
        if (hits.length < 200 && line.toLowerCase().includes(query)) hits.push({ file: path.relative(dirOf(id), full).split(path.sep).join('/'), line: i + 1, text: line.trim().slice(0, 200) })
      }
    }
    return json(res, 200, { hits })
  }
  if (post && what === 'note') {
    need('players')
    const { name, text } = await body(req)
    if (!/^[A-Za-z0-9_.]{1,17}$/.test(name || '')) throw new Refused('Złe dane')
    const notes = readData('notatki.json', {}), key = name.toLowerCase(), value = String(text || '').trim().slice(0, 500)
    if (value) notes[key] = { text: value, by: me.name, at: Date.now() }; else delete notes[key]
    writeData('notatki.json', notes); log(`notatka o ${name}`)
    return json(res, 200)
  }
  if (post && what === 'clone') {
    admin(); offline(id)
    const { name, port } = await body(req)
    if (!validName(name) || fs.existsSync(dirOf(name))) throw new Refused('Zła albo zajęta nazwa')
    await exclusive(id, 'kopiowanie', () => fs.promises.cp(dirOf(id), dirOf(name), { recursive: true, filter: from => path.basename(from) !== 'session.lock' }))
    saveConfig(name, { ...config(name), autostart: false, proxy: undefined, network: undefined })
    if (port && config(name).preset !== 'velocity') saveProperties(name, { 'server-port': String(Number(port)) })
    log(`${id}: kopia jako ${name}`)
    return json(res, 200)
  }
  if (what === 'config' || what === 'settings') need('settings')
  if (what === 'file') need('files')
  if (what === 'config') {
    if (!post) {
      const file = url.searchParams.get('file')
      return json(res, 200, file ? { fields: readConfig(id, file, me.role === 'admin') } : { files: configFiles(id) })
    }
    const { file, changes } = await body(req)
    writeConfig(id, file, changes || {}, me.role === 'admin'); log(`${id}: config ${file}`)
    return json(res, 200)
  }
  if (post && what === 'settings') {
    const { ram, java, version, autostart, autorestart, backupAt, restartAt, keep, every, commands, quick, welcome } = await body(req)
    for (const t of [backupAt, restartAt]) if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Refused('Godzina w formacie 04:00')
    if (!/^\d{1,3}[MG]$/.test(ram)) throw new Refused('RAM np. 2G albo 512M')
    if (version && !/^[A-Za-z0-9._-]{1,30}$/.test(version)) throw new Refused('Zła wersja')
    const cfg = config(id)
    // sciezka do javy to dowolny program na komputerze, wiec tylko admin
    const javaPath = me.role === 'admin' ? java || undefined : cfg.java
    // komendy z harmonogramu to to samo co konsola
    const timed = mine.perms.includes('console') && commands !== undefined
      ? { every: Math.max(0, Math.min(1440, Math.round(Number(every)) || 0)), commands: String(commands).replace(/\r/g, '').slice(0, 2000) } : {}
    if (mine.perms.includes('console') && quick !== undefined) timed.quick = String(quick).replace(/\r/g, '').slice(0, 1000)
    if (mine.perms.includes('console') && welcome !== undefined) timed.welcome = String(welcome).replace(/[\r\n]+/g, ' ').trim().slice(0, 200)
    saveConfig(id, { ...cfg, ...timed, ram, java: javaPath, version, autostart: !!autostart, autorestart: !!autorestart, backupAt: backupAt || undefined, restartAt: restartAt || undefined, keep: Math.max(1, Math.min(100, Number(keep) || 7)) })
    log(`${id}: ustawienia`)
    return json(res, 200)
  }
  if (what === 'file') {
    const { base, full } = inside(id, decode(rest))
    if (req.method === 'GET') {
      if (!fs.statSync(full).isDirectory()) return download_(res, full, path.basename(full))
      return json(res, 200, fs.readdirSync(full, { withFileTypes: true }).map(d => {
        let size = 0
        if (d.isFile()) size = fs.statSync(path.join(full, d.name)).size
        return { name: d.name, isFile: !d.isDirectory(), size }
      }))
    }
    if (full === base) throw new Refused('Brak nazwy pliku')
    if (post && url.searchParams.has('move')) {
      const target = inside(id, url.searchParams.get('move')).full
      if (target === base || fs.existsSync(target)) throw new Refused('Taka nazwa już istnieje')
      fs.renameSync(full, target); log(`${id}: przeniósł ${decode(rest)} na ${url.searchParams.get('move')}`)
      return json(res, 200)
    }
    if (post && url.searchParams.has('unpack')) {
      if (!/\.(zip|tar\.gz|tgz)$/i.test(full)) throw new Refused('Rozpakuję tylko .zip i .tar.gz')
      // zip czyta tylko tar z Windowsa, nie ten z Gita
      const program = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : full.toLowerCase().endsWith('.zip') ? 'unzip' : 'tar'
      await exclusive(id, 'rozpakowywanie', () => new Promise((resolve, reject) => execFile(program, program === 'unzip' ? ['-o', path.basename(full)] : ['-xf', path.basename(full)], { cwd: path.dirname(full) }, (e, out, err) => e ? reject(new Refused('Nie mogę rozpakować: ' + String(err).trim().split('\n').pop())) : resolve())))
      log(`${id}: rozpakował ${decode(rest)}`)
      return json(res, 200)
    }
    if (post) { fs.mkdirSync(full); log(`${id}: folder ${decode(rest)}`); return json(res, 200) }
    if (req.method === 'PUT') {
      // najpierw do pliku obok, zeby przerwane wgrywanie nie zepsulo starego
      const temp = full + '.wgrywanie'
      const out = fs.createWriteStream(temp)
      req.pipe(out)
      req.on('aborted', () => { out.destroy(); fs.rm(temp, { force: true }, () => {}) })
      out.on('finish', () => { try { fs.renameSync(temp, full); log(`${id}: zapisał ${decode(rest)}`); json(res, 200) } catch (e) { json(res, 500, { error: { msg: e.message } }) } })
      out.on('error', e => json(res, 500, { error: { msg: e.message } }))
      return
    }
    if (req.method === 'DELETE') {
      if (fs.statSync(full).isDirectory()) fs.rmSync(full, { recursive: true })
      else fs.unlinkSync(full)
      log(`${id}: usunął ${decode(rest)}`)
      return json(res, 200)
    }
  }
  throw new Refused('Nieznane polecenie', 404)
}

const serve = (req, res) => handle(req, res).catch(e => {
  if (!res.headersSent) json(res, e.code_ || 400, { error: { msg: e.code === 'ENOENT' ? 'Nie ma takiego pliku' : e.message } })
})
// wejscie z internetu: szyfrowane, na osobnym porcie, tylko gdy w dane sa klucz i certyfikat
const [tlsKey, tlsCert] = ['https.key', 'https.cert'].map(f => path.join(DATA, f))
if (fs.existsSync(tlsKey) && fs.existsSync(tlsCert)) {
  const secure = https.createServer({ key: fs.readFileSync(tlsKey), cert: fs.readFileSync(tlsCert) }, serve)
  secure.requestTimeout = 0
  secure.listen(Number(process.env.HTTPS_PORT || 8443), () => console.log('Z internetu: https://<twoj adres>:' + secure.address().port))
}
const server = http.createServer(serve)
server.requestTimeout = 0 // duze pliki i backupy trwaja
server.listen(PORT, () => {
  console.log('Panel: http://localhost:' + PORT)
  for (const i of Object.values(os.networkInterfaces()).flat()) {
    if (i.family === 'IPv4' && !i.internal) console.log('W sieci domowej: http://' + i.address + ':' + PORT)
  }
  console.log('Serwery: ' + ROOT)
  if (!users().length) console.log('Zaloz konto: http://localhost:' + PORT)
  for (const id of list()) if (config(id).autostart) try { start(id) } catch (e) { print(get(id), `[panel] ${e.message}\n`) }
})

// zamkniecie panelu najpierw ladnie zatrzymuje serwery, zeby swiat sie zapisal
function shutdown() {
  for (const id of state.keys()) stopServer(id)
  const wait = setInterval(() => { if (![...state.values()].some(s => s.proc)) process.exit(0) }, 500)
  setTimeout(() => { clearInterval(wait); process.exit(0) }, 60e3)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
