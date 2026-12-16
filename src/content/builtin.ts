import { createContentPack } from '../engine/generator'
import {
  endsWithDeadKey,
  hasForbiddenDeadKeySequence,
  isTypeable,
} from '../engine/layout'
import type { Band, ContentPack, ContentUnit } from '../engine/types'
import { expandedCodeSnippets } from './expanded-code'

/**
 * Curated natural English, Swiss German, and original code packs.
 * Natural packs cover Band 1 (core high-frequency fluency), Band 2 (extended
 * vocabulary, umlauts, capitalization, rare letters), and Band 3 (punctuation,
 * numbers, compound terms, and Swiss sentence endings).
 */

function bandedUnits(
  bands: ReadonlyArray<{ band: Band; words: readonly string[] }>,
): ContentUnit[] {
  const seen = new Set<string>()
  const out: ContentUnit[] = []
  for (const { band, words } of bands) {
    for (const raw of words) {
      const text = raw.trim()
      if (text === '' || seen.has(text)) continue
      seen.add(text)
      out.push({ text, band })
    }
  }
  return out
}

const EN_UNITS = bandedUnits([
  {
    band: 1,
    words: [
      'the', 'and', 'that', 'have', 'with', 'this', 'from', 'they', 'would',
      'there', 'their', 'what', 'about', 'which', 'when', 'make', 'like',
      'time', 'just', 'know', 'take', 'people', 'into', 'year', 'your',
      'good', 'some', 'could', 'them', 'other', 'than', 'then', 'now',
      'look', 'only', 'come', 'over', 'think', 'also', 'back', 'after',
      'work', 'first', 'well', 'even', 'want', 'because', 'these', 'give',
      'most', 'find', 'here', 'thing', 'many', 'life', 'still', 'should',
      'world', 'need', 'feel', 'state', 'never', 'become', 'high', 'really',
      'something', 'much', 'family', 'own', 'out', 'leave', 'put', 'old',
      'while', 'mean', 'on', 'keep', 'student', 'why', 'let', 'great',
      'same', 'big', 'group', 'begin', 'seem', 'country', 'help', 'talk',
      'where', 'turn', 'problem', 'every', 'start', 'hand', 'might', 'show',
      'part', 'against', 'place', 'such', 'again', 'few', 'case', 'week',
      'company', 'system', 'each', 'right', 'program', 'hear', 'so',
      'question', 'during', 'play', 'run', 'small', 'number', 'off',
      'always', 'move', 'night', 'live', 'point', 'believe', 'hold', 'today',
      'bring', 'happen', 'next', 'without', 'before', 'large', 'all',
      'million', 'must', 'home', 'under', 'water', 'room', 'write', 'mother',
      'area', 'national', 'money', 'story', 'young', 'fact', 'month', 'different',
      'lot', 'study', 'book', 'eye', 'job', 'word', 'though', 'business',
      'issue', 'side', 'kind', 'four', 'head', 'far', 'black', 'long', 'both',
      'little', 'house', 'yes', 'since', 'provide', 'service', 'around',
      'friend', 'important', 'father', 'sit', 'away', 'until', 'power', 'hour',
      'game', 'often', 'yet', 'line', 'end', 'among', 'ever', 'stand', 'bad',
      'lose', 'however', 'member', 'pay', 'law', 'meet', 'car', 'city',
      'almost', 'include', 'continue', 'set', 'later', 'community', 'name',
      'five', 'once', 'white', 'least', 'learn', 'real', 'change', 'team',
      'minute', 'best', 'several', 'idea', 'kid', 'body', 'information',
      'nothing', 'ago', 'lead', 'social', 'understand', 'whether', 'watch',
      'together', 'follow', 'parent', 'stop', 'face', 'anything', 'create',
      'public', 'already', 'speak', 'others', 'read', 'level', 'allow', 'add',
      'office', 'spend', 'door', 'health', 'person', 'art', 'sure', 'history',
      'party', 'within', 'grow', 'result', 'open', 'morning', 'walk', 'reason',
      'low', 'win', 'research', 'early', 'food', 'moment', 'himself', 'air',
      'teacher', 'force', 'offer', 'enough', 'education', 'across', 'although',
      'remember', 'foot', 'second', 'maybe', 'toward', 'able', 'age', 'policy',
      'everything', 'process', 'music', 'consider', 'appear', 'actually',
      'buy', 'probably', 'human', 'wait', 'serve', 'market', 'send', 'expect',
      'sense', 'build', 'stay', 'fall', 'oh', 'nation', 'plan', 'cut',
      'interest', 'clear', 'someone', 'experience', 'behind', 'reach', 'local',
      'remain', 'effect', 'use', 'suggest', 'class', 'control', 'raise',
      'care', 'perhaps', 'late', 'hard', 'field', 'else', 'pass', 'former',
      'sell', 'major', 'sometimes', 'require', 'along', 'development',
    ],
  },
  {
    band: 2,
    words: [
      'between', 'through', 'another', 'answer', 'example', 'language',
      'evening', 'thought', 'school', 'street', 'winter', 'summer', 'yellow',
      'purple', 'orange', 'strong', 'quick', 'quiet', 'queen', 'query',
      'quote', 'square', 'simple', 'travel', 'garden', 'window', 'zero',
      'zone', 'size', 'prize', 'freeze', 'breeze', 'puzzle', 'dozen',
      'horizon', 'citizen', 'organize', 'recognize', 'realize', 'analyze',
      'exact', 'extra', 'index', 'syntax', 'context', 'complex', 'matrix',
      'pixel', 'oxygen', 'maximum', 'texture', 'flexible', 'next', 'fixed',
      'project', 'subject', 'object', 'adjust', 'journal', 'journey', 'judge',
      'junior', 'jacket', 'jungle', 'value', 'voice', 'visit', 'visual',
      'version', 'verify', 'vector', 'volume', 'velvet', 'keyboard', 'kernel',
      'knowledge', 'sketch', 'pocket', 'ticket', 'market', 'rhythm', 'steady',
      'precise', 'balance', 'pattern', 'measure', 'surface', 'chapter',
      'library', 'archive', 'network', 'storage', 'battery', 'display',
      'The', 'This', 'When', 'Where', 'While', 'After', 'Before', 'During',
      'Every', 'First', 'Clear', 'Steady', 'Quiet', 'Simple', 'Focus',
      ' Zurich', 'Geneva', 'Basel', 'Bern', 'London', 'Monday', 'Friday',
      'January', 'October', 'English', 'German',
    ],
  },
  {
    band: 3,
    words: [
      'well,', 'clear.', 'ready?', 'now:', 'first,', 'next.', 'steady,',
      'focus.', 'done!', 'wait,', 'again.', 'exact:', 'right?', 'true.',
      'step-by-step', 'local-first', 'long-term', 'well-known', 'real-time',
      'hands-on', 'follow-up', 'fine-tune', '10', '20', '30', '50', '100',
      '2026', '14:30', '98%', '60ms', '(clear)', '(steady)', '(local)',
      "don't", "it's", "that's", "we're", "you'll", 'precision,', 'practice.',
      'accuracy:', 'rhythm;', 'calm,', 'sharp.',
    ],
  },
])

const DE_UNITS = bandedUnits([
  {
    band: 1,
    words: [
      'der', 'die', 'und', 'in', 'den', 'von', 'zu', 'das', 'mit', 'sich',
      'des', 'auf', 'für', 'ist', 'im', 'dem', 'nicht', 'ein', 'eine', 'als',
      'auch', 'es', 'an', 'werden', 'aus', 'er', 'hat', 'dass', 'sie',
      'nach', 'wird', 'bei', 'einer', 'um', 'am', 'sind', 'noch', 'wie',
      'einem', 'über', 'einen', 'so', 'zum', 'war', 'haben', 'nur', 'oder',
      'aber', 'vor', 'zur', 'bis', 'mehr', 'durch', 'man', 'sein', 'wurde',
      'sei', 'kann', 'wenn', 'schon', 'wieder', 'wir', 'muss', 'jetzt',
      'immer', 'sehr', 'hier', 'alle', 'gut', 'neu', 'viel', 'dann', 'unter',
      'weil', 'soll', 'machen', 'gehen', 'sehen', 'geben', 'kommen', 'sagen',
      'wissen', 'lassen', 'stehen', 'finden', 'bleiben', 'liegen', 'halten',
      'nichts', 'heute', 'leben', 'ohne', 'gegen', 'zwischen', 'beim', 'vom',
      'seit', 'dort', 'weiter', 'einfach', 'schnell', 'ruhig', 'genau',
      'klar', 'sicher', 'eigen', 'andere', 'beide', 'jedem', 'jeder', 'dieser',
      'dieses', 'welche', 'welcher', 'warum', 'wohin', 'darum', 'damit',
      'dabei', 'dazu', 'davon', 'daran', 'darauf', 'hinein', 'heraus',
    ],
  },
  {
    band: 2,
    words: [
      'Zeit', 'Jahr', 'Tag', 'Welt', 'Leben', 'Arbeit', 'Haus', 'Hand',
      'Land', 'Wort', 'Buch', 'Stadt', 'Wasser', 'Licht', 'Mensch', 'Kind',
      'Frau', 'Mann', 'schön', 'grün', 'möglich', 'üben', 'Strasse',
      'grosse', 'kleine', 'schnelle', 'langsam', 'Freund', 'Familie',
      'Schule', 'Büro', 'Markt', 'Sommer', 'Winter', 'Fenster', 'Garten',
      'Morgen', 'Abend', 'Antwort', 'Frage', 'Zahl', 'System', 'Programm',
      'Sprache', 'später', 'erklären', 'wählen', 'während', 'natürlich',
      'täglich', 'ähnlich', 'ungefähr', 'verändern', 'zählbar', 'stetig',
      'Lösung', 'Prüfung', 'Qualität', 'Gespräch', 'Gerät', 'Stärke',
      'Länge', 'Hälfte', 'Plätze', 'Sätze', 'Bäume', 'Träume', 'Räume',
      'Hände', 'Wände', 'Länder', 'Städte', 'Märkte', 'Kräfte', 'Nähe',
      'Höhe', 'Grösse', 'Küche', 'Brücke', 'Stück', 'Glück', 'zurück',
      'früh', 'fühlen', 'führen', 'hören', 'gehören', 'öffnen', 'können',
      'möchten', 'dürfen', 'müssen', 'würden', 'wäre', 'hätte', 'käme',
      'Zürich', 'Genf', 'Basel', 'Bern', 'Luzern', 'St.Gallen', 'Schweiz',
      'Montag', 'Freitag', 'Januar', 'Oktober', 'Tastatur', 'Finger',
      'Rhythmus', 'einüben', 'Zeile', 'Text', 'Praxis', 'Exakt', 'Index',
      'Quelle', 'Querschnitt', 'Quadrat', 'quer', 'bequem', 'Zukunft',
      'Ziel', 'Zeichen', 'Werkzeug', 'Beispiel', 'Ergebnis', 'Entwicklung',
    ],
  },
  {
    band: 3,
    words: [
      'gut,', 'klar.', 'bereit?', 'jetzt:', 'weiter,', 'genau.', 'ruhig,',
      'fertig!', 'warum?', 'richtig.', 'Schritt-für-Schritt', 'Tag-für-Tag',
      'Echtzeit', '10', '20', '30', '50', '100', '2026', '14:30', '98%',
      '(klar)', '(ruhig)', '(lokal)', 'Präzision,', 'Tempo:', 'Sorgfalt;',
      'gleichmässig.', 'verlässlich,', 'sauber.', 'Zürich,', 'Schweiz.',
    ],
  },
])

const JS_STARTERS = [
  { id: 'reduce-total', lines: ['const total = items.length;', 'let count = 0;', 'for (const item of items) {', '  count += item.value;', '}', 'return count;'] },
  { id: 'threshold-check', lines: ['if (count > 100) {', '  console.log("large");', '} else {', '  console.log("small");', '}'] },
  { id: 'map-values', lines: ['const keys = ["a", "b"];', 'const map = new Map();', 'map.set("x", 1);', 'const value = map.get("x");'] },
  { id: 'boolean-check', lines: ['const ok = a !== b && c > 0;', 'if (!ok) return;', 'const both = left || right;'] },
  { id: 'arrow-function', lines: ['const double = (value) => {', '  return value * 2;', '};'] },
  { id: 'email-value', lines: ['const email = "user@example.com";', 'const valid = email.includes("@");'] },
  { id: 'regex-filter', lines: ['const regex = /[^0-9]/;', 'const clean = value.replace(regex, "");'] },
  { id: 'template-value', lines: ['const message = `${name}`;', 'console.log(message);'] },
  { id: 'array-values', lines: ['const list = [1, 2, 3];', 'const first = list[0];', 'console.log(first);'] },
  { id: 'object-value', lines: ['const point = { x: 2, y: 3 };', 'const total = point.x + point.y;'] },
  { id: 'bit-mask', lines: ['const bits = value & 0xff;', 'const enabled = bits !== 0;'] },
  { id: 'module-export', lines: ['const ready = true;', 'export default ready;'] },
] as const

const JAVA_STARTERS = [
  { id: 'counter-class', lines: ['class Counter {', '  private int value;', '  Counter(int value) {', '    this.value = value;', '  }', '  int next() {', '    return value + 1;', '  }', '}'] },
  { id: 'list-total', lines: ['var items = List.of(1, 2, 3);', 'int total = 0;', 'for (int item : items) {', '  total += item;', '}', 'return total;'] },
  { id: 'threshold-check', lines: ['if (total > 5) {', '  System.out.println(total);', '} else {', '  System.out.println("small");', '}'] },
  { id: 'typed-values', lines: ['String label = "ready";', 'boolean active = true;', 'int[] values = {2, 4, 6};', 'return values.length;'] },
  { id: 'map-count', lines: ['Map<String, Integer> counts;', 'counts = new HashMap<>();', 'counts.put("x", 1);', 'return counts.get("x");'] },
  { id: 'safe-lookup', lines: ['var value = values.get(0);', 'if (value != null) {', '  return value.toString();', '}', 'return "";'] },
  { id: 'method-call', lines: ['int result = calculate(4, 2);', 'System.out.println(result);'] },
  { id: 'boolean-rule', lines: ['boolean ready = true;', 'boolean valid = ready && total > 0;', 'return valid;'] },
  { id: 'array-loop', lines: ['for (int i = 0; i < values.length; i++) {', '  total += values[i];', '}'] },
  { id: 'record-value', lines: ['record Point(int x, int y) {', '  int sum() {', '    return x + y;', '  }', '}'] },
  { id: 'string-format', lines: ['String message = "Count: " + total;', 'System.out.println(message);'] },
  { id: 'lambda-sort', lines: ['items.sort((left, right) ->', '  left.compareTo(right)', ');'] },
] as const

const TS_STARTERS = [
  { id: 'user-type', lines: ['type User = {', '  id: number;', '  name: string;', '};', 'const users: User[] = [];'] },
  { id: 'find-user', lines: ['function findUser(id: number) {', '  return users.find((user) =>', '    user.id === id', '  );', '}'] },
  { id: 'result-interface', lines: ['interface Result<T> {', '  value: T;', '  error?: string;', '}'] },
  { id: 'sum-values', lines: ['const total = items.reduce(', '  (sum, item) => sum + item,', '  0,', ');'] },
  { id: 'typed-state', lines: ['const ready: boolean = true;', 'const label: string = "ready";', 'export default label;'] },
  { id: 'object-keys', lines: ['const keys = Object.keys(data);', 'if (result !== null) {', '  console.log(result.value);', '}'] },
  { id: 'pair-type', lines: ['type Pair = [string, number];', 'const pair: Pair = ["age", 4];'] },
  { id: 'safe-result', lines: ['function unwrap<T>(result: Result<T>) {', '  if (result.error) return null;', '  return result.value;', '}'] },
  { id: 'union-state', lines: ['type State = "idle" | "ready";', 'const state: State = "ready";'] },
  { id: 'mapped-values', lines: ['const names = users.map((user) =>', '  user.name.toUpperCase()', ');'] },
  { id: 'optional-user', lines: ['const first = users[0];', 'const name = first?.name ?? "Guest";'] },
  { id: 'generic-list', lines: ['function first<T>(items: T[]) {', '  return items[0] ?? null;', '}'] },
] as const

const HTML_CSS_STARTERS = [
  { id: 'main-page', lines: ['<main class="page">', '  <h1>Welcome</h1>', '  <p class="intro">Hello.</p>', '  <a href="/about">About</a>', '</main>'] },
  { id: 'save-button', lines: ['<button type="button">', '  Save changes', '</button>'] },
  { id: 'email-field', lines: ['<label for="email">Email</label>', '<input id="email" type="email">'] },
  { id: 'primary-nav', lines: ['<nav aria-label="Main">', '  <a href="/">Home</a>', '</nav>'] },
  { id: 'page-grid', lines: ['.page {', '  display: grid;', '  gap: 1rem;', '}'] },
  { id: 'intro-style', lines: ['.intro {', '  color: #333;', '  line-height: 1.5;', '}'] },
  { id: 'wide-layout', lines: ['@media (min-width: 40rem) {', '  .page {', '    grid-template-columns: 1fr 2fr;', '  }', '}'] },
  { id: 'card-spacing', lines: ['.card {', '  padding: 1rem;', '  border-radius: 0.5rem;', '}'] },
  { id: 'focus-state', lines: ['button:focus {', '  outline: 2px solid currentColor;', '}'] },
  { id: 'form-field', lines: ['<form class="search">', '  <input name="query">', '  <button>Search</button>', '</form>'] },
  { id: 'flex-row', lines: ['.row {', '  display: flex;', '  align-items: center;', '  gap: 0.5rem;', '}'] },
  { id: 'hidden-state', lines: ['[hidden] {', '  display: none;', '}'] },
] as const

const JS_UNITS = codeUnits('javascript', [
  ...JS_STARTERS,
  ...expandedCodeSnippets('javascript'),
])
const JAVA_UNITS = codeUnits('java', [
  ...JAVA_STARTERS,
  ...expandedCodeSnippets('java'),
])
const TS_UNITS = codeUnits('typescript', [
  ...TS_STARTERS,
  ...expandedCodeSnippets('typescript'),
])
const HTML_CSS_UNITS = codeUnits('html-css', [
  ...HTML_CSS_STARTERS,
  ...expandedCodeSnippets('html-css'),
])

function codeUnits(
  language: string,
  snippets: readonly {
    id: string
    lines: readonly string[]
    band?: Band
  }[],
): ContentUnit[] {
  return snippets.flatMap((snippet, index) =>
    snippet.lines.map((text, lineOrder) => ({
      text,
      band: snippet.band ?? (index < 8 ? 1 : index < 10 ? 2 : 3),
      snippetId: snippet.id,
      lineOrder,
      tags: [
        `language:${language}`,
        `construct:${codeConstruct(text)}`,
        `symbol-density:${symbolDensity(text)}`,
        `difficulty:${
          snippet.band === undefined
            ? index < 8
              ? 'intro'
              : index < 10
                ? 'intermediate'
                : 'advanced'
            : snippet.band === 1
              ? 'intro'
              : snippet.band === 2
                ? 'intermediate'
                : 'advanced'
        }`,
        'provenance:original',
        'license:CC0-1.0',
        ...(snippet.band === undefined ? [] : ['source:curated-template-family']),
      ],
    })),
  )
}

function codeConstruct(text: string): string {
  if (text.includes('=>')) return 'arrow-function'
  if (text.includes('for ')) return 'loop'
  if (text.includes('if ')) return 'conditional'
  if (text.includes('class ')) return 'class'
  if (text.includes('interface ')) return 'interface'
  if (text.includes('<')) return 'markup-or-generic'
  if (text.includes('{') || text.includes('}')) return 'block'
  return 'expression'
}

function symbolDensity(text: string): string {
  const symbols = Array.from(text).filter((character) =>
    /[^a-zA-Z0-9\s]/u.test(character),
  ).length
  const ratio = symbols / Math.max(1, text.length)
  return ratio >= 0.25 ? 'high' : ratio >= 0.12 ? 'medium' : 'low'
}

export const NATURAL_EN: ContentPack = createContentPack({
  id: 'natural-en',
  profileId: 'natural-en',
  language: 'en',
  version: '0.2.0',
  separator: ' ',
  units: EN_UNITS,
})

export const NATURAL_DE: ContentPack = createContentPack({
  id: 'natural-de',
  profileId: 'natural-de',
  language: 'de',
  version: '0.2.0',
  separator: ' ',
  units: DE_UNITS,
})

export const CODE_JS: ContentPack = createContentPack({
  id: 'code-js',
  profileId: 'code-js',
  language: 'code',
  version: '0.3.0',
  separator: '\n',
  units: JS_UNITS,
})

export const CODE_JAVA: ContentPack = createContentPack({
  id: 'code-java',
  profileId: 'code-java',
  language: 'code',
  version: '0.3.0',
  separator: '\n',
  units: JAVA_UNITS,
})

export const CODE_TS: ContentPack = createContentPack({
  id: 'code-ts',
  profileId: 'code-ts',
  language: 'code',
  version: '0.3.0',
  separator: '\n',
  units: TS_UNITS,
})

export const CODE_HTML_CSS: ContentPack = createContentPack({
  id: 'code-html-css',
  profileId: 'code-html-css',
  language: 'code',
  version: '0.3.0',
  separator: '\n',
  units: HTML_CSS_UNITS,
})

export const BUILTIN_PACKS: readonly ContentPack[] = [
  NATURAL_EN,
  NATURAL_DE,
  CODE_JAVA,
  CODE_JS,
  CODE_TS,
  CODE_HTML_CSS,
]

export function getPack(id: string): ContentPack | undefined {
  return BUILTIN_PACKS.find((pack) => pack.id === id)
}

const ALL_SWISS_LAYERS = ['base', 'shift', 'altgr', 'dead'] as const

/**
 * Sanitizes arbitrary user-pasted text or code into a safe Swiss-typeable
 * `Exercise`-ready text string (replacing smart quotes/dashes/tabs, stripping
 * untypeable characters and forbidden dead-key sequences).
 */
export function sanitizeCustomPracticeText(
  raw: string,
  kind: 'natural' | 'code',
): { text: string; words: string[]; droppedCount: number } {
  const normalized = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/ß/g, 'ss')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/\t/g, '  ')

  let droppedCount = 0

  if (kind === 'code') {
    const rawLines = normalized
      .split('\n')
      .map((line) => line.replace(/\s+$/u, ''))
      .filter((line) => line.trim().length > 0)

    const safeLines: string[] = []
    for (const line of rawLines) {
      let clean = ''
      for (const ch of line) {
        if (isTypeable(ch, ALL_SWISS_LAYERS)) {
          clean += ch
        } else {
          droppedCount += 1
        }
      }
      // Neutralize dead-key immediately before a letter by inserting a space.
      if (hasForbiddenDeadKeySequence(clean)) {
        clean = clean.replace(/([\^`~´¨])(\p{L})/gu, '$1 $2')
      }
      while (clean.length > 0 && endsWithDeadKey(clean)) {
        clean = clean.slice(0, -1)
        droppedCount += 1
      }
      if (clean.trim().length > 0) {
        safeLines.push(clean)
      }
    }
    const text = safeLines.join('\n')
    return { text, words: safeLines, droppedCount }
  }

  const rawWords = normalized
    .split(/\s+/u)
    .map((w) => w.trim())
    .filter((w) => w.length > 0)
  const safeWords: string[] = []
  for (const word of rawWords) {
    let clean = ''
    for (const ch of word) {
      if (isTypeable(ch, ALL_SWISS_LAYERS)) {
        clean += ch
      } else {
        droppedCount += 1
      }
    }
    if (hasForbiddenDeadKeySequence(clean)) {
      clean = clean.replace(/([\^`~´¨])(?=\p{L})/gu, '')
    }
    while (clean.length > 0 && endsWithDeadKey(clean)) {
      clean = clean.slice(0, -1)
      droppedCount += 1
    }
    if (clean.length > 0) {
      safeWords.push(clean)
    }
  }
  const text = safeWords.join(' ')
  return { text, words: safeWords, droppedCount }
}
