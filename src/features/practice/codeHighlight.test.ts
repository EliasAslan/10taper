import { describe, expect, it } from 'vitest'
import { tokenizeCodeBlock, tokenizeCodeLine } from './codeHighlight'

describe('code syntax tokenizer', () => {
  it('marks keywords, strings, numbers, and operators', () => {
    const line = 'const count = 42; // total'
    const tokens = tokenizeCodeLine(line)
    expect(tokens).toHaveLength(line.length)
    expect(tokens.slice(0, 5).every((t) => t === 'keyword')).toBe(true)
    expect(tokens[12]).toBe('operator')
    expect(tokens[14]).toBe('number')
    expect(tokens[15]).toBe('number')
    expect(tokens[16]).toBe('operator')
    expect(tokens.slice(18).every((t) => t === 'comment')).toBe(true)
  })

  it('handles quoted strings with escapes', () => {
    const line = 'return "hi \\"you\\"";'
    const tokens = tokenizeCodeLine(line)
    expect(tokens.slice(0, 6).every((t) => t === 'keyword')).toBe(true)
    expect(tokens.slice(7, 19).every((t) => t === 'string')).toBe(true)
    expect(tokens[19]).toBe('operator')
  })

  it('marks types, functions, and Java record keyword', () => {
    const line = 'record UserRow(String name) { println(name); }'
    const tokens = tokenizeCodeLine(line)
    expect(tokens).toHaveLength(line.length)
    expect(tokens.slice(0, 6).every((t) => t === 'keyword')).toBe(true)
    expect(tokens.slice(7, 14).every((t) => t === 'type')).toBe(true)
    expect(tokens.slice(15, 21).every((t) => t === 'type')).toBe(true)
    expect(tokens.slice(30, 37).every((t) => t === 'function')).toBe(true)
  })

  it('marks HTML tags, attributes, and CSS properties', () => {
    const html = '<section class="card">'
    const htmlTokens = tokenizeCodeLine(html)
    expect(htmlTokens.slice(1, 8).every((t) => t === 'tag')).toBe(true)
    expect(htmlTokens.slice(9, 14).every((t) => t === 'attr')).toBe(true)
    expect(htmlTokens.slice(15, 21).every((t) => t === 'string')).toBe(true)

    const css = '  font-size: 16px;'
    const cssTokens = tokenizeCodeLine(css)
    expect(cssTokens.slice(2, 11).every((t) => t === 'attr')).toBe(true)
  })

  it('keeps subtraction/decrement separate from identifiers and highlights CSS units cleanly', () => {
    const sub = 'return a-b + i--;'
    const subTokens = tokenizeCodeLine(sub)
    expect(subTokens.slice(0, 6).every((t) => t === 'keyword')).toBe(true)
    expect(subTokens[7]).toBe('plain')
    expect(subTokens[8]).toBe('operator')
    expect(subTokens[9]).toBe('plain')
    expect(subTokens[14]).toBe('operator')
    expect(subTokens[15]).toBe('operator')

    const units = '  padding: 12em 1fr 20deg 10ch;'
    const uTokens = tokenizeCodeLine(units)
    expect(uTokens.slice(11, 15).every((t) => t === 'number')).toBe(true)
    expect(uTokens.slice(16, 19).every((t) => t === 'number')).toBe(true)
    expect(uTokens.slice(20, 25).every((t) => t === 'number')).toBe(true)
    expect(uTokens.slice(26, 30).every((t) => t === 'number')).toBe(true)
  })

  it('preserves multi-line comment and regex literal state', () => {
    const regex = 'const r = /https?:\\/\\//;'
    const rTokens = tokenizeCodeLine(regex)
    expect(rTokens.slice(10, 23).every((t) => t === 'string')).toBe(true)
    expect(rTokens[23]).toBe('operator')

    const block = tokenizeCodeBlock(['/* start', '  middle */ const x = 1;'])
    expect(block[0]?.every((t) => t === 'comment')).toBe(true)
    expect(block[1]?.slice(0, 11).every((t) => t === 'comment')).toBe(true)
    expect(block[1]?.slice(12, 17).every((t) => t === 'keyword')).toBe(true)
  })
})
