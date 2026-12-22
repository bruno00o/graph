import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseAst } from 'rolldown/parseAst'

const index = 'docs/content/docs/api/index.mdx'
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))

function exportedNames(file) {
  const names = []
  for (const node of parseAst(readFileSync(file, 'utf8'), { lang: 'dts' }).body) {
    if (node.type === 'ExportAllDeclaration') {
      if (node.exported) names.push(node.exported.name)
      else
        names.push(
          ...exportedNames(join(dirname(file), node.source.value.replace(/\.js$/, '.d.ts'))),
        )
    }
    if (node.type !== 'ExportNamedDeclaration') continue
    for (const specifier of node.specifiers) names.push(specifier.exported.name)
    const declaration = node.declaration
    if (!declaration) continue
    for (const item of declaration.declarations ?? [declaration]) names.push(item.id.name)
  }
  return names
}

function listedNames(page) {
  const sections = new Map()
  let listed
  for (const line of page.split('\n')) {
    if (line.startsWith('## ')) {
      listed = new Set()
      sections.set(line.slice(3).replaceAll('`', ''), listed)
    } else if (listed && line.startsWith('|')) {
      for (const [, name] of line.matchAll(/`([A-Za-z_$][\w$]*)`/g)) listed.add(name)
    }
  }
  return sections
}

const sections = listedNames(readFileSync(index, 'utf8'))
const problems = []
for (const [subpath, target] of Object.entries(manifest.exports)) {
  if (!target.types) continue
  const entry = manifest.name + subpath.slice(1)
  const exported = new Set(exportedNames(target.types))
  const listed = sections.get(entry) ?? new Set()
  for (const name of exported) if (!listed.has(name)) problems.push(`${entry}: ${name} is missing`)
  for (const name of listed)
    if (!exported.has(name)) problems.push(`${entry}: ${name} is not exported`)
}
if (problems.length > 0) {
  console.error(problems.join('\n'))
  console.error(`${index} does not match the exports of the package.`)
  process.exitCode = 1
} else {
  console.log('The API index lists every export of the package.')
}
