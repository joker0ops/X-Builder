export type Policy = (path: string) => boolean

const privateName = /(?:^|[._ -])(?:secrets?|credentials?|tokens?|access[_-]?tokens?|auth[_-]?tokens?|passwords?|passwds?|private[_-]?keys?|api[_-]?keys?|service[_-]?account|id_(?:rsa|dsa|ed25519|ecdsa))(?:$|[._ -])/i
const hardExcluded = /^(?:\.git|\.hg|\.svn|\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.gitconfig|\.docker|\.kube|\.env.*|\.cache|\.xb-.*\.part)$/i
const skipped = /^(?:node_modules|vendor|\.venv|__pycache__|dist|build|target|coverage|out|\.next|\.nuxt|\.gradle|\.idea|\.vscode)$/i
const binary = /\.(?:pem|key|ppk|jks|p12|pfx|der|crt|cer|kdbx|exe|com|dll|bin|o|obj|so|dylib|wasm|class|db|sqlite\d*|zip|rar|jar|7z|tar|gz|bz2|xz|pdf|docx?|xlsx?|pptx?|png|gif|jpe?g|avif|webp|bmp|ico|tiff?|woff2?|ttf|mp[34]|wav|mov|avi|mkv|webm)$/i

export function validName(path: string) {
  if (!path || path.length > 4096 || /[\\:\x00-\x1f\x7f<>"|?*]/.test(path)) return false
  return path.split('/').every(part => part && !/[ .]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:\.|$)/i.test(part))
}

function publicName(path: string) {
  if (!validName(path)) return false
  for (const [index, part] of path.split('/').entries()) {
    if (part.toLowerCase() === '.xbuilder' &&
        (index || !(path.startsWith('.xbuilder/docs/') || path === '.xbuilder/glossary.xtable'))) return false
    if (hardExcluded.test(part) || privateName.test(part) || skipped.test(part) || binary.test(part)) return false
  }
  return true
}

// Greedy wildcard matching with a single retry position. No user-supplied
// regular expressions or exponential expansion of repeated wildcards.
function match(pattern: string[], value: string[], star: string, equal: (p: string, v: string) => boolean) {
  let p = 0, v = 0, retry = -1, start = 0
  while (v < value.length) {
    if (pattern[p] === star) {
      retry = p++
      start = v
    } else if (p < pattern.length && equal(pattern[p], value[v])) {
      p++
      v++
    } else if (retry >= 0) {
      p = retry + 1
      v = ++start
    } else return false
  }
  while (pattern[p] === star) p++
  return p === pattern.length
}

function segment(pattern: string, name: string) {
  if (!/[*?]/.test(pattern)) return pattern === name
  return match([...pattern], [...name], '*', (token, c) => token === '?' || token === c)
}

function parseLine(line: string, number: number) {
  let raw = line.trimEnd()
  if (!raw || raw.startsWith('#')) return
  const include = raw.startsWith('!')
  if (include) raw = raw.slice(1)
  const directory = raw.endsWith('/')
  if (directory) raw = raw.slice(0, -1)
  const rooted = raw.includes('/')
  if (raw.startsWith('/')) raw = raw.slice(1)
  const parts = raw.split('/')
  if (raw.length > 4096 || /[\\:\[\]\x00-\x1f\x7f]/.test(raw) ||
      parts.some(part => !part || part === '..' || part === '.')) {
    throw Error('.readignore 第 ' + number + ' 行无效，请检查相对路径、字符类或转义。')
  }
  // "docs/**" addresses descendants, not the directory "docs" itself.
  if (parts.length > 1 && parts.at(-1) === '**') parts.push('*')
  return { include, directory, rooted, parts }
}

export function parseRules(source: string): Policy {
  const rules = source.split(/\r\n?|\n/).map((line, i) => parseLine(line, i + 1)).filter(r => !!r)
  return path => {
    if (!publicName(path)) return false
    const parts = path.split('/')
    // Evaluate each parent independently. A later child exception cannot
    // restore access to the contents of an excluded directory.
    const prefix: string[] = []
    for (const part of parts) {
      prefix.push(part)
      let allowed = true
      for (const rule of rules) {
        if (rule.directory && prefix.length === parts.length) continue
        const matches = rule.rooted ? match(rule.parts, prefix, '**', segment) : segment(rule.parts[0], part)
        if (matches) allowed = rule.include
      }
      if (!allowed) return false
    }
    return true
  }
}
