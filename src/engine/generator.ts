import {
  endsWithDeadKey,
  fingerFor,
  hasForbiddenDeadKeySequence,
  isTypeable,
  type AllowedLayer,
} from './layout'
import { seedFromString, createRng, hashString, type Rng } from './prng'
import { totalMinutes, type SessionPlan } from './planner'
import type { ContentPack, ContentUnit, Exercise, ExerciseBlockRange } from './types'

/**
 * Deterministic exercise selection from a versioned content pack.
 * No I/O, no clock, no `Math.random`; the seed and plan fully determine output.
 * Rules are owned by `docs/TRAINING_ENGINE.md` §11.
 */

export interface GenerateOptions {
  /** Overrides `plan.seed`; used by tests and previews. */
  seed?: number
  /** Overrides the plan-derived character budget. */
  unitBudget?: number
  /** Ensures at least this many word/line units are emitted (for word-count mode). */
  minWords?: number
  /** How many recent words to avoid repeating. Default 8. */
  recentWindow?: number
  /** Excludes code snippets used by recent completed sessions. */
  excludeSnippetIds?: readonly string[]
}

export type ContentPackInput = Omit<ContentPack, 'hash'>

const ALL_LAYERS = ['base', 'shift', 'altgr', 'dead'] as const
const BAND_WEIGHT = { 1: 1, 2: 0.6, 3: 0.3 } as const

export function contentHash(pack: ContentPackInput): string {
  return hashString(
    JSON.stringify({
      id: pack.id,
      profileId: pack.profileId,
      language: pack.language,
      version: pack.version,
      separator: pack.separator,
      units: pack.units.map((unit) =>
        unit.snippetId === undefined && unit.lineOrder === undefined
          ? [unit.text, unit.band, unit.tags ?? []]
          : [
              unit.text,
              unit.band,
              unit.tags ?? [],
              unit.snippetId ?? null,
              unit.lineOrder ?? null,
            ],
      ),
    }),
  )
}

export function createContentPack(input: ContentPackInput): ContentPack {
  return { ...input, hash: contentHash(input) }
}

export interface ContentValidation {
  ok: boolean
  problems: string[]
}

export function validateContentPack(pack: ContentPack): ContentValidation {
  const problems: string[] = []

  if (pack.id.trim() === '') problems.push('content id is empty')
  if (pack.profileId.trim() === '') problems.push('profile id is empty')
  if (pack.version.trim() === '') problems.push('content version is empty')
  if (pack.separator === '') problems.push('separator is empty')
  if (pack.units.length === 0) problems.push('content has no units')

  const seen = new Set<string>()
  const snippetLines = new Map<string, Set<number>>()
  const snippetUnits = new Map<string, ContentUnit[]>()
  for (const unit of pack.units) {
    const label = JSON.stringify(unit.text)
    if (unit.text === '') problems.push('empty unit')
    if (unit.band !== 1 && unit.band !== 2 && unit.band !== 3) {
      problems.push(`${label}: band must be 1, 2, or 3`)
    }
    if (unit.text.includes(pack.separator)) {
      problems.push(`${label}: contains the separator`)
    }
    if (!isTypeable(unit.text, ALL_LAYERS)) {
      problems.push(`${label}: not typeable on the Swiss layout`)
    }
    if (hasForbiddenDeadKeySequence(unit.text)) {
      problems.push(`${label}: dead key immediately before a letter`)
    }
    if (pack.language === 'de' && unit.text.includes('ß')) {
      problems.push(`${label}: German Swiss content must not contain ß`)
    }
    if (pack.language !== 'code' && seen.has(unit.text)) {
      problems.push(`${label}: duplicate unit`)
    }
    seen.add(unit.text)
    if (unit.snippetId !== undefined || unit.lineOrder !== undefined) {
      if (
        unit.snippetId === undefined ||
        unit.snippetId.trim() === '' ||
        !Number.isInteger(unit.lineOrder) ||
        (unit.lineOrder ?? -1) < 0
      ) {
        problems.push(`${label}: snippet lines need an id and non-negative order`)
      } else {
        const lineOrder = unit.lineOrder
        const orders = snippetLines.get(unit.snippetId) ?? new Set<number>()
        if (lineOrder === undefined) {
          continue
        }
        if (orders.has(lineOrder)) {
          problems.push(`${unit.snippetId}: duplicate line order ${lineOrder}`)
        }
        orders.add(lineOrder)
        snippetLines.set(unit.snippetId, orders)
        const lines = snippetUnits.get(unit.snippetId) ?? []
        lines.push(unit)
        snippetUnits.set(unit.snippetId, lines)
      }
    }
  }
  for (const [snippetId, orders] of snippetLines) {
    const orderedUnits = (snippetUnits.get(snippetId) ?? [])
      .slice()
      .sort((a, b) => (a.lineOrder ?? 0) - (b.lineOrder ?? 0))
    for (let index = 0; index < orderedUnits.length; index += 1) {
      if (!orders.has(index)) {
        problems.push(`${snippetId}: line orders must be contiguous from zero`)
        break
      }
    }
    const snippetText = orderedUnits.map((unit) => unit.text).join(pack.separator)
    if (hasForbiddenDeadKeySequence(snippetText)) {
      problems.push(`${snippetId}: dead key immediately before a letter`)
    }
  }

  if (contentHash(pack) !== pack.hash) {
    problems.push('content hash does not match its contents')
  }

  return { ok: problems.length === 0, problems }
}

const validationCache = new WeakMap<
  ContentPack,
  { hash: string; unitCount: number; result: ContentValidation }
>()

function validateCached(pack: ContentPack): ContentValidation {
  const cached = validationCache.get(pack)
  if (
    cached !== undefined &&
    cached.hash === pack.hash &&
    cached.unitCount === pack.units.length
  ) {
    return cached.result
  }
  const result = validateContentPack(pack)
  if (result.ok) {
    validationCache.set(pack, {
      hash: pack.hash,
      unitCount: pack.units.length,
      result,
    })
  }
  return result
}

const groupCache = new WeakMap<
  ContentPack,
  { hash: string; byLayer: Map<string, ContentGroup[]> }
>()

function getCachedGroups(
  content: ContentPack,
  allowedLayers: readonly AllowedLayer[],
): ContentGroup[] {
  let entry = groupCache.get(content)
  if (entry === undefined || entry.hash !== content.hash) {
    entry = { hash: content.hash, byLayer: new Map() }
    groupCache.set(content, entry)
  }
  const layerKey = [...allowedLayers].sort().join(',')
  let cached = entry.byLayer.get(layerKey)
  if (cached === undefined) {
    const emptyExcluded = new Set<string>()
    const allowedUnits = content.units.filter((unit) =>
      candidateAllowed(unit, content, allowedLayers, emptyExcluded),
    )
    cached = groupContent(allowedUnits)
    entry.byLayer.set(layerKey, cached)
  }
  return cached
}

export function generateExercise(
  plan: SessionPlan,
  content: ContentPack,
  options: GenerateOptions = {},
): Exercise {
  const validation = validateCached(content)
  if (!validation.ok) {
    throw new Error(
      `Invalid content pack ${content.id}: ${validation.problems.join('; ')}`,
    )
  }

  const seed = options.seed ?? plan.seed
  const rng = createRng(seed)
  const recentWindow = Math.max(0, options.recentWindow ?? 8)
  const excludedSnippetIds = new Set(options.excludeSnippetIds ?? [])
  const total = Math.max(1, totalMinutes(plan))
  const minWords = Math.max(0, options.minWords ?? 0)
  const unitBudget =
    options.unitBudget ?? Math.max(1, Math.round(total * plan.targetWpm * 5))

  const notes: string[] = []
  const words: string[] = []
  const recent: string[] = []
  const snippetBlocks: { id: string; lineCount: number }[] = []
  const blockRanges: ExerciseBlockRange[] = []
  let totalCharCursor = 0
  let lastDominantHand: 'left' | 'right' | null = null
  let consecutiveSameHand = 0
  let poolExhausted = false

  for (let blockIndex = 0; blockIndex < plan.blocks.length; blockIndex += 1) {
    const block = plan.blocks[blockIndex]!
    const isLastBlock = blockIndex === plan.blocks.length - 1
    const blockBudget = Math.max(
      1,
      Math.round((unitBudget * block.minutes) / total),
    )
    let used = 0
    let attempts = 0
    let blockFocusGroupHits = 0
    let blockGroupsChosen = 0
    // Unfamiliarity is capped per block, not cumulatively across the session.
    let blockUnfamiliarChars = 0
    const maxAttempts = Math.max(20, (blockBudget + minWords * 8) * 4)

    const allGroups = getCachedGroups(content, block.allowedLayers)
    const groups =
      excludedSnippetIds.size === 0
        ? allGroups
        : allGroups.filter((g) => !excludedSnippetIds.has(g.id))

    if (groups.length === 0) {
      notes.push(`Block ${block.kind} had no typeable content.`)
      continue
    }
    const blockStart =
      totalCharCursor + (words.length > 0 ? content.separator.length : 0)
    const hasTargets =
      block.focusKeys.length > 0 ||
      block.reviewKeys.length > 0 ||
      block.bigrams.length > 0 ||
      ((block.targetWords?.length ?? 0) > 0 || (block.targetTerms?.length ?? 0) > 0)

    while (
      (used < blockBudget || (isLastBlock && words.length < minWords)) &&
      attempts < maxAttempts
    ) {
      attempts += 1
      const recentSet = recentWindow > 0 ? new Set(recent) : null
      const candidates =
        recentSet === null
          ? groups
          : groups.filter((group) => !recentSet.has(group.id))

      // Falling back to the whole pool means the recent-avoidance window could
      // not be honoured; record it instead of silently repeating content.
      if (recentWindow > 0 && candidates.length === 0) {
        poolExhausted = true
      }
      const available = candidates.length > 0 ? candidates : groups

      // A block that can only draw on band-3 material is entirely unfamiliar.
      if (available.length > 0 && available.every((group) => group.band === 3)) {
        poolExhausted = true
      }

      // Keep unfamiliar material at or below 30 % of the block; in warmup/flow
      // blocks without focus targets, cap unfamiliar Band-3 even tighter (12%).
      const unfamiliarCap = hasTargets ? 0.3 : 0.12
      const allowUnfamiliar =
        used === 0 || blockUnfamiliarChars / Math.max(1, used) < unfamiliarCap
      const weighted = available.filter(
        (group) => allowUnfamiliar || group.band !== 3,
      )
      const pool = weighted.length > 0 ? weighted : available
      if (weighted.length === 0) poolExhausted = true

      // Constrained coverage deficit boost: steer target-key exposure toward ~42%
      // of units in focus/integration blocks while keeping natural interleaving.
      const achievedFocusShare =
        blockGroupsChosen > 0 ? blockFocusGroupHits / blockGroupsChosen : 0
      const deficitBoost = hasTargets
        ? 1 + 4 * Math.max(0, 0.42 - achievedFocusShare)
        : 1

      const chosen = pickWeighted(
        pool,
        pool.map((group) =>
          groupWeight(
            group,
            block,
            deficitBoost,
            consecutiveSameHand >= 2 ? lastDominantHand : null,
          ),
        ),
        rng,
      )
      if (chosen === null) break
      if (content.language === 'code') {
        snippetBlocks.push({ id: chosen.id, lineCount: chosen.units.length })
      }

      blockGroupsChosen += 1
      if (groupTouchesTargets(chosen, block)) {
        blockFocusGroupHits += 1
      }
      if (chosen.dominantHand !== null) {
        if (chosen.dominantHand === lastDominantHand) {
          consecutiveSameHand += 1
        } else {
          lastDominantHand = chosen.dominantHand
          consecutiveSameHand = 1
        }
      }

      for (const unit of chosen.units) {
        const sep = words.length > 0 ? content.separator.length : 0
        words.push(unit.text)
        const added = unit.text.length + sep
        used += added
        totalCharCursor += added
        if (unit.band === 3) blockUnfamiliarChars += unit.text.length
      }

      if (recentWindow > 0) {
        recent.push(chosen.id)
        if (
          recentWindow < Number.MAX_SAFE_INTEGER &&
          recent.length > recentWindow
        ) {
          recent.shift()
        }
      }
    }

    if (totalCharCursor >= blockStart && words.length > 0) {
      blockRanges.push({
        kind: block.kind,
        start: words.length === chosenCountBefore(blockRanges) ? 0 : blockStart,
        end: totalCharCursor,
        focusKeys: [...block.focusKeys],
      })
    }

    if (used < blockBudget) poolExhausted = true
  }

  // A target must not end with a dead key: nothing follows to flush it.
  while (words.length > 0 && endsWithDeadKey(words.join(content.separator))) {
    words.pop()
    if (content.language === 'code' && snippetBlocks.length > 0) {
      const lastBlock = snippetBlocks[snippetBlocks.length - 1]
      if (lastBlock !== undefined) {
        if (lastBlock.lineCount <= 1) {
          snippetBlocks.pop()
        } else {
          lastBlock.lineCount -= 1
        }
      }
    }
  }

  if (words.length === 0) {
    throw new Error(`Content pack ${content.id} produced an empty exercise`)
  }

  const text = words.join(content.separator)
  const units = Array.from(text)
  if (hasForbiddenDeadKeySequence(text)) {
    throw new Error(
      `Generated exercise contains a dead key before a letter in content ${content.id}`,
    )
  }
  if (endsWithDeadKey(text)) {
    throw new Error(`Generated exercise ends with a dead key in content ${content.id}`)
  }

  // Clamp blockRanges cleanly to final `units.length`.
  const normalizedBlockRanges: ExerciseBlockRange[] = []
  let prevEnd = 0
  for (const range of blockRanges) {
    const start = prevEnd
    const end = Math.min(units.length, Math.max(start, range.end))
    if (end > start) {
      normalizedBlockRanges.push({
        kind: range.kind,
        start,
        end,
        focusKeys: range.focusKeys,
      })
      prevEnd = end
    }
  }
  if (normalizedBlockRanges.length > 0) {
    const last = normalizedBlockRanges[normalizedBlockRanges.length - 1]
    if (last !== undefined && last.end < units.length) {
      last.end = units.length
    }
  }

  if (poolExhausted) {
    notes.push('Content pool was too small for the requested length.')
  }

  const uniqueSnippetIds = [...new Set(snippetBlocks.map((b) => b.id))]

  return {
    text,
    units,
    words,
    snippetIds: uniqueSnippetIds,
    snippetBlocks: content.language === 'code' ? snippetBlocks : undefined,
    blockRanges: normalizedBlockRanges,
    hash: hashString(`${content.hash}|${seed}|${text}`),
    seed,
    contentId: content.id,
    contentVersion: content.version,
    focusKeys: plan.focus.map((entry) => entry.key),
    generatedAt: plan.createdAt,
    notes,
  }
}

function chosenCountBefore(ranges: readonly ExerciseBlockRange[]): number {
  return ranges.length === 0 ? 0 : -1
}

/** Stable seed for a plan when the caller only has ids. */
export function seedForPlan(profileId: string, createdAt: number, kind: string): number {
  return seedFromString(`${profileId}|${kind}|${createdAt}`)
}

function candidateAllowed(
  unit: ContentUnit,
  content: ContentPack,
  allowedLayers: readonly AllowedLayer[],
  excludedSnippetIds: ReadonlySet<string>,
): boolean {
  if (unit.text === '') return false
  if (unit.text.includes(content.separator)) return false
  if (unit.snippetId !== undefined && excludedSnippetIds.has(unit.snippetId)) {
    return false
  }
  if (!isTypeable(unit.text, allowedLayers)) return false
  if (hasForbiddenDeadKeySequence(unit.text)) return false
  if (content.language === 'de' && unit.text.includes('ß')) return false
  return true
}

interface ContentGroup {
  id: string
  band: ContentUnit['band']
  units: ContentUnit[]
  combinedText: string
  dominantHand: 'left' | 'right' | null
}

function dominantHandOf(text: string): 'left' | 'right' | null {
  let left = 0
  let right = 0
  for (const ch of text) {
    const f = fingerFor(ch)
    if (f === null || f.finger === 'thumb') continue
    if (f.hand === 'left') left += 1
    else right += 1
  }
  if (left + right < 3) return null
  if (left >= right * 2) return 'left'
  if (right >= left * 2) return 'right'
  return null
}

function groupContent(units: readonly ContentUnit[]): ContentGroup[] {
  const grouped = new Map<string, ContentUnit[]>()
  units.forEach((unit, index) => {
    const id = unit.snippetId ?? `unit:${index}`
    const group = grouped.get(id) ?? []
    group.push(unit)
    grouped.set(id, group)
  })

  return [...grouped.entries()].map(([id, group]) => {
    const ordered = group
      .slice()
      .sort((a, b) => (a.lineOrder ?? 0) - (b.lineOrder ?? 0))
    const combinedText = ordered.map((u) => u.text).join('\n')
    return {
      id,
      band: Math.max(...ordered.map((unit) => unit.band)) as ContentUnit['band'],
      units: ordered,
      combinedText,
      dominantHand: dominantHandOf(combinedText),
    }
  })
}

function groupTouchesTargets(
  group: ContentGroup,
  block: {
    focusKeys: readonly string[]
    reviewKeys: readonly string[]
    bigrams: readonly string[]
    targetWords?: readonly string[]
    targetTerms?: readonly string[]
  },
): boolean {
  if (block.targetWords !== undefined) {
    for (const word of block.targetWords) {
      if (group.combinedText === word || group.combinedText.includes(word)) {
        return true
      }
    }
  }
  if (block.targetTerms !== undefined) {
    for (const term of block.targetTerms) {
      if (group.combinedText.includes(term)) return true
    }
  }
  for (const key of block.focusKeys) {
    if (group.combinedText.includes(key)) return true
  }
  for (const bigram of block.bigrams) {
    if (group.combinedText.includes(bigram)) return true
  }
  for (const key of block.reviewKeys) {
    if (group.combinedText.includes(key)) return true
  }
  return false
}

function groupWeight(
  group: ContentGroup,
  block: {
    focusKeys: readonly string[]
    reviewKeys: readonly string[]
    bigrams: readonly string[]
    targetWords?: readonly string[]
    targetTerms?: readonly string[]
  },
  deficitBoost: number,
  fatiguedHand: 'left' | 'right' | null,
): number {
  const hasTargets =
    block.focusKeys.length > 0 ||
    block.reviewKeys.length > 0 ||
    block.bigrams.length > 0 ||
    ((block.targetWords?.length ?? 0) > 0 || (block.targetTerms?.length ?? 0) > 0)

  // Base weight: in warm-up / flow blocks (no focus targets), heavily favor
  // familiar Band 1 & 2 fluency units over Band 3 unfamiliar items.
  let base: number = BAND_WEIGHT[group.band]
  if (!hasTargets && group.band === 3) {
    base = 0.08
  }

  let targetGain = 0
  if (block.targetWords !== undefined) {
    for (const word of block.targetWords) {
      if (group.combinedText === word) {
        targetGain += 14 * deficitBoost
      } else if (group.combinedText.includes(word)) {
        targetGain += 7 * deficitBoost
      }
    }
  }
  if (block.targetTerms !== undefined) {
    for (const term of block.targetTerms) {
      if (group.combinedText.includes(term)) {
        targetGain += (7 + 2 * Math.min(3, countOccurrences(group.combinedText, term) - 1)) * deficitBoost
      }
    }
  }
  for (const key of block.focusKeys) {
    const hits = countOccurrences(group.combinedText, key)
    if (hits > 0) {
      // Do not divide away single-occurrence code snippets: give an immediate
      // presence bonus plus diminishing returns for extra occurrences.
      targetGain += (6 + 2.5 * Math.min(4, hits - 1)) * deficitBoost
    }
  }
  for (const bigram of block.bigrams) {
    const hits = countOccurrences(group.combinedText, bigram)
    if (hits > 0) {
      targetGain += (4.5 + 2 * Math.min(3, hits - 1)) * deficitBoost
    }
  }
  for (const key of block.reviewKeys) {
    const hits = countOccurrences(group.combinedText, key)
    if (hits > 0) {
      targetGain += (3 + 1.5 * Math.min(3, hits - 1)) * deficitBoost
    }
  }

  let weight = base + targetGain
  if (fatiguedHand !== null && group.dominantHand === fatiguedHand) {
    weight *= 0.45
  }
  return Math.max(0.01, weight)
}

function countOccurrences(haystack: string, needle: string): number {
  if (needle === '') return 0
  let count = 0
  let index = haystack.indexOf(needle)
  while (index !== -1) {
    count += 1
    index = haystack.indexOf(needle, index + needle.length)
  }
  return count
}

function pickWeighted<T>(
  items: readonly T[],
  weights: readonly number[],
  rng: Rng,
): T | null {
  if (items.length === 0) return null
  let total = 0
  for (const weight of weights) total += weight
  if (!(total > 0)) return items[0] ?? null

  let target = rng.next() * total
  for (let index = 0; index < items.length; index += 1) {
    target -= weights[index] ?? 0
    if (target <= 0) return items[index] ?? null
  }
  return items[items.length - 1] ?? null
}
