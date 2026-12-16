# Phase 0 memo — Swiss keyboard input, insert-and-correct, metrics replay

**Status:** Complete. Awaiting review.
**Date:** 2026-12-07
**Machine:** Windows, Swiss German `KBDSG` (`00000807`), ISO keyboard
**Browser:** Microsoft Edge 158 (Chromium), real hardware keystrokes
**Related:** `ARCHITECTURE.md` §7, `TRAINING_ENGINE.md` §2–4, `IMPLEMENTATION_PLAN.md` §2

---

## 1. Verdict

**GO to Phase 1**, conditional on one adapter redesign (§8.1) and one content rule (§8.3). Both are consequences of a finding that the current architecture does not account for.

Phase 0 found exactly what it was built to find: **dead keys on Windows Chromium do not use composition events at all.** The architecture currently assumes they do (`ARCHITECTURE.md` §7). That assumption is wrong, and building the input adapter on it would have produced a corrupt event stream for `^`, `` ` ``, `~`, `´`, and `¨` — five of the twelve required characters.

Everything else held: all twelve characters are capturable, the state machine behaves as specified, and the metrics fixture replays exactly.

## 2. What "verified" means here

Three distinct evidence levels are used throughout. Do not collapse them.

| Level | Meaning |
|---|---|
| **Verified (hardware)** | Produced by real keypresses on the real keyboard in Edge; events read from the diagnostic page. |
| **Verified (OS query)** | Read from the installed layout through `ToUnicodeEx`/`MapVirtualKeyEx`, scan-code driven. No input sent. |
| **Derived** | Follows from layout data or platform behaviour but was not directly observed. |

The two verified levels are independent: one interrogates the OS layout DLL, the other observes what the browser delivered. They agree on all twelve characters, which is the strongest confirmation available without a second machine.

## 3. Physical key map — verified twice

`code` comes from the scan code; the character comes from the layout applied to that scan code. Both columns below were confirmed on this machine.

| Char | `code` | Scan | Layer | Dead | `keyCode` | Keydown `key` |
|---|---|---|---|---|---|---|
| `@` | `Digit2` | 0x03 | AltGr | no | 50 | `@` |
| `\|` | `Digit7` | 0x08 | AltGr | no | 55 | `\|` |
| `´` | `Minus` | 0x0C | AltGr | **yes** | 219 | `Dead` |
| `^` | `Equal` | 0x0D | base | **yes** | 221 | `Dead` |
| `` ` `` | `Equal` | 0x0D | Shift | **yes** | 221 | `Dead` |
| `~` | `Equal` | 0x0D | AltGr | **yes** | 221 | `Dead` |
| `[` | `BracketLeft` | 0x1A | AltGr | no | 186 | `[` |
| `¨` | `BracketRight` | 0x1B | base | **yes** | 192 | `Dead` |
| `]` | `BracketRight` | 0x1B | AltGr | no | 192 | `]` |
| `{` | `Quote` | 0x28 | AltGr | no | 220 | `{` |
| `}` | `Backslash` | 0x2B | AltGr | no | 223 | `}` |
| `\` | `IntlBackslash` | 0x56 | AltGr | no | 226 | `\` |

Notes with design consequences:

- `[` and `]` are on `BracketLeft`/`BracketRight`; `{` and `}` are on `Quote`/`Backslash`. The physical pairs do **not** match the visual pairs. A finger-assignment map must be built from this table, not from US QWERTY intuition.
- `^`, `` ` ``, and `~` share one physical key (`Equal`) across three layers. `¨` and `]` share `BracketRight`.
- `\` is the only required character on `IntlBackslash` (the ISO extra key), which does not exist on ANSI boards. Acceptable for the Swiss scope; must be a calibration check.
- Five of twelve are dead keys. This is not an edge case; it is 42 % of the code-mode symbol set.

## 4. AltGr — verified (hardware)

Pressing AltGr produces **two** keydowns before the symbol key:

```
keydown  ControlLeft  key="Control"   modifiers="Ctrl"      altGraph=false
keydown  AltRight     key="AltGraph"  modifiers="AltGraph"  altGraph=true
keydown  Digit2       key="@"         modifiers="AltGraph"  altGraph=true
```

Confirmed on every AltGr character. Consequences:

- `getModifierState("AltGraph")` is reliable **on the symbol keydown**; it is false on the preceding `ControlLeft` keydown. Layer detection must read the state at the moment of the symbol keydown, which the diagnostic already does.
- The Ctrl+Alt fallback in `ARCHITECTURE.md` §7 is not needed for this platform, but should stay as a defensive path.
- Holding AltGr produces `repeat: true` keydowns on `ControlLeft` and `AltRight`. Modifier repeats must be ignored; the diagnostic log shows 3–4 of them per held press.
- On AltGr characters, `key` equals the produced character (`"@"`, `"["`), not the US label. `key` is therefore usable for diagnostics but must never be the source of truth for the target character — the committed text is.

## 5. Dead keys — verified (hardware), and it contradicts the architecture

This is the headline finding.

**No composition events fire.** In the whole capture the page saw only `keydown`, `keyup`, `beforeinput`, `input`, `focus`, `blur`. There is not a single `compositionstart`, `compositionupdate`, or `compositionend`, and `isComposing` is `false` on every event.

**A dead key commits nothing.** The keydown is reported with `key: "Dead"`, a real `code`, and the correct `layer`; no text appears.

**The accent is committed by the *next* keypress, as a separate unit before that key's own character.** Observed sequence for `¨` then `!`:

```text
171708.5  keydown      BracketRight  key="Dead"  layer=dead        → no text
173021.9  keydown      BracketRight  key="!"     layer=shift       → no text yet
173037.6  beforeinput  data="¨"  inputType=insertText  isComposing=false
173048.2  input        data="¨"                                   → "¨" appears
173059.9  beforeinput  data="!"  inputType=insertText  isComposing=false
173067.0  input        data="!"                                   → "!" appears
```

The same shape was observed for all five accents:

| Dead key | Flushed by | Units committed, in order | Accent commit latency |
|---|---|---|---|
| `¨` (`BracketRight`, base) | `!` | `¨`, `!` | 26 ms |
| `^` (`Equal`, base) | `'` | `^`, `'` | 51 ms |
| `` ` `` (`Equal`, Shift) | `'` | `` ` ``, `'` | 59 ms |
| `~` (`Equal`, AltGr) | `?` | `~`, `?` | 36 ms |
| `´` (`Minus`, AltGr) | `k` | `´`, `k` | 35 ms |

Consequences, in order of severity:

1. **`composition` is never true for Swiss dead keys.** The adapter cannot use composition events as the primary dead-key signal; it must track a pending dead key from the `key: "Dead"` keydown.
2. **One keydown can commit two units** (accent + following character), and **one keydown can commit zero units** (the dead key itself). Any assumption of one `insert` per keypress is false.
3. **The accent's commit time belongs to the following key, not to the dead key.** Using the commit timestamp as the dead key's timing would charge the accent with the gap the user spent thinking about the next character. Timing must be handled explicitly (§8.2).
4. Two dead keys in a row (observed: `Shift+Equal` then `Equal`) committed **both** characters, ```` ` `` then `^`, from a single keydown, ~16 ms apart. The mechanism is unclear and the case is rare; the adapter must not crash or double-count when it happens.
5. In practice a user typing `¨!` or `´k` gets correct text from two keypresses, so insert-and-correct is unaffected for targets that are not themselves accented. The damage is confined to attribution and timing, not to the visible buffer.

## 6. Timing — verified (hardware)

- `event.timeStamp` is the authoritative event time.
- Handler wall clock (`performance.now()` at the start of the handler) lagged the event by **up to ~30 ms** in this capture (`AltRight` keydown `timeStamp=185404.0`, handler `185416.5`; one `Minus` keyup 0.6 ms). Metrics must use `event.timeStamp`, never handler time.
- For a single commit, `beforeinput` precedes `input` by **7–11 ms**. The textarea value is current at `input`. The engine should key off `input`; `beforeinput` is a pre-commit hint only.
- Timestamps were monotonic across the capture.

## 7. State machine and metrics replay — verified (tests)

`npm test`: **23 passed**, 2 files.

Replay fixture (`phase0/fixtures/enterAndCorrect.ts`): 58 events, 40 target units, 36 first-attempt correct, `E=5`, `D=5`, `B=5`, `I=2`, `T_wall=5700 ms`.

| Metric | Expected | Status |
|---|---|---|
| `firstPassAccuracy` | 0.90 | exact |
| `keystrokeAccuracy` | 40/45 | exact |
| `backspacesPer100` | 12.5 | exact |
| `blockedPer100` | 12.5 | exact |
| `repairLatencyMedian` | 300 ms | exact |
| `repairLatencyP90` | 600 ms | exact |
| `errorTimeShare` | 1500/5700 | exact |

Transition scenarios covered: error → backspace → repair, repair never improving first-pass accuracy, a second wrong attempt at the same position, repeated-insert suppression, idle Backspace in `ready`, blocked characters in `error`, error at the final position, repeat-Backspace after correction, blur excluding active time, and finish rejection while an error is pending. `D === E` holds for the single-unit fixture.

`npm run build`: passes (231.17 kB JS / 71.53 kB gzip, 5.96 kB CSS). `npm run lint`: clean.

Note: the fixture is synthetic and encodes the intended semantics. It does **not** yet mirror the real event shapes from §5 — a Phase 1 task is to add a fixture built from this capture.

## 8. Required changes before production engine work

### 8.1 Input adapter: pending dead key replaces composition-only handling

`ARCHITECTURE.md` §7 currently says composition events handle dead keys. Replace that with:

```text
keydown key="Dead"        → record pending = { code, layer, t }; emit nothing
input  (committed text)   → for each committed unit:
                              if pending !== null and unit is the accent → attribute to pending.code; clear pending
                              else → attribute to the current keydown's code
compositionstart/update/end → still listened to, defensively; not required for Swiss dead keys
```

Hard requirements:

- tolerate **0, 1, or 2** committed units per keydown;
- never synthesise an `insert` for a dead keydown;
- ignore `repeat` on modifiers and on dead keys;
- clear a stale pending dead key on `blur`;
- do not use `key` to decide the accent (`key` is `"Dead"`; the character is only known from the committed text).

### 8.2 Timing rule for accent units

An accent's commit timestamp is the following key's timestamp. Proposed rule, to be confirmed in review:

> A unit produced by flushing a pending dead key is **excluded from inter-key timing** and from `T_active`, but counts as a normal unit for accuracy. The following character's interval starts from the dead key's keydown, not from the accent's commit, so the dead-key press is not free.

This keeps `^` from acquiring a fake ~50 ms penalty while still charging the extra physical keypress.

### 8.3 Content rule: no dead-key character immediately before a composable letter

**Derived, not observed:** a dead key followed by a composable letter should compose into one precomposed character (`^`+`a` → `â`, `´`+`e` → `é`, `¨`+`a` → `ä`). If so, code content such as `[^a]` or `` `a `` would be **impossible to type correctly** in insert-and-correct: the user would produce one character where the target expects two, and the session could never finish.

Until this is observed, treat it as a hard content constraint:

> Never place `^`, `` ` ``, `~`, `´`, or `¨` immediately before a composable letter in generated or curated content. `[^\s]`, `[^/]`, `[^0-9]`, and `~= ` are fine; `[^a]`, `[^e]`, `` `a `` are not.

This belongs in the post-check list in `TRAINING_ENGINE.md` §11, alongside the existing forbidden-character checks.

### 8.4 Content cost note

Every literal `^`, `` ` ``, `~`, `´`, `¨` costs **two physical keypresses** and produces one character. Code-mode WPM that counts units will therefore look better than the user's finger effort. Acceptable, but it should be stated in the code-mode section of `SPECIFICATION.md` rather than discovered later.

## 9. Still requires manual confirmation

Nothing below blocks Phase 1 from starting on the adapter and engine, but all of it must be closed before the Phase 2 input matrix is signed off.

| # | Check | How | Why it matters |
|---|---|---|---|
| 1 | Composed pair behaviour | In the diagnostic, press `^` then `e` (and `¨` then `a`). Record whether **one** `input` with `ê`/`ä` appears and whether composition events fire. | Decides §8.3 and whether the adapter needs a composition path after all. |
| 2 | Dead key then Backspace | Press `^`, then Backspace. Record whether any text is deleted and whether an `input` fires. | A pending dead key may swallow or leak a Backspace into the exercise. |
| 3 | Trailing dead key | Target ending in `^`: press `^`, then Space. Confirm the Space **is** inserted as a character. | Affects session-finish logic at the last unit. |
| 4 | Gecko behaviour | Open `http://127.0.0.1:5173/` in Zen (Gecko), type the twelve characters, compare the log. | Only Edge/Chromium is verified. Zen is the available Firefox-family engine. |
| 5 | Caps Lock | Enable Caps Lock; confirm letters still report lowercase `key` and AltGr still produces symbols. | Caps Lock changes the Swiss layout's shift state handling. |
| 6 | Actual daily keyboard | Repeat §3 on the keyboard the user really types on (laptop vs external). | Scan codes should be identical; the check is cheap. |

Browser availability on this machine: **Edge** and **Brave** (both Chromium), **Zen** (Gecko). Chrome and Firefox are not installed, so the formal Chrome+Firefox matrix cannot be closed here. Those must be tested on a machine that has them, or the supported-browser statement in `SPECIFICATION.md` must be narrowed.

## 10. Exit criteria — status

| Criterion | Status |
|---|---|
| All required Swiss characters captured, or failure documented | **Met for Chromium.** Edge 12/12, two independent methods agree. Firefox family documented as outstanding (§9.4). |
| AltGr, dead keys, backtick, composition, repeat, timestamps understood | **Met** — and the composition assumption was corrected. Backtick (`Shift+Equal`, then flush) verified. |
| 50+ event fixture replays to exact metrics | **Met** — 58 events, exact. |
| State machine passes 12+ correction scenarios | **Met** — 23 tests, 12 transition scenarios. |
| Memo records remaining manual checks | **Met** — §9. |

## 11. Defaults to confirm at review

Unchanged from `SPECIFICATION.md` §11; none was blocked by Phase 0, but Phase 0 sharpened two of them.

- English variant: **en-GB**.
- Clean-state Backspace: **no-op** — confirmed as the simpler choice given that Backspace is already overloaded by the error state.
- Blocked keys in speed metrics: **excluded, reported separately**.
- Targets: **60 WPM natural / 40 WPM code**; sessions **12–15 min**.
- Profile granularity: **separate + combined**.
- Code language order: **Java → JS/TS → HTML/CSS**.
- Error hint after **2** repeated errors.
- Newline/tab as **one** unit.
- Raw events **30 days**, summaries forever.
- **New:** code-mode WPM counts characters, not keypresses; dead-key characters therefore understate effort (§8.4).

## 12. Recommendation

Start Phase 1, in this order:

1. Rewrite the input adapter around a pending-dead-key state (§8.1) and add a replay fixture taken from `phase0/results/edge-hardware-capture.json`.
2. Implement the accent timing rule (§8.2) in the metrics module and pin it with tests.
3. Add the content post-check (§8.3) before any code content is generated.
4. Then the rest of Phase 1 as planned: statistics, ranking, planner, deterministic generation.

Do **not** start Phase 2 UI work until the adapter passes the six checks in §9, or the input matrix is explicitly narrowed to Chromium on Windows.

If the composed-pair check (§9.1) shows that composition *does* occur, no design change is needed: the adapter in §8.1 already carries a defensive composition path. The content rule still applies, because composing is exactly what breaks a target that wants two separate characters.

## 13. Evidence and reproduction

Artifacts:

| File | Contents |
|---|---|
| `phase0/results/edge-hardware-capture.json` | The hardware capture: committed values, checklist, and every relevant `keydown`/`beforeinput`/`input` row. |
| `phase0/results/os-layout-probe.json` | 114 scan-code → character mappings read from the installed layout. |
| `phase0/scripts/os-layout-probe.ps1` | Read-only layout probe (sends no input). |
| `phase0/scripts/edge-extract.mjs` | Read-only extraction of the diagnostic page over CDP. |

Correction applied during Phase 1: the probe script originally wrote literal `\uXXXX` text instead of characters and labelled scan `0x15`/`0x2C` with the Swiss legends. It now emits real Unicode, names scan `0x15` as `KeyY` and `0x2C` as `KeyZ` (Chromium's US-physical naming), flushes dead-key state after every probe, and writes UTF-8. `os-layout-probe.json` was regenerated; the engine's layout table is checked against it by `src/engine/layout.test.ts`.

Reproduce:

```bash
npm run dev            # http://127.0.0.1:5173
npm test               # 23 tests
npm run build
powershell -NoProfile -ExecutionPolicy Bypass -File phase0/scripts/os-layout-probe.ps1
node phase0/scripts/edge-extract.mjs
```

Caution recorded for future phases: OS-level keystroke injection is **not** a faithful substitute for a physical keypress, because it lets the caller choose the virtual key. Injecting `VK 0xDE` with scan code `0x28` proves the plumbing but not the mapping. Use scan-code-only injection, or better, a human. During this Phase 0 run, injection was abandoned when the user was actively typing, to avoid leaking keystrokes into another window.
