import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  blockedTable, DEFAULT_REPORT_PAGE, modelIsometricSvg, modelPlanSvg, lineChartSvg, sectionReach, sectionSvg, planSvg, procedureEquation, ratioPlanSvg, reportFiles, slotTokens, storeySteps, symbolNode, table, tributarySvg,
} from '../dist/index.js';
import { REPORT_TEMPLATE_PATH } from '../dist/node.js';

const step = (expression, values, symbol, value, unit = '') => procedureEquation({ expression, values, result: { symbol, value, unit } });
const n = (text) => ({ kind: 'number', text });
const s = (base, sub) => ({ kind: 'symbol', base, ...(sub ? { sub } : {}) });

test('the expressions the procedures write, as trees of mathematics: in symbols, then with their values', () => {
  assert.deepEqual(step('({PD} + {PL}) / ({L} × {t})', { PD: '25.059', PL: '7.095', L: '4.000', t: '0.130' }, 'σm', '61.836', 'tf/m²'), {
    lhs: s('σ', 'm'),
    symbolic: { kind: 'fraction', over: { kind: 'add', operator: '+', left: s('P', 'D'), right: s('P', 'L') }, under: { kind: 'juxtapose', left: s('L'), right: s('t') } },
    numeric: { kind: 'fraction', over: { kind: 'add', operator: '+', left: n('25.059'), right: n('7.095') }, under: { kind: 'times', left: n('4.000'), right: n('0.130') } },
    result: '61.836 tf/m²',
  });
  const allowable = step('min[0.2 × {fm} × (1 − ({h} / (35 × {t}))²), 0.15 × {fm}]', { fm: '650.000', h: '2.600', t: '0.130' }, 'Fa', '87.551', 'tf/m²');
  assert.equal(allowable.symbolic.kind, 'call');
  assert.deepEqual(allowable.symbolic.args[1], { kind: 'juxtapose', left: n('0.15'), right: { kind: 'symbol', base: 'f', sub: 'm', prime: true } });
  assert.deepEqual(step('{Z} × {U} × {S} × {N} / 56', { Z: '0.450', U: '1.000', S: '1.000', N: '4.000' }, 'Requerida', '0.032').lhs, { kind: 'word', text: 'Requerida' });
  assert.equal(step('Σ(L × t) / {Ap}', { Ap: '48.275' }, 'ΣLt/Ap', '0.071').lhs.kind, 'fraction');
  assert.equal(step('{Z} × 2', { Z: '0.4' }, 'x', '0.8').numeric.kind, 'times');
});

test('what is not read as an expression is left as text; a word, as a word', () => {
  assert.equal(step('if {a} then {b}', { a: '1', b: '2' }, 'x', '1'), undefined);
  assert.deepEqual(symbolNode('Requerida'), { kind: 'word', text: 'Requerida' });
  assert.deepEqual(symbolNode('fm'), { kind: 'symbol', base: 'f', sub: 'm', prime: true });
});

test('a table split by a column into blocks, that column left out and each block sorted; a short one kept on its page', () => {
  const block = blockedTable({ caption: 'C', headers: ['Nivel', 'Muro', 'Caso'], rows: [['N2', 'M1X', 'A'], ['N1', 'M1X', 'A'], ['N1', 'M1Y', 'B']] }, 2,
    (value) => `Bloque ${value}`, (a, b) => a[0].localeCompare(b[0]));
  assert.deepEqual(block, { kind: 'table', caption: 'C', headers: ['Nivel', 'Muro'], numeric: [false, false], breakable: false,
    rows: [{ title: 'Bloque A' }, { cells: ['N1', 'M1X'] }, { cells: ['N2', 'M1X'] }, { title: 'Bloque B' }, { cells: ['N1', 'M1Y'] }] });
  assert.equal(table({ caption: 'L', headers: ['n'], rows: Array.from({ length: 20 }, (_, at) => [String(at)]) }).breakable, true);
  assert.deepEqual(table({ caption: 'N', headers: ['Muro', 'V'], rows: [['M1', '1,250.5'], ['M2', '−3']] }).numeric, [false, true]);
});

test('the header and the footer: the fields a slot names, with or without accents; any other, as written', () => {
  assert.deepEqual(slotTokens('Pág. {página} de {Paginas} {otro}'), [{ text: 'Pág. ' }, { field: 'pagina' }, { text: ' de ' }, { field: 'paginas' }, { text: ' ' }, { text: '{otro}' }]);
});

test('the report as the template reads it: data, its figures and its logo as files; whatever looks like code stays text', () => {
  const files = reportFiles({ project: '#let x = eval("1")', date: '1 de enero', codes: ['RNE E.070:2006 Albañilería'], authorship: { engineer: 'Ing. R' },
    page: DEFAULT_REPORT_PAGE, logo: { bytes: new Uint8Array([1, 2, 3]), format: 'png' },
    body: [{ kind: 'paragraph', text: '$x$ #eval("2")' }, { kind: 'figure', svg: '<svg/>', caption: 'F', width: 1 }] });
  assert.deepEqual(files.map((file) => file.path), ['/data.json', '/figures/1.svg', '/logo.png']);
  const data = JSON.parse(files[0].content);
  assert.equal(data.project, '#let x = eval("1")');
  assert.deepEqual(data.body, [{ kind: 'paragraph', text: '$x$ #eval("2")' }, { kind: 'figure', caption: 'F', width: 1, file: '/figures/1.svg', chapter: 0 }]);
  assert.deepEqual(data.author, ['Elaborado por: Ing. R']);
  assert.deepEqual(data.page.footer.right, [{ text: 'Página ' }, { field: 'pagina' }, { text: ' de ' }, { field: 'paginas' }]);
  assert.equal(data.logo, '/logo.png');
});

test('the template is static: it reads its data, and draws each kind of block, field and formula from its own registries', () => {
  const template = readFileSync(REPORT_TEMPLATE_PATH, 'utf8');
  assert.ok(template.includes('#let data = json("/data.json")'));
  for (const kind of ['heading', 'paragraph', 'facts', 'table', 'provision', 'procedure', 'figure', 'signature']) assert.ok(template.includes(`  ${kind}: `), kind);
  assert.ok(!/\beval\(/.test(template), 'nothing evaluated');
});

test('the figures: trees of elements written by one serializer, every value and text escaped', () => {
  const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const plan = { walls: [{ tag: 'M1X"><script>', direction: 'x', points: rect(0, 0, 4, 0.13) }, { tag: 'M1Y', direction: 'y', points: rect(0, 0, 0.13, 3) }], lintels: [], slabs: [rect(0, 0, 4, 3)] };
  const theme = { font: "'Libertinus Serif'", colors: { wall: (tag) => tag === 'M1Y' ? '#ffff00' : '#1F4E79', column: '#333333', lintel: '#999999', slab: '#eeeeee' } };
  const drawn = planSvg(plan, theme);
  assert.ok(drawn.includes('fill="#1F4E79"') && drawn.includes('fill="#ffff00"'), 'each wall in the colour of its layer');
  assert.ok(drawn.includes('M1X&quot;&gt;&lt;script&gt;') && !drawn.includes('<script>'), 'a name as text');
  assert.equal(planSvg({ walls: [], lintels: [], slabs: [] }, theme), undefined);
  const tributary = tributarySvg(plan, [{ supportTag: 'M1Y', area: 6, points: rect(0, 0, 4, 1.5) }], { ...theme, area: () => '#00aa55', measure: (area) => `${area.toFixed(2)} m²` });
  assert.ok(tributary.includes('fill="#00aa55"') && tributary.includes('>6.00 m²</text>') && !tributary.includes('>M1Y</text>'), 'each area measured, its colour telling its support');
  const spans = planSvg(plan, { ...theme, spans: [{ center: { x: 2, y: 1.5 }, half: 9, direction: 'both' }, { center: { x: 1, y: 1 }, half: 9, direction: 'x' }] });
  assert.equal((spans.match(/<polyline /g) ?? []).length, 3, 'a slab spanning both ways marked with two lines crossed, one way with one');
  assert.equal(new Set(Array.from(spans.matchAll(/<polyline [^>]*points="([\d.-]+),[\d.-]+ ([\d.-]+),/g), (m) => Math.abs(Number(m[1]) - Number(m[2])).toFixed(3))).size, 1, 'every symbol of one size');
  const ratios = ratioPlanSvg(plan, new Map([['M1Y', 1.2]]), { ...theme, shown: (ratio) => ratio.toFixed(2) });
  assert.ok(ratios.includes('#b42318') && ratios.includes('M1Y  1.20'));
  assert.deepEqual(storeySteps([{ bottom: 2.6, top: 5.2, value: 3 }, { bottom: 0, top: 2.6, value: 5 }]), [{ x: 5, y: 0 }, { x: 5, y: 2.6 }, { x: 3, y: 2.6 }, { x: 3, y: 5.2 }]);
  const chart = lineChartSvg({ xLabel: 'Δ/h', yLabel: 'Nivel', font: theme.font, yTicks: [{ value: 0, label: 'Base' }, { value: 2.6, label: 'N1' }],
    series: [{ name: 'X', color: '#1F4E79', points: [{ x: 0.001, y: 0 }, { x: 0.001, y: 2.6 }] }], marks: [{ x: 0.005, label: 'Límite', color: '#b42318', dashed: true }] });
  assert.ok(chart.includes('>Base</text>') && chart.includes('>Límite</text>') && chart.includes('stroke-dasharray="6 4"'));
  assert.equal(lineChartSvg({ xLabel: '', yLabel: '', font: '', series: [] }), undefined);
});

test('a wall drawn as it is, dimensioned, and transformed with its centroid, each member in its colour and named in a legend', () => {
  const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const section = { tag: 'M1X', polygon: rect(0, 0, 2, 0.24), centroid: { x: 1, y: 0.12 }, color: '#ff0000',
    members: [{ ring: rect(0.24, 0, 2, 0.24), color: '#ff0000', kind: 'wall' }, { ring: rect(0, 0, 0.24, 0.24), color: '#ffff00', kind: 'column' }] };
  assert.equal(sectionReach(section), 2);
  const drawn = sectionSvg(section, { font: "'Libertinus Serif'", measure: (length) => length.toFixed(2) });
  assert.ok(drawn.includes('fill="#ffff00"') && drawn.includes('>Real</text>') && drawn.includes('>Transformada</text>'));
  assert.ok(drawn.includes('>0.24</text>') && drawn.includes('>1.76</text>'), 'the members dimensioned in a chain');
  assert.ok(drawn.includes('x̄ = 1.00   ȳ = 0.12') && drawn.includes('>Columna</text>') && drawn.includes('>Muro</text>'));
  const along = sectionSvg({ ...section, polygon: section.polygon.map(({ x, y }) => ({ x: y, y: x })), centroid: { x: 0.12, y: 1 }, members: [] }, { font: '', measure: String });
  assert.ok(/viewBox="0 0 2\.\d+ /.test(along), 'a wall along Y laid across');
});

test('the analytical model, in isometric view and one level in plan: each kind of bar in its colour, the masters and the supports, a legend', () => {
  const p = (x, y, z) => ({ x, y, z });
  const model = {
    bars: [{ kind: 'pier', label: 'Muro en X', color: '#2f6fb0', start: p(0, 0, 0), end: p(0, 0, 2.6), levelId: 'N1', wall: 'M1X' },
      { kind: 'pier', label: 'Muro en X', color: '#2f6fb0', start: p(4, 0, 0), end: p(4, 0, 2.6), levelId: 'N1', wall: 'M2X' },
      { kind: 'arm', label: 'Brazo rígido', color: '#5f6368', start: p(0, 0, 2.6), end: p(1, 0, 2.6), levelId: 'N1' },
      { kind: 'lintel', label: 'Dintel', color: '#2a9d76', start: p(1, 0, 2.6), end: p(3, 0, 2.6), levelId: 'N1', prism: { points: [p(1, -0.1, 0), p(3, -0.1, 0), p(3, 0.1, 0), p(1, 0.1, 0)], bottom: 2.2, height: 0.4 } }],
    masters: [{ ...p(2, 0, 2.6), levelId: 'N1' }], supports: [p(0, 0, 0), p(4, 0, 0)], colors: { master: '#6a5acd', support: '#1c2228' },
  };
  const iso = modelIsometricSvg(model, { font: '' });
  assert.ok(iso.includes('>N1</text>') && iso.includes('>Empotramiento</text>') && iso.includes('>Dintel</text>') && iso.includes('>Brazo rígido</text>'));
  assert.ok(iso.includes('fill="#2a9d76"') && iso.includes('stroke="#5f6368"') && iso.includes('fill="#6a5acd"'), 'in the colours of the model: the lintel solid, the arm a line, the master');
  const plan = modelPlanSvg(model, { walls: [], lintels: [], slabs: [] }, 'N1', { font: '' });
  assert.ok(plan.includes('>M1X</text>') && plan.includes('>Nodo maestro N1</text>'));
  assert.equal(modelPlanSvg(model, { walls: [], lintels: [], slabs: [] }, 'N9', { font: '' }), undefined);
});
