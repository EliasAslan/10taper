export interface ChangelogItem {
  area: 'Design' | 'Typing' | 'Identity' | 'Copy' | 'Settings' | 'Engine' | 'Docs'
  description: string
  files?: readonly string[]
}

export interface ChangelogEntry {
  id: string
  date: string
  title: string
  summary: string
  changes: readonly ChangelogItem[]
}

/**
 * Reverse-chronological log of product, design, and engineering changes.
 * Displayed under Settings -> Changelog.
 *
 * Agents: prepend a new entry here whenever you make user-visible, design, or
 * behavior changes (see `docs/AGENTS.md` §12).
 */
export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: '2026-12-17-unified-design-and-typing',
    date: '2026-12-17',
    title: 'Unified minimalist identity, calmer typing stage, and Settings changelog',
    summary:
      'Consolidated every view onto one 4px graphite design system with Inter + JetBrains Mono, removed visual jitter during typing, made 3-line flow the default layout, and added this in-app changelog.',
    changes: [
      {
        area: 'Identity',
        description:
          'Unified shell width (1120px), 64px topbar rhythm, 24px card padding, and nested corner radii (4px keycap, 8px control, 12px surface) across Setup, Practice, Completion, Statistics, Keyboard check, and Settings.',
        files: ['src/features/practice/practice-ui.css', 'index.html'],
      },
      {
        area: 'Design',
        description:
          'Switched interface typography from Plus Jakarta Sans to Inter (weights 400 and 500) paired with JetBrains Mono, removing heavy 700 headings and negative tracking on small labels.',
        files: ['src/main.tsx', 'src/features/practice/practice-ui.css'],
      },
      {
        area: 'Design',
        description:
          'Refined the graphite dark ramp (#141415 / #19191b / #232325) and warm-paper light ramp, reserved sage accent strictly for focus, caret, and progress, and replaced dark drop shadows with surface steps and 8% hairlines.',
        files: [
          'src/features/practice/practice-ui.css',
          'src/features/settings/SettingsScreen.tsx',
        ],
      },
      {
        area: 'Typing',
        description:
          'Made 3-line flow the consistent default typing layout and aligned its toggle order across Setup and Settings.',
        files: ['src/features/practice/PracticeExperience.tsx'],
      },
      {
        area: 'Typing',
        description:
          'Removed per-keystroke letter-bounce scaling, caret height pulsing, and redundant underlines; switched typed passage text to crisp primary ink over quiet neutral untyped text with a smooth-gliding 2px caret.',
        files: [
          'src/features/practice/practice-ui.css',
          'src/features/practice/ParagraphFlowSurface.tsx',
        ],
      },
      {
        area: 'Typing',
        description:
          'Deepened peripheral dimming while actively typing (0.14 on top controls, 0.44 on bottom HUD), stabilized word-tape lookahead onto a steady baseline, and softened pause dimming so the passage stays legible.',
        files: ['src/features/practice/practice-ui.css'],
      },
      {
        area: 'Identity',
        description:
          'Standardized shortcut hints (Esc, Enter, Tab) onto the shared monospace keycap primitive and synced Settings palette swatches to match CSS theme tokens.',
        files: [
          'src/features/practice/PracticeExperience.tsx',
          'src/features/settings/SettingsScreen.tsx',
        ],
      },
      {
        area: 'Copy',
        description:
          'Removed trailing periods from headlines, subtitles, and short status/empty-state labels across Setup, Completion, Statistics, Onboarding, and Settings.',
        files: [
          'src/features/practice/PracticeExperience.tsx',
          'src/features/practice/CompletionSummary.tsx',
          'src/features/stats/StatsCharts.tsx',
          'src/features/stats/ErrorAnalysisCharts.tsx',
          'src/features/onboarding/OnboardingScreen.tsx',
          'src/features/settings/SettingsScreen.tsx',
        ],
      },
      {
        area: 'Settings',
        description:
          'Added a dedicated Changelog page inside Settings backed by src/content/changelog.ts to record all product and UI changes.',
        files: [
          'src/content/changelog.ts',
          'src/features/settings/SettingsScreen.tsx',
        ],
      },
      {
        area: 'Docs',
        description:
          'Added a mandatory changelog rule to docs/AGENTS.md instructing all coding agents to record changes in src/content/changelog.ts.',
        files: ['docs/AGENTS.md'],
      },
    ],
  },
]
