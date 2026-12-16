---
name: 10finger
description: A focused, local-first typing workspace for natural German and English.
colors:
  page: "#111315"
  surface: "#171a1d"
  ink: "#ebece9"
  muted: "#9aa0a3"
  faint: "#676d71"
  line: "#272b2f"
  accent: "#9ec2a5"
  control-underline: "#272b2f"
  flow-neighbor: "#6d7377"
  character-rest: "#8a9194"
  accent-hover: "#b4d2ba"
  error: "#e2847b"
  error-surface: "rgba(226, 132, 123, 0.13)"
typography:
  display:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "clamp(2rem, 4vw, 2.9rem)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  body:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.96rem"
  label:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.74rem"
  control:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.84rem"
  metric:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.92rem"
    fontWeight: 560
  result:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 600
    letterSpacing: "-0.03em"
  wordmark:
    fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1.02rem"
    fontWeight: 600
    letterSpacing: "-0.03em"
  typing:
    fontFamily: "JetBrains Mono, ui-monospace, Cascadia Mono, SFMono-Regular, Consolas, monospace"
    fontSize: "clamp(2.2rem, 5.2vw, 4.2rem)"
    fontWeight: 400
    lineHeight: 1.35
rounded:
  control: "6px"
  surface: "10px"
  marker: "50%"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#101713"
    rounded: "{rounded.control}"
    padding: "0 12px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "0 12px"
  select-profile:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
---

# Design System: 10finger

## Overview

**Creative North Star: "The Centered Word"**

10finger is a dark, restrained typing workspace: the word being practiced is the interface, and the surrounding chrome stays quiet. A compact control row and live readout support a vertically centered, horizontally moving word lane. The active word stays at the midpoint and in clear focus; words around it recede in scale, opacity, and blur as the sequence advances.

System UI handles controls, labels, and results; monospace gives the passage a precise, even rhythm. Graphite surfaces remain flat, paper-white text carries the passage, sage marks focus and progress, and muted red signals a correction. The practice is local-first and depends on correcting an insertion error before continuing, so error styling is visible without competing with the passage.

**Key Characteristics:**
- A centered, legible active word with surrounding words visually subordinate.
- System UI for interface text; monospace for the typing lane.
- Flat dark surfaces, restrained sage emphasis, and contextual error red.
- Responsive controls and word flow, with reduced-motion support.

## Colors

The palette is near-black graphite and soft neutral text, with sage focus and hover states, subdued passage tones, and a restrained semantic error color.

### Primary
- **Soft Sage Focus** (`{colors.accent}`): The typing caret, keyboard focus outline, primary action, and progress fill. Keep it tied to active or actionable states.

### Neutral
- **Graphite Page** (`{colors.page}`): The page and workspace backdrop.
- **Raised Graphite** (`{colors.surface}`): The pause panel, profile selector, and native option surfaces; it is tonal separation, not a shadowed card system.
- **Paper Ink** (`{colors.ink}`): Main interface text, active word, and selected control text.
- **Quiet Gray** (`{colors.muted}`): Supporting labels, metrics, and explanatory copy.
- **Faint Gray** (`{colors.faint}`): Low-priority hints such as the pause shortcut.
- **Graphite Divider** (`{colors.line}`): Header rules and result-section dividers.
- **Control Underline** (`{colors.control-underline}`): The recurring thin underline beneath compact practice selectors.
- **Receding Word Gray** (`{colors.flow-neighbor}`): The base tone of passage words as they recede around the active word.
- **Resting Character Gray** (`{colors.character-rest}`): Untyped characters within the passage; typed characters brighten separately.

### Error
- **Muted Error** (`{colors.error}`): The incorrect character, correction prompt, error caret, error progress state, and save failure. Use it to identify recoverable or persistence problems, not as a general accent.
- **Error Notice Surface** (`{colors.error-surface}`): The quiet tinted background used specifically behind an error notice.

### State
- **Soft Sage Hover** (`{colors.accent-hover}`): The lighter hover treatment for the primary action; it is a state shade, not a second general accent.

The profile selector's outline (`#414749`) is a local field treatment, not a shared palette role.

**The State-Color Rule.** Sage indicates focus or forward progress; its lighter hover shade belongs to the primary-action hover. Error red and its tinted notice surface identify concrete corrections or failures. Do not assign these colors to decoration.

## Typography

**Display Font:** Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, sans-serif  
**Body Font:** Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, sans-serif  
**Label/Mono Font:** UI monospace, Cascadia Mono, SFMono-Regular, Consolas, monospace

**Character:** The system stack keeps interface copy familiar and compact. The typing lane switches to evenly spaced monospace so characters and word spacing remain easy to track.

### Hierarchy
- **Display** (weight 580, `clamp(2.3rem, 5vw, 3.8rem)`, line-height 1.02, letter-spacing -0.06em): Welcome, completion, and storage-state headings.
- **Body** (system stack, 1rem, line-height 1.65 for welcome and completion copy): Explanatory copy and session context.
- **Label** (system stack, 0.68rem to 0.7rem): Compact metric labels, units, and progress text.
- **Control** (system stack, 0.82rem): Recurring selector values, button labels, and supporting interface copy.
- **Metric** (system stack, weight 560, 0.9rem): Live readout values, set in tabular numerals.
- **Result** (system stack, weight 570, 1.8rem, letter-spacing -0.05em): Completed-session result values, set in tabular numerals.
- **Typing** (monospace, weight 430, line-height 1.35; desktop size `clamp(2.4rem, 6vw, 5rem)`): The practice passage. At widths up to 760px, the lane uses `clamp(2rem, 10vw, 3.3rem)`.
- **Wordmark** (system stack, weight 680, 1.05rem, letter-spacing -0.055em): The compact product identity in the header.

The pause shortcut hint (0.72rem) and completion/save-status copy (0.85rem) are local one-off sizes, not additional scale steps. The smaller mobile typing clamp is a responsive adjustment to the passage role, not a separate type family.

**The Passage-Type Rule.** Reserve monospace for the text being typed; keep controls, labels, and result copy in the system UI stack.

## Layout

The practice shell spans at most 1440px with responsive horizontal padding; its header controls sit above a vertically centered typing surface. Natural-language practice positions the active word at the center. Code practice anchors the active insertion point near the center of the lane, allowing long source lines to advance without losing the cursor; surrounding lines remain contextual. Two neighboring items are normally available on either side; the flow radius narrows to one below 560px. The live HUD sits below the typing lane, just above the bottom progress indicator. When a correction cue is present, it follows the lane before the HUD.

At widths of 760px and below, controls wrap, the control group takes a full row, and the metric HUD changes from four columns to two. The typing surface and visible lane also become shorter, and the passage type scales down. Welcome and completion content use a narrower reading measure; the completion result strip changes to a vertical list on small screens.

Use the implemented container and breakpoints rather than imposing a new spacing scale: the shell uses a 1440px maximum, controls wrap at 760px, and the flow adjusts its visible radius at 560px.

## Elevation & Depth

The interface is flat by default; it does not use box shadows. Separation comes from the page/surface tonal difference, thin graphite borders, and deliberate opacity, scale, and blur changes along the word lane. The pause panel is distinguished by its surface and border, not a shadow.

**The Flat-Surface Rule.** Do not add elevation to create hierarchy; use the existing tonal surfaces, dividers, and passage focus treatment.

## Shapes

Controls and the pause panel use almost-square corners (2px); the error marker is circular (50%). Borders are thin and quiet, and the primary action uses a sage fill rather than a pill or elevated treatment. The progress indicator is a flat, 2px track.

## Components

### Buttons
- **Character:** Compact and low-profile; the primary action is the only consistently filled button.
- **Shape:** Nearly square corners (2px).
- **Primary:** Sage fill with dark text; shared button padding is `0 12px`, and the minimum height is 38px.
- **Hover / Focus:** Primary hover lightens the sage; visible keyboard focus uses a 2px sage outline with a 3px offset. Disabled primary actions reduce opacity.
- **Quiet:** Transparent with muted text; hover introduces a quiet border and brighter text. Use for secondary actions such as pause, restart, and return.

### Inputs / Fields
- **Style:** Native select controls retain the system UI font and dark text treatment. The profile selector uses a graphite surface and thin border; compact practice selectors use a transparent background with the recurring control underline. The profile selector's `#414749` border remains specific to that field.
- **Focus:** A 2px sage outline with a 3px offset makes keyboard focus visible.
- **Shape:** Nearly square corners (2px); do not introduce pill-shaped controls.

### Navigation
- **Style:** The practice header is a compact horizontal control row with the wordmark, language/session selectors, actions, and a bottom divider.
- **Responsive:** At 760px and below, controls wrap and the control group occupies its own row. The hide-controls action stays available; minimal mode exposes a fixed show-controls action.

### Typing Lane
- **Character:** This is the signature surface: a centered word in monospace, with nearby words visibly receding.
- **Active / Surrounding:** The active word is scaled up and kept fully opaque; neighboring words use the subdued flow tone and step down in scale and opacity with slight blur. Untyped characters use a separate resting tone; typed characters brighten. Maintain the active word at the visual midpoint as the rail advances.
- **Code:** Keep the active source line at a stable monospace size and pan the rail by the cursor offset rather than centering the whole line. This keeps the insertion point visible on long lines.
- **Input States:** Typed characters brighten; the current position uses a pulsing sage caret. Incorrect characters and the correction caret use muted error red, with a wavy underline on the incorrect character.
- **Motion:** The rail and word focus treatment use the implemented 360ms ease-out cubic-bezier transition. Honor reduced-motion preferences.

### Metrics and Progress
- **Metrics:** A restrained, width-limited HUD sits below the typing lane and immediately above the bottom progress indicator. It uses tabular numerals and muted labels; on narrow screens it becomes two columns.
- **Progress:** A flat 2px graphite track fills from the left in sage. During an error, the fill changes to error red; keep the numeric count alongside it.

### Pause Panel
- **Style:** A compact, centered graphite panel with a thin border and no shadow; explanatory text sits beside the resume action.
- **Shape:** Nearly square corners (the panel has no added radius).

## Do's and Don'ts

### Do:
- **Do** keep the active word centered and clearer than the surrounding sequence.
- **Do** use the system UI stack for interface text and the monospace stack for the typing passage.
- **Do** use sage for focus and progress, and error red for actual correction or save-failure states.
- **Do** preserve visible keyboard focus and the reduced-motion treatment.
- **Do** keep completed-session information local in the language and copy; the product has no backend.

### Don't:
- **Don't** replace the word-centered practice lane with a dashboard-first composition.
- **Don't** use shadows, rounded-pill controls, or decorative gradients to create hierarchy.
- **Don't** add IDE, code execution, or linting affordances to typing practice.
- **Don't** let neighboring words compete with the active word or turn error red into a general accent.
