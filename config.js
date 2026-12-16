// Czytanie i zapisywanie configow (properties, yml, toml) pole po polu.
// Zapis podmienia tylko zmienione wartosci, komentarze i uklad pliku zostaja.

// server.properties: [domyslna, opis, grupa, opcje]; domyslna null = pokazuj tylko gdy jest w pliku
const BOOL = ['true', 'false']
const KNOWN = {
  'motd': ['A Minecraft Server', 'Opis na liście serwerów', 'Ogólne'],
  'max-players': ['20', 'Maksymalna liczba graczy', 'Ogólne'],
  'gamemode': ['survival', 'Tryb gry', 'Rozgrywka', ['survival', 'creative', 'adventure', 'spectator']],
  'force-gamemode': ['false', 'Wymuszaj tryb gry przy wejściu', 'Rozgrywka', BOOL],
  'difficulty': ['easy', 'Trudność', 'Rozgrywka', ['peaceful', 'easy', 'normal', 'hard']],
  'hardcore': ['false', 'Hardcore', 'Rozgrywka', BOOL],
  'pvp': [null, 'PvP', 'Rozgrywka', BOOL],
  'enable-command-block': [null, 'Bloki poleceń', 'Rozgrywka', BOOL],
  'allow-nether': [null, 'Nether', 'Rozgrywka', BOOL],
  'allow-flight': ['false', 'Pozwalaj latać (nie kickuje)', 'Rozgrywka', BOOL],
  'spawn-protection': ['16', 'Ochrona spawnu (bloki)', 'Rozgrywka'],
  'player-idle-timeout': ['0', 'Kick za bezczynność po (minuty, 0 = nigdy)', 'Rozgrywka'],
  'level-name': ['world', 'Folder świata', 'Świat'],
  'level-seed': ['', 'Seed nowego świata', 'Świat'],
  'level-type': ['minecraft:normal', 'Typ świata', 'Świat', ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified']],
  'generate-structures': ['true', 'Wioski i inne struktury', 'Świat', BOOL],
  'max-world-size': ['29999984', 'Promień świata', 'Świat'],
  'white-list': ['false', 'Biała lista', 'Dostęp', BOOL],
  'enforce-whitelist': ['false', 'Wyrzucaj spoza białej listy od razu', 'Dostęp', BOOL],
  'online-mode': ['true', 'Tylko konta premium', 'Dostęp', BOOL],
  'enforce-secure-profile': ['true', 'Wymagaj podpisanego czatu', 'Dostęp', BOOL],
  'op-permission-level': ['4', 'Poziom uprawnień opa', 'Dostęp', ['1', '2', '3', '4']],
  'hide-online-players': ['false', 'Ukryj listę graczy w pingu', 'Dostęp', BOOL],
  'view-distance': ['10', 'Zasięg widzenia (chunki)', 'Wydajność'],
  'simulation-distance': ['10', 'Zasięg symulacji (chunki)', 'Wydajność'],
  'entity-broadcast-range-percentage': ['100', 'Zasięg widoczności mobów (%)', 'Wydajność'],
  'network-compression-threshold': ['256', 'Kompresja od (bajty)', 'Wydajność'],
  'sync-chunk-writes': ['true', 'Bezpieczny zapis chunków', 'Wydajność', BOOL],
  'server-port': ['25565', 'Port', 'Sieć'],
  'server-ip': ['', 'Adres nasłuchu (puste = wszystkie)', 'Sieć'],
  'enable-status': ['true', 'Widoczny na liście serwerów', 'Sieć', BOOL],
  'enable-query': ['false', 'Protokół query', 'Sieć', BOOL],
  'enable-rcon': ['false', 'RCON', 'Sieć', BOOL],
  'resource-pack': ['', 'Adres paczki tekstur', 'Paczka tekstur'],
  'require-resource-pack': ['false', 'Wymagaj paczki tekstur', 'Paczka tekstur', BOOL]
}

const NUMBER = /^-?\d+(\.\d+)?$/

// znajduje koniec wartosci, zeby nie zjesc komentarza za nia
function splitValue(rest) {
  const quoted = /^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")(.*)$/.exec(rest)
  if (quoted) return [quoted[1], quoted[2]]
  const at = rest.search(/\s+#/)
  return at < 0 ? [rest.trimEnd(), ''] : [rest.slice(0, at), rest.slice(at)]
}
function unquote(raw) {
  if (raw.startsWith("'")) return raw.slice(1, -1).replace(/''/g, "'")
  if (raw.startsWith('"')) { try { return JSON.parse(raw) } catch { return raw.slice(1, -1) } }
  return raw
}

// zwraca pola: {key, name, group, value, type, comment, line, start, raw, tail}
function parse(text, format) {
  const lines = text.split('\n').map(l => l.replace(/\r$/, ''))
  const fields = [], stack = []
  let comment = [], skip = -1, open = false, section = ''
  const add = (line, path, start, rest) => {
    const [raw, tail] = format === 'properties' ? [rest, ''] : splitValue(rest)
    const value = format === 'properties' ? raw : unquote(raw)
    const plain = !/^['"]/.test(raw)
    const type = plain && (value === 'true' || value === 'false') ? 'bool' : plain && NUMBER.test(value) ? 'number' : 'text'
    fields.push({ key: path.join(' / '), name: path[path.length - 1], group: path.slice(0, -1).join(' / '), value, type, comment: comment.join(' '), line, start, raw, tail })
  }
  lines.forEach((line, i) => {
    const trimmed = line.trim(), indent = line.length - line.trimStart().length
    if (open) { if (/\]\s*(#.*)?$/.test(trimmed)) open = false; return }
    if (!trimmed) { comment = []; return }
    if (trimmed.startsWith('#') || (format === 'properties' && trimmed.startsWith('!'))) { comment.push(trimmed.replace(/^[#!]+\s?/, '')); return }
    if (format === 'properties') {
      const m = /^([^=]+?)\s*=(.*)$/.exec(line)
      if (m) add(i, [m[1].trim()], line.length - m[2].length, m[2])
    } else if (format === 'toml') {
      const head = /^\[([^\]]+)\]/.exec(trimmed)
      if (head) section = head[1]
      else {
        const m = /^(\s*("[^"]*"|[A-Za-z0-9_.-]+)\s*=\s*)(.*)$/.exec(line)
        if (m && /^[[{]/.test(m[3])) open = m[3].startsWith('[') && !/\]\s*(#.*)?$/.test(m[3])
        else if (m && m[3]) add(i, section ? [section, unquote(m[2])] : [unquote(m[2])], m[1].length, m[3])
      }
    } else {
      // listy i teksty wielolinijkowe zostaja do edycji w Plikach
      if (skip >= 0 && (indent > skip || (indent === skip && trimmed.startsWith('-')))) return
      skip = -1
      if (trimmed.startsWith('-')) { skip = indent; comment = []; return }
      const m = /^(\s*('(?:[^']|'')*'|"[^"]*"|[^\s'"].*?)\s*:)(\s+(.*))?$/.exec(line)
      if (m) {
        while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
        const name = unquote(m[2]), rest = m[4] || ''
        const path = [...stack.map(s => s.name), name]
        if (!rest || rest.startsWith('#') || rest.startsWith('&')) stack.push({ indent, name })
        else if (/^[|>]/.test(rest)) skip = indent
        else if (!/^[[{*]/.test(rest)) add(i, path, line.length - rest.length, rest)
      }
    }
    comment = []
  })
  return fields
}

function encode(value, field, format) {
  if (/[\r\n]/.test(value)) throw new Error('Wartość w jednej linii: ' + field.name)
  if (format === 'properties') return value
  if ((field.type === 'bool' && (value === 'true' || value === 'false')) || (field.type === 'number' && NUMBER.test(value))) return value
  if (format === 'toml') return JSON.stringify(value)
  if (field.raw.startsWith('"')) return JSON.stringify(value)
  const plain = !field.raw.startsWith("'") && !/^[\s\-?:,[\]{}#&*!|>'"%@`]|: |\s#|:$|\s$/.test(value) && value !== '' && !NUMBER.test(value) && !/^(true|false|null|yes|no|on|off|~)$/i.test(value)
  return plain ? value : `'${value.replace(/'/g, "''")}'`
}

// changes: {klucz: nowa wartosc}; w properties brakujace klucze sa dopisywane
function apply(text, format, changes) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const fields = parse(text, format)
  for (const [key, value] of Object.entries(changes)) {
    const field = fields.find(f => f.key === key)
    if (field && String(value) === field.value) continue
    if (field) lines[field.line] = lines[field.line].slice(0, field.start) + encode(String(value), field, format) + field.tail
    else if (format === 'properties' && /^[A-Za-z0-9_.-]+$/.test(key) && !/[\r\n]/.test(value)) {
      if (lines[lines.length - 1] === '') lines.pop()
      lines.push(`${key}=${value}`, '')
    } else throw new Error('Nie ma takiego pola: ' + key)
  }
  return lines.join(eol)
}

module.exports = { parse, apply, KNOWN }
