import { useEffect, useRef } from 'react'

export interface WordTapeShaderProps {
  /** Monotonic counter incremented on each valid typed character. */
  strikeTick: number
  /** Monotonic counter incremented when a word is completed cleanly. */
  wordTick: number
  /** Monotonic counter incremented on blocked/error keystrokes. */
  errorTick: number
  /** True while the session is locked in error state. */
  isError: boolean
  /** True while actively typing. */
  isTyping: boolean
  /** Current live WPM (used to gently modulate cadence energy). */
  wpm: number
  /** Respects app & OS reduced-motion preferences. */
  reducedMotion: boolean
  /** Re-reads theme CSS variables when theme or preset changes. */
  themeKey: string
}

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const FRAGMENT_SHADER = `
precision mediump float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform float u_impulse;
uniform float u_wordPulse;
uniform float u_errorMix;
uniform float u_errorPulse;
uniform float u_velocity;
uniform vec3 u_accent;
uniform vec3 u_error;
uniform vec3 u_ink;

void main() {
  vec2 uv = v_uv;
  vec2 p = uv - vec2(0.5, 0.5);
  float aspect = u_res.x / max(1.0, u_res.y);
  vec2 pa = vec2(p.x * aspect, p.y);

  // Active palette blends smoothly between sage accent and semantic error red
  vec3 tone = mix(u_accent, u_error, u_errorMix);

  // Horizontal edge fade so the canvas melts seamlessly into the page
  float edgeX = smoothstep(0.0, 0.18, uv.x) * smoothstep(1.0, 0.82, uv.x);
  float edgeY = smoothstep(0.0, 0.22, uv.y) * smoothstep(1.0, 0.78, uv.y);
  float mask = edgeX * edgeY;

  // 1. Calm optical aperture behind the centered active caret
  float dist = length(vec2(pa.x * 0.65, pa.y * 1.45));
  float aperture = exp(-dist * dist * 4.8) * (0.045 + 0.045 * u_velocity + 0.055 * u_impulse);

  // 2. Precision horizontal hairline + kinetic acoustic ribbon driven by keystrokes
  float waveFreq = 16.0 + u_velocity * 8.0;
  float wavePhase = abs(p.x) * waveFreq - u_time * 5.2;
  float waveEnv = exp(-abs(p.x) * 4.8);
  float amp = (0.008 + 0.026 * u_impulse + 0.032 * u_wordPulse + 0.02 * u_errorPulse) * waveEnv;
  float ribbonY = sin(wavePhase) * amp;
  float lineDist = abs(p.y - ribbonY);
  float ribbon = smoothstep(0.012, 0.001, lineDist) * (0.08 + 0.22 * u_impulse + 0.28 * u_wordPulse + 0.16 * u_velocity);

  // 3. Expanding concentric caret impulse ring on keystroke & word completion
  float ringRadius = (1.0 - u_impulse) * 0.42;
  float ringDist = abs(length(vec2(pa.x * 0.72, pa.y * 1.1)) - ringRadius);
  float keyRing = smoothstep(0.028, 0.0, ringDist) * u_impulse * 0.16;

  float wordRadius = (1.0 - u_wordPulse) * 0.85;
  float wordDist = abs(abs(p.x) - wordRadius);
  float wordSweep = smoothstep(0.06, 0.0, wordDist) * exp(-abs(p.y) * 5.5) * u_wordPulse * 0.22;

  // 4. Subtle vertical vernier ticks above & below the center caret
  float centerHair = smoothstep(0.0028, 0.0005, abs(p.x));
  float tickBand = smoothstep(0.28, 0.31, abs(p.y)) * smoothstep(0.42, 0.38, abs(p.y));
  float vernier = centerHair * tickBand * (0.18 + 0.28 * u_impulse + 0.24 * u_errorMix);

  // 5. Fine horizontal cadence ruler ticks along the lower rail
  float tickGrid = pow(max(0.0, cos((p.x + u_time * 0.06 * u_velocity) * 140.0)), 24.0);
  float lowerTrack = smoothstep(0.015, 0.0, abs(p.y + 0.34)) * exp(-abs(p.x) * 3.2);
  float ruler = tickGrid * lowerTrack * (0.09 + 0.14 * u_velocity);

  float alpha = (aperture + ribbon + keyRing + wordSweep + vernier + ruler) * mask;
  vec3 color = mix(tone, u_ink, ruler * 0.35);

  gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.42));
}
`

function parseCssColorToRgb01(
  raw: string,
  fallback: [number, number, number],
): [number, number, number] {
  const value = raw.trim()
  if (value.startsWith('#')) {
    const hex = value.slice(1)
    if (hex.length === 3) {
      const r = parseInt(hex[0]! + hex[0]!, 16)
      const g = parseInt(hex[1]! + hex[1]!, 16)
      const b = parseInt(hex[2]! + hex[2]!, 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255]
      }
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16)
      const g = parseInt(hex.slice(2, 4), 16)
      const b = parseInt(hex.slice(4, 6), 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255]
      }
    }
  }
  const rgbMatch = value.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/)
  if (rgbMatch !== null) {
    return [
      Number(rgbMatch[1]) / 255,
      Number(rgbMatch[2]) / 255,
      Number(rgbMatch[3]) / 255,
    ]
  }
  return fallback
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type)
  if (shader === null) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

export function WordTapeShader({
  strikeTick,
  wordTick,
  errorTick,
  isError,
  isTyping,
  wpm,
  reducedMotion,
  themeKey,
}: WordTapeShaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stateRef = useRef({
    impulse: 0,
    wordPulse: 0,
    errorPulse: 0,
    errorMix: 0,
    velocity: 0,
    targetError: 0,
    targetVelocity: 0,
    accent: [0.557, 0.788, 0.639] as [number, number, number],
    error: [0.898, 0.42, 0.435] as [number, number, number],
    ink: [0.929, 0.929, 0.929] as [number, number, number],
  })

  useEffect(() => {
    if (strikeTick > 0) {
      stateRef.current.impulse = 1
    }
  }, [strikeTick])

  useEffect(() => {
    if (wordTick > 0) {
      stateRef.current.wordPulse = 1
    }
  }, [wordTick])

  useEffect(() => {
    if (errorTick > 0) {
      stateRef.current.errorPulse = 1
    }
  }, [errorTick])

  useEffect(() => {
    stateRef.current.targetError = isError ? 1 : 0
    stateRef.current.targetVelocity = isTyping
      ? Math.max(0.18, Math.min(1, wpm / 90))
      : 0
  }, [isError, isTyping, wpm])

  useEffect(() => {
    const style = window.getComputedStyle(document.documentElement)
    stateRef.current.accent = parseCssColorToRgb01(
      style.getPropertyValue('--accent'),
      [0.557, 0.788, 0.639],
    )
    stateRef.current.error = parseCssColorToRgb01(
      style.getPropertyValue('--error'),
      [0.898, 0.42, 0.435],
    )
    stateRef.current.ink = parseCssColorToRgb01(
      style.getPropertyValue('--ink'),
      [0.929, 0.929, 0.929],
    )
  }, [themeKey])

  useEffect(() => {
    if (reducedMotion) return
    const canvas = canvasRef.current
    if (canvas === null) return

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'low-power',
    })
    if (gl === null) return

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
    if (vs === null || fs === null) return

    const program = gl.createProgram()
    if (program === null) return
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      return
    }

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    )

    const posLoc = gl.getAttribLocation(program, 'a_pos')
    gl.useProgram(program)
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)

    const uRes = gl.getUniformLocation(program, 'u_res')
    const uTime = gl.getUniformLocation(program, 'u_time')
    const uImpulse = gl.getUniformLocation(program, 'u_impulse')
    const uWordPulse = gl.getUniformLocation(program, 'u_wordPulse')
    const uErrorMix = gl.getUniformLocation(program, 'u_errorMix')
    const uErrorPulse = gl.getUniformLocation(program, 'u_errorPulse')
    const uVelocity = gl.getUniformLocation(program, 'u_velocity')
    const uAccent = gl.getUniformLocation(program, 'u_accent')
    const uError = gl.getUniformLocation(program, 'u_error')
    const uInk = gl.getUniformLocation(program, 'u_ink')

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(rect.width * dpr))
      const h = Math.max(1, Math.round(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
    }

    resize()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(resize)
        : null
    observer?.observe(canvas)
    window.addEventListener('resize', resize)

    let rafId = 0
    let lastTs = performance.now()
    const startTs = lastTs

    const frame = (ts: number): void => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000))
      lastTs = ts
      const s = stateRef.current

      // Smooth exponential decay & critically-damped interpolation
      s.impulse *= Math.exp(-dt * 8.5)
      if (s.impulse < 0.001) s.impulse = 0

      s.wordPulse *= Math.exp(-dt * 4.2)
      if (s.wordPulse < 0.001) s.wordPulse = 0

      s.errorPulse *= Math.exp(-dt * 7.0)
      if (s.errorPulse < 0.001) s.errorPulse = 0

      s.errorMix += (s.targetError - s.errorMix) * Math.min(1, dt * 10)
      s.velocity += (s.targetVelocity - s.velocity) * Math.min(1, dt * 3.5)

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)

      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uTime, (ts - startTs) / 1000)
      gl.uniform1f(uImpulse, s.impulse)
      gl.uniform1f(uWordPulse, s.wordPulse)
      gl.uniform1f(uErrorMix, s.errorMix)
      gl.uniform1f(uErrorPulse, s.errorPulse)
      gl.uniform1f(uVelocity, s.velocity)
      gl.uniform3fv(uAccent, s.accent)
      gl.uniform3fv(uError, s.error)
      gl.uniform3fv(uInk, s.ink)

      gl.drawArrays(gl.TRIANGLES, 0, 6)
      rafId = window.requestAnimationFrame(frame)
    }

    rafId = window.requestAnimationFrame(frame)

    return () => {
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [reducedMotion])

  if (reducedMotion) return null

  return (
    <canvas
      ref={canvasRef}
      className="word-tape-shader"
      aria-hidden="true"
    />
  )
}
