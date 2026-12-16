import { chromium } from 'playwright-core'

const endpoint = process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222'
const browser = await chromium.connectOverCDP(endpoint)
const pages = browser.contexts().flatMap((context) => context.pages())
const page = pages.find(
  (candidate) =>
    candidate.url().includes('127.0.0.1:5173') ||
    candidate.url().includes('localhost:5173'),
)

if (!page) {
  console.error(
    JSON.stringify(
      { error: 'diagnostic page not found', pages: pages.map((p) => p.url()) },
      null,
      2,
    ),
  )
  process.exit(1)
}

const result = await page.evaluate(() => {
  const textarea = document.querySelector('textarea')
  const chips = [...document.querySelectorAll('.chip')].map((chip) =>
    chip.textContent?.replace(/\s+/g, ' ').trim(),
  )
  const rows = [...document.querySelectorAll('.log-table tbody tr')]
    .slice(0, 40)
    .map((row) => row.innerText.replace(/\t/g, ' | '))
  const layout = [...document.querySelectorAll('.layout-table tbody tr')].map(
    (row) => row.innerText.replace(/\t/g, ' | '),
  )

  return {
    value: textarea instanceof HTMLTextAreaElement ? textarea.value : null,
    focused: document.activeElement === textarea,
    chips,
    layout,
    rows,
  }
})

console.log(JSON.stringify(result, null, 2))
process.exit(0)
