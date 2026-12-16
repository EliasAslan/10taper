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
  console.error('diagnostic page not found')
  process.exit(1)
}

await page.evaluate(() => {
  const clear = document.querySelector('.actions button')
  if (clear instanceof HTMLButtonElement) {
    clear.click()
  }
  const textarea = document.querySelector('textarea')
  if (textarea instanceof HTMLTextAreaElement) {
    textarea.focus()
  }
})

console.log('cleared')
process.exit(0)
