import fs from 'fs'
import postcss from 'postcss'

const live = postcss.parse(fs.readFileSync(process.argv[2], 'utf8'))
const out = []
live.walkRules((r) => {
  if (!/\.(home|links)-/.test(r.selector)) return
  const body = r.nodes.map((n) => `${n.prop}:${n.value}`).join(';')
  out.push(`${r.selector.replace(/\s+/g, ' ')}{${body}}`)
})
fs.writeFileSync(process.argv[3], out.join('\n'))
console.log(out.length)
