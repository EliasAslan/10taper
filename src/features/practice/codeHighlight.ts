export type CodeTokenKind =
  | 'plain'
  | 'keyword'
  | 'type'
  | 'function'
  | 'string'
  | 'comment'
  | 'number'
  | 'operator'
  | 'tag'
  | 'attr'

const KEYWORDS = new Set([
  'abstract',
  'any',
  'as',
  'async',
  'await',
  'bigint',
  'boolean',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'continue',
  'declare',
  'default',
  'do',
  'double',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'final',
  'finally',
  'float',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'infer',
  'instanceof',
  'int',
  'interface',
  'is',
  'keyof',
  'let',
  'long',
  'namespace',
  'never',
  'new',
  'null',
  'number',
  'object',
  'of',
  'override',
  'package',
  'private',
  'protected',
  'public',
  'readonly',
  'record',
  'return',
  'satisfies',
  'sealed',
  'short',
  'static',
  'string',
  'super',
  'switch',
  'symbol',
  'this',
  'throw',
  'throws',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'unknown',
  'var',
  'void',
  'while',
  'yield',
])

const CSS_UNITS = [
  'vmin',
  'vmax',
  'turn',
  'rem',
  'deg',
  'rad',
  'px',
  'em',
  'vh',
  'vw',
  'ch',
  'ex',
  'fr',
  'ms',
  's',
  '%',
] as const

export interface LineTokenizerState {
  inBlockComment: boolean
  inHtmlComment: boolean
  inTemplateString: boolean
  inHtmlTag: boolean
}

export function initialTokenizerState(): LineTokenizerState {
  return {
    inBlockComment: false,
    inHtmlComment: false,
    inTemplateString: false,
    inHtmlTag: false,
  }
}

function isIdentifierStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch)
}

function isIdentifierPart(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch)
}

function isHyphenAttrPart(ch: string): boolean {
  return /[A-Za-z0-9_$-]/.test(ch)
}

function isOperatorChar(ch: string): boolean {
  return /[{}[\]().,:;+\-*/%=<>!&|?@^~]/.test(ch)
}

function isPascalCase(word: string): boolean {
  return /^[A-Z][A-Za-z0-9_]*$/.test(word) && /[a-z]/.test(word)
}

function canStartRegex(chars: readonly string[], slashIndex: number, lastWord: string): boolean {
  if (
    lastWord === 'return' ||
    lastWord === 'throw' ||
    lastWord === 'case' ||
    lastWord === 'typeof' ||
    lastWord === 'void'
  ) {
    return true
  }
  let p = slashIndex - 1
  while (p >= 0 && chars[p] === ' ') p -= 1
  if (p < 0) return true
  const prev = chars[p] ?? ''
  return /[=([,;:!&|?{+\-~^<>]/.test(prev)
}

/**
 * Tokenizes a multi-line code snippet while carrying comment, template-literal,
 * and HTML/JSX tag state cleanly across line boundaries.
 */
export function tokenizeCodeBlock(lines: readonly string[]): CodeTokenKind[][] {
  let state = initialTokenizerState()
  return lines.map((line) => {
    const res = tokenizeCodeLineWithState(line, state)
    state = res.state
    return res.tokens
  })
}

export function tokenizeCodeLine(line: string): CodeTokenKind[] {
  return tokenizeCodeLineWithState(line, initialTokenizerState()).tokens
}

export function tokenizeCodeLineWithState(
  line: string,
  prevState: LineTokenizerState,
): { tokens: CodeTokenKind[]; state: LineTokenizerState } {
  const chars = Array.from(line)
  const tokens: CodeTokenKind[] = new Array(chars.length).fill('plain')
  const state: LineTokenizerState = { ...prevState }

  let i = 0
  let lastWord = ''

  // Resume multi-line block comment
  if (state.inBlockComment) {
    while (i < chars.length) {
      tokens[i] = 'comment'
      if (i > 0 && chars[i - 1] === '*' && chars[i] === '/') {
        state.inBlockComment = false
        i += 1
        break
      }
      i += 1
    }
  } else if (state.inHtmlComment) {
    while (i < chars.length) {
      tokens[i] = 'comment'
      if (
        i >= 2 &&
        chars[i - 2] === '-' &&
        chars[i - 1] === '-' &&
        chars[i] === '>'
      ) {
        state.inHtmlComment = false
        i += 1
        break
      }
      i += 1
    }
  } else if (state.inTemplateString) {
    while (i < chars.length) {
      const inner = chars[i] ?? ''
      tokens[i] = 'string'
      if (inner === '\\' && i + 1 < chars.length) {
        tokens[i + 1] = 'string'
        i += 2
        continue
      }
      i += 1
      if (inner === '`') {
        state.inTemplateString = false
        break
      }
    }
  }

  while (i < chars.length) {
    const ch = chars[i] ?? ''
    const next = chars[i + 1] ?? ''

    // Line comment (// ...)
    if (ch === '/' && next === '/') {
      for (let j = i; j < chars.length; j += 1) {
        tokens[j] = 'comment'
      }
      break
    }

    // Block comment (/* ... */)
    if (ch === '/' && next === '*') {
      state.inBlockComment = true
      let j = i
      while (j < chars.length) {
        tokens[j] = 'comment'
        if (j >= i + 3 && chars[j - 1] === '*' && chars[j] === '/') {
          state.inBlockComment = false
          j += 1
          break
        }
        j += 1
      }
      i = j
      continue
    }

    // Regex literal (/.../)
    if (
      ch === '/' &&
      next !== '' &&
      next !== ' ' &&
      next !== '=' &&
      canStartRegex(chars, i, lastWord)
    ) {
      let end = i + 1
      let inClass = false
      let closed = false
      while (end < chars.length) {
        const rc = chars[end] ?? ''
        if (rc === '\\' && end + 1 < chars.length) {
          end += 2
          continue
        }
        if (rc === '[') inClass = true
        else if (rc === ']') inClass = false
        else if (rc === '/' && !inClass) {
          closed = true
          end += 1
          while (end < chars.length && /[dgimsuvy]/.test(chars[end] ?? '')) {
            end += 1
          }
          break
        }
        end += 1
      }
      if (closed) {
        for (let k = i; k < end; k += 1) tokens[k] = 'string'
        i = end
        lastWord = ''
        continue
      }
    }

    // HTML comment (<!-- ... -->)
    if (
      ch === '<' &&
      next === '!' &&
      chars[i + 2] === '-' &&
      chars[i + 3] === '-'
    ) {
      state.inHtmlComment = true
      let j = i
      while (j < chars.length) {
        tokens[j] = 'comment'
        if (
          j >= i + 6 &&
          chars[j - 2] === '-' &&
          chars[j - 1] === '-' &&
          chars[j] === '>'
        ) {
          state.inHtmlComment = false
          j += 1
          break
        }
        j += 1
      }
      i = j
      continue
    }

    // HTML/JSX open/close tag (<tag, <Component, </tag) — distinguish from `a < b` and `Map<String>`
    if (ch === '<') {
      const prev = chars[i - 1] ?? ''
      const isClose = next === '/'
      const tagStart = isClose ? i + 2 : i + 1
      const firstTagChar = chars[tagStart] ?? ''
      const looksLikeComparison =
        !isClose &&
        i > 0 &&
        prev === ' ' &&
        !line.slice(tagStart).includes('>')
      if (
        !looksLikeComparison &&
        !/[A-Za-z0-9_$)\]]/.test(prev) &&
        /[A-Za-z]/.test(firstTagChar)
      ) {
        tokens[i] = 'operator'
        if (isClose) tokens[i + 1] = 'operator'
        let j = tagStart
        const tagKind: CodeTokenKind = /[A-Z]/.test(firstTagChar) ? 'type' : 'tag'
        while (j < chars.length && /[A-Za-z0-9_.-]/.test(chars[j] ?? '')) {
          tokens[j] = tagKind
          j += 1
        }
        state.inHtmlTag = true
        i = j
        lastWord = ''
        continue
      }
    }

    if (state.inHtmlTag && ch === '>') {
      tokens[i] = 'operator'
      state.inHtmlTag = false
      i += 1
      lastWord = ''
      continue
    }

    // Quoted string ('...', "...", `...`)
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      if (quote === '`') state.inTemplateString = true
      tokens[i] = 'string'
      i += 1
      while (i < chars.length) {
        const inner = chars[i] ?? ''
        tokens[i] = 'string'
        if (inner === '\\' && i + 1 < chars.length) {
          tokens[i + 1] = 'string'
          i += 2
          continue
        }
        i += 1
        if (inner === quote) {
          if (quote === '`') state.inTemplateString = false
          break
        }
      }
      lastWord = ''
      continue
    }

    // Numbers (hex 0xff, binary/octal, decimal floats, plus valid CSS units)
    if (/[0-9]/.test(ch) && (i === 0 || !isIdentifierPart(chars[i - 1] ?? ''))) {
      let j = i
      if (ch === '0' && /[xXbBoO]/.test(next)) {
        tokens[j] = 'number'
        tokens[j + 1] = 'number'
        j += 2
        while (j < chars.length && /[0-9a-fA-F_]/.test(chars[j] ?? '')) {
          tokens[j] = 'number'
          j += 1
        }
      } else {
        while (j < chars.length && /[0-9_]/.test(chars[j] ?? '')) {
          tokens[j] = 'number'
          j += 1
        }
        if (chars[j] === '.' && /[0-9]/.test(chars[j + 1] ?? '')) {
          tokens[j] = 'number'
          j += 1
          while (j < chars.length && /[0-9_]/.test(chars[j] ?? '')) {
            tokens[j] = 'number'
            j += 1
          }
        }
        const rest = chars.slice(j).join('')
        for (const unit of CSS_UNITS) {
          if (
            rest.startsWith(unit) &&
            !isIdentifierPart(chars[j + unit.length] ?? '')
          ) {
            for (let u = 0; u < unit.length; u += 1) {
              tokens[j + u] = 'number'
            }
            j += unit.length
            break
          }
        }
      }
      i = j
      lastWord = ''
      continue
    }

    // CSS property name at start of declaration line (e.g. `  font-size: 16px;` or `--accent: #fff;`)
    const leadingBlank = /^\s*$/.test(chars.slice(0, i).join(''))
    if (
      leadingBlank &&
      (isIdentifierStart(ch) || (ch === '-' && /[A-Za-z-]/.test(next)))
    ) {
      let j = i
      while (j < chars.length && isHyphenAttrPart(chars[j] ?? '')) {
        j += 1
      }
      let afterProp = j
      while (afterProp < chars.length && chars[afterProp] === ' ') {
        afterProp += 1
      }
      if (
        j > i &&
        chars[afterProp] === ':' &&
        chars[afterProp + 1] !== ':' &&
        chars.slice(i, j).includes('-')
      ) {
        for (let k = i; k < j; k += 1) tokens[k] = 'attr'
        i = j
        lastWord = ''
        continue
      }
    }

    // Identifiers / keywords / types / functions / HTML attributes
    if (isIdentifierStart(ch)) {
      let j = i
      let word = ''
      const allowHyphen = state.inHtmlTag
      while (
        j < chars.length &&
        (allowHyphen
          ? isHyphenAttrPart(chars[j] ?? '')
          : isIdentifierPart(chars[j] ?? ''))
      ) {
        word += chars[j]
        j += 1
      }

      let afterWord = j
      while (afterWord < chars.length && chars[afterWord] === ' ') {
        afterWord += 1
      }
      const nextNonSpace = chars[afterWord] ?? ''

      let kind: CodeTokenKind = 'plain'
      if (state.inHtmlTag && nextNonSpace === '=') {
        kind = 'attr'
      } else if (KEYWORDS.has(word)) {
        kind = 'keyword'
      } else if (isPascalCase(word)) {
        kind = 'type'
      } else if (nextNonSpace === '(') {
        kind = 'function'
      } else if (
        leadingBlank &&
        nextNonSpace === ':' &&
        chars[afterWord + 1] !== ':'
      ) {
        kind = 'attr'
      }

      for (let k = i; k < j; k += 1) {
        tokens[k] = kind
      }
      lastWord = word
      i = j
      continue
    }

    // Operators & punctuation
    if (isOperatorChar(ch)) {
      tokens[i] = 'operator'
      i += 1
      lastWord = ''
      continue
    }

    i += 1
  }

  return { tokens, state }
}
