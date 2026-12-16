// Regenera packages/project-engine/src desde la aplicación de escritorio de ALBA.
// Uso: node tools/extract-from-app.mjs <APP-ALBA>/apps/desktop/src packages/project-engine/src
// Antes, mueva fuera la carpeta src actual; index.ts, runtime.ts y serve.ts son propios del paquete y se conservan aparte.
// Copia solo la lógica sin interfaz (sin React, three, Electron ni APIs del navegador) y reescribe los imports con .js.
// node extract.mjs <apps/desktop/src> <destination package src> [--dry]
import fs from 'node:fs';
import path from 'node:path';

const [srcRoot, destRoot] = process.argv.slice(2).map(p => path.resolve(p));
const dry = process.argv.includes('--dry');
const rel = p => path.relative(srcRoot, p).replaceAll('\\', '/');

/** Where each source tree lands in the package. */
const MAP = [
  ['renderer/src/', 'design/'],
  ['shared/', 'shared/'],
  ['main/services/', 'services/'],
  ['main/backend/', 'backend/'],
  ['main/workers/', 'workers/'],
  ['server/', 'server/'],
];
const target = r => { for (const [a, b] of MAP) if (r.startsWith(a)) return b + r.slice(a.length); return null; };

// ---- patches: the few type imports and one hook that tie pure logic to React and the editor
const UNITS_CTX = 'renderer/src/features/units/EngineeringUnitsContext.tsx';
const DISPLAY_UNITS = 'renderer/src/features/units/displayUnits.ts';
function patch(r, text) {
  text = text.replace(/import\s+type\s*\{([^}]*)\}\s*from\s*['"]react['"];?\n/g, (_, names) =>
    names.split(',').map(n => n.trim()).filter(Boolean).map(n => n === 'ReactNode' ? 'type ReactNode = unknown;\n'
      : n === 'ComponentType' ? '// eslint-disable-next-line @typescript-eslint/no-explicit-any\ntype ComponentType<P = any> = (props: P) => unknown;\n'
      : `type ${n} = unknown;\n`).join(''));
  text = text.replaceAll("import('@app-alba/editor-react').PrimitiveKind", "('point' | 'segment' | 'polyline' | 'polygon')");
  text = text.replace(/(['"])([./]*features\/units\/)EngineeringUnitsContext\1/g, '$1$2displayUnits$1');
  if (r === 'renderer/src/workspace/format.ts') {
    text = text.replace(/import \{ useMemo \} from 'react';\n/, '')
      .replace(/import \{ useEngineeringUnits, type EngineeringUnitsValue \} from '([^']+)';\n/, "import type { EngineeringUnitsValue } from '$1';\n")
      .replace(/import \{ useNumberFormatter \} from '[^']+';\n/, '')
      .replace(/\/\*\* The same formatter while[^\n]*\n export function useFormatter[\s\S]*?\n}\n/, '')
      .replace(/\/\*\* The same formatter while[^\n]*\nexport function useFormatter\(\)[\s\S]*?\n}\n/, '');
  }
  // Settings types that live in dialogs: inline, so the document does not reach the dialogs.
  text = text.replaceAll("import('../workspace/dialogs/RevitExportDialog').RevitExportSettings", "{ types: Partial<Record<string, { family: string; name: string }>>; width: string; depth: string; ifc?: string }")
    .replaceAll("import('../workspace/dialogs/BudgetExportDialog').BudgetExportSettings", "{ url: string; database: string; projectId?: string; budgetId?: string }")
    .replaceAll("import('../workspace/plan/useModifyTool').ModifyTool", "('trim' | 'extend' | 'corner' | 'offset' | 'align' | 'array')")
    .replace(/(import type \{DataTableProps\} from '[./]*data-table\/ui\/)DataTable';/, "$1dataTableProps';");
  // Result tables: links and notes become their text; messages, plain strings.
  if (r === 'renderer/src/workspace/tables/OtherTables.tsx')
    text = text.replace(/\{\.\.\.(textColumn<ElementRow>\('element','Elemento',row=>row\.element\)),value:\(row:ElementRow\)=><button[^\n]*?<\/button>\}/, '$1')
      .replace(/\{\.\.\.(textColumn<SlabRow>\('note','Nota',slabNote\)),value:\(row:SlabRow\)=>\{[\s\S]*?<\/>;\n\s*\}\}/, '$1')
      .replace(/\{\.\.\.(textColumn<readonly \[string,string\]>\('path','Archivo',\(\[,path\]\)=>path\)),value:[^\n]*?<\/button>\}/, '$1');
  if (r === 'renderer/src/workspace/tables/ComplementaryTables.tsx')
    text = text.replace('messageTable(<p className="alert" role="alert">{cause instanceof Error?cause.message:String(cause)}</p>)', 'messageTable(cause instanceof Error?cause.message:String(cause))');
  if (r === 'renderer/src/workspace/tables/WallForcesTable.tsx')
    text = text.replace('messageTable(<p className="empty">Sin resultados</p>)', "messageTable('Sin resultados')")
      .replace('messageTable(<p className="alert" role="alert">{label}: análisis sin convergencia. Error de equilibrio {String(loadCase.equilibriumError)}; fuerzas ocultas.</p>)', 'messageTable(`${label}: análisis sin convergencia. Error de equilibrio ${String(loadCase.equilibriumError)}; fuerzas ocultas.`)');
  if (r === 'renderer/src/workspace/tables/RigidityTables.tsx')
    text = text.replace("{heading:<>x<sub>CR</sub> ({format.unit('length')})</>}", "{heading:`xCR (${format.unit('length')})`}")
      .replace("{heading:<>y<sub>CR</sub> ({format.unit('length')})</>}", "{heading:`yCR (${format.unit('length')})`}");
  // Icons: their lucide names; the interface draws them.
  if (r === 'renderer/src/project/planDefinitions.ts')
    text = text.replace("import { BrickWall, Minus, Square, Pentagon, Slash } from 'lucide-react';", "/** The icon of each tool, as its lucide name: the interface draws it. */\nconst BrickWall = 'brick-wall', Minus = 'minus', Square = 'square', Pentagon = 'pentagon', Slash = 'slash';");
  if (r === 'renderer/src/project/objectBehaviors.ts')
    text = text.replace('icon: ComponentType<{ size: number }>', 'icon: string').replace(/\/\/ eslint-disable-next-line[^\n]*\ntype ComponentType<P = any> = \(props: P\) => unknown;\n/, '');
  // A path of the author's computer: from the environment instead.
  if (r === 'main/services/MathcadExportService.ts')
    text = text.replace(/export const DEFAULT_INGECALC = '[^']*';/, "export const DEFAULT_INGECALC = process.env.ALBA_INGECALC ?? 'ingecalc.exe';");
  // Without Construction Cost: the budget program's export stays in the desktop application.
  if (r === 'main/backend/AlbaBackend.ts')
    text = text.replace(/import \{ connectConstructionCost \} from '[^']+';\n/, '').replace(/import \{ ConstructionCostHost \} from '[^']+';\n/, '')
      .replace(', costs = new ConstructionCostHost();', ';').replace(' costs.stop();', '').replace(/\n\s*budgetProjects: \(\[connection\]\)[^\n]*\n\s*budgetBooks: [^\n]*\n\s*exportToBudget: [^\n]*/, '');
  if (r === 'shared/contracts.ts')
    text = text.replace(/\n\s*\/\*\* A file of a work of the budget program[^\n]*\n\s*pickBudgetDatabase[^\n]*/, '')
      .replace(/\n\s*\/\*\* The works of the budget program[^\n]*\n\s*budgetProjects\([^\n]*\n\s*\/\*\* The budgets of a work[^\n]*\n\s*budgetBooks\([^\n]*\n\s*\/\*\* The quantities of the model into a work[^\n]*\n\s*exportToBudget\([^\n]*/, '')
      .replace(/\n\s*pickBudgetDatabase: 'budget:pick-database',/, '')
      .replace(/\n\s*budgetProjects: 'budget:projects',\n\s*budgetBooks: 'budget:books',\n\s*exportToBudget: 'budget:export',/, '')
      .replace(/\n\s*budgetProjects: IPC_CHANNELS\.budgetProjects,\n\s*budgetBooks: IPC_CHANNELS\.budgetBooks,\n\s*exportToBudget: IPC_CHANNELS\.exportToBudget,/, '')
      .replace('SAFE, Revit and the budget program, on', 'SAFE and Revit, on');
  if (r === 'renderer/src/project/ProjectDocument.ts')
    text = text.replace(/\n\s*\/\*\* Where the quantities last went in the budget program[^\n]*\n\s*budgetExport\?:[^\n]*/, '');
  if (r === 'renderer/src/project/workspaceStore.ts')
    text = text.replace(" | 'export-budget'", '').replace("'export-budget' | ", '');
  // Scene data types of the 3D editor: only the types, from a local copy.
  text = text.replace(/import\s+type\s*(\{[^}]*\})\s*from\s*'@app-alba\/editor-3d';/g, (_, names) => {
    let spec = path.relative(path.dirname(path.join(srcRoot, r)), path.join(srcRoot, SCENE_TYPES)).replaceAll('\\', '/').replace(/\.ts$/, '');
    if (!spec.startsWith('.')) spec = './' + spec;
    return `import type ${names} from '${spec}';`;
  });
  if (r === 'renderer/src/workspace/RuleStatus.tsx')
    text = text.replace(/export function RuleStatus\([^)]*\): React\.JSX\.Element \{[\s\S]*?\n}\n/,
      "/** A check's status as the tables write it. */\nexport function RuleStatus({ status }: { status: string }): string {\n  return RULE_LABELS[status] ?? status;\n}\n");
  if (r === 'renderer/src/workspace/CalculationProcedureView.tsx')
    text = text.replace("import {useFormatter,type Formatter} from './format';", "import type {Formatter} from './format';")
      .replace(/export function CalculationProcedureView[\s\S]*$/, '');
  if (r === 'renderer/src/workspace/tables/columns.tsx')
    text = text.replace('value:row=><RuleStatus status={read(row)}/>', 'value:row=>RuleStatus({status:read(row)})');
  if (r === 'renderer/src/workspace/data-table/ui/prepareTable.tsx')
    text = text.replace("import {DataTable, type DataTableProps} from './DataTable';", "import type {DataTableProps} from './dataTableProps';")
      .replace(/    render: \(given = \{\}, onSort\) => \{[\s\S]*?\n    \},\n  \};\n\}/,
        "    /** Without an interface, a table renders as its plain data. */\n    render(given = {}) { return this.data(given); },\n  };\n}");
  return text;
}
const SCENE_TYPES = 'renderer/src/project/editor/sceneTypes.ts';
const virtual = new Map();
{
  const e3 = path.join(srcRoot, '../../../packages/editor-3d/src');
  const src = f => fs.readFileSync(path.join(e3, f), 'utf8').replace(/\r\n/g, '\n');
  const index = src('index.tsx');
  const block = name => index.match(new RegExp(`export interface ${name}\\b[\\s\\S]*?\\n}\\n`))[0];
  virtual.set(path.join(srcRoot, SCENE_TYPES), [
    '/** Scene data the 3D views take: a copy of the types of @app-alba/editor-3d, without the renderer. */',
    "import type { GeometryEntity, Point } from '@app-alba/editor-core';",
    src('ResultGeometry.ts').trim(),
    src('SceneBars.ts').replace(/import type \{ ScenePoint \} from '\.\/ResultGeometry\.js';\n/, '').trim(),
    block('SolidEntity').trim(), block('SceneDisplacements').trim(), block('SceneTimeline').trim(), ''].join('\n\n'));
  const dt = fs.readFileSync(path.join(srcRoot, 'renderer/src/workspace/data-table/ui/DataTable.tsx'), 'utf8').replace(/\r\n/g, '\n');
  virtual.set(path.join(srcRoot, 'renderer/src/workspace/data-table/ui/dataTableProps.ts'), [
    "import type { Column } from '../core/column';", "import type { RowPick } from '../core/rowSelection';", "import type { TableSort } from '../core/sort';", '',
    dt.match(/export interface DataTableProps<T> \{[\s\S]*?\n}\n/)[0].replace('readonly ContextMenuEntry[]', 'readonly unknown[]')].join('\n'));
}
{
  const ctx = fs.readFileSync(path.join(srcRoot, UNITS_CTX), 'utf8').split('\n');
  const end = ctx.findIndex(l => l.startsWith('export function EngineeringUnitsProvider'));
  const body = ctx.slice(1, end).filter(l => !l.includes('createContext')).join('\n').replace(/\n\/\*\*[^\n]*\n\s*$/,'\n');
  virtual.set(path.join(srcRoot, DISPLAY_UNITS), body.trimEnd() + '\n');
}

// ---- files
const files = [];
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name);
  if (e.isDirectory()) { if (!['node_modules', 'dist', 'out'].includes(e.name)) walk(p); }
  else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) files.push(p); } };
for (const d of ['renderer/src', 'shared', 'main/services', 'main/backend', 'main/workers', 'server']) walk(path.join(srcRoot, d));
for (const v of virtual.keys()) files.push(v);
const read = f => patch(rel(f), (virtual.get(f) ?? fs.readFileSync(f, 'utf8')).replace(/\r\n/g, '\n'));
const resolveSpec = (from, spec) => { const b = path.resolve(path.dirname(from), spec.replace(/\.(js|ts)$/, ''));
  for (const c of [b, b + '.ts', b + '.tsx', b + '.d.ts', path.join(b, 'index.ts'), path.join(b, 'index.tsx')])
    if (virtual.has(c) || (fs.existsSync(c) && fs.statSync(c).isFile())) return c; return null; };
const SPEC = /((?:import|export)\s[^'";]*?from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\2/g;
const BROWSER = /\bwindow\.(?:alba|addEventListener|location|open|requestAnimationFrame|matchMedia|electron|api)|\bdocument\.(?:createElement|getElementById|querySelector|body|addEventListener|documentElement|fonts)|localStorage|import\.meta\.env|navigator\.\w/;
const info = new Map();
for (const f of files) {
  const t = read(f), reasons = [], rels = [];
  if (f.endsWith('.tsx') && /<\/[A-Za-z]|\/>/.test(t)) reasons.push('jsx');
  if (BROWSER.test(t)) reasons.push('browser');
  if (/^(main\/services\/budget\/|shared\/budget\.ts$|renderer\/src\/project\/metering\/budget(Quantities|Rules)\.ts$)/.test(rel(f))) reasons.push('construction-cost');
  if (/^renderer\/src\/(features\/calculator\/numericTarget|features\/theme\/applyTheme|workspace\/outcomeSounds|workspace\/recording\/canvasRecording|platform\/web\/ServerConnection|platform\/desktopPlatform)\.ts$/.test(rel(f))) reasons.push('browser-api');
  for (const m of t.matchAll(SPEC)) { const s = m[3];
    if (s.startsWith('.')) { const r = resolveSpec(f, s); if (r) rels.push(r); else if (!/\.(json|txt|typ|svg|css)$/.test(s)) reasons.push('unresolved ' + s); }
    else if (/^(react|react-dom|three|electron|@react-three|electron-vite|vite)(\/|$)/.test(s) || /\?(raw|url|worker)/.test(s) || /@app-alba\/(editor-react|editor-3d)|openseesjs-vis/.test(s)) reasons.push(s); }
  info.set(f, { reasons, rels, t });
}
const pure = new Map();
const visit = (f, stack) => { if (pure.has(f)) return pure.get(f); if (stack.has(f)) return true; stack.add(f);
  const i = info.get(f); let ok = !!i && !i.reasons.length && target(rel(f)) !== null && rel(f) !== 'server/index.ts'; if (i) for (const r of i.rels) if (!visit(r, stack)) ok = false;
  stack.delete(f); pure.set(f, ok); return ok; };
for (const f of files) visit(f, new Set());
const chosen = files.filter(f => pure.get(f));
const summary = {};
for (const f of files) { const k = rel(f).split('/').slice(0, rel(f).startsWith('renderer') ? 3 : 2).join('/'); summary[k] ??= [0, 0]; summary[k][pure.get(f) ? 0 : 1]++; }
console.log(summary);
console.log('chosen', chosen.length);
if (dry) process.exit(0);

// ---- write with explicit .js specifiers
const assets = new Set();
for (const f of chosen) {
  const out = path.join(destRoot, target(rel(f)).replace(/\.tsx$/, '.ts'));
  const text = info.get(f).t.replace(SPEC, (all, head, q, s) => {
    if (!s.startsWith('.')) return all;
    const r = resolveSpec(f, s);
    if (!r) { const asset = path.resolve(path.dirname(f), s); assets.add(asset);
      const spec = path.relative(path.dirname(out), path.join(destRoot, target(rel(asset)))).replaceAll('\\', '/');
      return head + q + (spec.startsWith('.') ? spec : './' + spec) + q; }
    let dest = path.join(destRoot, target(rel(r)));
    dest = dest.replace(/\.d\.ts$/, '.js').replace(/\.tsx?$/, '.js');
    let spec = path.relative(path.dirname(out), dest).replaceAll('\\', '/');
    if (!spec.startsWith('.')) spec = './' + spec;
    return head + q + spec + q;
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
}
for (const a of assets) { if (!fs.existsSync(a)) { console.log('missing asset', rel(a)); continue; }
  const out = path.join(destRoot, target(rel(a))); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.copyFileSync(a, out); }
fs.writeFileSync(path.join(destRoot, '..', 'extracted-files.json'), JSON.stringify(chosen.map(rel), null, 1) + '\n');
console.log('written', chosen.length, 'assets', assets.size);
