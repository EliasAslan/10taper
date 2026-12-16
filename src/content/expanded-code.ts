import type { Band } from '../engine/types'

export type CodeLanguage = 'java' | 'javascript' | 'typescript' | 'html-css'

interface Topic {
  id: string
  label: string
  route: string
  value: number
  limit: number
  state: string
}

export interface CodeSnippet {
  id: string
  lines: string[]
  band: Band
}

export const CODE_CONTENT_CHARACTER_TARGET = 112_000

const TOPICS: readonly Topic[] = [
  { id: 'account', label: 'Account', route: '/accounts', value: 18, limit: 80, state: 'active' },
  { id: 'archive', label: 'Archive', route: '/archive', value: 24, limit: 90, state: 'ready' },
  { id: 'article', label: 'Article', route: '/articles', value: 31, limit: 100, state: 'draft' },
  { id: 'badge', label: 'Badge', route: '/badges', value: 12, limit: 40, state: 'earned' },
  { id: 'basket', label: 'Basket', route: '/basket', value: 7, limit: 30, state: 'open' },
  { id: 'booking', label: 'Booking', route: '/bookings', value: 42, limit: 120, state: 'held' },
  { id: 'branch', label: 'Branch', route: '/branches', value: 9, limit: 50, state: 'merged' },
  { id: 'cache', label: 'Cache', route: '/cache', value: 16, limit: 60, state: 'warm' },
  { id: 'catalog', label: 'Catalog', route: '/catalog', value: 55, limit: 160, state: 'listed' },
  { id: 'channel', label: 'Channel', route: '/channels', value: 13, limit: 48, state: 'quiet' },
  { id: 'chart', label: 'Chart', route: '/charts', value: 28, limit: 96, state: 'visible' },
  { id: 'checkout', label: 'Checkout', route: '/checkout', value: 4, limit: 24, state: 'pending' },
  { id: 'client', label: 'Client', route: '/clients', value: 63, limit: 180, state: 'verified' },
  { id: 'comment', label: 'Comment', route: '/comments', value: 21, limit: 72, state: 'reviewed' },
  { id: 'config', label: 'Config', route: '/settings', value: 8, limit: 32, state: 'saved' },
  { id: 'contact', label: 'Contact', route: '/contacts', value: 37, limit: 110, state: 'known' },
  { id: 'coupon', label: 'Coupon', route: '/coupons', value: 15, limit: 45, state: 'valid' },
  { id: 'course', label: 'Course', route: '/courses', value: 26, limit: 88, state: 'enrolled' },
  { id: 'dashboard', label: 'Dashboard', route: '/dashboard', value: 11, limit: 36, state: 'loaded' },
  { id: 'delivery', label: 'Delivery', route: '/deliveries', value: 48, limit: 140, state: 'packed' },
  { id: 'device', label: 'Device', route: '/devices', value: 6, limit: 28, state: 'online' },
  { id: 'document', label: 'Document', route: '/documents', value: 34, limit: 108, state: 'shared' },
  { id: 'draft', label: 'Draft', route: '/drafts', value: 19, limit: 64, state: 'local' },
  { id: 'event', label: 'Event', route: '/events', value: 23, limit: 84, state: 'upcoming' },
  { id: 'file', label: 'File', route: '/files', value: 14, limit: 52, state: 'stored' },
  { id: 'filter', label: 'Filter', route: '/filters', value: 5, limit: 20, state: 'applied' },
  { id: 'folder', label: 'Folder', route: '/folders', value: 29, limit: 92, state: 'shared' },
  { id: 'form', label: 'Form', route: '/forms', value: 17, limit: 56, state: 'complete' },
  { id: 'gallery', label: 'Gallery', route: '/gallery', value: 39, limit: 116, state: 'public' },
  { id: 'group', label: 'Group', route: '/groups', value: 25, limit: 76, state: 'joined' },
  { id: 'invoice', label: 'Invoice', route: '/invoices', value: 52, limit: 150, state: 'issued' },
  { id: 'issue', label: 'Issue', route: '/issues', value: 33, limit: 104, state: 'open' },
  { id: 'item', label: 'Item', route: '/items', value: 10, limit: 38, state: 'selected' },
  { id: 'job', label: 'Job', route: '/jobs', value: 45, limit: 132, state: 'running' },
  { id: 'label', label: 'Label', route: '/labels', value: 20, limit: 68, state: 'assigned' },
  { id: 'library', label: 'Library', route: '/library', value: 32, limit: 98, state: 'indexed' },
  { id: 'link', label: 'Link', route: '/links', value: 3, limit: 18, state: 'active' },
  { id: 'listing', label: 'Listing', route: '/listings', value: 41, limit: 126, state: 'published' },
  { id: 'member', label: 'Member', route: '/members', value: 22, limit: 74, state: 'invited' },
  { id: 'message', label: 'Message', route: '/messages', value: 27, limit: 86, state: 'unread' },
  { id: 'metric', label: 'Metric', route: '/metrics', value: 36, limit: 112, state: 'tracked' },
  { id: 'notice', label: 'Notice', route: '/notices', value: 30, limit: 94, state: 'pinned' },
  { id: 'order', label: 'Order', route: '/orders', value: 58, limit: 170, state: 'confirmed' },
  { id: 'page', label: 'Page', route: '/pages', value: 40, limit: 122, state: 'visible' },
  { id: 'payment', label: 'Payment', route: '/payments', value: 47, limit: 138, state: 'settled' },
  { id: 'plan', label: 'Plan', route: '/plans', value: 35, limit: 106, state: 'chosen' },
  { id: 'product', label: 'Product', route: '/products', value: 61, limit: 176, state: 'available' },
  { id: 'profile', label: 'Profile', route: '/profiles', value: 38, limit: 118, state: 'complete' },
  { id: 'project', label: 'Project', route: '/projects', value: 50, limit: 148, state: 'started' },
  { id: 'query', label: 'Query', route: '/queries', value: 2, limit: 16, state: 'queued' },
  { id: 'queue', label: 'Queue', route: '/queue', value: 44, limit: 130, state: 'waiting' },
  { id: 'report', label: 'Report', route: '/reports', value: 57, limit: 168, state: 'ready' },
  { id: 'request', label: 'Request', route: '/requests', value: 46, limit: 136, state: 'accepted' },
  { id: 'resource', label: 'Resource', route: '/resources', value: 53, limit: 156, state: 'cached' },
  { id: 'review', label: 'Review', route: '/reviews', value: 49, limit: 144, state: 'approved' },
  { id: 'route', label: 'Route', route: '/routes', value: 1, limit: 12, state: 'matched' },
  { id: 'schedule', label: 'Schedule', route: '/schedules', value: 43, limit: 128, state: 'planned' },
  { id: 'search', label: 'Search', route: '/search', value: 56, limit: 164, state: 'focused' },
  { id: 'session', label: 'Session', route: '/sessions', value: 54, limit: 160, state: 'active' },
  { id: 'setting', label: 'Setting', route: '/settings', value: 60, limit: 172, state: 'enabled' },
  { id: 'shipment', label: 'Shipment', route: '/shipments', value: 51, limit: 152, state: 'moving' },
  { id: 'signal', label: 'Signal', route: '/signals', value: 59, limit: 174, state: 'received' },
  { id: 'task', label: 'Task', route: '/tasks', value: 62, limit: 178, state: 'assigned' },
  { id: 'team', label: 'Team', route: '/teams', value: 64, limit: 184, state: 'formed' },
  { id: 'ticket', label: 'Ticket', route: '/tickets', value: 66, limit: 190, state: 'resolved' },
  { id: 'token', label: 'Token', route: '/tokens', value: 67, limit: 192, state: 'issued' },
  { id: 'topic', label: 'Topic', route: '/topics', value: 68, limit: 196, state: 'followed' },
  { id: 'upload', label: 'Upload', route: '/uploads', value: 69, limit: 198, state: 'complete' },
  { id: 'user', label: 'User', route: '/users', value: 70, limit: 200, state: 'verified' },
  { id: 'visit', label: 'Visit', route: '/visits', value: 71, limit: 204, state: 'recorded' },
  { id: 'workspace', label: 'Workspace', route: '/workspaces', value: 72, limit: 208, state: 'shared' },
  { id: 'zone', label: 'Zone', route: '/zones', value: 73, limit: 210, state: 'available' },
  { id: 'alert', label: 'Alert', route: '/alerts', value: 74, limit: 212, state: 'muted' },
  { id: 'backup', label: 'Backup', route: '/backups', value: 75, limit: 216, state: 'verified' },
  { id: 'commentary', label: 'Commentary', route: '/notes', value: 76, limit: 220, state: 'saved' },
  { id: 'dataset', label: 'Dataset', route: '/datasets', value: 77, limit: 224, state: 'loaded' },
  { id: 'endpoint', label: 'Endpoint', route: '/endpoints', value: 78, limit: 228, state: 'healthy' },
  { id: 'feature', label: 'Feature', route: '/features', value: 79, limit: 232, state: 'enabled' },
  { id: 'gateway', label: 'Gateway', route: '/gateways', value: 81, limit: 236, state: 'ready' },
  { id: 'history', label: 'History', route: '/history', value: 82, limit: 240, state: 'loaded' },
  { id: 'identity', label: 'Identity', route: '/identities', value: 83, limit: 244, state: 'matched' },
  { id: 'journal', label: 'Journal', route: '/journals', value: 84, limit: 248, state: 'draft' },
  { id: 'locale', label: 'Locale', route: '/locales', value: 85, limit: 252, state: 'selected' },
]

type Template = (topic: Topic, index: number) => string[]

const JAVA_TEMPLATES: readonly Template[] = [
  (t, _i) => [`record ${cap(t.id)}Row(int id, String name, int score) {`, `  boolean isReady() {`, `    return score >= ${t.limit};`, `  }`, `}`, `var ${t.id}Rows = new ArrayList<${cap(t.id)}Row>();`, `${t.id}Rows.add(new ${cap(t.id)}Row(${t.value}, "${t.label}", ${t.limit}));`, `System.out.println(${t.id}Rows.size());`],
  (t, _i) => [`var ${t.id}Total = 0;`, `for (var ${t.id}Row : ${t.id}Rows) {`, `  if (${t.id}Row.score() > ${t.limit}) {`, `    ${t.id}Total += ${t.id}Row.score();`, `  }`, `}`, `var ${t.id}Average = ${t.id}Total / Math.max(1, ${t.id}Rows.size());`, `System.out.println(${t.id}Average);`],
  (t, _i) => [`var ${t.id}ById = new HashMap<Integer, String>();`, `${t.id}ById.put(${t.value}, "${t.label}");`, `var ${t.id}Name = ${t.id}ById.get(${t.value});`, `if (${t.id}Name != null) {`, `  System.out.println(${t.id}Name.trim());`, `} else {`, `  System.out.println("${t.state}");`, `}`],
  (t, _i) => [`var ${t.id}Names = ${t.id}Rows.stream()`, `  .map(${t.id}Row -> ${t.id}Row.name())`, `  .filter(${t.id}Name -> !${t.id}Name.isBlank())`, `  .sorted()`, `  .toList();`, `for (var ${t.id}Name : ${t.id}Names) {`, `  System.out.println("${t.label}: " + ${t.id}Name);`, `}`],
  (t, _i) => [`boolean ${t.id}Allowed(int count, boolean enabled) {`, `  if (!enabled) return false;`, `  if (count < 0) return false;`, `  return count <= ${t.limit};`, `}`, `var ${t.id}Count = ${t.value};`, `var ${t.id}Allowed = ${t.id}Allowed(${t.id}Count, true);`, `System.out.println(${t.id}Allowed);`],
  (t, _i) => [`var ${t.id}Counts = new HashMap<String, Integer>();`, `for (var ${t.id}Row : ${t.id}Rows) {`, `  var ${t.id}Key = ${t.id}Row.name().toLowerCase();`, `  ${t.id}Counts.merge(${t.id}Key, 1, Integer::sum);`, `}`, `var ${t.id}Count = ${t.id}Counts.getOrDefault("${t.id}", 0);`, `System.out.println("${t.label}: " + ${t.id}Count);`, `return ${t.id}Counts;`],
  (t, _i) => [`var ${t.id}Values = new int[] {${t.value}, ${t.limit}, ${t.value + 3}};`, `var ${t.id}Largest = ${t.id}Values[0];`, `for (var ${t.id}Value : ${t.id}Values) {`, `  if (${t.id}Value > ${t.id}Largest) {`, `    ${t.id}Largest = ${t.id}Value;`, `  }`, `}`, `System.out.println(${t.id}Largest);`],
  (t, _i) => [`var ${t.id}Labels = Set.of("${t.label}", "${t.state}");`, `var ${t.id}Input = "${t.label}";`, `var ${t.id}Known = ${t.id}Labels.contains(${t.id}Input);`, `if (${t.id}Known) {`, `  System.out.println("${t.route}");`, `} else {`, `  System.out.println("unknown");`, `}`],
  (t, _i) => [`var ${t.id}Message = "%s has %d points".formatted("${t.label}", ${t.value});`, `var ${t.id}Short = ${t.id}Message.length() > ${t.limit};`, `if (${t.id}Short) {`, `  ${t.id}Message = ${t.id}Message.substring(0, ${t.limit});`, `}`, `var ${t.id}Output = ${t.id}Message.strip();`, `System.out.println(${t.id}Output);`, `return ${t.id}Output;`],
  (t, _i) => [`var ${t.id}Sorted = new ArrayList<>(${t.id}Rows);`, `${t.id}Sorted.sort((left, right) ->`, `  Integer.compare(left.score(), right.score())`, `);`, `var ${t.id}First = ${t.id}Sorted.isEmpty()`, `  ? null`, `  : ${t.id}Sorted.get(0);`, `System.out.println(${t.id}First);`],
  (t, _i) => [`var ${t.id}Index = 0;`, `while (${t.id}Index < ${t.id}Rows.size()) {`, `  var ${t.id}Row = ${t.id}Rows.get(${t.id}Index);`, `  if (${t.id}Row.score() >= ${t.limit}) break;`, `  ${t.id}Index++;`, `}`, `var ${t.id}Found = ${t.id}Index < ${t.id}Rows.size();`, `System.out.println(${t.id}Found);`],
  (t, _i) => [`var ${t.id}Summary = new StringBuilder();`, `${t.id}Summary.append("${t.label}");`, `${t.id}Summary.append(": ");`, `${t.id}Summary.append(${t.value});`, `var ${t.id}Text = ${t.id}Summary.toString();`, `if (!${t.id}Text.isBlank()) {`, `  System.out.println(${t.id}Text);`, `}`],
  (t, _i) => [`var ${t.id}Page = 0;`, `var ${t.id}PageSize = Math.min(${t.limit}, 20);`, `var ${t.id}Start = ${t.id}Page * ${t.id}PageSize;`, `var ${t.id}End = Math.min(${t.id}Start + ${t.id}PageSize, ${t.id}Rows.size());`, `var ${t.id}Slice = ${t.id}Rows.subList(${t.id}Start, ${t.id}End);`, `System.out.println(${t.id}Slice.size());`, `return ${t.id}Slice;`, `// ${t.label} page`],
  (t, _i) => [`class ${cap(t.id)}Check {`, `  @Override`, `  public String toString() {`, `    var parts = "${t.label} ${t.state}".split("\\\\s+");`, `    boolean ok = parts.length > 0 || ${t.value} >= ${t.limit};`, `    return ok ? parts[0] : "${t.route}";`, `  }`, `}`],
]

const JS_TEMPLATES: readonly Template[] = [
  (t, _i) => [`const ${t.id}Rows = [{ id: ${t.value}, name: "${t.label}" }];`, `const ${t.id}Names = ${t.id}Rows`, `  .filter((row) => row.id < ${t.limit})`, `  .map((row) => row.name.trim())`, `  .filter(Boolean);`, `const ${t.id}First = ${t.id}Names[0] ?? "";`, `console.log("${t.label}", ${t.id}First);`, `return ${t.id}Names;`],
  (t, _i) => [`function count${cap(t.id)}(items) {`, `  let ${t.id}Count = 0;`, `  for (const item of items) {`, `    if (item.state === "${t.state}") {`, `      ${t.id}Count += 1;`, `    }`, `  }`, `  return ${t.id}Count;`, `}`],
  (t, _i) => [`const ${t.id}Settings = {`, `  label: "${t.label}",`, `  path: "${t.route}",`, `  limit: ${t.limit},`, `};`, `const { label: ${t.id}Label, limit: ${t.id}Limit } = ${t.id}Settings;`, `console.log(${t.id}Label, ${t.id}Limit);`, `export { ${t.id}Settings };`],
  (t, _i) => [`const ${t.id}ById = new Map();`, `${t.id}ById.set(${t.value}, "${t.label}");`, `const ${t.id}Value = ${t.id}ById.get(${t.value});`, `const ${t.id}Ready = ${t.id}ById.has(${t.value});`, `if (${t.id}Ready) {`, `  console.log(${t.id}Value);`, `} else {`, `  console.log("${t.state}");`, `}`],
  (t, _i) => [`const ${t.id}Total = values.reduce(`, `  (sum, value) => sum + value,`, `  ${t.value},`, `);`, `const ${t.id}Average = ${t.id}Total / Math.max(1, values.length);`, `const ${t.id}Valid = ${t.id}Average <= ${t.limit};`, `console.log("${t.label}", ${t.id}Valid);`, `return ${t.id}Average;`],
  (t, _i) => [`const ${t.id}Pattern = /[^0-9]/;`, `const ${t.id}Text = "${t.value}-${t.limit}";`, `const ${t.id}Digits = ${t.id}Text.replace(${t.id}Pattern, "");`, `const ${t.id}Number = Number(${t.id}Digits);`, `if (Number.isFinite(${t.id}Number)) {`, `  console.log(${t.id}Number);`, `}`, `return ${t.id}Digits;`],
  (t, _i) => [`const ${t.id}Cache = new Set(["${t.state}"]);`, `const ${t.id}Key = "${t.id}:${t.value}";`, `const ${t.id}Seen = ${t.id}Cache.has(${t.id}Key);`, `if (!${t.id}Seen) {`, `  ${t.id}Cache.add(${t.id}Key);`, `}`, `console.log(${t.id}Cache.size);`, `return ${t.id}Seen;`],
  (t, _i) => [`const ${t.id}Message = \`\${value}: ${t.label}\`;`, `const ${t.id}Short = ${t.id}Message.slice(0, ${t.limit});`, `const ${t.id}Parts = ${t.id}Short.split(":");`, `const ${t.id}Label = ${t.id}Parts[0] ?? "";`, `const ${t.id}Value = ${t.id}Parts[1]?.trim() ?? "";`, `console.log(${t.id}Label, ${t.id}Value);`, `return ${t.id}Parts;`, `// ${t.route}`],
  (t, _i) => [`const ${t.id}Items = [...items];`, `${t.id}Items.sort((left, right) => left.score - right.score);`, `const ${t.id}Top = ${t.id}Items.slice(0, ${t.limit});`, `const ${t.id}Ids = ${t.id}Top.map((item) => item.id);`, `const ${t.id}HasItems = ${t.id}Ids.length > 0;`, `console.log("${t.label}", ${t.id}Ids.length);`, `return ${t.id}HasItems ? ${t.id}Ids : [];`, `// stable result`],
  (t, _i) => [`class ${cap(t.id)}Store {`, `  constructor() {`, `    this.${t.id}Value = ${t.value};`, `  }`, `  isWithinLimit() {`, `    return this.${t.id}Value <= ${t.limit};`, `  }`, `}`],
  (t, _i) => [`const ${t.id}Load = async (client) => {`, `  const response = await client.get("${t.route}");`, `  if (!response.ok) return null;`, `  const ${t.id}Data = await response.json();`, `  if (!${t.id}Data) return null;`, `  return { label: "${t.label}", data: ${t.id}Data };`, `};`, `export default ${t.id}Load;`],
  (t, _i) => [`const ${t.id}Page = Math.max(0, page);`, `const ${t.id}Size = Math.min(size, ${t.limit});`, `const ${t.id}Start = ${t.id}Page * ${t.id}Size;`, `const ${t.id}End = ${t.id}Start + ${t.id}Size;`, `const ${t.id}Rows = items.slice(${t.id}Start, ${t.id}End);`, `console.log("${t.label}", ${t.id}Rows.length);`, `return ${t.id}Rows;`, `// ${t.route}`],
  (t, _i) => [`const ${t.id}Flags = { enabled: true, state: "${t.state}" };`, `const ${t.id}CanOpen = ${t.id}Flags.enabled &&`, `  ${t.id}Flags.state !== "blocked";`, `const ${t.id}Score = ${t.value} > 0 ? ${t.value} : 0;`, `const ${t.id}Result = {`, `  label: "${t.label}",`, `  score: ${t.id}Score,`, `  canOpen: ${t.id}CanOpen,`, `};`, `return ${t.id}Result;`],
  (t, _i) => [`const ${t.id}Raw = "${t.label}   ${t.state}";`, `const ${t.id}Tokens = ${t.id}Raw.split(/\\s+/);`, `const ${t.id}Email = "${t.id}@example.ch";`, `const ${t.id}Joined = ${t.id}Tokens.join("\\n");`, `const ${t.id}Ready = ${t.id}Tokens.length > 0 || ${t.value} < ${t.limit};`, `console.log(${t.id}Email, ${t.id}Ready);`, `return ${t.id}Joined;`],
]

const TS_TEMPLATES: readonly Template[] = [
  (t, _i) => [`type ${cap(t.id)}Row = { id: number; name: string };`, `const ${t.id}Rows: ${cap(t.id)}Row[] = [];`, `const ${t.id}Names = ${t.id}Rows`, `  .filter((row) => row.id < ${t.limit})`, `  .map((row) => row.name.trim());`, `const ${t.id}First: string = ${t.id}Names[0] ?? "";`, `console.log("${t.label}", ${t.id}First);`, `export { ${t.id}Names };`],
  (t, _i) => [`interface ${cap(t.id)}State {`, `  label: string;`, `  count: number;`, `  status: "${t.state}";`, `}`, `const ${t.id}State: ${cap(t.id)}State = {`, `  label: "${t.label}", count: ${t.value},`, `  status: "${t.state}",`, `};`, `console.log(${t.id}State);`],
  (t, _i) => [`function within${cap(t.id)}Limit(count: number) {`, `  if (count < 0) return false;`, `  if (count > ${t.limit}) return false;`, `  return count <= ${t.limit};`, `}`, `const ${t.id}Count = ${t.value};`, `const ${t.id}Allowed = within${cap(t.id)}Limit(${t.id}Count);`, `export { ${t.id}Allowed };`],
  (t, _i) => [`const ${t.id}ById = new Map<number, string>();`, `${t.id}ById.set(${t.value}, "${t.label}");`, `const ${t.id}Label = ${t.id}ById.get(${t.value});`, `const ${t.id}HasValue = ${t.id}ById.has(${t.value});`, `if (${t.id}HasValue && ${t.id}Label) {`, `  console.log(${t.id}Label.toUpperCase());`, `}`, `return ${t.id}Label ?? "${t.state}";`],
  (t, _i) => [`function sum${cap(t.id)}(values: number[]) {`, `  return values.reduce((sum, value) =>`, `    sum + value, ${t.value}`, `  );`, `}`, `const ${t.id}Total = sum${cap(t.id)}([1, 2, 3]);`, `const ${t.id}Valid = ${t.id}Total < ${t.limit};`, `console.log("${t.label}", ${t.id}Valid);`],
  (t, _i) => [`type ${cap(t.id)}Result<T> =`, `  | { ok: true; value: T }`, `  | { ok: false; error: string };`, `const ${t.id}Result: ${cap(t.id)}Result<number> =`, `  { ok: true, value: ${t.value} };`, `if (${t.id}Result.ok) {`, `  console.log(${t.id}Result.value);`, `}`, `// ${t.route}`],
  (t, _i) => [`const ${t.id}Cache = new Set<string>();`, `const ${t.id}Key = "${t.id}:${t.value}";`, `const ${t.id}Seen = ${t.id}Cache.has(${t.id}Key);`, `if (!${t.id}Seen) ${t.id}Cache.add(${t.id}Key);`, `const ${t.id}Count: number = ${t.id}Cache.size;`, `console.log("${t.label}", ${t.id}Count);`, `return ${t.id}Seen;`, `// ${t.state}`],
  (t, _i) => [`function format${cap(t.id)}(label: string) {`, `  const ${t.id}Text = \`\${label}: ${t.label}\`;`, `  const ${t.id}Parts = ${t.id}Text.split(":");`, `  const ${t.id}Name = ${t.id}Parts[0] ?? "";`, `  const ${t.id}Value = ${t.id}Parts[1]?.trim() ?? "";`, `  return { name: ${t.id}Name,`, `    value: ${t.id}Value };`, `}`, `export { format${cap(t.id)} };`],
  (t, _i) => [`type ${cap(t.id)}Item = { id: number; score: number };`, `function top${cap(t.id)}(items: ${cap(t.id)}Item[]) {`, `  return [...items]`, `    .sort((a, b) => b.score - a.score)`, `    .slice(0, ${t.limit});`, `}`, `const ${t.id}Top = top${cap(t.id)}([]);`, `console.log(${t.id}Top.length);`],
  (t, _i) => [`const ${t.id}Pattern = /[^0-9]/;`, `const ${t.id}Raw = "${t.value}-${t.limit}";`, `const ${t.id}Digits: string =`, `  ${t.id}Raw.replace(${t.id}Pattern, "");`, `const ${t.id}Number = Number(${t.id}Digits);`, `const ${t.id}Valid = Number.isFinite(${t.id}Number);`, `console.log("${t.label}", ${t.id}Valid);`, `return ${t.id}Number;`],
  (t, _i) => [`const ${t.id}Page = Math.max(0, page);`, `const ${t.id}Size = Math.min(size, ${t.limit});`, `const ${t.id}Start = ${t.id}Page * ${t.id}Size;`, `const ${t.id}Rows = items.slice(`, `  ${t.id}Start, ${t.id}Start + ${t.id}Size`, `);`, `console.log("${t.label}", ${t.id}Rows.length);`, `return ${t.id}Rows;`, `// ${t.route}`],
  (t, _i) => [`interface ${cap(t.id)}Options {`, `  enabled?: boolean;`, `  limit?: number;`, `}`, `function canUse${cap(t.id)}(options: ${cap(t.id)}Options = {}) {`, `  const ${t.id}Limit = options.limit ?? ${t.limit};`, `  return options.enabled !== false && ${t.value} <= ${t.id}Limit;`, `}`, `export { canUse${cap(t.id)} };`],
  (t, _i) => [`/** @param raw Input line for ${t.label} */`, `function parse${cap(t.id)}Line(raw: string): string[] {`, `  const clean = raw.trim().split(/\\s+/);`, `  const contact = "${t.id}@domain.ch";`, `  return clean.length > 0 ? clean : [contact];`, `}`, `console.log(parse${cap(t.id)}Line("${t.label} ${t.value}"));`],
]

const HTML_CSS_TEMPLATES: readonly Template[] = [
  (t, i) => [`<section class="${t.id}-${i}">`, `  <h2>${t.label}</h2>`, `  <p>State: ${t.state}</p>`, `  <a href="${t.route}">Open ${t.label}</a>`, `</section>`, `.${t.id}-${i} {`, `  display: grid;`, `  gap: ${i + 1}px;`, `  max-width: ${t.limit}px;`, `}`],
  (t, i) => [`<form class="${t.id}-form-${i}">`, `  <label for="${t.id}-${i}">${t.label}</label>`, `  <input id="${t.id}-${i}" name="${t.id}">`, `  <button type="submit">Save</button>`, `</form>`, `.${t.id}-form-${i} input {`, `  width: 100%;`, `  padding: ${i + 2}px;`, `}`, `.${t.id}-form-${i} button { color: #333; }`],
  (t, i) => [`<article class="${t.id}-card-${i}">`, `  <h3>${t.label} ${t.value}</h3>`, `  <p>Open ${t.route} for details.</p>`, `  <button type="button">View</button>`, `</article>`, `.${t.id}-card-${i} {`, `  border: 1px solid #444;`, `  padding: ${i + 4}px;`, `  border-radius: 4px;`, `}`],
  (t, i) => [`<nav aria-label="${t.label}">`, `  <a href="${t.route}">${t.label}</a>`, `  <a href="${t.route}/new">Create</a>`, `</nav>`, `.nav-${t.id}-${i} {`, `  display: flex;`, `  align-items: center;`, `  gap: ${i + 1}px;`, `}`, `.nav-${t.id}-${i} a { color: #345; }`],
  (t, i) => [`<main class="${t.id}-page-${i}">`, `  <h1>${t.label}</h1>`, `  <p>${t.value} items are ready.</p>`, `  <output>${t.state}</output>`, `</main>`, `.${t.id}-page-${i} {`, `  min-height: ${t.limit}px;`, `  padding: ${i + 3}px;`, `  background: #f4f4f4;`, `}`],
  (t, i) => [`<ul class="${t.id}-list-${i}">`, `  <li>${t.label} one</li>`, `  <li>${t.label} two</li>`, `  <li>${t.label} three</li>`, `</ul>`, `.${t.id}-list-${i} {`, `  list-style: none;`, `  margin: 0;`, `  padding: ${i + 2}px;`, `}`],
  (t, i) => [`<label class="${t.id}-check-${i}">`, `  <input type="checkbox" checked>`, `  <span>${t.label} is ${t.state}</span>`, `</label>`, `.${t.id}-check-${i} {`, `  display: inline-flex;`, `  align-items: center;`, `  gap: ${i + 2}px;`, `}`, `.${t.id}-check-${i} input { accent-color: #567; }`],
  (t, i) => [`<div class="${t.id}-grid-${i}">`, `  <span>${t.label}</span>`, `  <strong>${t.value}</strong>`, `  <a href="${t.route}">Details</a>`, `</div>`, `.${t.id}-grid-${i} {`, `  display: grid;`, `  grid-template-columns: 1fr auto;`, `  gap: ${i + 3}px;`, `}`],
  (t, i) => [`<button class="${t.id}-button-${i}"`, `  aria-label="${t.label}">`, `  ${t.state}`, `</button>`, `.${t.id}-button-${i} {`, `  min-height: ${t.limit}px;`, `  border: 0;`, `  color: #fff;`, `  background: #345;`, `}`, `.${t.id}-button-${i}:focus { outline: 2px solid #678; }`],
  (t, i) => [`<details class="${t.id}-details-${i}">`, `  <summary>${t.label}</summary>`, `  <p>Current state: ${t.state}</p>`, `  <a href="${t.route}">Read more</a>`, `</details>`, `.${t.id}-details-${i} {`, `  border-bottom: 1px solid #999;`, `  padding: ${i + 2}px 0;`, `}`, `.${t.id}-details-${i} summary { cursor: pointer; }`],
  (t, i) => [`<div class="${t.id}-notice-${i}" role="status">`, `  <strong>${t.label}</strong>`, `  <span>${t.state}</span>`, `  <a href="${t.route}">Review</a>`, `</div>`, `.${t.id}-notice-${i} {`, `  display: flex;`, `  justify-content: space-between;`, `  padding: ${i + 5}px;`, `  border: 1px solid #789;`, `}`],
  (t, i) => [`<table class="${t.id}-table-${i}">`, `  <caption>${t.label}</caption>`, `  <tr><th>Name</th><th>State</th></tr>`, `  <tr><td>${t.label}</td><td>${t.state}</td></tr>`, `</table>`, `.${t.id}-table-${i} {`, `  width: 100%;`, `  border-collapse: collapse;`, `}`, `.${t.id}-table-${i} td { padding: ${i + 2}px; }`],
  (t, i) => [`<section class="${t.id}-wrap-${i}" data-state="${t.state}">`, `  <h2>${t.label}</h2>`, `  <p>Route: ${t.route}</p>`, `</section>`, `@media (min-width: 760px) {`, `  .${t.id}-wrap-${i}[data-state="${t.state}"] {`, `    display: grid;`, `    gap: ${i + 4}px;`, `  }`, `}`],
]

const TEMPLATES: Record<CodeLanguage, readonly Template[]> = {
  java: JAVA_TEMPLATES,
  javascript: JS_TEMPLATES,
  typescript: TS_TEMPLATES,
  'html-css': HTML_CSS_TEMPLATES,
}

export function expandedCodeSnippets(language: CodeLanguage): CodeSnippet[] {
  return TOPICS.flatMap((topic) =>
    TEMPLATES[language].map((template, index) => ({
      id: `${language}-${topic.id}-${index + 1}`,
      lines: template(topic, index),
      band: index < 4 ? 1 : index < 8 ? 2 : 3,
    })),
  )
}

export function codeContentCharacterCount(snippets: readonly CodeSnippet[]): number {
  return snippets.reduce(
    (total, snippet) => total + snippet.lines.join('\n').length,
    0,
  )
}

function cap(value: string): string {
  return `${value[0]?.toUpperCase() ?? ''}${value.slice(1)}`
}
