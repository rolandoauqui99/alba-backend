import type { Equation, EquationNode } from './model.js';

/**
 * The display expressions of the calculation procedures as a tree of mathematics, for the template to draw. They are written as text: values by
 * placeholders, `{PD}`; operators + − × /, parentheses, powers ² and ³, Σ and min[…] or max[…]. What cannot be read
 * as that is left to be shown as text: nothing here guesses.
 */

export type Node =
  | { kind: 'number'; text: string }
  | { kind: 'symbol'; name: string; placeholder: boolean }
  | { kind: 'add'; operator: '+' | '-'; left: Node; right: Node }
  | { kind: 'multiply'; left: Node; right: Node }
  | { kind: 'divide'; left: Node; right: Node }
  | { kind: 'power'; base: Node; exponent: string }
  | { kind: 'group'; inner: Node }
  | { kind: 'call'; name: 'min' | 'max'; args: readonly Node[] }
  | { kind: 'sum'; inner: Node };

type Token = { kind: 'placeholder' | 'number' | 'name' | 'operator'; text: string };

const LETTER = /[A-Za-zÀ-ɏͰ-Ͽ]/;
const OPERATORS: Readonly<Record<string, string>> = { '+': '+', '−': '-', '-': '-', '×': '×', '·': '×', '/': '/', '(': '(', ')': ')', '[': '[', ']': ']', ',': ',', '²': '²', '³': '³', 'Σ': 'Σ' };

function tokens(expression: string): Token[] {
  const list: Token[] = [];
  for (let at = 0; at < expression.length;) {
    const rest = expression.slice(at), char = expression[at]!;
    if (/\s/.test(char)) { at += 1; continue; }
    const placeholder = /^\{([^}]+)\}/.exec(rest);
    if (placeholder) { list.push({ kind: 'placeholder', text: placeholder[1]! }); at += placeholder[0].length; continue; }
    const number = /^\d+(\.\d+)?/.exec(rest);
    if (number) { list.push({ kind: 'number', text: number[0] }); at += number[0].length; continue; }
    if (OPERATORS[char]) { list.push({ kind: 'operator', text: OPERATORS[char]! }); at += 1; continue; }
    if (LETTER.test(char)) { let end = at; while (end < expression.length && LETTER.test(expression[end]!) && expression[end] !== 'Σ') end += 1; list.push({ kind: 'name', text: expression.slice(at, end) }); at = end; continue; }
    throw new Error(`No se lee «${char}».`);
  }
  return list;
}

/** expression := term (± term)*; term := factor (× or / factor)*; factor := primary power?; primary := value, (…), Σ primary, min[…]. */
export function parse(expression: string): Node {
  const list = tokens(expression);
  let at = 0;
  const peek = () => list[at], take = () => list[at++]!;
  const expect = (text: string) => { if (peek()?.text !== text) throw new Error(`Falta «${text}».`); at += 1; };
  const operator = (text: string) => peek()?.kind === 'operator' && peek()!.text === text;
  const primary = (): Node => {
    const token = take();
    if (!token) throw new Error('Expresión incompleta.');
    if (token.kind === 'number') return { kind: 'number', text: token.text };
    if (token.kind === 'placeholder') return { kind: 'symbol', name: token.text, placeholder: true };
    if (token.kind === 'name') {
      if ((token.text === 'min' || token.text === 'max') && operator('[')) {
        at += 1;
        const args = [expressionNode()];
        while (operator(',')) { at += 1; args.push(expressionNode()); }
        expect(']');
        return { kind: 'call', name: token.text, args };
      }
      return { kind: 'symbol', name: token.text, placeholder: false };
    }
    if (token.text === '(') { const inner = expressionNode(); expect(')'); return { kind: 'group', inner }; }
    if (token.text === 'Σ') return { kind: 'sum', inner: factor() };
    throw new Error(`No se esperaba «${token.text}».`);
  };
  const factor = (): Node => {
    const base = primary();
    if (operator('²') || operator('³')) return { kind: 'power', base, exponent: take().text === '²' ? '2' : '3' };
    return base;
  };
  const term = (): Node => {
    let left = factor();
    while (operator('×') || operator('/')) { const kind = take().text === '×' ? 'multiply' : 'divide'; left = { kind, left, right: factor() }; }
    return left;
  };
  function expressionNode(): Node {
    let left = term();
    while (operator('+') || operator('-')) { const sign = take().text as '+' | '-'; left = { kind: 'add', operator: sign, left, right: term() }; }
    return left;
  }
  const node = expressionNode();
  if (at < list.length) throw new Error(`Sobra «${list[at]!.text}».`);
  return node;
}

/**
 * An expression of the procedures worked out by hand, as a reader would with a calculator: each placeholder by its value,
 * in consistent units. Undefined where a value is missing or the expression has what a number cannot be (Σ, a name).
 */
export function evaluateExpression(expression: string, values: Readonly<Record<string, number>>): number | undefined {
  let node: Node;
  try { node = parse(expression); } catch { return undefined; }
  const value = (own: Node): number | undefined => {
    switch (own.kind) {
      case 'number': return Number(own.text);
      case 'symbol': return own.placeholder ? values[own.name] : undefined;
      case 'group': return value(own.inner);
      case 'power': { const base = value(own.base); return base === undefined ? undefined : base ** Number(own.exponent); }
      case 'call': { const args = own.args.map(value); return args.some((item) => item === undefined) ? undefined : (own.name === 'min' ? Math.min : Math.max)(...args as number[]); }
      case 'sum': return undefined;
      default: {
        const left = value(own.left), right = value(own.right);
        if (left === undefined || right === undefined) return undefined;
        return own.kind === 'add' ? (own.operator === '+' ? left + right : left - right) : own.kind === 'multiply' ? left * right : left / right;
      }
    }
  };
  const result = value(node);
  return result !== undefined && Number.isFinite(result) ? result : undefined;
}

/**
 * An expression as a formula of a spreadsheet, without its «=»: each placeholder as `ref` writes it (a cell, or a
 * number), operators as Excel reads them. None where a placeholder has nothing to stand for, or the expression a sum.
 */
export function spreadsheetFormula(expression: string, ref: (name: string) => string | undefined): string | undefined {
  let node: Node;
  try { node = parse(expression); } catch { return undefined; }
  // Each part with its precedence: 3 a value or a group, 2 a product or a quotient, 1 a sum; parentheses only where Excel needs them.
  const text = (own: Node): { text: string; rank: number } | undefined => {
    const wrap = (part: { text: string; rank: number }, below: number) => part.rank < below ? `(${part.text})` : part.text;
    switch (own.kind) {
      case 'number': return { text: own.text, rank: 3 };
      case 'symbol': { const cell = own.placeholder ? ref(own.name) : undefined; return cell === undefined ? undefined : { text: cell, rank: /^[\w.]+$/.test(cell) ? 3 : 2 }; }
      case 'group': { const inner = text(own.inner); return inner && { text: `(${inner.text})`, rank: 3 }; }
      case 'power': { const base = text(own.base); return base && { text: `${wrap(base, 3)}^${own.exponent}`, rank: 3 }; }
      case 'call': { const args = own.args.map(text); return args.some((item) => item === undefined) ? undefined : { text: `${own.name.toUpperCase()}(${args.map((item) => item!.text).join(',')})`, rank: 3 }; }
      case 'sum': return undefined;
      default: {
        const left = text(own.left), right = text(own.right);
        if (!left || !right) return undefined;
        if (own.kind === 'add') return { text: `${left.text}${own.operator}${own.operator === '-' ? wrap(right, 2) : right.text}`, rank: 1 };
        if (own.kind === 'multiply') return { text: `${wrap(left, 2)}*${wrap(right, 2)}`, rank: 2 };
        return { text: `${wrap(left, 2)}/${wrap(right, 3)}`, rank: 2 };
      }
    }
  };
  return text(node)?.text;
}

/**
 * Symbols as the codes write them: P_D, σ_m, f′_m, a sum over L t; a word, as text. A one-letter name is a symbol; one
 * of two or three, its first letter with the rest as subscript; one written f_m, its letter with what follows `_` as
 * subscript, however long.
 */
const SPECIAL: Readonly<Record<string, EquationNode>> = {
  'ΣPh': { kind: 'sum', inner: { kind: 'juxtapose', left: { kind: 'symbol', base: 'P' }, right: { kind: 'symbol', base: 'h' } } },
  fm: { kind: 'symbol', base: 'f', sub: 'm', prime: true }, fc: { kind: 'symbol', base: 'f', sub: 'c', prime: true }, vm: { kind: 'symbol', base: 'v', sub: 'm', prime: true },
  φMn: { kind: 'juxtapose', left: { kind: 'symbol', base: 'φ' }, right: { kind: 'symbol', base: 'M', sub: 'n' } },
  φVc: { kind: 'juxtapose', left: { kind: 'symbol', base: 'φ' }, right: { kind: 'symbol', base: 'V', sub: 'c' } },
  'ΣLt/Ap': { kind: 'fraction', over: { kind: 'sum', inner: { kind: 'juxtapose', left: { kind: 'symbol', base: 'L' }, right: { kind: 'symbol', base: 't' } } }, under: { kind: 'symbol', base: 'A', sub: 'p' } },
};
export function symbolNode(name: string): EquationNode {
  if (SPECIAL[name]) return SPECIAL[name]!;
  // A subscript said as such, f_m: never a prime, whatever the letters.
  const marked = /^([^_\s])_(.+)$/u.exec(name);
  if (marked) return { kind: 'symbol', base: marked[1]!, sub: marked[2]! };
  if (/^[A-Za-zͰ-Ͽ]$/.test(name)) return { kind: 'symbol', base: name };
  if (/^[A-Za-zͰ-Ͽ][A-Za-z0-9Ͱ-Ͽ]{1,2}$/.test(name)) return { kind: 'symbol', base: name[0]!, sub: name.slice(1) };
  return { kind: 'word', text: name };
}

/** The expression in symbols, or with the values of its placeholders; values are kept as they are written. */
function build(node: Node, value: (name: string) => string | undefined, numeric: boolean): EquationNode {
  const own = (child: Node) => build(child, value, numeric);
  // A fraction takes its parts without their parentheses: the bar groups them.
  const bare = (child: Node) => child.kind === 'group' ? own(child.inner) : own(child);
  // A sum inside a product keeps its parentheses.
  const factor = (child: Node): EquationNode => child.kind === 'add' ? { kind: 'group', inner: own(child) } : own(child);
  switch (node.kind) {
    case 'number': return { kind: 'number', text: node.text };
    case 'symbol': { const shown = node.placeholder ? value(node.name) : undefined; return shown === undefined ? symbolNode(node.name) : { kind: 'number', text: shown }; }
    case 'add': return { kind: 'add', operator: node.operator, left: own(node.left), right: node.right.kind === 'add' ? { kind: 'group', inner: own(node.right) } : own(node.right) };
    // Symbols side by side, as the codes write L t and 0.2 f′m; values, and two numbers, with ×.
    case 'multiply': return { kind: numeric || (node.left.kind === 'number' && node.right.kind === 'number') ? 'times' : 'juxtapose', left: factor(node.left), right: factor(node.right) };
    case 'divide': return { kind: 'fraction', over: bare(node.left), under: bare(node.right) };
    case 'power': return { kind: 'power', base: node.base.kind === 'add' || node.base.kind === 'multiply' || node.base.kind === 'divide' ? { kind: 'group', inner: own(node.base) } : own(node.base), exponent: node.exponent };
    case 'group': return { kind: 'group', inner: own(node.inner) };
    case 'call': return { kind: 'call', name: node.name, args: node.args.map(own) };
    case 'sum': return { kind: 'sum', inner: own(node.inner) };
  }
}

/** One step of a procedure: what it gives, the expression, its values, and the result with its unit. */
export interface ProcedureStepMath {
  expression: string;
  /** The value each placeholder takes, as the project writes it. */
  values: Readonly<Record<string, string>>;
  result: { symbol: string; value: string; unit: string };
}

/**
 * The step as an equation: the result's symbol equal to the expression, then to its values and the result. Undefined
 * when the expression is not one this reads: it is then shown as text.
 */
export function procedureEquation({ expression, values, result }: ProcedureStepMath): Equation | undefined {
  let node: Node;
  try { node = parse(expression); } catch { return undefined; }
  const symbolic = build(node, () => undefined, false), numeric = build(node, (name) => values[name], true);
  const same = JSON.stringify(symbolic) === JSON.stringify(numeric), shown = `${result.value}${result.unit ? ` ${result.unit}` : ''}`;
  const split = !same && breadth(numeric) + shown.length > LINE;
  return { lhs: symbolNode(result.symbol), symbolic, ...(same ? {} : { numeric }), result: shown, ...(split ? { split: true as const } : {}) };
}

/** About as many characters as an equation line holds beside its first member, at the size of the text. */
const LINE = 58;
/** How wide an expression is drawn, in characters on its widest line: a fraction as the wider of its parts. */
function breadth(node: EquationNode): number {
  switch (node.kind) {
    case 'number': case 'word': return node.text.length;
    case 'symbol': return 1 + (node.sub?.length ?? 0) * 0.7;
    case 'add': return breadth(node.left) + 3 + breadth(node.right);
    case 'times': return breadth(node.left) + 3 + breadth(node.right);
    case 'juxtapose': return breadth(node.left) + 1 + breadth(node.right);
    case 'fraction': return Math.max(breadth(node.over), breadth(node.under));
    case 'power': return breadth(node.base) + 1;
    case 'group': return breadth(node.inner) + 2;
    case 'call': return 5 + node.args.reduce((sum, arg) => sum + breadth(arg) + 2, 0);
    case 'sum': return 2 + breadth(node.inner);
  }
}
