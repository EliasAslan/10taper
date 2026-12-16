// End-to-end practice flow against the real browser input and IndexedDB APIs.
// Run with `npm run test:practice`.

import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { port: 0, host: '127.0.0.1' },
  logLevel: 'silent',
})

await server.listen()

const baseUrl = server.resolvedUrls?.local?.[0]
if (baseUrl === undefined || baseUrl === '') {
  await server.close()
  throw new Error('Vite did not report a local URL')
}

const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(60_000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.goto(baseUrl)
  await page.locator('#practice-profile').waitFor()
  const profileIds = await page
    .locator('#practice-profile option')
    .evaluateAll((options) => options.map((option) => option.value))
  assert.deepEqual(
    profileIds,
    [
      'natural-en',
      'natural-de',
      'code-java',
      'code-js',
      'code-ts',
      'code-html-css',
    ],
    'practice setup includes every built-in profile',
  )
  await page.getByRole('button', { name: 'Start practice' }).click()

  await page.locator('.practice-controls').waitFor()
  const profileControl = page.locator(
    '.practice-controls select[aria-label="Practice profile"]',
  )
  await profileControl.selectOption('code-ts')
  await page.waitForFunction(
    () =>
      document
        .querySelector('.practice-shell')
        ?.getAttribute('data-session-kind') === 'code',
  )
  await page.waitForFunction(() =>
    document
      .querySelector('.typing-surface > span.sr-only')
      ?.textContent?.includes('\n'),
  )
  let codeTarget = await page
    .locator('.typing-surface > span.sr-only')
    .textContent()
  assert.ok(codeTarget.includes('\n'), 'code practice renders ordered source lines')
  assert.ok(codeTarget.includes(';'), 'code practice includes syntax tokens')
  const planExplanation = await page
    .getByRole('region', { name: 'Session focus' })
    .textContent()
  assert.ok(
    planExplanation.includes('Today’s plan'),
    'code profile shows an explanation of the session plan',
  )
  assert.equal(
    await page.locator('select[aria-label="Session mode"] option[value="words"]').count(),
    0,
    'code profiles use time-based sessions rather than word counts',
  )
  const groupedCode = await page.evaluate(async () => {
    const { CODE_TS } = await import('/src/content/builtin.ts')
    const groups = new Map()
    for (const unit of CODE_TS.units) {
      const lines = groups.get(unit.snippetId) ?? []
      lines.push(unit.text)
      groups.set(unit.snippetId, lines)
    }
    return [...groups.values()].map((lines) => lines.join('\n'))
  })
  assert.ok(
    groupedCode.some((snippet) => codeTarget.includes(snippet)),
    'generated code keeps at least one complete curated snippet together',
  )
  const firstSnippet = groupedCode.find((snippet) =>
    codeTarget.startsWith(snippet),
  )
  assert.ok(firstSnippet, 'code exercise starts with a complete snippet')
  const snippetLines = firstSnippet.split('\n')
  const firstLine = snippetLines[0]
  assert.ok(firstLine && firstLine.length > 12, 'first code line is long enough to test cursor tracking')
  await page.keyboard.type(firstLine.slice(0, 12))
  const initialCodeCaret = await page.locator('.practice-character.is-current').boundingBox()
  const codeEditorBox = await page.locator('.code-editor').boundingBox()
  assert.ok(
    initialCodeCaret !== null &&
      codeEditorBox !== null &&
      initialCodeCaret.x >= codeEditorBox.x &&
      initialCodeCaret.x <= codeEditorBox.x + codeEditorBox.width,
    'code cursor remains inside the minimalistic code editor lane',
  )
  await page.keyboard.type(firstLine.slice(12))
  await page.keyboard.press('Enter')
  for (const [index, line] of snippetLines.entries()) {
    if (index === 0) continue
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
    if (index < snippetLines.length - 1) {
      await page.waitForFunction(
        (expectedIndex) =>
          document
            .querySelector('.practice-word[data-distance="0"]')
            ?.getAttribute('data-word-index') === String(expectedIndex),
        index + 1,
      )
    }
  }
  await page.waitForFunction(
    (expectedIndex) =>
      document
        .querySelector('.practice-word[data-distance="0"]')
        ?.getAttribute('data-word-index') === String(expectedIndex),
    snippetLines.length,
  )
  await page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Restart' }).click()
  await page.waitForFunction(
    () =>
      document
        .querySelector('.practice-character.is-current')
        ?.getAttribute('data-position') === '0',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(450)
  const codeMobile = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    caretX: (() => {
      const rect = document
        .querySelector('.practice-character.is-current')
        ?.getBoundingClientRect()
      return rect === undefined ? -1 : rect.x
    })(),
    editorBox: (() => {
      const rect = document
        .querySelector('.code-editor')
        ?.getBoundingClientRect()
      return rect === undefined ? null : { left: rect.left, right: rect.right }
    })(),
  }))
  assert.ok(
    codeMobile.document <= codeMobile.viewport,
    'code practice has no mobile document overflow',
  )
  assert.ok(
    codeMobile.editorBox !== null &&
      codeMobile.caretX >= codeMobile.editorBox.left &&
      codeMobile.caretX <= codeMobile.editorBox.right,
    'the active code cursor stays visible inside the code editor on mobile',
  )
  await page.setViewportSize({ width: 1280, height: 800 })

  await profileControl.selectOption('natural-en')
  await page.waitForFunction(
    () =>
      document
        .querySelector('.practice-shell')
        ?.getAttribute('data-session-kind') === 'natural',
  )
  await page.waitForFunction(() => {
    const target = document.querySelector('.typing-surface > span.sr-only')?.textContent
    return target !== undefined && !target.includes('\n')
  })
  await page.getByRole('combobox', { name: 'Session mode' }).selectOption('words')
  const wordCountControl = page.getByRole('combobox', { name: 'Word count' })
  for (const count of [100, 250, 500]) {
    await wordCountControl.selectOption(String(count))
    await page.waitForFunction(
      (expected) => {
        const target = document.querySelector('.typing-surface > span.sr-only')?.textContent
        return target?.trim().split(/\s+/).length === expected
      },
      count,
    )
    const exercise = await page
      .locator('.typing-surface > span.sr-only')
      .textContent()
    assert.equal(
      exercise.trim().split(/\s+/).length,
      count,
      `word mode honors its ${count}-word count`,
    )
  }
  await wordCountControl.selectOption('100')
  await page.waitForFunction(() => {
    const target = document.querySelector('.typing-surface > span.sr-only')?.textContent
    return target?.trim().split(/\s+/).length === 100
  })

  await page.getByRole('button', { name: 'Hide controls' }).click()
  assert.equal(
    await page.getByRole('combobox', { name: 'Session mode' }).count(),
    0,
    'minimal mode hides practice controls',
  )
  await page.getByRole('button', { name: 'Show controls' }).click()

  let target = await page
    .locator('.typing-surface > span.sr-only')
    .textContent()
  assert.ok(target && target.length > 100, 'generated a complete practice target')
  assert.equal(target.trim().split(/\s+/).length, 100, 'word mode honors its count')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(
    () => document.querySelectorAll('.practice-word').length === 2,
  )
  await page.waitForTimeout(450)
  const mobileLayout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    overflow: Array.from(document.querySelectorAll('body *'))
      .map((element) => ({
        tag: element.tagName,
        className: element.getAttribute('class'),
        right: element.getBoundingClientRect().right,
        left: element.getBoundingClientRect().left,
        position: getComputedStyle(element).position,
      }))
      .filter((element) => element.right > window.innerWidth + 1),
    caretX: (() => {
      const rect = document
        .querySelector('.practice-character.is-current')
        ?.getBoundingClientRect()
      return rect === undefined ? -1 : rect.x
    })(),
  }))
  assert.ok(
    mobileLayout.document <= mobileLayout.viewport,
    `mobile layout has no horizontal overflow: ${JSON.stringify(mobileLayout)}`,
  )
  assert.ok(
    Math.abs(mobileLayout.caretX - mobileLayout.viewport / 2) < 4,
    'mobile current character stays anchored at the center cursor',
  )
  await page.setViewportSize({ width: 1280, height: 800 })

  await page.keyboard.type(target[0])
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Restart' }).click()
  await page.waitForFunction(
    (previous) =>
      document.querySelector('.typing-surface > span.sr-only')?.textContent !== previous,
    target,
  )
  assert.equal(
    await page.getByRole('progressbar', { name: 'Word progress' }).getAttribute('aria-valuenow'),
    '0',
    'restart clears the current run',
  )
  target = await page
    .locator('.typing-surface > span.sr-only')
    .textContent()

  await page.keyboard.press('Escape')
  await page.getByRole('heading', { name: 'Paused' }).waitFor()
  await page.getByRole('button', { name: 'Resume practice' }).click()

  const firstSpace = target.indexOf(' ')
  assert.ok(firstSpace > 0, 'target begins with a word')
  const firstWord = target.slice(0, firstSpace + 1)
  await page.keyboard.type(firstWord)
  const activeWord = page.locator('.practice-word[data-distance="0"]')
  assert.equal(
    await activeWord.getAttribute('data-word-index'),
    '1',
    'the next word moves to the center after a word transition',
  )
  assert.equal(
    await page
      .locator('.practice-character.is-current')
      .getAttribute('data-position'),
    String(firstSpace + 1),
    'the cursor follows the engine character position',
  )

  const nextCharacter = target[firstSpace + 1]
  assert.ok(nextCharacter, 'target has a character after its first word')
  const wrongCharacter = nextCharacter === 'z' ? 'y' : 'z'
  await page.keyboard.type(wrongCharacter)
  await page.locator('.practice-character.is-wrong').waitFor()
  await page.locator('.correction-hint').waitFor()
  await page.keyboard.press('Backspace')
  await page.keyboard.type(nextCharacter)

  await page.keyboard.type(target.slice(firstSpace + 2), { delay: 0 })
  await page.getByRole('heading', { name: 'Session complete' }).waitFor()
  await page.getByText('Session saved on this device.').waitFor()

  const saved = await page.evaluate(async () => {
    const { openStorage } = await import('/src/storage/indexeddb.ts')
    const storage = await openStorage()
    try {
      const snapshot = await storage.loadSnapshot()
      return {
        sessions: snapshot.sessions.length,
        summaries: snapshot.summaries.length,
        eventLogs: snapshot.events.length,
        errors: snapshot.summaries[0]?.metrics.errors,
        corrections: snapshot.summaries[0]?.metrics.corrections,
        completed: snapshot.summaries[0]?.completed,
      }
    } finally {
      storage.close()
    }
  })

  assert.equal(saved.sessions, 1, 'session metadata persisted')
  assert.equal(saved.summaries, 1, 'session summary persisted')
  assert.equal(saved.eventLogs, 1, 'normalized engine events persisted')
  assert.equal(saved.errors, 1, 'wrong insertion persisted')
  assert.equal(saved.corrections, 1, 'correction persisted')
  assert.equal(saved.completed, true, 'session is complete')
  assert.deepEqual(pageErrors, [], 'page has no uncaught errors')

  console.log('practice browser flow: ok')
} finally {
  await browser.close()
  await server.close()
}
