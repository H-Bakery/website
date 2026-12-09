import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BigDecimal } from '../../apps/bakery-api/src/services/pap-decimal.core.js'

function unsupported(detail) {
  throw new Error(`Nicht unterstütztes PAP-Konstrukt: ${detail}`)
}

function entities(text) {
  return text.replace(/&([^;]*);|&/g, (entity, name) => {
    const named = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
    if (Object.hasOwn(named, name)) return named[name]
    if (/^#\d+$/.test(name)) return String.fromCodePoint(Number(name.slice(1)))
    if (/^#x[\da-f]+$/i.test(name))
      return String.fromCodePoint(parseInt(name.slice(2), 16))
    return unsupported(entity)
  })
}

// Liest die XML-Teilmenge des BMF, einschließlich Kommentaren und Attributen.
function readXml(xml) {
  const document = { tag: '#document', children: [] }
  const stack = [document]
  const token =
    /\s+|<!--[\s\S]*?-->|<(\/?)([A-Z]+)((?:\s+[a-zA-Z]+\s*=\s*"[^"<]*")*)\s*(\/?)>/y
  const attr = /([a-zA-Z]+)\s*=\s*"([^"]*)"/g
  let offset = xml.charCodeAt(0) === 0xfeff ? 1 : 0
  while (offset < xml.length) {
    token.lastIndex = offset
    const match = token.exec(xml)
    if (!match)
      unsupported(`XML ab Zeichen ${offset}: ${xml.slice(offset, offset + 60)}`)
    offset = token.lastIndex
    const [raw, closing, tag, attributes, selfClosing] = match
    const parent = stack.at(-1)
    if (raw.startsWith('<!--')) {
      parent.children.push({ tag: '#comment', text: raw.slice(4, -3) })
    } else if (closing) {
      if (parent.tag !== tag || attributes || selfClosing) unsupported(raw)
      stack.pop()
    } else if (tag) {
      const attrs = Object.create(null)
      for (const [, name, value] of attributes.matchAll(attr)) {
        if (Object.hasOwn(attrs, name))
          unsupported(`doppeltes Attribut ${tag}.${name}`)
        attrs[name] = entities(value)
      }
      const node = { tag, attrs, children: [] }
      parent.children.push(node)
      if (!selfClosing) stack.push(node)
    }
  }
  if (stack.length !== 1) unsupported(`offenes XML-Element ${stack.at(-1).tag}`)
  return one(document, 'PAP', true)
}

function elements(node) {
  return node.children.filter(({ tag }) => tag !== '#comment')
}

function one(node, tag, only = false) {
  const children = elements(node)
  const matches = children.filter((child) => child.tag === tag)
  if (matches.length !== 1 || (only && children.length !== 1)) {
    unsupported(`${node.tag} erwartet genau ein Element ${tag}`)
  }
  return matches[0]
}

function shape(node, attrs, childTags = []) {
  for (const key of Object.keys(node.attrs)) {
    if (!attrs.includes(key)) unsupported(`Attribut ${node.tag}.${key}`)
  }
  for (const child of elements(node)) {
    if (!childTags.includes(child.tag))
      unsupported(`Element ${child.tag} in ${node.tag}`)
  }
}

function comment(node) {
  return node.text
    .trim()
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `// ${line.trim()}` : '//'))
}

const DECIMAL = 'BigDecimal'
const ROUNDING_MODE = 'symbolischer BigDecimal-Rundungsmodus'
const roundingModes = ['ROUND_DOWN', 'ROUND_UP', 'ROUND_HALF_UP']
const identifier = /^[a-zA-Z_]\w*$/
const operators = new Map([
  ['&&', [1, 'bool', 'bool', '&&']],
  ['==', [2, 'int', 'bool', '===']],
  ['<', [3, 'int', 'bool', '<']],
  ['>', [3, 'int', 'bool', '>']],
  ['>=', [3, 'int', 'bool', '>=']],
  ['-', [4, 'int', 'int', '-']],
])
const decimalMethods = new Map([
  ['add', { args: [DECIMAL], type: DECIMAL }],
  ['subtract', { args: [DECIMAL], type: DECIMAL }],
  ['multiply', { args: [DECIMAL], type: DECIMAL }],
  ['setScale', { args: ['int', ROUNDING_MODE], type: DECIMAL }],
  ['compareTo', { args: [DECIMAL], type: 'int' }],
  ['longValue', { args: [], type: 'long' }],
])

// Enger, typisierter Ausdrucksparser. Im PAP 2026 kommt primitive Division
// nicht vor. Neue Operatoren oder Methoden brauchen eine bewusste Übersetzung.
function expression(source, symbols, expected) {
  if (typeof source !== 'string') unsupported('Ausdruck fehlt')
  const error = (detail) => unsupported(`${detail} in „${source}“`)
  const tokens =
    source.match(/\d+(?:\.\d+)?|[a-zA-Z_]\w*|==|>=|&&|\+\+|--|[^\s]/g) ?? []
  const mutation = tokens.find((token) => token === '++' || token === '--')
  if (mutation) error(`Inkrement/Dekrement ${mutation}`)
  let index = 0
  const consume = (token) => {
    if (tokens[index] !== token) return false
    index++
    return true
  }
  const requireToken = (token) => {
    if (!consume(token))
      error(`erwartet: ${token}, gefunden: ${tokens[index] ?? 'Ausdrucksende'}`)
  }
  const checkType = (value, type) => {
    if (value.type !== type) error(`erwartet: ${type}, gefunden: ${value.type}`)
  }

  function list(end) {
    if (consume(end)) return []
    const values = [parse()]
    while (consume(',')) values.push(parse())
    requireToken(end)
    return values
  }

  function primary() {
    if (consume('(')) {
      const value = parse()
      requireToken(')')
      return { ...value, code: `(${value.code})` }
    }
    const token = tokens[index++]
    if (/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(token)) {
      return { code: token, type: token.includes('.') ? 'double' : 'int' }
    }
    if (token === DECIMAL) {
      requireToken('.')
      const member = tokens[index++]
      if (['ONE', 'ZERO', 'TEN'].includes(member)) {
        return { code: `${DECIMAL}.${member}`, type: DECIMAL }
      }
      if (roundingModes.includes(member) && Object.hasOwn(BigDecimal, member)) {
        return { code: `${DECIMAL}.${member}`, type: ROUNDING_MODE }
      }
      if (member !== 'valueOf') error(`BigDecimal.${member}`)
      requireToken('(')
      const args = list(')')
      if (
        args.length !== 1 ||
        !['int', 'long', 'double'].includes(args[0].type)
      ) {
        error('Argument für BigDecimal.valueOf')
      }
      const method = args[0].type === 'double' ? 'valueOfDouble' : 'valueOf'
      return { code: `${DECIMAL}.${method}(${args[0].code})`, type: DECIMAL }
    }
    const symbol = symbols.get(token)
    if (!symbol) error(`unbekannter Bezeichner ${token}`)
    return symbol
  }

  function operand() {
    if (consume('-')) {
      const value = operand()
      checkType(value, 'int')
      return { code: `(-${value.code})`, type: 'int' }
    }
    let value = primary()
    while (true) {
      if (consume('[')) {
        checkType(value, `${DECIMAL}[]`)
        const subscript = parse()
        checkType(subscript, 'int')
        requireToken(']')
        value = { code: `${value.code}[${subscript.code}]`, type: DECIMAL }
      } else if (consume('.')) {
        checkType(value, DECIMAL)
        const member = tokens[index++]
        requireToken('(')
        const args = list(')')
        const signature =
          member === 'divide'
            ? {
                args:
                  args.length === 1
                    ? [DECIMAL]
                    : [DECIMAL, 'int', ROUNDING_MODE],
                type: DECIMAL,
              }
            : decimalMethods.get(member)
        if (!signature || signature.args.length !== args.length)
          error(`BigDecimal.${member}`)
        args.forEach((arg, position) =>
          checkType(arg, signature.args[position])
        )
        value = {
          code: `${value.code}.${member}(${args
            .map((arg) => arg.code)
            .join(', ')})`,
          type: signature.type,
        }
      } else {
        return value
      }
    }
  }

  function parse(minPrecedence = 1) {
    let left = operand()
    while (true) {
      const operator = operators.get(tokens[index])
      if (!operator || operator[0] < minPrecedence) return left
      const [precedence, type, result, js] = operator
      index++
      const right = parse(precedence + 1)
      checkType(left, type)
      checkType(right, type)
      left = { code: `${left.code} ${js} ${right.code}`, type: result }
    }
  }

  if (expected === `${DECIMAL}[]`) {
    requireToken('{')
    const values = list('}')
    values.forEach((value) => checkType(value, DECIMAL))
    if (index !== tokens.length) error(`unerwartetes Token ${tokens[index]}`)
    return `[\n${values.map((value) => `  ${value.code},`).join('\n')}\n]`
  }
  const value = parse()
  // Java erlaubt die Zuweisung eines int an ein double (im PAP: f = 1).
  if (expected !== 'double' || value.type !== 'int') checkType(value, expected)
  if (index !== tokens.length) error(`unerwartetes Token ${tokens[index]}`)
  return value.code
}

function translate(xmlBytes) {
  const pap = readXml(xmlBytes.toString('utf8'))
  shape(
    pap,
    ['name', 'version', 'versionNummer'],
    ['VARIABLES', 'CONSTANTS', 'METHODS']
  )
  const { name, version, versionNummer } = pap.attrs
  if (
    !/^Lohnsteuer\d{4}$/.test(name) ||
    !/^\d+(?:\.\d+)*$/.test(version) ||
    !/^\d+(?:\.\d+)*$/.test(versionNummer)
  ) {
    unsupported('PAP-Name oder -Version')
  }
  const entryPoint = name.toLowerCase()
  const variables = one(pap, 'VARIABLES')
  const constants = one(pap, 'CONSTANTS')
  const methods = one(pap, 'METHODS')
  shape(variables, [], ['INPUTS', 'OUTPUTS', 'INTERNALS'])
  shape(constants, [], ['CONSTANT'])
  shape(methods, [], ['MAIN', 'METHOD'])
  one(variables, 'INPUTS')
  one(variables, 'INTERNALS')
  one(methods, 'MAIN')

  const symbols = new Map()
  function declare(name, type, field) {
    if (
      typeof name !== 'string' ||
      !identifier.test(name) ||
      symbols.has(name) ||
      name === DECIMAL
    ) {
      unsupported(`Bezeichner ${name}`)
    }
    symbols.set(name, { type, code: field ? `state.${name}` : name, field })
  }

  const constantLines = constants.children.flatMap((node) => {
    if (node.tag === '#comment') return comment(node)
    shape(node, ['name', 'type', 'value'])
    const { name, type, value } = node.attrs
    if (![DECIMAL, `${DECIMAL}[]`].includes(type) || value === undefined)
      unsupported(`Konstante ${name}`)
    const code = expression(value, symbols, type)
    declare(name, type, false)
    return [`const ${name} = ${code}`]
  })

  const inputs = []
  const outputs = []
  const outputGroups = new Set()
  const fields = variables.children.flatMap((group) => {
    if (group.tag === '#comment') return comment(group)
    const fieldTag = {
      INPUTS: 'INPUT',
      OUTPUTS: 'OUTPUT',
      INTERNALS: 'INTERNAL',
    }[group.tag]
    shape(group, fieldTag === 'OUTPUT' ? ['type'] : [], [fieldTag])
    if (fieldTag === 'OUTPUT') {
      const { type } = group.attrs
      if (!['STANDARD', 'DBA'].includes(type) || outputGroups.has(type))
        unsupported(`Ausgabegruppe ${type}`)
      outputGroups.add(type)
    }

    return group.children.flatMap((field) => {
      if (field.tag === '#comment') return comment(field)
      const { name, type } = field.attrs
      // Schreibfehler im amtlichen XML 2026, dessen Bytes unverändert bleiben.
      const legacyDefault =
        pap.attrs.name === 'Lohnsteuer2026' &&
        fieldTag === 'INPUT' &&
        name === 'VJAHR' &&
        field.attrs.defaul === '0' &&
        field.attrs.default === undefined
      shape(field, [
        'name',
        'type',
        'default',
        ...(legacyDefault ? ['defaul'] : []),
      ])
      const fallback =
        field.attrs.default ?? (legacyDefault ? field.attrs.defaul : undefined)
      if (
        ![DECIMAL, 'int', 'double'].includes(type) ||
        (fieldTag !== 'INPUT' && fallback === undefined)
      ) {
        unsupported(`Feld ${name} (${type})`)
      }
      if (fieldTag === 'OUTPUT' && type !== DECIMAL)
        unsupported(`Ausgabefeld ${name} (${type})`)
      const initial =
        fallback === undefined
          ? undefined
          : expression(fallback, new Map(), type)
      declare(name, type, true)
      if (fieldTag === 'INPUT') {
        inputs.push({ name, type, required: fallback === undefined })
        const defaultArg = initial === undefined ? '' : `, ${initial}`
        return [`${name}: readInput(input, '${name}', '${type}'${defaultArg}),`]
      }
      if (fieldTag === 'OUTPUT') outputs.push(name)
      return [`${name}: ${initial},`]
    })
  })

  const methodNames = new Set()
  for (const method of elements(methods)) {
    shape(method, method.tag === 'MAIN' ? [] : ['name'], [
      'EVAL',
      'EXECUTE',
      'IF',
    ])
    const name = method.tag === 'MAIN' ? 'MAIN' : method.attrs.name
    if (
      !/^[A-Z][A-Z0-9_]*$/.test(name) ||
      methodNames.has(name) ||
      symbols.has(name)
    )
      unsupported(`Methode ${name}`)
    methodNames.add(name)
  }

  function statements(node) {
    return node.children.flatMap((child) => {
      if (child.tag === '#comment') return comment(child)
      if (child.tag === 'EVAL') {
        shape(child, ['exec'])
        const match = /^([a-zA-Z_]\w*)\s*=(?!=)\s*(.+)$/s.exec(child.attrs.exec)
        const target = match && symbols.get(match[1])
        if (!target?.field) unsupported(`Zuweisung ${child.attrs.exec}`)
        return [
          `${target.code} = ${expression(match[2], symbols, target.type)}`,
        ]
      }
      if (child.tag === 'EXECUTE') {
        shape(child, ['method'])
        const { method } = child.attrs
        if (!methodNames.has(method)) unsupported(`Aufruf ${method}`)
        return [`${method}(state)`]
      }
      shape(child, ['expr'], ['THEN', 'ELSE'])
      one(child, 'THEN')
      const branches = elements(child)
      if (
        branches.length > 2 ||
        branches[0].tag !== 'THEN' ||
        (branches[1] && branches[1].tag !== 'ELSE')
      )
        unsupported('Reihenfolge der IF-Zweige')
      const lines = []
      for (const branch of child.children) {
        if (branch.tag === '#comment') {
          lines.push(...comment(branch))
          continue
        }
        shape(branch, [], ['EVAL', 'EXECUTE', 'IF'])
        lines.push(
          branch.tag === 'THEN'
            ? `if (${expression(child.attrs.expr, symbols, 'bool')}) {`
            : 'else {',
          ...indent(statements(branch)),
          '}'
        )
      }
      return lines
    })
  }

  const methodLines = methods.children.flatMap((method) =>
    method.tag === '#comment'
      ? comment(method)
      : [
          `function ${
            method.tag === 'MAIN' ? 'MAIN' : method.attrs.name
          }(state) {`,
          ...indent(statements(method)),
          '}',
          '',
        ]
  )
  const stand = /<!--\s*Stand:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*-->/.exec(
    xmlBytes.toString('utf8')
  )?.[1]
  if (!stand) unsupported('Stand des PAP fehlt')

  return [
    '/* eslint-disable */',
    '// Erzeugt mit tools/lohnsteuer/generate.mjs – nicht von Hand ändern.',
    `// Quelle: https://www.bmf-steuerrechner.de/jakarta.faces.resource/daten/xmls/${name}.xml.xhtml`,
    `// PAP: ${name}, version=${version}, versionNummer=${versionNummer}`,
    `// Stand: ${stand}`,
    `// SHA-256: ${createHash('sha256').update(xmlBytes).digest('hex')}`,
    '',
    "'use strict'",
    '',
    "const { BigDecimal } = require('./pap-decimal.core')",
    '',
    ...constantLines,
    '',
    `const INPUT_NAMES = new Set(${JSON.stringify(
      inputs.map(({ name }) => name)
    )})`,
    '',
    'function readInput(input, name, type, fallback) {',
    '  const value = Object.hasOwn(input, name) ? input[name] : undefined',
    '  if (value === undefined && fallback !== undefined) return fallback',
    "  if (type === 'BigDecimal') return BigDecimal.from(value, name)",
    "  if (typeof value !== 'number' || !Number.isFinite(value) ||",
    "      (type === 'int' && (!Number.isInteger(value) || value < -2147483648 || value > 2147483647))) {",
    '    throw new TypeError(`PAP-Eingabe ${name} muss als ${type} angegeben werden.`)',
    '  }',
    '  return value',
    '}',
    '',
    '/**',
    ' * Berechnet die STANDARD- und DBA-Ausgaben des PAP in ganzen Cent.',
    ' * @param {object} input',
    ...inputs.map(
      ({ name, type, required }) =>
        ` * @param {${type === DECIMAL ? 'number | string' : 'number'}} ${
          required ? `input.${name}` : `[input.${name}]`
        }`
    ),
    ' */',
    `function ${entryPoint}(input) {`,
    "  if (input === null || typeof input !== 'object' || Array.isArray(input)) {",
    "    throw new TypeError('PAP-Eingaben müssen als Objekt angegeben werden.')",
    '  }',
    '  for (const name of Object.keys(input)) {',
    '    if (!INPUT_NAMES.has(name)) throw new TypeError(`Unbekannte PAP-Eingabe ${name}.`)',
    '  }',
    '  const state = {',
    ...indent(indent(fields)),
    '  }',
    '  MAIN(state)',
    '  return {',
    ...outputs.map((name) => `    ${name}: state.${name}.toSafeInteger(),`),
    '  }',
    '}',
    '',
    ...methodLines,
    `module.exports = { ${entryPoint} }`,
    '',
  ]
    .join('\n')
    .replace(/^( +)}\n\1else \{/gm, '$1} else {')
}

function indent(lines) {
  return lines.map((line) => (line ? `  ${line}` : ''))
}

function generate(xmlPath, outPath, check) {
  const generated = translate(readFileSync(xmlPath))
  if (check) {
    if (!readFileSync(outPath).equals(Buffer.from(generated))) {
      throw new Error(
        `${outPath} weicht vom erzeugten PAP ab. Bitte erneut erzeugen.`
      )
    }
  } else {
    writeFileSync(outPath, generated)
  }
}

try {
  const args = process.argv.slice(2)
  const paths = args.filter((arg) => arg !== '--check')
  const check = paths.length !== args.length
  if (![0, 2].includes(paths.length) || args.length - paths.length > 1) {
    throw new Error(
      'Aufruf: node tools/lohnsteuer/generate.mjs [<xml> <out.js>] [--check]'
    )
  }
  if (paths.length) {
    generate(...paths, check)
  } else {
    const papDir = new URL('./pap/', import.meta.url)
    const files = readdirSync(papDir)
      .filter((file) => file.endsWith('.xml'))
      .sort()
    if (!files.length)
      throw new Error('Kein PAP-XML in tools/lohnsteuer/pap gefunden.')
    for (const file of files) {
      const year = /^Lohnsteuer(\d{4})\.xml$/.exec(file)?.[1]
      if (!year) unsupported(`Dateiname ${file}`)
      const out = new URL(
        `../../apps/bakery-api/src/services/lohnsteuer-${year}.core.js`,
        import.meta.url
      )
      generate(new URL(file, papDir), fileURLToPath(out), check)
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
