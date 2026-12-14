// Generate a local HTML approximation from the actual production Flex builder.
// Does not contact Supabase or LINE. JSON output can also be opened in LINE's Flex simulator.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = path.join(root, 'out', 'calendar-digest')
const cache = new Map()
function loadSource(file) {
  if (cache.has(file)) return cache.get(file).exports
  const compiled = { exports: {} }
  cache.set(file, compiled)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const localRequire = (name) => {
    const resolved = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name)
    if (!resolved.startsWith(root + path.sep)) throw new Error('Preview source must remain inside the project')
    return loadSource(resolved + '.ts')
  }
  new Function('require', 'module', 'exports', code)(localRequire, compiled, compiled.exports)
  return compiled.exports
}
const { buildGroupDigest } = loadSource(path.join(root, 'lib', 'calendar', 'group-digest.ts'))
const day = (entries) => [{ date: '2026-12-15', isOffDay: false, holidayName: null, entries }]
const entry = (typeName, iconKey, colorKey, userName, title = null) => ({ typeName, iconKey, colorKey, userName, title, kind: 'duty', sortOrder: 1, dayPart: 'full' })
const digest = buildGroupDigest('2026-12-14', [
  { calendarId: 'team', calendarName: 'ปฏิทินทีม', calendarUrl: 'https://example.test/calendar?view=week&date=2026-12-15', days: day([entry('OT CD4', 'clipboard', 'green', 'Somrat M.')]) },
  { calendarId: 'run', calendarName: 'NIPT RUN', calendarUrl: 'https://example.test/calendar?cal=run&view=week&date=2026-12-15', days: day([entry('EXT 1', 'test-tube', 'green', null, 'Run 14.1'), entry('LIB 1', 'clock', 'violet', null, 'Run 14.1')]) },
])
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const space = { none: 0, xs: 2, sm: 4, md: 8, lg: 16, xl: 20, xxl: 24 }
const size = { xs: 12, sm: 14, md: 16, lg: 20 }
function render(node) {
  const style = []
  if (node.margin) style.push(`margin-top:${space[node.margin]}px`)
  if (node.paddingAll) style.push(`padding:${node.paddingAll}`)
  if (node.paddingStart) style.push(`padding-left:${node.paddingStart}`)
  if (node.backgroundColor) style.push(`background:${node.backgroundColor}`)
  if (node.color) style.push(`color:${node.color}`)
  if (node.flex !== undefined) style.push(`flex:${node.flex} ${node.flex ? 1 : 0} auto`)
  if (node.type === 'text') {
    style.push(`font-size:${size[node.size] || 14}px`, `font-weight:${node.weight === 'bold' ? 700 : 400}`, `white-space:${node.wrap ? 'normal' : 'nowrap'}`, 'min-width:0;overflow-wrap:anywhere')
    return `<div style="${style.join(';')}">${escape(node.text)}</div>`
  }
  if (node.type === 'separator') return `<div style="${style.join(';')};border-top:1px solid ${node.color}"></div>`
  if (node.type === 'button') return `<a href="${escape(node.action.uri)}" style="${style.join(';')};background:${node.color};color:white;display:block;text-align:center;border-radius:8px;padding:7px 8px;text-decoration:none;font-size:16px">${escape(node.action.label)}</a>`
  if (node.type === 'box') {
    style.push('display:flex', `flex-direction:${node.layout === 'baseline' ? 'row' : 'column'}`, `gap:${space[node.spacing] || 0}px`)
    if (node.layout === 'baseline') style.push('align-items:baseline')
    return `<div style="${style.join(';')}">${node.contents.map(render).join('')}</div>`
  }
  return ''
}
const bubble = digest.flex.contents
const fontFile = path.join(root, 'node_modules/@fontsource/noto-sans-thai/files/noto-sans-thai-thai-400-normal.woff2')
const font = fs.existsSync(fontFile) ? `@font-face{font-family:Thai;src:url(data:font/woff2;base64,${fs.readFileSync(fontFile).toString('base64')})}` : ''
const html = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Calendar digest — actual Flex payload preview</title><style>${font}*{box-sizing:border-box}body{margin:0;background:#111b1b;font-family:Thai,"Segoe UI",sans-serif;line-height:1.5;color:#173d50}.preview{width:min(100%,420px);margin:auto;padding:24px 18px}.sender{color:#bbc6c6;font-size:12px;margin:0 0 8px 8px}.bubble{background:white;border-radius:20px;overflow:hidden}.time{text-align:right;color:#a4afaf;font-size:11px;margin-top:5px}.note{color:#b8c9c9;font-size:11px;margin-top:18px;text-align:center}</style><main class="preview"><p class="sender">น้องเบคล่อน from 'Molecular-CBH'</p><article class="bubble">${render(bubble.header)}${render(bubble.body)}${bubble.footer ? render(bubble.footer) : ''}</article><div class="time">15:30</div><p class="note">Preview จาก Flex JSON จริง · การจัดฟอนต์อาจต่างจาก LINE</p></main></html>`
fs.mkdirSync(output, { recursive: true })
fs.writeFileSync(path.join(output, 'preview.html'), html)
fs.writeFileSync(path.join(output, 'flex.json'), JSON.stringify(digest.flex, null, 2))
console.log(output)
