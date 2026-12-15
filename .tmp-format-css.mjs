import fs from 'fs'
import postcss from 'postcss'

const css = fs.readFileSync(process.argv[2], 'utf8')
const root = postcss.parse(css)

function fmtRule(rule, indent = '') {
  const sel = rule.selector
    .split(',')
    .map((s) => s.trim())
    .join(',\n' + indent)
  const lines = [`${indent}${sel} {`]
  rule.each((decl) => {
    if (decl.type !== 'decl') return
    lines.push(`${indent}  ${decl.prop}: ${decl.value};`)
  })
  lines.push(`${indent}}`)
  return lines.join('\n')
}

function fmtKeyframes(at) {
  const lines = [`@keyframes ${at.params} {`]
  at.each((step) => {
    if (step.type !== 'rule') return
    lines.push(fmtRule(step, '  '))
  })
  lines.push('}')
  return lines.join('\n')
}

const matchRule = (node, prefix) =>
  node.type === 'rule' && new RegExp(`\\.${prefix}-`).test(node.selector)
const matchKeyframes = (node, prefix) =>
  node.type === 'atrule' && node.name === 'keyframes' && node.params.startsWith(`${prefix}-`)

for (const prefix of ['home', 'links']) {
  const chunks = []
  root.each((node) => {
    if (matchRule(node, prefix)) {
      chunks.push(fmtRule(node))
      return
    }
    if (matchKeyframes(node, prefix)) {
      chunks.push(fmtKeyframes(node))
      return
    }
    if (node.type === 'atrule' && node.name === 'media') {
      const inner = []
      node.each((child) => {
        if (matchRule(child, prefix)) inner.push(fmtRule(child, '  '))
        if (matchKeyframes(child, prefix)) inner.push(fmtKeyframes(child))
      })
      if (inner.length) chunks.push(`@media ${node.params} {\n${inner.join('\n\n')}\n}`)
    }
  })
  fs.writeFileSync(process.argv[3] + `/${prefix}.css`, chunks.join('\n\n') + '\n')
  console.log(prefix, chunks.length)
}
