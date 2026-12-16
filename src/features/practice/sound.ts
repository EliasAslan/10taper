/**
 * Zero-dependency Web Audio micro-modal switch & typewriter acoustic engine.
 *
 * - Zero-latency `WaveShaperNode` (`tanh`) soft-clipping master bus (0 ms
 *   lookahead, unlike `DynamicsCompressorNode`'s 6 ms delay).
 * - Four instrument switch profiles: `tactile`, `thocky`, `typewriter`, `quiet`.
 * - Distinct voices for base keys, Shift/AltGr chords, Swiss accent-key latch,
 *   Space, Tab stabilizer, Backspace, Return, Error vs Blocked knock, and
 *   Session completion settle.
 * - Cadence-aware envelope tightening above ~110 WPM (`dtMs < 110`).
 */

import type { Layer } from '../../engine/types'
import type { SoundProfile } from '../../storage/schema'

interface AudioRig {
  ctx: AudioContext
  masterGain: GainNode
  shaper: WaveShaperNode
  whiteBuffer: AudioBuffer
  pinkBuffer: AudioBuffer
}

const MASTER_HEADROOM = 0.72

let sharedRig: AudioRig | null = null
let currentProfile: SoundProfile = 'tactile'
let currentVolume = 0.7
let lastStrikeTime = 0

function makeSoftClipCurve(samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4))
  const drive = 1.35
  const norm = Math.tanh(drive)
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1
    curve[i] = Math.tanh(x * drive) / norm
  }
  return curve
}

function createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.25)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1
  }
  return buffer
}

function createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.25)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1
    b0 = 0.99765 * b0 + white * 0.099046
    b1 = 0.963 * b1 + white * 0.2965164
    b2 = 0.57 * b2 + white * 1.0526913
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.22))
  }
  return buffer
}

function getRig(allowResume = true): AudioRig | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  if (Ctor === undefined) return null

  if (sharedRig !== null && sharedRig.ctx.state === 'closed') {
    sharedRig = null
  }

  if (sharedRig === null) {
    const ctx = new Ctor()
    const masterGain = ctx.createGain()
    masterGain.gain.value = currentVolume * MASTER_HEADROOM
    const shaper = ctx.createWaveShaper()
    shaper.curve = makeSoftClipCurve()
    shaper.oversample = 'none'
    masterGain.connect(shaper)
    shaper.connect(ctx.destination)
    sharedRig = {
      ctx,
      masterGain,
      shaper,
      whiteBuffer: createWhiteNoiseBuffer(ctx),
      pinkBuffer: createPinkNoiseBuffer(ctx),
    }
  }

  if (sharedRig.ctx.state === 'suspended' && allowResume) {
    void sharedRig.ctx.resume().catch(() => undefined)
  }

  return sharedRig
}

/** Sync user sound profile and volume (0..100 or 0..1). */
export function setSoundSettings(options: {
  profile?: SoundProfile
  volume?: number
}): void {
  if (options.profile !== undefined) {
    currentProfile = options.profile
  }
  if (options.volume !== undefined && Number.isFinite(options.volume)) {
    const normalized =
      options.volume > 1 ? options.volume / 100 : options.volume
    currentVolume = Math.max(0.05, Math.min(1, normalized))
    if (sharedRig !== null && sharedRig.ctx.state !== 'closed') {
      sharedRig.masterGain.gain.setTargetAtTime(
        currentVolume * MASTER_HEADROOM,
        sharedRig.ctx.currentTime,
        0.015,
      )
    }
  }
}

export async function unlockAudio(): Promise<boolean> {
  try {
    const rig = getRig(true)
    if (rig === null) return false
    if (rig.ctx.state === 'suspended') {
      await rig.ctx.resume()
    }
    return rig.ctx.state === 'running'
  } catch {
    return false
  }
}

/** Small organic variation (±range, default 3%) — avoids robotic clicks without sounding melodic. */
function jitter(base: number, range = 0.03): number {
  return base * (1 + (Math.random() * 2 - 1) * range)
}

/**
 * Runs a synthesis callback immediately when AudioContext is running, or
 * resumes it on a fresh user gesture and plays once if resume completes fast
 * (within 120 ms) so the very first keypress is never silently dropped.
 */
function withRunningRig(play: (rig: AudioRig) => void): void {
  const rig = getRig(true)
  if (rig === null) return
  if (rig.ctx.state === 'running') {
    play(rig)
    return
  }
  if (rig.ctx.state === 'suspended') {
    const requestedAt = performance.now()
    void rig.ctx
      .resume()
      .then(() => {
        if (
          rig.ctx.state === 'running' &&
          performance.now() - requestedAt <= 140
        ) {
          play(rig)
        }
      })
      .catch(() => undefined)
  }
}

/** Plays a subtle 2-key mechanical cadence preview (guaranteed after resume). */
export async function playSoundPreview(): Promise<void> {
  const ok = await unlockAudio()
  if (!ok) return
  playKeyClick()
  window.setTimeout(() => {
    playSpaceClick()
  }, 85)
}

function playNoiseTransient(
  rig: AudioRig,
  startTime: number,
  duration: number,
  filterType: BiquadFilterType,
  frequency: number,
  q: number,
  peakGain: number,
  pink = false,
  attack = 0.0012,
): void {
  const { ctx, masterGain } = rig
  const source = ctx.createBufferSource()
  source.buffer = pink ? rig.pinkBuffer : rig.whiteBuffer

  const filter = ctx.createBiquadFilter()
  filter.type = filterType
  filter.frequency.setValueAtTime(frequency, startTime)
  filter.Q.setValueAtTime(q, startTime)

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  source.connect(filter)
  filter.connect(gain)
  gain.connect(masterGain)

  source.onended = () => {
    source.disconnect()
    filter.disconnect()
    gain.disconnect()
  }

  const offset = Math.random() * 0.14
  source.start(startTime, offset, duration + 0.008)
}

function playBodyThump(
  rig: AudioRig,
  startTime: number,
  startHz: number,
  endHz: number,
  duration: number,
  peakGain: number,
  type: OscillatorType = 'triangle',
): void {
  const { ctx, masterGain } = rig
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(startHz, startTime)
  osc.frequency.exponentialRampToValueAtTime(Math.max(24, endHz), startTime + duration * 0.85)

  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.0018)
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  osc.connect(gain)
  gain.connect(masterGain)
  osc.onended = () => {
    osc.disconnect()
    gain.disconnect()
  }

  osc.start(startTime)
  osc.stop(startTime + duration + 0.004)
}

export interface KeyClickOptions {
  layer?: Layer
  dtMs?: number
}

/** Primary alpha/symbol strike, shaped by active switch profile, layer, and cadence. */
export function playKeyClick(options: KeyClickOptions = {}): void {
  try {
    withRunningRig((rig) => {
    const now = rig.ctx.currentTime
    const autoDt =
      options.dtMs ??
      (lastStrikeTime > 0 ? (now - lastStrikeTime) * 1000 : 180)
    lastStrikeTime = now

    // Cadence tightening above ~110 WPM: shorten decay up to 28% so fast bursts stay crisp.
    const tighten = autoDt < 110 ? Math.max(0.72, autoDt / 110) : 1
    const chordWeight =
      options.layer === 'altgr' ? 1.14 : options.layer === 'shift' ? 1.08 : 1

    if (currentProfile === 'quiet') {
      playNoiseTransient(
        rig,
        now,
        0.012 * tighten,
        'bandpass',
        jitter(920, 0.03),
        1.6,
        0.13 * chordWeight,
        true,
      )
      playBodyThump(rig, now, jitter(125), 54, 0.016 * tighten, 0.07 * chordWeight, 'sine')
      return
    }

    if (currentProfile === 'thocky') {
      playNoiseTransient(
        rig,
        now,
        0.02 * tighten,
        'lowpass',
        jitter(620, 0.03),
        1.4,
        0.3 * chordWeight,
        true,
      )
      playNoiseTransient(
        rig,
        now + 0.001,
        0.011 * tighten,
        'bandpass',
        jitter(1380, 0.03),
        2.1,
        0.13,
        true,
      )
      playBodyThump(
        rig,
        now,
        jitter(122, 0.025),
        46,
        0.026 * tighten,
        0.21 * chordWeight,
        'sine',
      )
      return
    }

    if (currentProfile === 'typewriter') {
      playNoiseTransient(
        rig,
        now,
        0.013 * tighten,
        'bandpass',
        jitter(3250, 0.04),
        1.4,
        0.2,
      )
      playNoiseTransient(
        rig,
        now + 0.0015,
        0.024 * tighten,
        'bandpass',
        jitter(1520, 0.04),
        3.8,
        0.22 * chordWeight,
      )
      playBodyThump(rig, now, jitter(165), 62, 0.028 * tighten, 0.15 * chordWeight)
      if (tighten > 0.82) {
        playNoiseTransient(
          rig,
          now + 0.021 * tighten,
          0.01,
          'highpass',
          jitter(2750, 0.04),
          0.9,
          0.038 * tighten,
        )
      }
      return
    }

    // Default: 'tactile' — 2-stage mechanical tactile bump + clean PBT bottom-out.
    playNoiseTransient(
      rig,
      now,
      0.009 * tighten,
      'bandpass',
      jitter(2650, 0.03),
      2.0,
      0.19,
    )
    playNoiseTransient(
      rig,
      now + 0.002,
      0.018 * tighten,
      'bandpass',
      jitter(1180, 0.03),
      2.4,
      0.21 * chordWeight,
      true,
    )
    playBodyThump(
      rig,
      now,
      jitter(146, 0.025),
      56,
      0.023 * tighten,
      0.16 * chordWeight,
    )
    })
  } catch {
    // Never interfere with typing.
  }
}

/** Crisp mechanical latch tick when a Swiss accent key (`^`, `` ` ``, `~`, `´`, `¨`) is armed. */
export function playDeadKeyLatch(): void {
  try {
    withRunningRig((rig) => {
    const now = rig.ctx.currentTime
    const scale = currentProfile === 'quiet' ? 0.55 : 1
    playNoiseTransient(
      rig,
      now,
      0.009,
      'bandpass',
      jitter(3550, 0.025),
      3.4,
      0.14 * scale,
      false,
      0.0008,
    )
    playBodyThump(rig, now, 260, 140, 0.011, 0.06 * scale)
    })
  } catch {
    // Ignore audio errors.
  }
}

/** Stabilizer double-tap for Tab auto-indent (fired once per Tab press). */
export function playTabClick(): void {
  try {
    withRunningRig((rig) => {
      const now = rig.ctx.currentTime
      const scale = currentProfile === 'quiet' ? 0.55 : 1
      playNoiseTransient(rig, now, 0.015, 'bandpass', jitter(1450), 2.2, 0.19 * scale, true)
      playNoiseTransient(rig, now + 0.011, 0.012, 'bandpass', jitter(2150), 2.6, 0.11 * scale)
      playBodyThump(rig, now, jitter(132), 54, 0.024, 0.15 * scale)
    })
  } catch {
    // Ignore audio errors.
  }
}

/** Spacebar stabilized bottom-out. */
export function playSpaceClick(): void {
  try {
    withRunningRig((rig) => {
      const now = rig.ctx.currentTime
      lastStrikeTime = now
      const scale = currentProfile === 'quiet' ? 0.5 : 1
      const freq = currentProfile === 'thocky' ? 560 : 780
      playNoiseTransient(
        rig,
        now,
        0.028,
        'bandpass',
        jitter(freq, 0.03),
        1.7,
        0.23 * scale,
        true,
        0.0018,
      )
      playBodyThump(rig, now, jitter(114, 0.025), 44, 0.038, 0.21 * scale, 'sine')
    })
  } catch {
    // Ignore audio errors.
  }
}

/** Mechanical step-back for Backspace error repair. */
export function playBackspaceClick(): void {
  try {
    withRunningRig((rig) => {
      const now = rig.ctx.currentTime
      const scale = currentProfile === 'quiet' ? 0.55 : 1
      playNoiseTransient(rig, now, 0.018, 'bandpass', jitter(1820, 0.03), 2.8, 0.16 * scale)
      playBodyThump(rig, now, jitter(195, 0.03), 84, 0.022, 0.11 * scale)
    })
  } catch {
    // Ignore audio errors.
  }
}

/** Return key strike + subtle damped chime on Enter in code mode. */
export function playReturnBell(): void {
  try {
    withRunningRig((rig) => {
      const now = rig.ctx.currentTime
      const scale = currentProfile === 'quiet' ? 0.45 : 1

      playNoiseTransient(rig, now, 0.032, 'bandpass', jitter(940, 0.03), 2.1, 0.2 * scale, true)
      playBodyThump(rig, now, jitter(128, 0.025), 50, 0.032, 0.16 * scale)

      if (currentProfile === 'typewriter') {
        const freqs = [jitter(2080, 0.012), jitter(4170, 0.012)]
        const gains = [0.045 * scale, 0.018 * scale]
        const decays = [0.22, 0.13]
        for (let i = 0; i < freqs.length; i += 1) {
          const osc = rig.ctx.createOscillator()
          const gain = rig.ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(freqs[i]!, now + 0.01)
          gain.gain.setValueAtTime(0.0001, now + 0.01)
          gain.gain.linearRampToValueAtTime(gains[i]!, now + 0.014)
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.01 + decays[i]!)
          osc.connect(gain)
          gain.connect(rig.masterGain)
          osc.onended = () => {
            osc.disconnect()
            gain.disconnect()
          }
          osc.start(now + 0.01)
          osc.stop(now + 0.016 + decays[i]!)
        }
      }
    })
  } catch {
    // Ignore audio errors.
  }
}

/**
 * Muted mechanical key-jam thud on first error; shorter, drier carriage-stop
 * knock when `blocked === true` (subsequent blocked input while in error state).
 */
export function playErrorTone(blocked = false): void {
  try {
    withRunningRig((rig) => {
      const now = rig.ctx.currentTime
      const scale = currentProfile === 'quiet' ? 0.55 : 1

      if (blocked) {
        playNoiseTransient(rig, now, 0.016, 'lowpass', jitter(520, 0.03), 1.4, 0.15 * scale, true)
        playBodyThump(rig, now, jitter(110, 0.03), 58, 0.028, 0.12 * scale, 'sine')
        return
      }

      playNoiseTransient(rig, now, 0.028, 'lowpass', jitter(610, 0.03), 1.2, 0.21 * scale, true)
      playNoiseTransient(rig, now + 0.022, 0.028, 'bandpass', jitter(470, 0.03), 2.0, 0.14 * scale, true)
      playBodyThump(rig, now, jitter(138, 0.025), 62, 0.068, 0.17 * scale, 'sine')
    })
  } catch {
    // Ignore audio errors.
  }
}

/** Quiet, understated double-interval settle when a session finishes cleanly. */
export function playCompletionChime(): void {
  try {
    withRunningRig((rig) => {
      const now = rig.ctx.currentTime
      const scale = currentProfile === 'quiet' ? 0.45 : 0.85
      const notes = [528, 792] // Clean fifth, short damped envelope
      notes.forEach((hz, idx) => {
        const t0 = now + idx * 0.075
        const osc = rig.ctx.createOscillator()
        const gain = rig.ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(hz, t0)
        gain.gain.setValueAtTime(0.0001, t0)
        gain.gain.linearRampToValueAtTime(0.06 * scale, t0 + 0.008)
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24)
        osc.connect(gain)
        gain.connect(rig.masterGain)
        osc.onended = () => {
          osc.disconnect()
          gain.disconnect()
        }
        osc.start(t0)
        osc.stop(t0 + 0.25)
      })
    })
  } catch {
    // Ignore audio errors.
  }
}
