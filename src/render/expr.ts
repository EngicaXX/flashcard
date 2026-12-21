/**
 * Parser sicuro di espressioni matematiche per i grafici di funzione.
 * Nessun `eval`: l'espressione viene analizzata e trasformata in una funzione
 * che sa solo fare aritmetica e chiamare le funzioni matematiche della lista.
 *
 * Supporta: + - * / ^, parentesi, |valore assoluto|, moltiplicazione implicita
 * (2x, 3(x+1), 2sin(x), x y), simboli unicode (− × · ÷ ² ³ √ π), costanti pi ed e,
 * funzioni sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt cbrt abs
 * floor ceil round sign min max sec csc cot log(b, x).
 */

export type Compiled = (vars: Record<string, number>) => number;

const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  sen: Math.sin, // notazione italiana
  tg: Math.tan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: (a: number, b?: number) => (b === undefined ? Math.log10(a) : Math.log(b) / Math.log(a)),
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  min: Math.min,
  max: Math.max,
  sec: (x: number) => 1 / Math.cos(x),
  csc: (x: number) => 1 / Math.sin(x),
  cot: (x: number) => 1 / Math.tan(x),
};

const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, π: Math.PI };

type Tok =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

function normalize(src: string): string {
  return src
    .replace(/[−–]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/√/g, 'sqrt')
    .replace(/\*\*/g, '^');
}

function tokenize(src: string): Tok[] {
  const s = normalize(src);
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
      if (!m) throw new Error(`Numero non valido vicino a "${s.slice(i, i + 5)}"`);
      out.push({ t: 'num', v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Zπ_]/.test(c)) {
      const m = /^[a-zA-Zπ_][a-zA-Z0-9_]*/.exec(s.slice(i))!;
      out.push(...splitIdentifier(m[0]));
      i += m[0].length;
      continue;
    }
    if ('+-*/^(),|'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    throw new Error(`Carattere non valido: "${c}"`);
  }
  return out;
}

/** "xsin" → x, sin ; "2pi" già separato dal numero; "xy" → x, y (variabili di una lettera). */
function splitIdentifier(id: string): Tok[] {
  if (id in FUNCS || id in CONSTS) return [{ t: 'id', v: id }];
  // prova a riconoscere un prefisso di funzione/costante nel resto
  const out: Tok[] = [];
  let rest = id;
  while (rest.length) {
    const known = [...Object.keys(FUNCS), ...Object.keys(CONSTS)]
      .filter((k) => rest.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (known) {
      out.push({ t: 'id', v: known });
      rest = rest.slice(known.length);
    } else {
      out.push({ t: 'id', v: rest[0] });
      rest = rest.slice(1);
    }
  }
  return out;
}

/**
 * Grammatica (precedenza crescente):
 *   expr   := term (('+'|'-') term)*
 *   term   := unary (('*'|'/') unary | implicito)*
 *   unary  := ('-'|'+') unary | power
 *   power  := primary ('^' unary)?
 *   primary:= num | const | var | func '(' args ')' | func primary | '(' expr ')' | '|' expr '|'
 */
export function compile(src: string, allowedVars: string[] = ['x']): Compiled {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`Manca "${v}"`);
    p++;
  };

  // un'apertura di "|" è tale solo se non siamo dentro un |...| che sta per chiudersi
  let absDepth = 0;

  const startsPrimary = (): boolean => {
    const t = peek();
    if (!t) return false;
    if (t.t === 'num' || t.t === 'id') return true;
    if (t.t === 'op' && t.v === '(') return true;
    if (t.t === 'op' && t.v === '|' && absDepth === 0) return true;
    return false;
  };

  const expr = (): Compiled => {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++].v;
      const l = left;
      const r = term();
      left = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    return left;
  };

  const term = (): Compiled => {
    let left = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = toks[p++].v;
        const l = left;
        const r = unary();
        left = op === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v);
      } else if (startsPrimary()) {
        // moltiplicazione implicita: 2x, 3(x+1), x sin(x)
        const l = left;
        const r = power();
        left = (v) => l(v) * r(v);
      } else break;
    }
    return left;
  };

  const unary = (): Compiled => {
    if (isOp('-')) {
      p++;
      const u = unary();
      return (v) => -u(v);
    }
    if (isOp('+')) {
      p++;
      return unary();
    }
    return power();
  };

  const power = (): Compiled => {
    const base = primary();
    if (isOp('^')) {
      p++;
      const ex = unary(); // associativa a destra: 2^3^2 = 2^9, e -x^2 = -(x^2)
      return (v) => Math.pow(base(v), ex(v));
    }
    return base;
  };

  const primary = (): Compiled => {
    const t = peek();
    if (!t) throw new Error('Espressione incompleta');
    if (t.t === 'num') {
      p++;
      const n = t.v;
      return () => n;
    }
    if (t.t === 'op' && t.v === '(') {
      p++;
      const e = expr();
      expect(')');
      return e;
    }
    if (t.t === 'op' && t.v === '|') {
      p++;
      absDepth++;
      const e = expr();
      absDepth--;
      expect('|');
      return (v) => Math.abs(e(v));
    }
    if (t.t === 'id') {
      p++;
      const name = t.v;
      if (name in FUNCS) {
        const f = FUNCS[name];
        if (isOp('(')) {
          p++;
          const args = [expr()];
          while (isOp(',')) {
            p++;
            args.push(expr());
          }
          expect(')');
          // potenza della funzione: sin(x)^2
          return (v) => f(...args.map((a) => a(v)));
        }
        // sin x, sin 2x (argomento senza parentesi: un termine)
        const arg = power();
        return (v) => f(arg(v));
      }
      if (name in CONSTS) {
        const c = CONSTS[name];
        return () => c;
      }
      if (allowedVars.includes(name)) return (v) => v[name] ?? NaN;
      throw new Error(`Nome sconosciuto: "${name}"`);
    }
    throw new Error(`Simbolo inatteso: "${t.v}"`);
  };

  if (toks.length === 0) throw new Error('Espressione vuota');
  const fn = expr();
  if (p < toks.length) throw new Error(`Simbolo inatteso: "${String(toks[p].v)}"`);
  return fn;
}
