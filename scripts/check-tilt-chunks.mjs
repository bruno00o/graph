import { readFileSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'

const dist = resolve(import.meta.dirname, '../dist')

function closure(entry) {
  const seen = new Set()
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.pop()
    if (seen.has(file)) continue
    seen.add(file)
    let source
    try {
      source = readFileSync(join(dist, file), 'utf8')
    } catch {
      continue
    }
    const patterns = [
      /\bfrom\s*["']([^"']+)["']/g,
      /\bimport\s*["']([^"']+)["']/g,
      /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    ]
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) {
        const specifier = match[1]
        if (specifier?.startsWith('.')) {
          queue.push(normalize(join(dirname(file), specifier)))
        }
      }
    }
  }
  return [...seen].sort()
}

function tiltSources(file) {
  try {
    const map = JSON.parse(readFileSync(join(dist, `${file}.map`), 'utf8'))
    return map.sources.filter((source) => source.replaceAll('\\', '/').includes('/src/tilt/'))
  } catch {
    return []
  }
}

const main = closure('index.js')
const tilt = closure('tilt.js')
const leaked = main.filter((file) => file === 'tilt.js' || tiltSources(file).length > 0)
if (leaked.length > 0) {
  throw new Error(`main entry reaches tilt modules: ${leaked.join(', ')}`)
}
if (!tilt.includes('tilt.js') || !tilt.some((file) => tiltSources(file).length > 0)) {
  throw new Error('tilt entry does not contain its implementation')
}
console.log(`main closure: ${main.length} chunks, no src/tilt module`)
console.log(`tilt closure: ${tilt.length} chunks, implementation present`)
