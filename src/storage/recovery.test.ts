import { describe, expect, it } from 'vitest'
import { parseDraft, serializeDraft, type ActiveSessionDraft } from './recovery'

describe('active-session recovery', () => {
  it('round-trips a valid active-session draft', () => {
    const draft: ActiveSessionDraft = {
      version: 1,
      profileId: 'natural-en',
      mode: 'time',
      length: '14',
      exercise: {
        text: 'hello world',
        units: Array.from('hello world'),
        words: ['hello', 'world'],
        snippetIds: [],
        hash: 'h1',
        seed: 7,
        contentId: 'natural-en',
        contentVersion: '0.1.0',
        focusKeys: [],
        generatedAt: 1000,
        notes: [],
      },
      events: [
        {
          kind: 'insert',
          t: 10,
          code: 'KeyH',
          key: 'h',
          char: 'h',
          layer: 'base',
          repeat: false,
          fromDeadKey: false,
          composition: false,
        },
      ],
      startedAtEpoch: 1_700_000_000_000,
      savedAt: 1_700_000_005_000,
    }

    const parsed = parseDraft(serializeDraft(draft))
    expect(parsed).toEqual(draft)
  })

  it('returns null for malformed drafts', () => {
    expect(parseDraft('not-json')).toBeNull()
    expect(parseDraft(JSON.stringify({ version: 2 }))).toBeNull()
  })
})
