import { describe, expect, it } from 'vitest'
import { BUILTIN_PACKS, CODE_JS, NATURAL_DE, NATURAL_EN } from '../content/builtin'
import {
  CODE_CONTENT_CHARACTER_TARGET,
  codeContentCharacterCount,
  expandedCodeSnippets,
} from '../content/expanded-code'
import {
  contentHash,
  createContentPack,
  generateExercise,
  seedForPlan,
  validateContentPack,
  type ContentPackInput,
} from './generator'
import { endsWithDeadKey, hasForbiddenDeadKeySequence } from './layout'
import { planNextSession, type SessionPlan } from './planner'
import { reduceStats } from './stats'
import type { Band, ContentUnit } from './types'

const NOW = 1_700_000_000_000

function planFor(kind: SessionPlan['kind'], seed: number): SessionPlan {
  return planNextSession({
    profile: reduceStats([], { now: NOW }),
    kind,
    now: NOW,
    seed,
  })
}

function pack(
  overrides: Partial<ContentPackInput> & { units?: ContentUnit[] } = {},
): ContentPackInput {
  return {
    id: 'test',
    profileId: 'test',
    language: 'en',
    version: '1.0.0',
    separator: ' ',
    units: overrides.units ?? [{ text: 'ab', band: 1 }],
    ...overrides,
  }
}

describe('content packs', () => {
  it('validates every built-in pack', () => {
    for (const builtin of BUILTIN_PACKS) {
      const result = validateContentPack(builtin)
      expect(result.problems, builtin.id).toEqual([])
      expect(result.ok).toBe(true)
    }
  })

  it('ships original tagged code packs with ordered snippet lines', () => {
    const codePacks = BUILTIN_PACKS.filter((builtin) => builtin.language === 'code')
    expect(codePacks.map((builtin) => builtin.id)).toEqual([
      'code-java',
      'code-js',
      'code-ts',
      'code-html-css',
    ])
    for (const builtin of codePacks) {
      const groups = new Map<string, ContentUnit[]>()
      for (const unit of builtin.units) {
        expect(unit.snippetId).toBeDefined()
        expect(unit.lineOrder).toBeDefined()
        expect(unit.tags).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/^language:/u),
            expect.stringMatching(/^construct:/u),
            expect.stringMatching(/^symbol-density:/u),
            expect.stringMatching(/^difficulty:/u),
            'provenance:original',
            'license:CC0-1.0',
          ]),
        )
        const group = groups.get(unit.snippetId!) ?? []
        group.push(unit)
        groups.set(unit.snippetId!, group)
      }
      expect(groups.size).toBeGreaterThanOrEqual(12)
      for (const lines of groups.values()) {
        expect(lines.length).toBeGreaterThanOrEqual(2)
        expect(lines.length).toBeLessThanOrEqual(20)
        expect(lines.map((line) => line.lineOrder)).toEqual(
          Array.from({ length: lines.length }, (_, index) => index),
        )
      }
      const source = builtin.id === 'code-java'
        ? expandedCodeSnippets('java')
        : builtin.id === 'code-js'
          ? expandedCodeSnippets('javascript')
          : builtin.id === 'code-ts'
            ? expandedCodeSnippets('typescript')
            : expandedCodeSnippets('html-css')
      expect(source.length, `${builtin.id} snippet count`).toBeGreaterThanOrEqual(900)
      expect(
        codeContentCharacterCount(source),
        `${builtin.id} expanded character pool`,
      ).toBeGreaterThanOrEqual(CODE_CONTENT_CHARACTER_TARGET)
      const uniqueTexts = new Set(
        [...groups.values()].map((lines) =>
          lines
            .slice()
            .sort((left, right) => (left.lineOrder ?? 0) - (right.lineOrder ?? 0))
            .map((line) => line.text)
            .join('\n'),
        ),
      )
      expect(uniqueTexts.size, `${builtin.id} unique snippets`).toBe(groups.size)
    }
  })

  it('covers all Specification §5.3 syntax constructs across the built-in code packs', () => {
    const byId = new Map(
      BUILTIN_PACKS.filter((p) => p.language === 'code').map((p) => [
        p.id,
        p.units.map((u) => u.text).join('\n'),
      ]),
    )

    const java = byId.get('code-java') ?? ''
    const js = byId.get('code-js') ?? ''
    const ts = byId.get('code-ts') ?? ''
    const htmlCss = byId.get('code-html-css') ?? ''

    // Every code pack covers core delimiters and brackets
    for (const [id, text] of byId.entries()) {
      expect(text, `${id} braces`).toContain('{')
      expect(text, `${id} braces`).toContain('}')
      expect(text, `${id} brackets`).toContain('[')
      expect(text, `${id} brackets`).toContain(']')
      expect(text, `${id} parens`).toContain('(')
      expect(text, `${id} parens`).toContain(')')
      expect(text, `${id} angles`).toContain('<')
      expect(text, `${id} angles`).toContain('>')
      expect(text, `${id} at-sign`).toContain('@')
    }

    // Language-specific required constructs (SPECIFICATION.md §5.3)
    expect(java).toContain('|')
    expect(java).toContain('\\')
    expect(js).toContain('=>')
    expect(js).toContain('|')
    expect(js).toContain('\\')
    expect(js).toMatch(/`[^`]*\$\{/u)
    expect(ts).toContain('=>')
    expect(ts).toContain('|')
    expect(ts).toContain('\\')
    expect(ts).toMatch(/`[^`]*\$\{/u)
    expect(htmlCss).toMatch(/<[a-z]+[^>]*="/u)
    expect(htmlCss).toMatch(/\{[^}]*:[^}]*;/u)
    expect(htmlCss).toContain('@media')
  })

  it('has stable hashes for identical content', () => {
    const input = pack()
    const first = createContentPack(input)
    const second = createContentPack(input)
    expect(first.hash).toBe(second.hash)
    expect(first.hash).toMatch(/^[0-9a-f]{8}$/)
    expect(first.hash).toBe(contentHash(input))
  })

  it('detects ß in German content', () => {
    const result = validateContentPack(
      createContentPack(pack({ language: 'de', units: [{ text: 'Straße', band: 1 }] })),
    )
    expect(result.ok).toBe(false)
    expect(result.problems.join(' ')).toContain('ß')
  })

  it('detects dead keys before letters', () => {
    const result = validateContentPack(
      createContentPack(pack({ language: 'code', units: [{ text: '[^a]', band: 1 }] })),
    )
    expect(result.ok).toBe(false)
    expect(result.problems.join(' ')).toContain('dead key')
  })

  it('detects duplicates, untypeable text, and stale hashes', () => {
    const duplicate = createContentPack(
      pack({
        units: [
          { text: 'ab', band: 1 },
          { text: 'ab', band: 2 },
        ],
      }),
    )
    expect(validateContentPack(duplicate).problems.join(' ')).toContain('duplicate')

    const untypeable = createContentPack(
      pack({ units: [{ text: '€', band: 1 }] }),
    )
    expect(validateContentPack(untypeable).problems.join(' ')).toContain('typeable')

    const stale = { ...createContentPack(pack()), hash: 'deadbeef' }
    expect(validateContentPack(stale).problems.join(' ')).toContain('hash')
  })

  it('derives a stable plan seed from ids', () => {
    expect(seedForPlan('p', 123, 'natural')).toBe(seedForPlan('p', 123, 'natural'))
    expect(seedForPlan('p', 123, 'natural')).not.toBe(seedForPlan('p', 124, 'natural'))
  })
})

describe('deterministic generation', () => {
  it('is deterministic for seed 11 on content 0.2.0 and honours recentWindow from word 0', () => {
    const plan = planFor('natural', 11)
    const exercise = generateExercise(plan, NATURAL_EN, {
      unitBudget: 80,
      recentWindow: 8,
    })

    expect(NATURAL_EN.version).toBe('0.2.0')
    expect(exercise.text.length).toBeGreaterThanOrEqual(70)
    expect(exercise.blockRanges?.length).toBeGreaterThanOrEqual(4)
    // Verify no word repeats within the 8-word window (even in the first 8 words!)
    for (let i = 0; i < exercise.words.length; i += 1) {
      for (let j = Math.max(0, i - 8); j < i; j += 1) {
        expect(exercise.words[i]).not.toBe(exercise.words[j])
      }
    }
  })

  it('never repeats a code snippet within a single session when recentWindow is MAX_SAFE_INTEGER', () => {
    const exercise = generateExercise(planFor('code', 7), CODE_JS, {
      unitBudget: 14 * 40 * 5,
      recentWindow: Number.MAX_SAFE_INTEGER,
    })
    const blockIds = (exercise.snippetBlocks ?? []).map((b) => b.id)
    expect(blockIds.length).toBeGreaterThan(5)
    expect(new Set(blockIds).size).toBe(blockIds.length)
  })

  it('is reproducible for the same plan, content, and seed', () => {
    const plan = planFor('natural', 11)
    const first = generateExercise(plan, NATURAL_EN, { unitBudget: 80 })
    const second = generateExercise(plan, NATURAL_EN, { unitBudget: 80 })
    expect(first).toEqual(second)
    expect(first.hash).toBe(second.hash)
  })

  it('changes with the seed', () => {
    const plan = planFor('natural', 11)
    const first = generateExercise(plan, NATURAL_EN, { seed: 1, unitBudget: 80 })
    const second = generateExercise(plan, NATURAL_EN, { seed: 2, unitBudget: 80 })
    expect(first.text).not.toBe(second.text)
  })

  it('respects the unit budget and separator', () => {
    const plan = planFor('natural', 5)
    const exercise = generateExercise(plan, NATURAL_EN, { unitBudget: 40 })
    expect(exercise.text.length).toBeGreaterThan(0)
    expect(exercise.text.length).toBeLessThan(120)
    expect(exercise.text).not.toContain('  ')
    expect(exercise.units).toEqual(Array.from(exercise.text))
    expect(exercise.words.join(' ')).toBe(exercise.text)
    expect(exercise.generatedAt).toBe(plan.createdAt)
    expect(exercise.seed).toBe(plan.seed)
  })

  it('produces exactly the requested text for a single-word pool', () => {
    const content = createContentPack(pack({ units: [{ text: 'ab', band: 1 }] }))
    const exercise = generateExercise(planFor('natural', 1), content, {
      unitBudget: 8,
    })
    expect(exercise.text).toBe('ab ab ab ab ab')
  })

  it('never generates forbidden dead-key sequences in code content', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const exercise = generateExercise(planFor('code', seed), CODE_JS, {
        seed,
        unitBudget: 120,
      })
      expect(hasForbiddenDeadKeySequence(exercise.text), `seed ${seed}`).toBe(false)
      expect(endsWithDeadKey(exercise.text), `seed ${seed}`).toBe(false)
      expect(exercise.text).not.toContain('ß')
    }
  }, 15_000)

  it('generates safe deterministic exercises for every code profile', () => {
    for (const content of BUILTIN_PACKS.filter(
      (builtin) => builtin.language === 'code',
    )) {
      for (let seed = 0; seed < 8; seed += 1) {
        const plan = planFor('code', seed)
        const exercise = generateExercise(plan, content, {
          seed,
          unitBudget: 180,
        })
        expect(exercise.text, `${content.id}, seed ${seed}`).not.toBe('')
        expect(
          hasForbiddenDeadKeySequence(exercise.text),
          `${content.id}, seed ${seed}`,
        ).toBe(false)
        expect(
          endsWithDeadKey(exercise.text),
          `${content.id}, seed ${seed}`,
        ).toBe(false)
      }
    }
  }, 15_000)

  it('keeps curated code snippet lines together and in source order', () => {
    const content = createContentPack(
      pack({
        id: 'grouped-code',
        profileId: 'grouped-code',
        language: 'code',
        separator: '\n',
        units: [
          { text: 'const alpha = 1;', band: 1, snippetId: 'alpha', lineOrder: 0 },
          { text: 'alpha += 2;', band: 1, snippetId: 'alpha', lineOrder: 1 },
          { text: 'const beta = 3;', band: 1, snippetId: 'beta', lineOrder: 0 },
          { text: 'beta += 4;', band: 1, snippetId: 'beta', lineOrder: 1 },
        ],
      }),
    )
    const exercise = generateExercise(planFor('code', 27), content, {
      unitBudget: 1,
      recentWindow: 0,
    })

    const containsSnippet = (first: string, second: string): boolean =>
      exercise.words.some(
        (word, index) =>
          word === first && exercise.words[index + 1] === second,
      )

    expect(
      containsSnippet('const alpha = 1;', 'alpha += 2;') ||
        containsSnippet('const beta = 3;', 'beta += 4;'),
    ).toBe(true)
  })

  it('excludes snippet ids already used by recent sessions', () => {
    const content = createContentPack(
      pack({
        id: 'rotating-code',
        profileId: 'rotating-code',
        language: 'code',
        separator: '\n',
        units: [
          { text: 'const alpha = 1;', band: 1, snippetId: 'alpha', lineOrder: 0 },
          { text: 'return alpha;', band: 1, snippetId: 'alpha', lineOrder: 1 },
          { text: 'const beta = 2;', band: 1, snippetId: 'beta', lineOrder: 0 },
          { text: 'return beta;', band: 1, snippetId: 'beta', lineOrder: 1 },
        ],
      }),
    )
    const exercise = generateExercise(planFor('code', 19), content, {
      unitBudget: 20,
      recentWindow: 10,
      excludeSnippetIds: ['alpha'],
    })

    expect(exercise.snippetIds).toContain('beta')
    expect(exercise.snippetIds).not.toContain('alpha')
    expect(exercise.words.join('\n')).not.toContain('const alpha')
  })

  it('covers forty target-length code sessions without reusing snippets', () => {
    const used = new Set<string>()
    const recentWindow = Number.MAX_SAFE_INTEGER

    for (let session = 0; session < 40; session += 1) {
      const exercise = generateExercise(planFor('code', session), CODE_JS, {
        unitBudget: 14 * 40 * 5,
        recentWindow,
        excludeSnippetIds: [...used],
      })
      expect(exercise.notes.join(' '), `session ${session + 1}`).not.toContain(
        'pool was too small',
      )
      expect(exercise.snippetIds.length, `session ${session + 1}`).toBeGreaterThan(0)
      for (const snippetId of exercise.snippetIds) {
        expect(used.has(snippetId), `${snippetId} repeated`).toBe(false)
        used.add(snippetId)
      }
    }
  }, 15_000)

  it('never generates ß in German content', () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const exercise = generateExercise(planFor('natural', seed), NATURAL_DE, {
        seed,
        unitBudget: 120,
      })
      expect(exercise.text).not.toContain('ß')
    }
  })

  it('rejects content the content class cannot produce', () => {
    const altgrOnly = createContentPack(
      pack({ units: [{ text: '[ab]', band: 1 }] }),
    )
    expect(() =>
      generateExercise(planFor('natural', 1), altgrOnly, { unitBudget: 20 }),
    ).toThrow(/empty exercise/)
  })

  it('rejects an invalid pack before generating', () => {
    const invalid = { ...NATURAL_EN, hash: '00000000' }
    expect(() => generateExercise(planFor('natural', 1), invalid)).toThrow(
      /invalid content pack/i,
    )
  })

  it('notes when the pool is exhausted', () => {
    const tiny = createContentPack(pack({ units: [{ text: 'ab', band: 1 }] }))
    const exercise = generateExercise(planFor('natural', 1), tiny, {
      unitBudget: 400,
    })
    expect(exercise.notes.join(' ')).toContain('too small')
  })
})

describe('band weighting', () => {
  it('does not allow band-3-only blocks to escape the unfamiliarity note', () => {
    const units: ContentUnit[] = [
      { text: 'ab', band: 3 },
      { text: 'cd', band: 3 },
    ]
    const content = createContentPack(pack({ units }))
    const exercise = generateExercise(planFor('natural', 1), content, {
      unitBudget: 12,
    })
    expect(exercise.notes.join(' ')).toContain('too small')
  })

  it('accepts bands 1, 2, and 3 only', () => {
    const bad = createContentPack({
      ...pack(),
      units: [{ text: 'ab', band: 4 as unknown as Band }],
    })
    expect(validateContentPack(bad).problems.join(' ')).toContain('band')
  })
})
