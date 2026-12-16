// Laczenie serwerow przez Velocity (przekazywanie "modern"): tresc velocity.toml i paper-global.yml.

const serverLines = servers => [...servers.map(s => `${s.id} = "127.0.0.1:${s.port}"`), `try = [${servers.map(s => `"${s.id}"`).join(', ')}]`]

// istniejacy plik: podmienia tylko to, co dotyczy sieci; bez pliku pisze nowy
function velocityToml(text, { name = 'McPanel', port, servers, online }) {
  if (!text) {
    return ['config-version = "2.7"', `bind = "0.0.0.0:${port}"`, `motd = "<#f2dfa4>${name}"`, 'show-max-players = 500', `online-mode = ${online}`,
      'player-info-forwarding-mode = "modern"', 'forwarding-secret-file = "forwarding.secret"', '', '[servers]', ...serverLines(servers), '', '[forced-hosts]', '', '[advanced]', '', '[query]', 'enabled = false', ''].join('\n')
  }
  let out = text.replace(/\r\n/g, '\n')
  const set = (key, value) => {
    const line = new RegExp(`^${key}\\s*=.*$`, 'm')
    out = line.test(out) ? out.replace(line, `${key} = ${value}`) : `${key} = ${value}\n` + out
  }
  set('online-mode', online)
  set('player-info-forwarding-mode', '"modern"')
  set('forwarding-secret-file', '"forwarding.secret"')
  const block = `[servers]\n${serverLines(servers).join('\n')}\n\n`
  const section = /^\[servers\]\n[\s\S]*?(?=^\[(?!.*=)[^\]\n]*\]\s*$|(?![\s\S]))/m
  out = section.test(out) ? out.replace(section, block) : out + '\n' + block
  // forced-hosts wskazujace na odlaczony serwer nie pozwolilyby Velocity wystartowac
  const names = new Set(servers.map(s => s.id))
  return out.replace(/(^\[forced-hosts\]\n)([\s\S]*?)(?=^\[|(?![\s\S]))/m, (all, head, body) =>
    head + body.split('\n').filter(l => !/^\s*"[^"]+"\s*=/.test(l) || [...l.split('=')[1].matchAll(/"([^"]+)"/g)].every(m => names.has(m[1]))).join('\n'))
}

function paperGlobal(text, { enabled, online, secret }) {
  const block = `  velocity:\n    enabled: ${enabled}\n    online-mode: ${online}\n    secret: '${secret}'\n`
  let out = (text || '').replace(/\r\n/g, '\n')
  if (out && !out.endsWith('\n')) out += '\n'
  if (/^proxies:[ \t]*$/m.test(out)) {
    const current = /^  velocity:[ \t]*\n(?:    .*\n)*/m
    return current.test(out) ? out.replace(current, () => block) : out.replace(/^proxies:[ \t]*\n/m, () => 'proxies:\n' + block)
  }
  return out + 'proxies:\n' + block
}

module.exports = { velocityToml, paperGlobal }
