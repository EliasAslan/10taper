/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Enforces the hard boundary in `docs/AGENTS.md` §4: the engine is pure
 * TypeScript. React, DOM globals, browser time, and browser randomness are
 * forbidden. This is a coarse source scan, deliberately kept simple.
 */

const ENGINE_DIR = fileURLToPath(new URL('.', import.meta.url))

function sourceFiles(): string[] {
  return readdirSync(ENGINE_DIR)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .sort()
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
}

/**
 * Comments and string/template literals are not executable references. Blank
 * them before scanning so the `'window'` scope label is not a false positive.
 */
function stripNonCode(source: string): string {
  const withoutComments = stripComments(source)
  let result = ''
  let index = 0

  while (index < withoutComments.length) {
    const char = withoutComments[index]
    if (char === '"' || char === "'" || char === '`') {
      index += 1
      while (index < withoutComments.length) {
        const current = withoutComments[index]
        if (current === '\\') {
          index += 2
          continue
        }
        index += 1
        if (current === char) break
      }
      result += '""'
      continue
    }
    result += char ?? ''
    index += 1
  }

  return result
}

function imports(source: string): string[] {
  const found: string[] = []
  const pattern = /from\s+['"]([^'"]+)['"]/g
  let match = pattern.exec(source)
  while (match !== null) {
    if (match[1] !== undefined) found.push(match[1])
    match = pattern.exec(source)
  }
  return found
}

const FORBIDDEN: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: 'Date.now()', pattern: /\bDate\s*\.\s*now\b/ },
  { name: 'Math.random()', pattern: /\bMath\s*\.\s*random\b/ },
  { name: 'window', pattern: /\bwindow\b/ },
  { name: 'document', pattern: /\bdocument\b/ },
  { name: 'indexedDB', pattern: /\bindexedDB\b/ },
  { name: 'localStorage', pattern: /\blocalStorage\b/ },
  { name: 'KeyboardEvent', pattern: /\bKeyboardEvent\b/ },
  { name: 'HTMLElement', pattern: /\bHTMLElement\b/ },
  { name: 'requestAnimationFrame', pattern: /\brequestAnimationFrame\b/ },
  { name: 'setTimeout', pattern: /\bsetTimeout\b/ },
]

const FORBIDDEN_IMPORT_PREFIXES = [
  'react',
  'react-dom',
  'react/',
  '../storage',
  '../../storage',
  '../input',
  '../ui',
  '../app',
]

describe('engine boundary', () => {
  it('contains no browser globals or ambient time/randomness', () => {
    const files = sourceFiles()
    expect(files.length).toBeGreaterThan(5)

    for (const file of files) {
      const source = stripNonCode(readFileSync(join(ENGINE_DIR, file), 'utf8'))
      for (const rule of FORBIDDEN) {
        expect(
          rule.pattern.test(source),
          `${file} references ${rule.name}`,
        ).toBe(false)
      }
    }
  })

  it('imports only from the engine and content layers', () => {
    for (const file of sourceFiles()) {
      const source = stripComments(readFileSync(join(ENGINE_DIR, file), 'utf8'))
      for (const specifier of imports(source)) {
        const forbidden = FORBIDDEN_IMPORT_PREFIXES.find(
          (prefix) => specifier === prefix || specifier.startsWith(prefix),
        )
        expect(
          forbidden,
          `${file} imports ${specifier}`,
        ).toBeUndefined()
      }
    }
  })

  it('keeps the public entry point free of value imports', () => {
    // The barrel file is re-exports only; importing it must not pull in React.
    const entry = stripComments(
      readFileSync(join(ENGINE_DIR, 'index.ts'), 'utf8'),
    )
    expect(entry).not.toMatch(/\bimport\b/)
  })
})
