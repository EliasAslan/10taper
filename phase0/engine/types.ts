export type Layer = 'base' | 'shift' | 'altgr' | 'dead' | 'other'

export interface InsertInput {
  kind: 'insert'
  t: number
  code: string
  key: string
  char: string
  layer: Layer
  repeat: boolean
  composition: boolean
}

export interface BackspaceInput {
  kind: 'backspace'
  t: number
  repeat: boolean
}

export interface BlurInput {
  kind: 'blur'
  t: number
}

export interface FocusInput {
  kind: 'focus'
  t: number
}

export type InputEvent = InsertInput | BackspaceInput | BlurInput | FocusInput

export type FirstAttempt = 'unset' | 'correct' | 'wrong'
export type SessionPhase = 'ready' | 'error' | 'finished'

export interface ErrorRecord {
  id: number
  seq: number
  t: number
  position: number
  expectedChar: string
  actualChar: string
  expectedCode: string
  actualCode: string
  layer: Layer
  attemptIndexAtPosition: number
  repairLatencyMs?: number
}

export interface CorrectionRecord {
  id: number
  seq: number
  t: number
  position: number
  deletedChar: string
  deletedExpected: string
  linkedErrorId: number | null
  cycleMs: number
}

export interface BlockedRecord {
  id: number
  seq: number
  t: number
  position: number
  attemptedCode: string
  attemptedChar: string
}

export interface IdleDeleteRecord {
  id: number
  seq: number
  t: number
  position: number
}

export interface SessionState {
  target: string[]
  buffer: string[]
  position: number
  phase: SessionPhase
  firstAttempts: FirstAttempt[]
  errors: ErrorRecord[]
  corrections: CorrectionRecord[]
  blocked: BlockedRecord[]
  idleDeletes: IdleDeleteRecord[]
  eventSeq: number
  startedAt: number | null
  endedAt: number | null
  lastEventAt: number | null
  activeMs: number
  pendingErrorId: number | null
  firstErrorAtPosition: Array<number | null>
  errorCountAtPosition: number[]
  repairCompletedAt: Array<number | null>
}
