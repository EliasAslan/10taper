export interface ChangelogItem {
  area: 'Design' | 'Typing' | 'Analytics' | 'Settings' | 'Engine' | 'Docs'
  title: string
  description: string
  files?: readonly string[]
}

export interface ChangelogEntry {
  id: string
  version: string
  date: string
  title: string
  summary: string
  changes: readonly ChangelogItem[]
}

/**
 * Reverse-chronological release notes displayed under Settings -> Changelog.
 *
 * Agents: prepend a new entry here whenever you make user-visible, design, or
 * behavior changes. Write titles and descriptions in plain, human language
 * focused on what improved for the typist; keep file paths in `files` so they
 * stay tucked inside the collapsible technical details (see `docs/AGENTS.md` §12).
 */
export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: '2026-12-21-arcade-drills-completion-flow',
    version: 'v0.7',
    date: '2026-12-21',
    title: 'Smoother sessions, focused drills, and a safer finish',
    summary:
      'Typing movement is smoother, targeted drills have their own arcade-style focus, and completion results stay on screen until you choose to continue.'
    changes: [
      {
        area: 'Typing',
        title: 'Targeted drills take the spotlight',
        description:
          'Mistake-based drills now have a clear arcade-style identity and their own focused header, while the regular session keeps its quieter continuous layout.',
        files: [
          'src/features/practice/PracticeExperience.tsx',
          'src/features/practice/ParagraphFlowSurface.tsx',
          'src/features/practice/WordTapeSurface.tsx',
          'src/features/practice/practice-ui.css',
        ],
      },
      {
        area: 'Typing',
        title: 'Smoother word and line movement',
        description:
          'Line scrolling and the caret now settle with slightly longer, coordinated motion so the typing surface feels less abrupt without slowing down key input.',
        files: [
          'src/features/practice/ParagraphFlowSurface.tsx',
          'src/features/practice/WordTapeSurface.tsx',
        ],
      },
      {
        area: 'Typing',
        title: 'Protected completion screen',
        description:
          'The typing input is stopped as soon as the final character lands. Enter is held for four seconds so an extra keystroke cannot skip your results; the visible buttons still work immediately.',
        files: [
          'src/features/practice/PracticeExperience.tsx',
          'src/features/practice/CompletionSummary.tsx',
        ],
      },
    ],
  },
  {
    id: '2026-12-21-adaptive-practice-engine',
    version: 'v0.6',
    date: '2026-12-21',
    title: 'Sessions adapt to what you actually struggle with',
    summary:
      'Practice now uses repeated evidence from your recent sessions to choose difficult keys, transitions, words, and code tokens, while adjusting pace gradually.',
    changes: [
      {
        area: 'Engine',
        title: 'Adaptive word and code-token focus',
        description:
          'Repeated first-pass errors and unusually slow transitions influence upcoming content. The planner favors recurring weaknesses instead of reacting to one isolated mistake.',
        files: [
          'src/engine/planner.ts',
          'src/engine/generator.ts',
          'src/engine/blocks.ts',
        ],
      },
      {
        area: 'Engine',
        title: 'Gradual pace progression',
        description:
          'The target pace rises after consistent accurate sessions and eases back after repeated accuracy drops, while preserving the configured profile target.',
        files: [
          'src/engine/planner.ts',
          'src/features/practice/PracticeExperience.tsx',
        ],
      },
      {
        area: 'Analytics',
        title: 'Clearer adaptive coaching',
        description:
          'Completion and coaching now explain word, token, and pace priorities for the next session.',
        files: [
          'src/engine/analysis.ts',
          'src/features/practice/CompletionSummary.tsx',
          'src/features/practice/CoachDrawer.tsx',
          'src/features/stats/ErrorAnalysisCharts.tsx',
        ],
      },
      {
        area: 'Typing',
        title: 'Active WPM and idle-pause handling',
        description:
          'Live speed reflects active typing more accurately. Longer idle gaps pause the session clock instead of dragging down the pace, and short pauses are handled consistently.',
        files: [
          'src/engine/metrics.ts',
          'src/engine/session.ts',
          'src/features/practice/PracticeExperience.tsx',
          'src/features/practice/CompletionSummary.tsx',
        ],
      },
      {
        area: 'Analytics',
        title: 'More reliable error timing and classification',
        description:
          'Repair timing excludes pauses, and same-finger patterns are only reported when the intended and mistaken keys genuinely belong to the same finger.',
        files: [
          'src/engine/analysis.ts',
          'src/engine/session.ts',
          'src/engine/metrics.ts',
        ],
      },
    ],
  },
  {
    id: '2026-12-17-baseline-tracker-upgrade',
    version: 'v0.5',
    date: '2026-12-17',
    title: 'Clearer baseline recording & progress tracking',
    summary:
      'Recording a baseline now opens straight on your active profile with live speed, accuracy, and Tab indenting, and Statistics tracks your gains visually from day one.',
    changes: [
      {
        area: 'Typing',
        title: 'Smoother baseline recording',
        description:
          'Opens automatically on your active language or code profile, focuses keyboard input immediately, supports Tab indenting in code samples, and shows live WPM, accuracy, and keycap correction cues.',
        files: [
          'src/features/onboarding/OnboardingScreen.tsx',
          'src/features/practice/PracticeExperience.tsx',
        ],
      },
      {
        area: 'Analytics',
        title: 'Visual baseline progress bars',
        description:
          'Statistics now displays your saved baseline immediately even before your first practice run, with progress meters for speed gain, accuracy goal, session count, rhythm/repair deltas, and a clear next-step milestone.',
        files: [
          'src/engine/evaluation.ts',
          'src/engine/evaluation.test.ts',
          'src/features/stats/StatsScreen.tsx',
          'src/features/practice/practice-ui.css',
        ],
      },
      {
        area: 'Settings',
        title: 'Human-readable Changelog',
        description:
          'Redesigned Settings → Changelog into a clean release timeline with plain-language highlights and collapsible technical file details.',
        files: [
          'src/content/changelog.ts',
          'src/features/settings/SettingsScreen.tsx',
          'docs/AGENTS.md',
        ],
      },
    ],
  },
  {
    id: '2026-12-17-gsap-choreography',
    version: 'v0.4',
    date: '2026-12-17',
    title: 'Fluid motion across the whole app',
    summary:
      'Every typing surface, chart, and overlay now moves with one cohesive rhythm — responsive at high speeds and completely calm when Reduced motion is on.',
    changes: [
      {
        area: 'Typing',
        title: 'Silky Word Tape carriage',
        description:
          'Words glide smoothly across the center caret, settle softly as you finish them, and give a crisp recoil when a wrong key locks the tape.',
        files: [
          'src/features/practice/WordTapeSurface.tsx',
          'src/features/practice/PracticeExperience.tsx',
        ],
      },
      {
        area: 'Typing',
        title: 'Zero-jitter 3-Line Flow caret',
        description:
          'The caret tracks your keystrokes smoothly without frame drops, and completed lines scroll up effortlessly.',
        files: [
          'src/features/practice/ParagraphFlowSurface.tsx',
          'src/features/practice/practice-ui.css',
        ],
      },
      {
        area: 'Analytics',
        title: 'Animated session results & charts',
        description:
          'Net WPM and accuracy count up cleanly when you finish a run, trend lines draw in smoothly, and the Swiss keyboard heatmap ripples across rows.',
        files: [
          'src/features/practice/CompletionSummary.tsx',
          'src/features/stats/StatsScreen.tsx',
        ],
      },
      {
        area: 'Design',
        title: 'Cohesive drawers & panels',
        description:
          'Setup, Pause, Coach reasoning, and 5-block stage transitions all enter with the same quiet ease-out curve.',
        files: [
          'src/features/practice/CoachDrawer.tsx',
          'src/ui/motion.ts',
        ],
      },
    ],
  },
  {
    id: '2026-12-17-word-tape-glsl-shader',
    version: 'v0.3',
    date: '2026-12-17',
    title: 'A living backdrop for Word Tape',
    summary:
      'Word Tape now responds visually to your typing cadence with a subtle GPU-rendered backdrop and optical depth on surrounding words.',
    changes: [
      {
        area: 'Typing',
        title: 'Cadence-reactive shader',
        description:
          'Each keystroke sends a fine ripple from the center caret, word completions sweep softly outward, and errors shift the focus field to muted red.',
        files: ['src/features/practice/WordTapeShader.tsx'],
      },
      {
        area: 'Design',
        title: 'Optical focus depth',
        description:
          'Distant words gently soften out of focus while the active word and immediate next word stay razor-sharp on a steady baseline.',
        files: [
          'src/features/practice/PracticeExperience.tsx',
          'src/features/practice/practice-ui.css',
        ],
      },
    ],
  },
  {
    id: '2026-12-17-error-analysis-training-display',
    version: 'v0.2',
    date: '2026-12-17',
    title: 'Smarter mistake analysis & targeted drills',
    summary:
      'See the exact keys, words, and letter transitions that trip you up most — and turn them into a 2-minute practice drill in one click.',
    changes: [
      {
        area: 'Analytics',
        title: 'Most missed keys, words & transitions',
        description:
          'The Errors tab now ranks your most frequent mistakes from the very first session, showing what you typed instead and a focus cue for your top error pattern.',
        files: [
          'src/engine/analysis.ts',
          'src/features/stats/ErrorAnalysisCharts.tsx',
          'src/features/stats/StatsScreen.tsx',
        ],
      },
      {
        area: 'Typing',
        title: 'One-click mistake drills',
        description:
          'Launch a 2-minute drill directly from Setup, Statistics, or Completion that weaves your actual misspelled words and tricky transitions into practice.',
        files: [
          'src/engine/planner.ts',
          'src/engine/generator.ts',
          'src/features/practice/CompletionSummary.tsx',
        ],
      },
      {
        area: 'Typing',
        title: 'Clearer live correction cue',
        description:
          'When you make a typo, the stage immediately shows the key you typed alongside the expected key and Backspace.',
        files: ['src/features/practice/PracticeExperience.tsx'],
      },
    ],
  },
  {
    id: '2026-12-17-unified-design-and-typing',
    version: 'v0.1',
    date: '2026-12-17',
    title: 'A calmer, unified workspace',
    summary:
      'Rebuilt the interface around one consistent matte-graphite identity, quieter chrome while typing, 3-line flow by default, and this release log.',
    changes: [
      {
        area: 'Design',
        title: 'One identity on every screen',
        description:
          'Aligned layout widths, topbar height, card spacing, and Inter + JetBrains Mono typography across Setup, Practice, Completion, Statistics, Keyboard check, and Settings.',
        files: [
          'src/features/practice/practice-ui.css',
          'src/main.tsx',
          'index.html',
        ],
      },
      {
        area: 'Typing',
        title: 'Distraction-free practice stage',
        description:
          'Made 3-line flow the default layout, removed letter-bounce jitter, and dimmed peripheral controls further while you type so only the passage stands out.',
        files: [
          'src/features/practice/PracticeExperience.tsx',
          'src/features/practice/ParagraphFlowSurface.tsx',
        ],
      },
      {
        area: 'Settings',
        title: 'In-app Changelog',
        description:
          'Added this Changelog page in Settings so every design and typing improvement stays easy to read right inside the app.',
        files: [
          'src/content/changelog.ts',
          'src/features/settings/SettingsScreen.tsx',
          'docs/AGENTS.md',
        ],
      },
    ],
  },
]
