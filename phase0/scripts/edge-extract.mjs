import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

// Extracts the Swiss-keyboard evidence from the open diagnostic page.
// Read-only: it never types, clears, or focuses anything.

const endpoint = process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222'
const here = dirname(fileURLToPath(import.meta.url))
const outFile = resolve(here, '..', 'results', 'edge-hardware-capture.json')

const TARGET_CODES = [
  'Digit2',
  'Digit7',
  'Minus',
  'Equal',
  'BracketLeft',
  'BracketRight',
  'Quote',
  'Backslash',
  'IntlBackslash',
]
const TARGET_CHARS = ['[', ']', '{', '}', '@', '|', '\\', '^', '`', '~', '\u00B4', '\u00A8']

const browser = await chromium.connectOverCDP(endpoint)
const pages = browser.contexts().flatMap((context) => context.pages())
const page = pages.find(
  (candidate) =>
    candidate.url().includes('127.0.0.1:5173') ||
    candidate.url().includes('localhost:5173'),
)

if (!page) {
  console.error(JSON.stringify({ error: 'diagnostic page not found' }, null, 2))
  process.exit(1)
}

const data = await page.evaluate(
  ({ codes, chars }) => {
    const rows = [...document.querySelectorAll('.log-table tbody tr')]
    const parsed = rows
      .map((row) => {
        const cells = [...row.querySelectorAll('td')].map((cell) => cell.textContent ?? '')
        return {
          t: cells[0] ?? '',
          kind: cells[1] ?? '',
          code: cells[2] ?? '',
          key: cells[3] ?? '',
          data: cells[4] ?? '',
          layer: cells[5] ?? '',
          repeat: cells[6] ?? '',
          composing: cells[7] ?? '',
          value: cells[8] ?? '',
        }
      })
      .reverse() // the UI renders newest first

    const wanted = parsed.filter(
      (row) => codes.includes(row.code) || chars.includes(row.data),
    )

    const textarea = document.querySelector('textarea')
    const chips = [...document.querySelectorAll('.chip')].map((chip) =>
      (chip.textContent ?? '').replace(/\s+/g, ' ').trim(),
    )
    const kinds = new Set(parsed.map((row) => row.kind))

    return {
      value: textarea instanceof HTMLTextAreaElement ? textarea.value : null,
      userAgent: navigator.userAgent,
      language: navigator.language,
      chips,
      eventKindsSeen: [...kinds].sort(),
      totalEventsOnPage: parsed.length,
      rows: wanted,
    }
  },
  { codes: TARGET_CODES, chars: TARGET_CHARS },
)

const payload = {
  capturedAt: new Date().toISOString(),
  source: 'Edge 158 diagnostic page, real hardware, Swiss German KBDSG 00000807',
  method: 'read-only DOM extraction via CDP; no input sent',
  note: 'Notifications were typed by the user on the real keyboard. Timestamps are performance.now() values from the page.',
  ...data,
}

mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')

console.log(
  JSON.stringify(
    {
      wrote: outFile,
      totalEventsOnPage: payload.totalEventsOnPage,
      matchedEvents: payload.rows.length,
      eventKindsSeen: payload.eventKindsSeen,
      value: payload.value,
      chips: payload.chips,
    },
    null,
    2,
  ),
)

process.exit(0)
