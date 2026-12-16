# 10finger

10finger is a local-first typing practice app for Swiss German and English.
The current practice experience uses insert-and-correct typing: mistakes stay
visible until corrected, and completed sessions are saved on this device.

## Run locally

```bash
npm install
npm run dev
```

## Checks

```bash
npm test
npm run lint
npm run build
npm run test:browser
npm run test:practice
```

The browser checks use the installed Chromium browser and `playwright-core`.

## Project status and design

Core Phases 0–3 features are implemented in code: the pure training engine,
structured 5-block and continuous practice sessions, 3-line flow and word-tape
natural typing, multi-line plain-text code profiles (Java, JavaScript,
TypeScript, HTML/CSS), completion summary analytics with targeted micro-drills,
Statistics with Swiss keyboard heatmaps, Settings with JSON/CSV export and
import, Swiss keyboard calibration, active-session recovery, and PWA service
worker caching.

Remaining acceptance and evaluation work is tracked in
`docs/IMPLEMENTATION_PLAN.md` §2.1, including the two-week self-pilot, 3-sample
baseline protocol, Windows Firefox input matrix, formal WCAG 2.2 AA and
Lighthouse audits, and code-content provenance audit.

See `docs/IMPLEMENTATION_PLAN.md` for milestones, `docs/SPECIFICATION.md` for
behavior, `docs/ARCHITECTURE.md` for module boundaries, and
`docs/TRAINING_ENGINE.md` for metric and engine rules.
