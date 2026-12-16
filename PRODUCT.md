# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Inferred from the approved specification: people practicing typing in natural
German or English. Their specific experience level and primary usage setting
have not been established.

## Product Purpose

Confirmed in `docs/IMPLEMENTATION_PLAN.md`: a local-first typing trainer for
natural German and English, plus plain-text programming practice. Practice
uses insert-and-correct behavior and preserves completed session results on
the device.

## Positioning

No product-specific market positioning has been established. Do not invent
comparative claims.

## Operating Context

Practice runs in a web browser with no backend. Language profiles separate
practice and statistics. The canonical v1 keyboard baseline is Swiss German on
Windows; other browser and keyboard-layout behavior remains subject to
validation.

## Capabilities and Constraints

- Natural English and Swiss Standard German practice are available in both
  3-line paragraph flow and centered word-tape layouts.
- Timed sessions support both structured 5-block workouts (`Warm-up → Focus A →
  Focus B → Integration → Flow`) with calm inter-block transitions and soft
  time caps, and continuous passages.
- The pure engine owns typing state, block scheduling, cursor position,
  corrections, and metrics.
- The browser input adapter normalizes keyboard input; IndexedDB stores
  completed sessions locally with JSON/CSV export, JSON import, and
  active-session draft recovery.
- Java, JavaScript, TypeScript, and HTML/CSS profiles use local curated content
  and profile-specific adaptive planning. The app does not execute or lint code.
- Statistics (Swiss keyboard heatmap, key/bigram tables, trends, error
  analysis), Settings, and Swiss keyboard onboarding calibration are
  implemented; the 3-sample baseline workflow and formal Phase 4 audits remain
  tracked in `docs/IMPLEMENTATION_PLAN.md`.

## Evidence on Hand

- Practice engine and behavior: `docs/SPECIFICATION.md`,
  `docs/TRAINING_ENGINE.md`.
- Architecture and storage boundaries: `docs/ARCHITECTURE.md`.
- Built-in natural-language content packs: `src/content/builtin.ts`.
- No user research, testimonials, or comparative performance evidence is
  documented.

## Product Principles

- Keep typing behavior deterministic and separate from presentation.
- Require correction before continuing after an insertion error.
- Keep practice data local and make persistence failures visible.
- Keep programming practice focused on typing; do not imply code execution or
  IDE features.

## Accessibility & Inclusion

The specification requires WCAG 2.2 AA, full keyboard operation, visible
focus, reduced-motion support, and a usable screen-reader experience at 200%
font size.
