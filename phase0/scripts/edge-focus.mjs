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

await page.bringToFront()
await page.focus('textarea')

console.log(
  JSON.stringify(
    {
      focused: await page.evaluate(() => document.activeElement?.tagName ?? null),
      title: await page.title(),
      url: page.url(),
    },
    null,
    2,
  ),
)

process.exit(0)
