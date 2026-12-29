/**
 * Runs the compute shaders of three without a graphics card. three writes the WGSL as it would for WebGPU; here it is read by a
 * real parser, every expression gets its type, and what comes out is plain JavaScript that V8 can make fast: a vector is a few
 * local numbers, nothing is allocated on the way, whole numbers wrap as on the card. Text a card would refuse (a wrong type, an
 * operator WGSL does not have, a buffer bound twice for writing) is refused here too, with the line it stands on.
 *
 * An f32 is kept as a double and rounded where its bits matter: when it is stored, packed, cast to bits or made from a whole number.
 */
import * as THREE from "three/webgpu";

/* eslint-disable @typescript-eslint/no-explicit-any */

// ---- Words ----------------------------------------------------------------------------------------------------------

/** `af` and `ai` are numbers written without a type: they become whatever stands beside them. */
type Kind = "f32" | "i32" | "u32" | "bool" | "af" | "ai";
interface Tok { k: "id" | "num" | "op" | "end"; v: string; n: number; s: Kind; line: number; at: number }
type Fail = (line: number, what: string) => never;

/** `>` always stands alone, because `array<vec2<u32>>` is no shift. The reader of expressions puts neighbours together. */
const OPS = ["<<=", "->", "&&", "||", "==", "!=", "<=", "<<", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "++", "--"];
const NUMBER = /0[xX][0-9a-fA-F]+[iu]?|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[iufh]?/y, NAME = /[A-Za-z_][A-Za-z0-9_]*/y;

function words(text: string, fail: Fail): Tok[] {
  const out: Tok[] = []; let at = 0, line = 1;
  const put = (k: Tok["k"], v: string, n = 0, s: Kind = "ai"): void => { out.push({ k, v, n, s, line, at }); at += v.length; };
  while (at < text.length) {
    const c = text[at], d = text[at + 1];
    if (c === "\n") { line++; at++; } else if (c <= " ") at++;
    else if (c === "/" && d === "/") { while (at < text.length && text[at] !== "\n") at++; }
    else if (c === "/" && d === "*") { let depth = 0; do { if (text.startsWith("/*", at)) { depth++; at += 2; } else if (text.startsWith("*/", at)) { depth--; at += 2; } else { if (text[at] === "\n") line++; at++; } } while (depth && at < text.length); }
    else if ((c >= "0" && c <= "9") || (c === "." && d >= "0" && d <= "9")) {
      NUMBER.lastIndex = at; const v = NUMBER.exec(text)![0], hex = v[1] === "x" || v[1] === "X", tail = v[v.length - 1], ends = tail === "i" || tail === "u" || (!hex && (tail === "f" || tail === "h"));
      if (ends && tail === "h") fail(line, `the half float ${v}`);
      put("num", v, Number(ends ? v.slice(0, -1) : v), ends ? (tail === "i" ? "i32" : tail === "u" ? "u32" : "f32") : !hex && /[.eE]/.test(v) ? "af" : "ai");
    } else {
      NAME.lastIndex = at; const name = NAME.exec(text);
      if (name) put("id", name[0]); else put("op", OPS.find((o) => text.startsWith(o, at)) ?? c);
    }
  }
  put("end", "the end"); return out;
}

// ---- Sentences ------------------------------------------------------------------------------------------------------

type Id = { k: "id"; name: string; args?: Expr[]; line: number };
type Call = { k: "call"; f: Id; args: Expr[]; line: number };
type Expr = Id | Call
  | { k: "num"; n: number; s: Kind; line: number } | { k: "bool"; v: boolean; line: number }
  | { k: "un"; op: string; a: Expr; line: number } | { k: "bin"; op: string; a: Expr; b: Expr; line: number }
  | { k: "dot"; a: Expr; name: string; line: number } | { k: "at"; a: Expr; i: Expr; line: number };
type Stmt =
  | { k: "decl"; how: string; name: string; type?: Id; init?: Expr; line: number } | { k: "set"; a: Expr | null; op: string; b: Expr; line: number } | { k: "do"; e: Expr; line: number }
  | { k: "if"; c: Expr; a: Stmt[]; b: Stmt[]; line: number } | { k: "switch"; e: Expr; cases: { on: (Expr | null)[]; body: Stmt[] }[]; line: number } | { k: "block"; body: Stmt[]; line: number }
  | { k: "loop"; init?: Stmt; c?: Expr; body: Stmt[]; tail: Stmt[]; end?: Expr; line: number } | { k: "break" | "continue"; line: number } | { k: "return"; e?: Expr; line: number };
interface Attr { name: string; args: Expr[] }
interface Param { name: string; type: Id; attrs: Attr[] }
interface FnText { name: string; params: Param[]; ret?: Id; body: Stmt[]; attrs: Attr[]; line: number }
interface GlobalVar { name: string; space: string; access: string; type: Id; init?: Expr; line: number }
interface Module { structs: Map<string, Param[]>; aliases: Map<string, Id>; vars: GlobalVar[]; consts: { name: string; type?: Id; e: Expr }[]; fns: Map<string, FnText> }

const BINDS: Record<string, number> = { "||": 1, "&&": 2, "|": 3, "^": 4, "&": 5, "==": 6, "!=": 6, "<": 7, ">": 7, "<=": 7, ">=": 7, "<<": 8, ">>": 8, "+": 9, "-": 9, "*": 10, "/": 10, "%": 10 };
/** Names after which `<` opens a list of types and does not mean "less than". */
const LISTS = /^(vec[234]|mat[234]x[234]|array|atomic|ptr|bitcast|texture_\w+)$/;

class Reader {
  private i = 0;
  constructor(private readonly toks: Tok[], private readonly fail: Fail) {}
  private get t(): Tok { return this.toks[this.i]; }
  private is(v: string): boolean { return this.t.v === v && this.t.k !== "num"; }
  private eat(v: string): boolean { if (!this.is(v)) return false; this.i++; return true; }
  private need(v: string): void { if (!this.eat(v)) this.fail(this.t.line, `'${v}' was expected before '${this.t.v}'`); }
  private name(): string { if (this.t.k !== "id") this.fail(this.t.line, `a name was expected before '${this.t.v}'`); return this.toks[this.i++].v; }
  private skip(): void { while (!this.eat(";")) { if (this.t.k === "end") this.need(";"); this.i++; } }

  module(): Module {
    const m: Module = { structs: new Map(), aliases: new Map(), vars: [], consts: [], fns: new Map() };
    while (this.t.k !== "end") {
      const attrs = this.attrs(), { line } = this.t;
      if (this.eat(";")) continue;
      if (this.is("enable") || this.is("requires") || this.is("diagnostic") || this.is("const_assert")) this.skip();
      else if (this.eat("struct")) { const name = this.name(); this.need("{"); m.structs.set(name, this.params("}")); }
      else if (this.eat("alias")) { const name = this.name(); this.need("="); m.aliases.set(name, this.ident()); this.need(";"); }
      else if (this.eat("var")) {
        let space = "handle", access = ""; if (this.eat("<")) { space = this.name(); if (this.eat(",")) access = this.name(); this.need(">"); }
        const name = this.name(); this.need(":"); const type = this.ident(), init = this.eat("=") ? this.expr() : undefined; this.need(";"); m.vars.push({ name, space, access, type, init, line });
      } else if (this.eat("const") || this.eat("override")) { const name = this.name(), type = this.eat(":") ? this.ident() : undefined; this.need("="); m.consts.push({ name, type, e: this.expr() }); this.need(";"); }
      else if (this.eat("fn")) {
        const name = this.name(); this.need("("); const params = this.params(")"); let ret: Id | undefined; if (this.eat("->")) { this.attrs(); ret = this.ident(); }
        m.fns.set(name, { name, params, ret, body: this.block(), attrs, line });
      } else this.fail(line, `'${this.t.v}' outside of a function`);
    }
    return m;
  }
  private attrs(): Attr[] { const out: Attr[] = []; while (this.eat("@")) { const name = this.name(), args: Expr[] = []; if (this.eat("(")) while (!this.eat(")")) { args.push(this.expr()); this.eat(","); } out.push({ name, args }); } return out; }
  private params(end: string): Param[] { const out: Param[] = []; while (!this.eat(end)) { const attrs = this.attrs(), name = this.name(); this.need(":"); out.push({ attrs, name, type: this.ident() }); if (!this.is(end)) this.need(","); } return out; }

  private ident(): Id {
    const { line } = this.t, name = this.name(); if (!LISTS.test(name) || !this.eat("<")) return { k: "id", name, line };
    // Nothing looser than a sum may stand in the list, so the closing `>` is not taken for a comparison.
    const args: Expr[] = []; while (!this.eat(">")) { args.push(this.expr(9)); if (!this.is(">")) this.need(","); }
    return { k: "id", name, args, line };
  }
  private infix(): string {
    const [t, u, v] = [this.t, this.toks[this.i + 1], this.toks[this.i + 2]]; if (t.k !== "op") return "";
    if (t.v !== ">" || u.at !== t.at + 1) return t.v in BINDS ? t.v : "";
    return u.v === ">" ? (v.v === "=" && v.at === u.at + 1 ? "" : ">>") : u.v === "=" ? ">=" : ">";
  }
  expr(least = 1): Expr {
    let a = this.unary();
    for (;;) { const op = this.infix(), { line } = this.t; if (!op || BINDS[op] < least) return a; this.i += op === ">>" || op === ">=" ? 2 : 1; a = { k: "bin", op, a, b: this.expr(BINDS[op] + 1), line }; }
  }
  private unary(): Expr {
    const { line, v, k } = this.t; if (k === "op" && (v === "-" || v === "!" || v === "~" || v === "&" || v === "*")) { this.i++; return { k: "un", op: v, a: this.unary(), line }; }
    let a = this.primary();
    for (;;) { if (this.eat(".")) a = { k: "dot", a, name: this.name(), line: this.t.line }; else if (this.eat("[")) { a = { k: "at", a, i: this.expr(), line: this.t.line }; this.need("]"); } else return a; }
  }
  private primary(): Expr {
    const t = this.t, { line } = t;
    if (t.k === "num") { this.i++; return { k: "num", n: t.n, s: t.s, line }; }
    if (this.eat("(")) { const e = this.expr(); this.need(")"); return e; }
    if (t.k !== "id") this.fail(line, `'${t.v}' where a value was expected`);
    if (this.eat("true")) return { k: "bool", v: true, line }; if (this.eat("false")) return { k: "bool", v: false, line };
    const f = this.ident(); if (!this.eat("(")) return f;
    const args: Expr[] = []; while (!this.eat(")")) { args.push(this.expr()); if (!this.is(")")) this.need(","); }
    return { k: "call", f, args, line };
  }

  private block(): Stmt[] { this.need("{"); const out: Stmt[] = []; while (!this.eat("}")) this.stmt(out); return out; }
  private stmt(out: Stmt[]): void {
    const { line } = this.t;
    if (this.eat(";")) return;
    if (this.is("{")) out.push({ k: "block", body: this.block(), line });
    else if (this.eat("if")) out.push(this.branch(line));
    else if (this.eat("for")) {
      this.need("("); const init = this.is(";") ? undefined : this.simple(); this.need(";"); const c = this.is(";") ? undefined : this.expr(); this.need(";"); const step = this.is(")") ? [] : [this.simple()]; this.need(")");
      out.push({ k: "loop", init, c, body: this.block(), tail: step, line });
    } else if (this.eat("while")) { const c = this.expr(); out.push({ k: "loop", c, body: this.block(), tail: [], line }); }
    else if (this.eat("loop")) {
      const body: Stmt[] = [], tail: Stmt[] = []; let end: Expr | undefined; this.need("{");
      while (!this.eat("}")) {
        if (!this.eat("continuing")) { this.stmt(body); continue; }
        this.need("{"); while (!this.eat("}")) { if (this.is("break") && this.toks[this.i + 1].v === "if") { this.i += 2; end = this.expr(); this.need(";"); } else this.stmt(tail); }
      }
      out.push({ k: "loop", body, tail, end, line });
    } else if (this.eat("switch")) {
      const e = this.expr(), cases: { on: (Expr | null)[]; body: Stmt[] }[] = []; this.need("{");
      while (!this.eat("}")) {
        const on: (Expr | null)[] = []; if (this.eat("default")) on.push(null); else { this.need("case"); while (!this.is(":") && !this.is("{")) { on.push(this.eat("default") ? null : this.expr()); this.eat(","); } }
        this.eat(":"); cases.push({ on, body: this.block() });
      }
      out.push({ k: "switch", e, cases, line });
    } else { out.push(this.simple()); this.need(";"); }
  }
  private branch(line: number): Stmt { const c = this.expr(), a = this.block(); return { k: "if", c, a, b: this.eat("else") ? (this.eat("if") ? [this.branch(this.t.line)] : this.block()) : [], line }; }
  private simple(): Stmt {
    const { line } = this.t;
    if (this.eat("break")) return { k: "break", line }; if (this.eat("continue")) return { k: "continue", line };
    if (this.eat("return")) return { k: "return", e: this.is(";") ? undefined : this.expr(), line };
    if (this.is("discard")) this.fail(line, "'discard', which only a fragment shader has");
    for (const how of ["var", "let", "const"]) if (this.eat(how)) {
      if (this.eat("<")) { this.name(); this.need(">"); }
      const name = this.name(), type = this.eat(":") ? this.ident() : undefined; return { k: "decl", how, name, type, init: this.eat("=") ? this.expr() : undefined, line };
    }
    if (this.is("_")) { this.i++; this.need("="); return { k: "set", a: null, op: "", b: this.expr(), line }; }
    const a = this.unary(), { v } = this.t, one: Expr = { k: "num", n: 1, s: "ai", line };
    if (this.eat("=")) return { k: "set", a, op: "", b: this.expr(), line };
    if (this.eat("++")) return { k: "set", a, op: "+", b: one, line }; if (this.eat("--")) return { k: "set", a, op: "-", b: one, line };
    if (this.t.k === "op" && v.length > 1 && v.endsWith("=") && v.slice(0, -1) in BINDS && BINDS[v] === undefined) { this.i++; return { k: "set", a, op: v.slice(0, -1), b: this.expr(), line }; }
    if (v === ">" && this.toks[this.i + 1].v === ">" && this.toks[this.i + 2].v === "=") { this.i += 3; return { k: "set", a, op: ">>", b: this.expr(), line }; }
    if (a.k !== "call") this.fail(line, "a value that nothing is done with");
    return { k: "do", e: a, line };
  }
}

// ---- Types and where their numbers lie ------------------------------------------------------------------------------

type Num = { k: "num"; s: Kind; n: number };
type Type = Num | { k: "mat"; c: number; r: number } | { k: "array"; of: Type; n: number } | { k: "struct"; name: string; m: { name: string; t: Type }[] } | { k: "atomic"; s: Kind }
  | { k: "ptr"; to: Type } | { k: "tex"; name: string; dim: "2d" | "2d_array" | "3d"; s: Kind; format: string; access: string } | { k: "sampler" };

const num = (s: Kind, n = 1): Num => ({ k: "num", s, n });
const nameOf = (t: Type): string => {
  switch (t.k) {
    case "num": { const s = t.s === "af" ? "abstract float" : t.s === "ai" ? "abstract int" : t.s; return t.n === 1 ? s : `vec${t.n}<${s}>`; }
    case "mat": return `mat${t.c}x${t.r}<f32>`; case "array": return `array<${nameOf(t.of)}${t.n ? `, ${t.n}` : ""}>`; case "atomic": return `atomic<${t.s}>`;
    case "ptr": return `a pointer to ${nameOf(t.to)}`; case "sampler": return "sampler"; default: return t.name;
  }
};
const same = (a: Type, b: Type): boolean => a === b || nameOf(a) === nameOf(b);
const up = (v: number, to: number): number => Math.ceil(v / to) * to;
const column = (t: { r: number }): number => (t.r === 3 ? 4 : t.r);
/** Size and alignment in words of four bytes, by the rules WGSL has for buffers. The memory of locals follows them too. */
function layout(t: Type): { size: number; align: number } {
  switch (t.k) {
    case "num": return { size: t.n, align: t.n === 3 ? 4 : t.n }; case "atomic": return { size: 1, align: 1 };
    case "mat": return { size: t.c * column(t), align: column(t) }; case "array": return { size: t.n * stride(t.of), align: layout(t.of).align };
    case "struct": { let size = 0, align = 1; for (const m of t.m) { const l = layout(m.t); size = up(size, l.align) + l.size; align = Math.max(align, l.align); } return { size: up(size, align), align }; }
    default: return { size: 0, align: 1 };
  }
}
const stride = (t: Type): number => { const l = layout(t); return up(l.size, l.align); };
const offsetOf = (t: Type & { k: "struct" }, name: string): number => { let at = 0; for (const m of t.m) { const l = layout(m.t); at = up(at, l.align); if (m.name === name) break; at += l.size; } return at; };
/** Every single number of a value, in the order in which its code lists them. */
function leaves(t: Type, at = 0, out: { s: Kind; at: number }[] = []): { s: Kind; at: number }[] {
  switch (t.k) {
    case "num": for (let i = 0; i < t.n; i++) out.push({ s: t.s, at: at + i }); break;
    case "atomic": out.push({ s: t.s, at }); break;
    case "mat": for (let c = 0; c < t.c; c++) for (let r = 0; r < t.r; r++) out.push({ s: "f32", at: at + c * column(t) + r }); break;
    case "array": { const step = stride(t.of); for (let i = 0; i < t.n; i++) leaves(t.of, at + i * step, out); break; }
    case "struct": for (const m of t.m) leaves(m.t, at + offsetOf(t, m.name), out);
  }
  return out;
}
const count = (t: Type): number => (t.k === "num" ? t.n : t.k === "mat" ? t.c * t.r : t.k === "array" ? t.n * count(t.of) : t.k === "struct" ? t.m.reduce((n, m) => n + count(m.t), 0) : t.k === "atomic" ? 1 : 0);
const holdsArray = (t: Type): boolean => t.k === "array" || (t.k === "struct" && t.m.some((m) => holdsArray(m.t)));

// ---- What the made JavaScript calls ---------------------------------------------------------------------------------

const Xf = new Float32Array(1), Xi = new Int32Array(Xf.buffer), Xu = new Uint32Array(Xf.buffer);
/** The bits of the nearest half float. A tie goes to the even one, as graphics cards do it; three's own helper cuts off. */
function half(v: number): number {
  Xf[0] = v; const b = Xi[0], s = (b >>> 16) & 0x8000, m = b & 0x7fffff; let e = (b >>> 23) & 255, h = 0, r = 0;
  if (e === 255) return s | 0x7c00 | (m ? 0x200 : 0);
  e = (e - 112) | 0; if (e >= 31) return s | 0x7c00;
  if (e <= 0) { if (e < -10) return s; const w = m | 0x800000, k = (14 - e) | 0, mid = 1 << (k - 1); h = w >>> k; r = w & ((1 << k) - 1); if (r > mid || (r === mid && (h & 1))) h++; return s | h; }
  h = (e << 10) | (m >>> 13); r = m & 0x1fff; if (r > 0x1000 || (r === 0x1000 && (h & 1))) h++; return s | h;
}
/** What each of the 65536 half floats is worth. */
const H = Float32Array.from({ length: 65536 }, (_, b) => { const e = (b >> 10) & 31, m = b & 1023, v = e === 31 ? (m ? NaN : Infinity) : e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24; return b & 0x8000 ? -v : v; });
const near = (v: number): number => { const r = Math.round(v); return r - v === 0.5 && r % 2 !== 0 ? r - 1 : r; };
const ones = (v: number): number => { v = v - ((v >>> 1) & 0x55555555); v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const tools = {
  half, H, Xf, Xi, Xu, near, ones,
  /** A card takes the logarithm of the base, so there is no power of a negative number, not even its square. */
  power: (x: number, y: number): number => (x < 0 ? NaN : Math.pow(x, y)),
  lowest: (v: number): number => (v | 0 ? 31 - Math.clz32(v & -v) : -1),
  highest: (v: number): number => 31 - Math.clz32(v),
  turned: (v: number): number => { let r = 0; for (let i = 0; i < 32; i++) r |= ((v >>> i) & 1) << (31 - i); return r; },
  part: (v: number, at: number, n: number, signed: boolean): number => { at = Math.min(at, 32); n = Math.min(n, 32 - at); if (!n) return 0; const top = v << (32 - at - n); return signed ? top >> (32 - n) : top >>> (32 - n); },
  blend: (v: number, w: number, at: number, n: number): number => { at = Math.min(at, 32); n = Math.min(n, 32 - at); if (!n) return v; const mask = (n === 32 ? -1 : (1 << n) - 1) << at; return (v & ~mask) | ((w << at) & mask); },
  snorm: (v: number, top: number): number => Math.floor(0.5 + top * Math.min(1, Math.max(-1, v))), unorm: (v: number, top: number): number => Math.floor(0.5 + top * Math.min(1, Math.max(0, v))),
};
const MATHS = "abs,acos,acosh,asin,asinh,atan,atanh,atan2,ceil,clz32,cos,cosh,exp,floor,fround,imul,log,log2,max,min,pow,sign,sin,sinh,sqrt,tan,tanh,trunc";

// ---- From WGSL to JavaScript ----------------------------------------------------------------------------------------

/** One statement of the JavaScript that is made. `to` is the local that gets the value of `code`; `zero` marks the start value WGSL gives to a variable without one. */
type Js = { k: "do"; code: string; to?: string; pure?: boolean; zero?: boolean } | { k: "if"; c: string; a: Js[]; b: Js[] } | { k: "loop"; body: Js[] } | { k: "block"; label: string; body: Js[] }
  | { k: "switch"; c: string; cases: { on: string[]; body: Js[] }[] } | { k: "jump"; code: string };
/** Memory behind a name: typed arrays `${js}f`, `${js}i` and `${js}u` over the same words. */
interface Mem { js: string; what: string; size: number; locked: boolean }
type Ref = { k: "names"; t: Type; names: string[] } | { k: "pick"; t: Type; rows: string[][]; i: string } | { k: "mem"; t: Type; m: Mem; base: string; off: number; mix?: number[] };
/** A value: one piece of code for each of its numbers. A pointer has the place it points to, a texture or sampler the name of its binding. */
interface Val { t: Type; c: string[]; ref?: Ref; handle?: string }
type Bound = { k: "ref"; r: Ref } | { k: "val"; v: Val } | { k: "late"; e: Expr; type?: Id };
interface Loop { label: string; used: boolean; tail: boolean }
interface Known { name: string; names: string[]; roots: string[] }
interface Frame { out: Js[]; scopes: Map<string, Bound>[]; known: { far: boolean; map: Map<string, Known> }[]; loops: Loop[]; ret: Type | null; direct: boolean; ret0: number; outs: { names: string[]; kinds: Kind[]; at: number }[] }
interface Made { js: string; ret: Type | null; direct: boolean; ret0: number; outs: { kinds: Kind[]; at: number }[]; params: Type[] }

/** `lacks`: a graphics card has smaller copies of this texture, and they are not made here. */
interface BoundTexture { js: string; texture: THREE.Texture; store: Store; lacks: boolean }
/** A texture or one of its smaller copies: where its numbers begin, and its size. */
interface Level { at: number; w: number; h: number }
/** Behind the texels of the texture lie four zeros, for reads that miss, and behind those the smaller copies. */
interface Store { data: Float32Array | Int32Array | Uint32Array; w: number; h: number; d: number; levels: Level[]; version: number; source: unknown }

/**
 * V8 never makes a function fast whose bytecode is longer than 60 KB, and a kernel of ours is one function several times that
 * long. So loops are moved out into functions of their own until each is short enough. Counted in words of the source. Well below
 * that limit it still pays: with this number our kernels take half the time they take with four times as much.
 */
const LONGEST = 2500;
const PLAIN = /^(?:[A-Za-z_$][\w$]*|\d[\d.]*(?:e[-+]?\d+)?|\(-(?:\d[\d.]*(?:e[-+]?\d+)?|Infinity)\))$/, LITERAL = /^(?:\d[\d.]*(?:e[-+]?\d+)?|\(-\d[\d.]*(?:e[-+]?\d+)?\))$/;
const literal = (code: string): number | undefined => (LITERAL.test(code) ? Number(code[0] === "(" ? code.slice(1, -1) : code) : undefined);
const write = (v: number | boolean): string => (typeof v === "boolean" ? String(v) : Number.isNaN(v) ? "NaN" : v < 0 || Object.is(v, -0) ? `(-${-v})` : String(v));
const letter = (s: Kind): string => (s === "f32" || s === "af" ? "f" : s === "u32" ? "u" : "i");
const COMPARE = new Set(["==", "!=", "<", ">", "<=", ">="]), WHOLE = new Set(["&", "|", "^", "<<", ">>"]);

class Maker {
  readonly parts: string[] = []; readonly fills: { s: Kind; at: number; v: number }[] = []; readonly uniforms = new Map<string, { at: number; t: Type }>(); readonly sites: string[] = [];
  /** Words in use of the memory for private variables and arrays, of the workgroup and of the uniforms. */
  own = 8; shared = 0; steady = 0;
  private readonly P: Mem = { js: "P", what: "a local array", size: 0, locked: false }; private readonly W: Mem = { js: "W", what: "a workgroup array", size: 0, locked: false };
  private serial = 0;
  private readonly kinds = new Map<string, Kind>(); private readonly fixed = new Set<string>(["true", "false"]);
  private readonly read = new Map<string, { names: string[]; weight: number }>();
  private readonly globals = new Map<string, Bound>(); private readonly privates = new Map<string, { v: GlobalVar; r: Ref; used: boolean }>();
  private readonly types = new Map<string, Type>(); private readonly made = new Map<string, Made>(); private readonly samplers = new Set<string>();
  private f: Frame = this.frame(null);

  constructor(private readonly m: Module, private readonly fail: Fail, private readonly buffers: Map<string, number>, private readonly textures: Map<string, BoundTexture>) {
    for (const c of m.consts) this.globals.set(c.name, { k: "late", e: c.e, type: c.type });
    for (const v of m.vars) this.globals.set(v.name, this.global(v));
    this.entry();
  }
  private frame(ret: Type | null): Frame { return { out: [], scopes: [this.globals, new Map()], known: [{ far: true, map: new Map() }], loops: [], ret, direct: false, ret0: 0, outs: [] }; }
  private take(words: number): number { const at = this.own; this.own += up(words, 4); return at; }

  private global(v: GlobalVar): Bound {
    const t = this.type(v.type), handle: Bound = { k: "val", v: { t, c: [], handle: v.name } };
    if (t.k === "tex" || t.k === "sampler") return handle;
    const place = (m: Mem, off: number): Bound => ({ k: "ref", r: { k: "mem", t, m, base: "", off } });
    if (v.space === "uniform") { const at = this.steady; this.steady += up(layout(t).size, 4); this.uniforms.set(v.name, { at, t }); return place({ js: "U", what: v.name, size: 0, locked: true }, at); }
    // three numbers its buffers. What lies in one says more about which it is, unless the test gave it a name.
    if (v.space === "storage") return place({ js: `${v.name}_`, what: `${v.name} (${nameOf(t.k === "struct" ? t.m[0].t : t)})`, size: this.buffers.get(v.name)!, locked: v.access !== "read_write" }, 0);
    if (v.space === "workgroup") { const at = this.shared; this.shared += up(layout(t).size, 4); return place({ ...this.W, what: v.name }, at); }
    if (v.space !== "private") this.fail(v.line, `memory called '${v.space}'`);
    const b = place({ ...this.P, what: v.name }, this.take(layout(t).size)); this.privates.set(v.name, { v, r: (b as { r: Ref }).r, used: false }); return b;
  }

  // -- Types --

  type(e: Expr): Type {
    if (e.k !== "id") return this.fail(e.line, "a type was expected");
    const key = this.show(e), old = this.types.get(key); if (old) return old;
    const t = this.typed(e); this.types.set(key, t); return t;
  }
  private show(e: Expr): string { return e.k === "id" ? e.name + (e.args ? `<${e.args.map((a) => this.show(a)).join()}>` : "") : String(this.constant(e)); }
  private constant(e: Expr): number { const v = literal(this.ev(e).c[0]); return v ?? this.fail(e.line, "a length that is not a constant"); }
  private typed(e: Id): Type {
    const { name, args = [], line } = e, of = (i: number): Type => (args[i] ? this.type(args[i]) : this.fail(line, `'${name}' without its type`)), scalar = (t: Type): Kind => (t.k === "num" && t.n === 1 ? t.s : this.fail(line, `${name} of ${nameOf(t)}`));
    if (name === "f32" || name === "i32" || name === "u32" || name === "bool") return num(name);
    const short = { f: "f32", i: "i32", u: "u32" } as Record<string, Kind>, vec = /^vec([234])([fiu]?)$/.exec(name), mat = /^mat([234])x([234])f?$/.exec(name);
    if (vec) return num(vec[2] ? short[vec[2]] : scalar(of(0)), Number(vec[1]));
    if (mat) { if (args[0] && scalar(of(0)) !== "f32") this.fail(line, `${name} of ${nameOf(of(0))}`); return { k: "mat", c: Number(mat[1]), r: Number(mat[2]) }; }
    if (name === "array") return { k: "array", of: of(0), n: args[1] ? this.constant(args[1]) : 0 };
    if (name === "atomic") return { k: "atomic", s: scalar(of(0)) }; if (name === "ptr") return { k: "ptr", to: of(1) }; if (name === "sampler") return { k: "sampler" };
    const tex = /^texture_(storage_)?(2d|2d_array|3d)$/.exec(name), word = (i: number): string => (args[i] as Id | undefined)?.name ?? "";
    if (tex) return { k: "tex", name: `${name}<${this.words(args)}>`, dim: tex[2] as "2d", s: tex[1] ? "f32" : scalar(of(0)), format: tex[1] ? word(0) : "", access: word(1) };
    const alias = this.m.aliases.get(name); if (alias) return this.type(alias);
    const struct = this.m.structs.get(name); if (struct) return { k: "struct", name, m: struct.map((p) => ({ name: p.name, t: this.type(p.type) })) };
    return this.fail(line, `the type '${name}'`);
  }
  private words(args: Expr[]): string { return args.map((a) => (a as Id).name).join(", "); }

  // -- Locals, and the values that are known already --

  private local(name: string, s: Kind): string { const n = `${name}$${this.serial++}`; this.kinds.set(n, s === "af" ? "f32" : s === "ai" ? "i32" : s); return n; }
  private look(code: string): { names: string[]; weight: number } {
    let r = this.read.get(code); if (r) return r;
    const all = code.match(/[\w$]+|[-+*/%<>=!&|^?~]+/g) ?? []; r = { names: [...new Set(all.filter((w) => this.kinds.has(w)))], weight: all.length + 1 }; this.read.set(code, r); return r;
  }
  private roots(code: string): string[] { return [...code.matchAll(/([A-Za-z]\w*?)[fiu]?\[/g)].map((m) => m[1]); }
  private give(to: string, code: string, pure = true): void { this.forget((k) => k.names.includes(to)); this.f.out.push({ k: "do", to, code, pure }); }
  private act(code: string): void { this.f.out.push({ k: "do", code }); }
  private forget(test: (k: Known) => boolean): void { for (const { map } of this.f.known) for (const [key, k] of map) if (test(k)) map.delete(key); }
  /** A store into memory: what was read from there before may be different now. Without a name it may have been anywhere. */
  private stored(root?: string): void { this.forget((k) => (root ? k.roots.includes(root) : k.roots.length > 0)); }
  private copy(code: string, s: Kind, name = "", pure = true): string { const to = this.local(name, s); this.fixed.add(to); this.give(to, code, pure); return to; }
  /** A local that holds this value and never changes. If the same was asked before and nothing it depends on has changed, the one from then. */
  private keep(code: string, s: Kind, key = code): string {
    if (PLAIN.test(code)) return code;
    for (let i = this.f.known.length - 1; i >= 0; i--) { const k = this.f.known[i].map.get(key); if (k) return k.name; if (this.f.known[i].far) break; }
    const name = this.copy(code, s); this.f.known[this.f.known.length - 1].map.set(key, { name, names: this.look(code).names, roots: this.roots(code) }); return name;
  }
  private pin(v: Val, name = ""): Val { if (v.ref || v.handle) return v; const l = leaves(v.t); return { t: v.t, c: v.c.map((c, i) => (this.fixed.has(c) || LITERAL.test(c) ? c : this.copy(c, l[i].s, name))) }; }
  private kept(v: Val): Val { const l = leaves(v.t); return { t: v.t, c: v.c.map((c, i) => this.keep(c, l[i].s)) }; }
  private into(list: Js[], far: boolean, work: () => void): Js[] {
    const { out } = this.f; this.f.out = list; this.f.known.push({ far, map: new Map() }); this.f.scopes.push(new Map()); work(); this.f.scopes.pop(); this.f.known.pop(); this.f.out = out; return list;
  }

  private find(name: string, line: number): Bound {
    for (let i = this.f.scopes.length - 1; i >= 0; i--) { const b = this.f.scopes[i].get(name); if (b) { if (!i) { const p = this.privates.get(name); if (p) p.used = true; } return b; } }
    return this.fail(line, `the name '${name}', which nothing declares`);
  }

  // -- Places --

  private cell(m: Mem, base: string, off: number, s: Kind): string { return `${m.js}${letter(s)}[${base ? (off ? `(${base}+${off}|0)` : base) : off}]`; }
  private load(r: Ref, line: number): Val {
    if (r.k === "names") return { t: r.t, c: [...r.names] };
    if (r.k === "pick") return { t: r.t, c: r.rows.map((row) => this.choose(row, r.i)) };
    if (r.t.k === "atomic") this.fail(line, `${r.m.what} is atomic and was read without atomicLoad`);
    if (r.t.k === "array" && !r.t.n) this.fail(line, `all of ${r.m.what} as one value`);
    const c = (r.mix ? r.mix.map((at) => ({ s: (r.t as Num).s, at })) : leaves(r.t)).map((l) => { const c = this.cell(r.m, r.base, r.off + l.at, l.s); return l.s === "bool" ? `(${c}!==0)` : c; });
    return { t: r.t, c };
  }
  private choose(row: string[], i: string): string { return row.length === 1 ? row[0] : `(${row.map((c, j) => (j < row.length - 1 ? `${i}===${j}?${c}:` : c)).join("")})`; }
  private store(r: Ref, value: Val, line: number): void {
    let v = this.to(value, r.t, line).c; const l = leaves(r.t);
    if (r.k === "mem") {
      if (r.m.locked) this.fail(line, `a store to ${r.m.what}, which is only for reading`);
      if (v.length > 1 && v.some((c) => this.roots(c).includes(r.m.js))) v = this.pin({ t: r.t, c: v }).c;
      if (v.length > 12 && v.every((c) => LITERAL.test(c)) && r.m.js === "P") {
        const at = this.steadyWords(r.t, v); for (const k of new Set(l.map((x) => letter(x.s)))) this.act(`P${k}.copyWithin(${r.base ? `${r.base}+${r.off}` : r.off},${at},${at + layout(r.t).size})`);
      } else v.forEach((c, i) => this.act(`${this.cell(r.m, r.base, r.off + (r.mix ? r.mix[i] : l[i].at), l[i].s)}=${l[i].s === "bool" ? `${c}?1:0` : c}`));
      this.stored(r.m.js); return;
    }
    if (r.k === "pick") { v = v.map((c, i) => this.keep(c, l[i].s)); r.rows.forEach((row, j) => row.forEach((n, i) => this.give(n, `(${r.i}===${i}?${v[j]}:${n})`))); return; }
    // The parts are written one after the other: a part that is still to come must not see one that is written already.
    if (v.some((c, j) => r.names.some((n, i) => i < j && this.look(c).names.includes(n)))) v = v.map((c, i) => (this.fixed.has(c) || LITERAL.test(c) ? c : this.copy(c, l[i].s)));
    v.forEach((c, i) => { if (c !== r.names[i]) this.give(r.names[i], c); });
  }
  /** Constants that are written into memory once, before the first run. */
  private steadyWords(t: Type, v: string[]): number { const at = this.take(layout(t).size); leaves(t).forEach((l, i) => this.fills.push({ s: l.s, at: at + l.at, v: v[i] === "true" ? 1 : v[i] === "false" ? 0 : literal(v[i])! })); return at; }

  private bounded(i: Val, n: number, what: string, line: number): string {
    if (i.t.k !== "num" || i.t.n !== 1 || (i.t.s !== "i32" && i.t.s !== "u32" && i.t.s !== "ai")) return this.fail(line, `${nameOf(i.t)} as an index of ${what}`);
    const v = literal(i.c[0]); if (v !== undefined) return v >= 0 && v < n ? String(v) : this.fail(line, `index ${v} of ${what}, which has ${n}`);
    const c = this.keep(i.c[0], i.t.s), key = `${what} ${c}<${n}`; this.sites.push(`${what}, line ${line}`);
    return this.keep(i.t.s === "u32" ? `(${c}<${n}?${c}|0:out(${this.sites.length - 1},${c},${n})|0)` : `(${c}>>>0<${n}?${c}:out(${this.sites.length - 1},${c},${n})|0)`, "i32", key);
  }
  private element(r: Ref, i: Val, line: number): Ref {
    const { t } = r, what = r.k === "mem" ? r.m.what : nameOf(t);
    if (r.k === "mem") {
      const of: Type = t.k === "array" ? t.of : t.k === "mat" ? num("f32", t.r) : t.k === "num" && t.n > 1 ? num(t.s) : this.fail(line, `[ ] on ${nameOf(t)}`), step = t.k === "array" ? stride(t.of) : t.k === "mat" ? column(t) : 1;
      const n = t.k === "array" ? t.n || Math.floor((r.m.size - r.off) / step) : t.k === "mat" ? t.c : (t as Num).n, at = this.bounded(i, n, what, line);
      if (r.mix) return LITERAL.test(at) ? { ...r, t: of, off: r.off + r.mix[Number(at)], mix: undefined } : this.fail(line, "a counted part of a swizzle in memory");
      if (LITERAL.test(at)) return { ...r, t: of, off: r.off + Number(at) * step };
      return { ...r, t: of, base: step === 1 && !r.base ? at : this.keep(`(${step === 1 ? at : `${at}*${step}`}${r.base ? `+${r.base}` : ""}|0)`, "i32") };
    }
    const rows = r.k === "names" ? r.names.map((n) => [n]) : r.rows; if (r.k === "pick") return this.fail(line, "a counted part of a counted column");
    if (t.k === "num" && t.n > 1) { const at = this.bounded(i, t.n, what, line); return LITERAL.test(at) ? { k: "names", t: num(t.s), names: [r.names[Number(at)]] } : { k: "pick", t: num(t.s), rows: [r.names], i: at }; }
    if (t.k === "mat") { const at = this.bounded(i, t.c, what, line); return LITERAL.test(at) ? { k: "names", t: num("f32", t.r), names: r.names.slice(Number(at) * t.r, (Number(at) + 1) * t.r) } : { k: "pick", t: num("f32", t.r), rows: Array.from({ length: t.r }, (_, y) => Array.from({ length: t.c }, (_, x) => rows[x * t.r + y][0])), i: at }; }
    return this.fail(line, `[ ] on ${nameOf(t)}`);
  }
  private letters(name: string, n: number, line: number): number[] {
    const out = [...name].map((c) => { const i = "xyzw".indexOf(c); return i >= 0 ? i : "rgba".indexOf(c); });
    return out.length <= 4 && out.every((i) => i >= 0 && i < n) ? out : this.fail(line, `'.${name}' of a vector of ${n}`);
  }
  private member(r: Ref, name: string, line: number): Ref {
    const { t } = r;
    if (t.k === "struct") {
      const j = t.m.findIndex((m) => m.name === name); if (j < 0) this.fail(line, `'.${name}', which ${t.name} does not have`);
      if (r.k === "mem") return { ...r, t: t.m[j].t, off: r.off + offsetOf(t, name) };
      const from = t.m.slice(0, j).reduce((n, m) => n + count(m.t), 0); return { k: "names", t: t.m[j].t, names: (r as { names: string[] }).names.slice(from, from + count(t.m[j].t)) };
    }
    if (t.k !== "num" || t.n < 2) return this.fail(line, `'.${name}' of ${nameOf(t)}`);
    const pick = this.letters(name, t.n, line), of = num(t.s, pick.length);
    if (r.k === "names") return { k: "names", t: of, names: pick.map((i) => r.names[i]) }; if (r.k === "pick") return { ...r, t: of, rows: pick.map((i) => r.rows[i]) };
    const at = pick.map((i) => (r.mix ? r.mix[i] : i)); return at.length === 1 ? { ...r, t: of, off: r.off + at[0], mix: undefined } : { ...r, t: of, mix: at };
  }
  /** The place an expression names, or null when it is only a value. */
  private place(e: Expr): Ref | null {
    if (e.k === "id") { const b = this.find(e.name, e.line); return b.k === "ref" ? b.r : b.k === "val" && b.v.ref ? b.v.ref : null; }
    if (e.k === "un" && e.op === "*") return this.ev(e.a).ref ?? this.fail(e.line, "'*' on what is no pointer");
    if (e.k === "dot") { const r = this.place(e.a); return r && this.member(r, e.name, e.line); }
    if (e.k === "at") { const r = this.place(e.a); return r && this.element(r, this.ev(e.i), e.line); }
    return null;
  }

  // -- Values --

  /** Whether working this out can change memory: then what stands left of it has to be read before. */
  private wild(e: Expr): boolean {
    switch (e.k) { case "call": return this.m.fns.has(e.f.name) || e.f.name.startsWith("atomic") || e.args.some((a) => this.wild(a)); case "un": return this.wild(e.a); case "bin": return this.wild(e.a) || this.wild(e.b); case "dot": return this.wild(e.a); case "at": return this.wild(e.a) || this.wild(e.i); default: return false; }
  }
  private list(args: Expr[]): Val[] { return args.map((a, i) => { const v = this.ev(a); return args.slice(i + 1).some((b) => this.wild(b)) ? this.pin(v) : v; }); }

  /** Takes a value as another type, only as far as WGSL does it unasked: a number written without a type fits any. */
  private to(v: Val, t: Type, line: number): Val {
    if (same(v.t, t)) return v;
    if (v.t.k === "num" && t.k === "num" && v.t.n === t.n && (v.t.s === "ai" ? t.s !== "bool" : v.t.s === "af" && t.s === "f32")) { if (t.s === "u32" && v.c.some((c) => (literal(c) ?? 0) < 0)) this.fail(line, "a negative number as u32"); return { t, c: v.c }; }
    if (v.t.k === "array" && t.k === "array" && v.t.n === t.n && v.t.of.k === "num" && (v.t.of.s === "ai" || v.t.of.s === "af")) return { t, c: v.c };
    return this.fail(line, `${nameOf(v.t)} where ${nameOf(t)} is needed`);
  }
  private firm(v: Val, line: number): Val { return v.t.k === "num" && (v.t.s === "af" || v.t.s === "ai") ? this.to(v, num(v.t.s === "af" ? "f32" : "i32", v.t.n), line) : v.t.k === "array" && v.t.of.k === "num" && (v.t.of.s === "af" || v.t.of.s === "ai") ? this.to(v, { ...v.t, of: num(v.t.of.s === "af" ? "f32" : "i32", v.t.of.n) }, line) : v; }
  private common(a: Kind, b: Kind, line: number, what: string): Kind {
    if (a === b) return a; if (a === "ai" && b !== "bool") return b; if (b === "ai" && a !== "bool") return a; if ((a === "af" && b === "f32") || (b === "af" && a === "f32")) return "f32";
    return this.fail(line, `${what} between ${a} and ${b}`);
  }
  /** A number of one kind made into another on request, as `f32( )` and `vec3<i32>( )` do. */
  private cast(code: string, from: Kind, to: Kind): string {
    const v = literal(code), f = from === "f32" || from === "af", i = to === "i32" || to === "u32"; if (from === to) return code;
    if (from === "bool") return to === "bool" ? code : `(${code}?1:0)`; if (to === "bool") return `(${code}!==0)`;
    if (v !== undefined) return write(!i ? Math.fround(v) === v || f ? v : Math.fround(v) : f ? (to === "i32" ? Math.min(2147483647, Math.max(-2147483648, Math.trunc(v))) + 0 : Math.min(4294967295, Math.max(0, Math.trunc(v)))) : to === "i32" ? v | 0 : v >>> 0);
    if (!f) return i ? (to === "i32" ? `(${code}|0)` : `(${code}>>>0)`) : `fround(${code})`;
    const x = this.keep(code, "f32"); // Out of range it stops at the end of the range. What is no number at all becomes 0.
    return to === "i32" ? `(${x}>=2147483648?2147483647:${x}<=-2147483648?-2147483648:${x}|0)` : `(${x}>=4294967296?4294967295:${x}>0?${x}>>>0:0)`;
  }

  /** One operation on two single numbers of the same kind. */
  private calc(op: string, s: Kind, a: string, b: string, line: number): string {
    const x = literal(a), y = literal(b);
    if (x !== undefined && y !== undefined && s !== "bool") return write(this.fold(op, s, x, y, line));
    if (COMPARE.has(op)) return `(${a}${op === "==" ? "===" : op === "!=" ? "!==" : op}${b})`;
    if (s === "bool") return op === "&" ? `(${a}&&${b})` : op === "|" ? `(${a}||${b})` : this.fail(line, `'${op}' on bool`);
    if (s === "f32" || s === "af" || s === "ai") return `(${a}${op}${b})`;
    const u = s === "u32", end = u ? ">>>0" : "|0";
    switch (op) {
      case "+": case "-": return `(${a}${op}${b}${end})`;
      // A product with a small constant is exact as a double.
      case "*": return (x !== undefined && Math.abs(x) < 2 ** 21) || (y !== undefined && Math.abs(y) < 2 ** 21) ? `(${a}*${b}${end})` : u ? `(imul(${a},${b})>>>0)` : `imul(${a},${b})`;
      // By zero: the number itself, and nothing left over.
      case "/": case "%": { if (y) return `(${a}${op}${b}${end})`; const p = this.keep(a, s), q = this.keep(b, s); return `(${q}===0?${op === "/" ? p : 0}:(${p}${op}${q}${end}))`; }
      case "&": return u && !((x ?? 2 ** 31) < 2 ** 31 || (y ?? 2 ** 31) < 2 ** 31) ? `((${a}&${b})>>>0)` : `(${a}&${b})`;
      case "|": case "^": return u ? `((${a}${op}${b})>>>0)` : `(${a}${op}${b})`;
      case "<<": return u ? `(${a}<<${b}>>>0)` : `(${a}<<${b})`; case ">>": return u ? `(${a}>>>${b})` : `(${a}>>${b})`;
    }
    return this.fail(line, `the operator '${op}'`);
  }
  private fold(op: string, s: Kind, x: number, y: number, line: number): number | boolean {
    switch (op) { case "==": return x === y; case "!=": return x !== y; case "<": return x < y; case ">": return x > y; case "<=": return x <= y; case ">=": return x >= y; }
    const f = s === "f32" || s === "af", end = (v: number): number => (f || s === "ai" ? v : s === "u32" ? v >>> 0 : v | 0);
    if (!f && y === 0 && (op === "/" || op === "%")) this.fail(line, "a division of constants by zero");
    switch (op) {
      case "+": return end(x + y); case "-": return end(x - y); case "*": return f || s === "ai" ? x * y : end(Math.imul(x, y)); case "/": return f ? x / y : end(Math.trunc(x / y)); case "%": return end(x % y);
      case "&": return end(x & y); case "|": return end(x | y); case "^": return end(x ^ y); case "<<": return s === "ai" ? x * 2 ** y : end(x << y); case ">>": return s === "u32" ? x >>> y : end(x >> y);
    }
    return this.fail(line, `the operator '${op}'`);
  }

  private bin(op: string, a: Val, b: Val, line: number): Val {
    if (a.t.k === "mat" || b.t.k === "mat") return this.matrix(op, a, b, line);
    if (a.t.k !== "num" || b.t.k !== "num") return this.fail(line, `'${op}' between ${nameOf(a.t)} and ${nameOf(b.t)}`);
    const n = Math.max(a.t.n, b.t.n), sums = !COMPARE.has(op) && !WHOLE.has(op), what = `'${op}'`;
    // A single number next to a vector: only sums and products take it, the rest is refused by the graphics card.
    if (a.t.n !== b.t.n && !(sums && (a.t.n === 1 || b.t.n === 1))) this.fail(line, `${what} between ${nameOf(a.t)} and ${nameOf(b.t)}, which WGSL does not have`);
    let s: Kind;
    if (op === "<<" || op === ">>") {
      if (b.t.s !== "u32" && b.t.s !== "ai") this.fail(line, `a shift by ${nameOf(b.t)}, it has to be u32`);
      s = a.t.s === "ai" && b.c.some((c) => literal(c) === undefined) ? "i32" : a.t.s;
    } else s = this.common(a.t.s, b.t.s, line, what);
    if (WHOLE.has(op) && (s === "f32" || s === "af")) this.fail(line, `${what} on f32`);
    if (s === "bool" && !["==", "!=", "&", "|"].includes(op)) this.fail(line, `${what} on bool`);
    const one = (v: Val): Val => (v.t.k === "num" && v.t.n < n ? this.kept(v) : v), p = one(a), q = one(b);
    return { t: num(COMPARE.has(op) ? "bool" : s, n), c: Array.from({ length: n }, (_, i) => this.calc(op, s, p.c[p.c.length > 1 ? i : 0], q.c[q.c.length > 1 ? i : 0], line)) };
  }
  private matrix(op: string, x: Val, y: Val, line: number): Val {
    const a = this.kept(x), b = this.kept(y), sum = (parts: string[]): string => `(${parts.join("+")})`, span = (n: number): number[] => Array.from({ length: n }, (_, i) => i), no = (): never => this.fail(line, `'${op}' between ${nameOf(x.t)} and ${nameOf(y.t)}`);
    const flat = (t: Type, v: Val): boolean => v.t.k === "num" && v.t.n === 1 && t.k === "mat" && (v.t.s === "f32" || v.t.s === "af" || v.t.s === "ai");
    if ((op === "+" || op === "-") && same(a.t, b.t)) return { t: a.t, c: a.c.map((c, i) => `(${c}${op}${b.c[i]})`) };
    if (op !== "*") return no();
    if (flat(a.t, b)) return { t: a.t, c: a.c.map((c) => `(${c}*${b.c[0]})`) }; if (flat(b.t, a)) return { t: b.t, c: b.c.map((c) => `(${c}*${a.c[0]})`) };
    if (a.t.k === "mat" && b.t.k === "num" && b.t.n === a.t.c && b.t.s === "f32") { const { c, r } = a.t; return { t: num("f32", r), c: span(r).map((i) => sum(span(c).map((j) => `${a.c[j * r + i]}*${b.c[j]}`))) }; }
    if (b.t.k === "mat" && a.t.k === "num" && a.t.n === b.t.r && a.t.s === "f32") { const { c, r } = b.t; return { t: num("f32", c), c: span(c).map((j) => sum(span(r).map((i) => `${a.c[i]}*${b.c[j * r + i]}`))) }; }
    if (a.t.k === "mat" && b.t.k === "mat" && a.t.c === b.t.r) { const n = a.t.c, { r } = a.t; return { t: { k: "mat", c: b.t.c, r }, c: span(b.t.c).flatMap((j) => span(r).map((i) => sum(span(n).map((k) => `${a.c[k * r + i]}*${b.c[j * n + k]}`)))) }; }
    return no();
  }

  private ev(e: Expr): Val {
    switch (e.k) {
      case "num": return { t: num(e.s), c: [write(e.n)] };
      case "bool": return { t: num("bool"), c: [String(e.v)] };
      case "id": { const b = this.find(e.name, e.line); if (b.k === "val") return b.v; if (b.k === "ref") return this.load(b.r, e.line); const v = this.ev(b.e); return b.type ? this.to(v, this.type(b.type), e.line) : v; }
      case "un": return this.un(e);
      case "bin": return e.op === "&&" || e.op === "||" ? this.maybe(e) : this.bin(e.op, ...(this.list([e.a, e.b]) as [Val, Val]), e.line);
      case "call": return this.call(e);
      case "dot": {
        const r = this.place(e); if (r) return this.load(r, e.line); const v = this.ev(e.a), { t } = v;
        if (t.k === "num" && t.n > 1) { const pick = this.letters(e.name, t.n, e.line); return { t: num(t.s, pick.length), c: pick.map((i) => v.c[i]) }; }
        if (t.k !== "struct") return this.fail(e.line, `'.${e.name}' of ${nameOf(t)}`);
        const j = t.m.findIndex((m) => m.name === e.name); if (j < 0) this.fail(e.line, `'.${e.name}', which ${t.name} does not have`);
        const from = t.m.slice(0, j).reduce((n, m) => n + count(m.t), 0); return { t: t.m[j].t, c: v.c.slice(from, from + count(t.m[j].t)) };
      }
      case "at": {
        const r = this.place(e); if (r) return this.load(r, e.line); const v = this.ev(e.a), { t } = v;
        if (t.k === "array") { const m: Ref = { k: "mem", t, m: { ...this.P, what: nameOf(t) }, base: "", off: v.c.every((c) => LITERAL.test(c)) ? this.steadyWords(t, v.c) : this.take(layout(t).size) }; if (!v.c.every((c) => LITERAL.test(c))) this.store(m, v, e.line); return this.load(this.element(m, this.ev(e.i), e.line), e.line); }
        const i = this.ev(e.i), k = this.kept(v); return this.load(this.element({ k: "names", t, names: k.c }, i, e.line), e.line);
      }
    }
  }
  private un(e: Extract<Expr, { k: "un" }>): Val {
    if (e.op === "&") { const ref = this.place(e.a) ?? this.fail(e.line, "'&' on what has no place in memory"); return { t: { k: "ptr", to: ref.t }, c: [], ref }; }
    if (e.op === "*") return this.load(this.place(e)!, e.line);
    const v = this.ev(e.a), { t } = v; if (t.k !== "num") return this.fail(e.line, `'${e.op}' on ${nameOf(t)}`); const { s } = t, no = (): never => this.fail(e.line, `'${e.op}' on ${nameOf(t)}`);
    return { t, c: v.c.map((c) => {
      const x = literal(c);
      if (e.op === "!") return s === "bool" ? `(!${c})` : no();
      if (e.op === "~") return s === "u32" ? `(~${c}>>>0)` : s === "i32" || s === "ai" ? (x !== undefined ? write(~x) : `(~${c})`) : no();
      if (s === "u32" || s === "bool") return no();
      return x !== undefined ? write(s === "f32" || s === "af" ? -x : -x + 0) : s === "i32" ? `(-${c}|0)` : `(-${c})`;
    }) };
  }
  /** `&&` and `||` do not work out their right side when the left one settles it. */
  private maybe(e: Extract<Expr, { k: "bin" }>): Val {
    const need = (v: Val): string => (v.t.k === "num" && v.t.s === "bool" && v.t.n === 1 ? v.c[0] : this.fail(e.line, `'${e.op}' on ${nameOf(v.t)}`)), t = num("bool"), a = need(this.ev(e.a)); let b = "";
    const extra = this.into([], false, () => { b = need(this.ev(e.b)); }); if (!extra.length) return { t, c: [`(${a}${e.op}${b})`] };
    const to = this.local("", "bool"); this.give(to, a); extra.push({ k: "do", to, code: b, pure: true }); this.f.out.push({ k: "if", c: e.op === "&&" ? to : `!${to}`, a: extra, b: [] }); return { t, c: [to] };
  }

  // -- Calls --

  private call(e: Call): Val {
    const { name } = e.f, fn = this.m.fns.get(name); if (fn) return this.user(fn, e);
    if (/^(f32|i32|u32|bool|array|vec[234][fiu]?|mat[234]x[234]f?)$/.test(name) || this.m.structs.has(name) || this.m.aliases.has(name)) return this.build(e);
    return this.builtin(name, e);
  }
  private zero(t: Type): Val { return { t, c: leaves(t).map((l) => (l.s === "bool" ? "false" : "0")) }; }
  /** A value put together from others: `vec3<f32>( … )`, `array<…>( … )`, a struct. */
  private build(e: Call): Val {
    const { line } = e, { name } = e.f, args = this.list(e.args), bare = /^vec([234])$/.exec(name);
    if (!e.f.args && (bare || name === "array") && args.length) {
      const kinds = args.map((a) => (a.t.k === "num" ? a.t.s : name === "array" ? null : this.fail(line, `${name} of ${nameOf(a.t)}`))), s = kinds.includes(null) ? null : (kinds as Kind[]).reduce((a, b) => this.common(a, b, line, name));
      if (bare) return this.vector(num(s!, Number(bare[1])), args, line);
      const of = s ? num(s, (args[0].t as Num).n) : args[0].t; return { t: { k: "array", of, n: args.length }, c: args.flatMap((a) => this.to(a, of, line).c) };
    }
    const t = this.type(e.f); if (!args.length) return this.zero(t);
    if (t.k === "num") return this.vector(t, args, line);
    if (t.k === "mat") { if (args.length === 1 && same(args[0].t, t)) return args[0]; const c = args.flatMap((a) => (a.t.k === "num" && (a.t.n === 1 || a.t.n === t.r) ? this.to(a, num("f32", a.t.n), line).c : this.fail(line, `${nameOf(a.t)} in ${nameOf(t)}`))); return c.length === t.c * t.r ? { t, c } : this.fail(line, `${c.length} numbers for ${nameOf(t)}`); }
    const parts = t.k === "array" ? Array.from({ length: t.n }, () => t.of) : t.k === "struct" ? t.m.map((m) => m.t) : this.fail(line, `a value of ${nameOf(t)}`);
    if (parts.length !== args.length) this.fail(line, `${args.length} parts for ${nameOf(t)}`); return { t, c: args.flatMap((a, i) => this.to(a, parts[i], line).c) };
  }
  private vector(t: Num, args: Val[], line: number): Val {
    const [a] = args, no = (): never => this.fail(line, `${nameOf(t)}( ${args.map((v) => nameOf(v.t)).join(", ")} )`);
    if (args.length === 1 && a.t.k === "num" && a.t.n === t.n) { const from = a.t.s; return { t, c: a.c.map((c) => this.cast(c, from, t.s)) }; }
    if (args.length === 1 && a.t.k === "num" && a.t.n === 1) { const [c] = this.kept(this.to(a, num(t.s), line)).c; return { t, c: Array.from({ length: t.n }, () => c) }; }
    const c = args.flatMap((v) => (v.t.k === "num" ? this.to(v, num(t.s, v.t.n), line).c : no())); return c.length === t.n && t.n > 1 ? { t, c } : no();
  }

  /** A function of the shader. Pointers to locals go in and come back by value; a pointer into memory, a texture and a sampler are known here already, so each such set gets a function of its own. */
  private user(fn: FnText, e: Call): Val {
    const { line } = e, args = this.list(e.args); if (args.length !== fn.params.length) this.fail(line, `${args.length} arguments for ${fn.name}`);
    const key = `${fn.name} ${args.map((a) => (a.handle ? a.handle : a.ref ? (a.ref.k === "mem" ? `${a.ref.m.js} ${a.ref.m.what}` : a.ref.k === "names" ? "local" : this.fail(line, "a pointer to a counted part of a vector")) : "")).join()}`;
    let made = this.made.get(key); if (!made) { made = this.write(fn, args); this.made.set(key, made); }
    const code = args.flatMap((a, i) => (a.handle ? [] : a.ref ? (a.ref.k === "mem" ? [a.ref.base ? (a.ref.off ? `(${a.ref.base}+${a.ref.off}|0)` : a.ref.base) : String(a.ref.off)] : this.load(a.ref, line).c) : this.to(a, made!.params[i], line).c)), text = `${made.js}(${code.join()})`;
    this.stored(); const ret = made.ret, slot = (s: Kind, at: number): string => (s === "bool" ? `(Pi[${at}]!==0)` : `P${letter(s)}[${at}]`);
    if (made.direct) return { t: ret!, c: [this.copy(text, leaves(ret!)[0].s, "", false)] };
    this.act(text); const c = ret ? leaves(ret).map((l, i) => this.copy(slot(l.s, made!.ret0 + i), l.s)) : []; let k = 0;
    for (const a of args) if (a.ref?.k === "names") { const o = made.outs[k++]; a.ref.names.forEach((n, i) => this.give(n, slot(o.kinds[i], o.at + i))); }
    return { t: ret ?? num("bool", 0), c };
  }
  private write(fn: FnText, args: Val[]): Made {
    const old = this.f, ret = fn.ret ? this.type(fn.ret) : null, f = this.f = this.frame(ret), params = fn.params.map((p) => this.type(p.type)), js: string[] = [], name = `${fn.name}_${this.serial++}`;
    fn.params.forEach((p, i) => {
      const t = params[i], a = args[i], here = f.scopes[1], own = (of: Type): string[] => leaves(of).map((l) => { const n = this.local(p.name, l.s); js.push(n); return n; });
      if (t.k === "tex" || t.k === "sampler") { if (a.t.k !== t.k) this.fail(fn.line, `${nameOf(a.t)} for ${p.name}`); here.set(p.name, { k: "val", v: a }); }
      else if (t.k === "ptr") {
        if (!a.ref || !same(a.ref.t, t.to)) return this.fail(fn.line, `${nameOf(a.t)} for ${p.name}`);
        if (a.ref.k === "mem") { const base = this.local(p.name, "i32"); js.push(base); this.fixed.add(base); here.set(p.name, { k: "val", v: { t, c: [], ref: { ...a.ref, base, off: 0 } } }); }
        else { const names = own(t.to); here.set(p.name, { k: "val", v: { t, c: [], ref: { k: "names", t: t.to, names } } }); f.outs.push({ names, kinds: leaves(t.to).map((l) => l.s), at: this.take(names.length) }); }
      } else { const c = own(t); c.forEach((n) => this.fixed.add(n)); here.set(p.name, holdsArray(t) ? { k: "ref", r: this.spill({ t, c }, fn.line) } : { k: "val", v: { t, c } }); }
    });
    f.direct = !!ret && count(ret) === 1 && !f.outs.length; f.ret0 = ret && !f.direct ? this.take(count(ret)) : 0;
    this.block(fn.body); if (f.out[f.out.length - 1]?.k !== "jump") this.leave(); this.print(name, js, f.out); this.f = old;
    return { js: name, ret, direct: f.direct, ret0: f.ret0, outs: f.outs, params };
  }
  private spill(v: Val, line: number): Ref { const r: Ref = { k: "mem", t: v.t, m: this.P, base: "", off: this.take(layout(v.t).size) }; this.store(r, v, line); return r; }
  /** Puts what a function gives back where its caller looks for it. */
  private leave(v?: Val): void {
    const { ret, ret0, outs, direct } = this.f, put = (s: Kind, at: number, c: string): void => this.act(s === "bool" ? `Pi[${at}]=${c}?1:0` : `P${letter(s)}[${at}]=${c}`);
    if (direct && v) { this.f.out.push({ k: "jump", code: `return ${v.c[0]}` }); return; }
    if (v && ret) { const l = leaves(ret); v.c.forEach((c, i) => put(l[i].s, ret0 + i, c)); }
    for (const o of outs) o.names.forEach((n, i) => put(o.kinds[i], o.at + i, n));
    this.f.out.push({ k: "jump", code: "return" });
  }

  // -- The functions WGSL brings --

  private builtin(name: string, e: Call): Val {
    const { line } = e; if (name.startsWith("texture") && !name.endsWith("Barrier")) return this.texture(name, e); if (name.startsWith("atomic")) return this.atomic(name, e);
    if (name.endsWith("Barrier")) { const group = this.group(); if (group[0] * group[1] * group[2] > 1) this.fail(line, `${name}( ): invocations run one after the other here and cannot wait for each other`); return this.zero(num("bool", 0)); }
    if (name === "arrayLength") { const r = this.ev(e.args[0]).ref; if (r?.k !== "mem" || r.t.k !== "array") return this.fail(line, "arrayLength( ) of what is no array"); return { t: num("u32"), c: [String(r.t.n || Math.floor((r.m.size - r.off) / stride(r.t.of)))] }; }
    const args = this.list(e.args), [a, b, c] = args, t = a?.t, n = t?.k === "num" ? t.n : 0, need = (k: number): void => { if (args.length !== k) this.fail(line, `${args.length} arguments for ${name}( )`); };
    const span = Array.from({ length: n }, (_, i) => i), sum = (parts: string[]): string => (parts.length > 1 ? `(${parts.join("+")})` : parts[0]), F = num("f32"), U = num("u32");
    /** All arguments as vectors of the same size and kind. */
    const level = (list: Val[], floats = false): { s: Kind; v: string[][] } => {
      let s: Kind = "ai"; for (const v of list) { if (v.t.k !== "num" || v.t.n !== n) return this.fail(line, `${name}( ${list.map((x) => nameOf(x.t)).join(", ")} )`); s = this.common(s, v.t.s, line, `${name}( )`); }
      if (floats) { if (s === "ai" || s === "af") s = "f32"; if (s !== "f32") this.fail(line, `${name}( ) of ${s}`); } else if (s === "af") s = "f32"; else if (s === "ai") s = "i32"; if (s === "bool") this.fail(line, `${name}( ) of bool`);
      return { s, v: list.map((v) => v.c) };
    };
    const each = (k: number, floats: boolean, f: (s: Kind, ...x: string[]) => string): Val => { need(k); const { s, v } = level(args, floats); return { t: num(s, n), c: span.map((i) => f(s, ...v.map((c) => c[i]))) }; };
    const hold = (x: string, s: Kind = "f32"): string => this.keep(x, s), float = (v: Val): string[] => { const s = level([v], true); return s.v[0].map((x) => hold(x)); }, end = (s: Kind, x: string): string => (s === "u32" ? `(${x}>>>0)` : `(${x}|0)`);
    switch (name) {
      case "acos": case "acosh": case "asin": case "asinh": case "atan": case "atanh": case "ceil": case "cos": case "cosh": case "exp": case "floor": case "log": case "log2": case "sin": case "sinh": case "sqrt": case "tan": case "tanh": case "trunc":
        return each(1, true, (_, x) => `${name}(${x})`);
      case "abs": return each(1, false, (s, x) => (s === "f32" ? `abs(${x})` : s === "u32" ? x : ((x = hold(x, s)), `(${x}<0?-${x}|0:${x})`)));
      case "sign": return each(1, false, (s, x) => (s === "f32" ? `sign(${x})` : `(sign(${x})|0)`));
      case "exp2": return each(1, true, (_, x) => `pow(2,${x})`); case "inverseSqrt": return each(1, true, (_, x) => `(1/sqrt(${x}))`); case "round": return each(1, true, (_, x) => `near(${x})`);
      case "degrees": return each(1, true, (_, x) => `(${x}*57.29577951308232)`); case "radians": return each(1, true, (_, x) => `(${x}*0.017453292519943295)`);
      case "fract": return each(1, true, (_, x) => ((x = hold(x)), `(${x}-floor(${x}))`)); case "saturate": return each(1, true, (_, x) => `min(max(${x},0),1)`);
      case "quantizeToF16": return each(1, true, (_, x) => `H[half(${x})]`);
      case "atan2": return each(2, true, (_, y, x) => `atan2(${y},${x})`); case "pow": return each(2, true, (_, x, y) => `power(${x},${y})`); case "step": return each(2, true, (_, edge, x) => `(${x}>=${edge}?1:0)`);
      case "min": case "max": return each(2, false, (_, x, y) => `${name}(${x},${y})`); case "clamp": return each(3, false, (_, x, lo, hi) => `min(max(${x},${lo}),${hi})`); case "fma": return each(3, true, (_, x, y, z) => `(${x}*${y}+${z})`);
      case "smoothstep": return each(3, true, (_, lo, hi, x) => {
        const p = literal(lo), q = literal(hi); if (p !== undefined && q !== undefined && p >= q) this.fail(line, `smoothstep( ${p}, ${q}, … ), which has to run upward`);
        lo = hold(lo); const k = hold(`min(max((${x}-${lo})/${p !== undefined && q !== undefined ? write(q - p) : `(${hi}-${lo})`},0),1)`); return `(${k}*${k}*(3-2*${k}))`;
      });
      case "mix": { need(3); const { v } = level([a, b], true), k = c.t.k === "num" && c.t.n === 1 ? [hold(this.to(c, F, line).c[0])] : level([a, b, c], true).v[2].map((x) => hold(x)); return { t: num("f32", n), c: span.map((i) => { const w = k[k.length > 1 ? i : 0]; return `(${v[0][i]}*(1-${w})+${v[1][i]}*${w})`; }) }; }
      case "select": {
        need(3); if (c.t.k !== "num" || c.t.s !== "bool" || (c.t.n > 1 && c.t.n !== n)) this.fail(line, `select( ) by ${nameOf(c.t)}`); if (t.k === "num" && b.t.k === "num" && t.n !== b.t.n) this.fail(line, `select( ${nameOf(t)}, ${nameOf(b.t)} )`);
        const to: Type = t.k === "num" && b.t.k === "num" ? num(this.common(t.s, b.t.s, line, "select( )"), n) : t, no = this.to(a, to, line).c, yes = this.to(b, to, line).c, by = c.c.length > 1 ? c.c : c.c.map((x) => (no.length > 1 ? hold(x, "bool") : x)); return { t: to, c: no.map((x, i) => `(${by[by.length > 1 ? i : 0]}?${yes[i]}:${x})`) };
      }
      case "all": case "any": need(1); if (t.k !== "num" || t.s !== "bool") this.fail(line, `${name}( ${nameOf(t)} )`); return { t: num("bool"), c: [n > 1 ? `(${a.c.join(name === "all" ? "&&" : "||")})` : a.c[0]] };
      case "dot": { need(2); const { s, v } = level([a, b]), [x, y] = v[0][0] === v[1][0] ? v.map((p) => p.map((q) => hold(q, s))) : v; return { t: num(s), c: [s === "f32" ? sum(span.map((i) => `${x[i]}*${y[i]}`)) : span.map((i) => this.calc("*", s, x[i], y[i], line)).reduce((p, q) => this.calc("+", s, p, q, line))] }; }
      case "length": { need(1); const x = float(a); return { t: F, c: [n === 1 ? `abs(${x[0]})` : `sqrt(${x.map((p) => `${p}*${p}`).join("+")})`] }; }
      case "distance": { need(2); const { v } = level([a, b], true), x = span.map((i) => hold(`(${v[0][i]}-${v[1][i]})`)); return { t: F, c: [n === 1 ? `abs(${x[0]})` : `sqrt(${x.map((p) => `${p}*${p}`).join("+")})`] }; }
      case "normalize": { need(1); const x = float(a), k = hold(`(1/sqrt(${x.map((p) => `${p}*${p}`).join("+")}))`); return { t: num("f32", n), c: x.map((p) => `(${p}*${k})`) }; }
      case "cross": { need(2); level([a, b], true); if (n !== 3) this.fail(line, `cross( ${nameOf(t)} )`); const x = float(a), y = float(b); return { t: num("f32", 3), c: [[1, 2], [2, 0], [0, 1]].map(([i, j]) => `(${x[i]}*${y[j]}-${x[j]}*${y[i]})`) }; }
      case "reflect": { need(2); level([a, b], true); const x = float(a), y = float(b), k = hold(`(2*${sum(span.map((i) => `${x[i]}*${y[i]}`))})`); return { t: num("f32", n), c: span.map((i) => `(${x[i]}-${k}*${y[i]})`) }; }
      case "refract": { need(3); level([a, b], true); const x = float(a), y = float(b), r = hold(this.to(c, F, line).c[0]), d = hold(sum(span.map((i) => `${x[i]}*${y[i]}`))), k = hold(`(1-${r}*${r}*(1-${d}*${d}))`), w = hold(`(${r}*${d}+sqrt(max(${k},0)))`); return { t: num("f32", n), c: span.map((i) => `(${k}<0?0:${r}*${x[i]}-${w}*${y[i]})`) }; }
      case "faceForward": { need(3); const { v } = level(args, true), k = hold(`(${v[1].map((x, i) => `${x}*${v[2][i]}`).join("+")})`); return { t: num("f32", n), c: v[0].map((x) => `(${k}<0?${x}:-${x})`) }; }
      case "transpose": { need(1); if (t.k !== "mat") return this.fail(line, `transpose( ${nameOf(t)} )`); return { t: { k: "mat", c: t.r, r: t.c }, c: Array.from({ length: t.r * t.c }, (_, i) => a.c[(i % t.c) * t.r + Math.floor(i / t.c)]) }; }
      case "determinant": {
        need(1); if (t.k !== "mat" || t.c !== t.r) return this.fail(line, `determinant( ${nameOf(t)} )`); const m = this.kept(a).c, size = t.c;
        const det = (cols: number[], rows: number[]): string => (cols.length === 1 ? m[cols[0] * size + rows[0]] : `(${rows.map((r, i) => `${i & 1 ? "-" : i ? "+" : ""}${m[cols[0] * size + r]}*${det(cols.slice(1), rows.filter((x) => x !== r))}`).join("")})`), all = Array.from({ length: size }, (_, i) => i); return { t: F, c: [det(all, all)] };
      }
      case "countOneBits": return each(1, false, (_, x) => `ones(${x})`); case "countLeadingZeros": return each(1, false, (_, x) => `clz32(${x})`); case "countTrailingZeros": return each(1, false, (s, x) => ((x = hold(x, s)), `(${x}===0?32:lowest(${x}))`));
      case "firstTrailingBit": return each(1, false, (s, x) => end(s, `lowest(${x})`)); case "firstLeadingBit": return each(1, false, (s, x) => (s === "u32" ? end(s, `highest(${x})`) : ((x = hold(x, s)), `highest(${x}<0?~${x}:${x})`))); case "reverseBits": return each(1, false, (s, x) => end(s, `turned(${x})`));
      case "extractBits": case "insertBits": { const k = name === "extractBits" ? 1 : 2; need(k + 2); const { s, v } = level(args.slice(0, k)), at = this.to(args[k], U, line).c[0], size = this.to(args[k + 1], U, line).c[0]; return { t: num(s, n), c: span.map((i) => end(s, k === 1 ? `part(${v[0][i]},${at},${size},${s === "i32"})` : `blend(${v[0][i]},${v[1][i]},${at},${size})`)) }; }
      case "pack2x16float": { need(1); const v = this.to(a, num("f32", 2), line).c.map((x) => { const l = literal(x); return l === undefined ? `half(${x})` : String(half(l)); }); return { t: U, c: [`((${v[0]}|${v[1]}<<16)>>>0)`] }; }
      case "unpack2x16float": { need(1); const x = hold(this.to(a, U, line).c[0], "u32"); return { t: num("f32", 2), c: [`H[${x}&65535]`, `H[${x}>>>16]`] }; }
      case "pack2x16snorm": case "pack2x16unorm": case "pack4x8snorm": case "pack4x8unorm": { need(1); const k = name[4] === "2" ? 2 : 4, bits = 32 / k, f = name.slice(-5), top = f === "snorm" ? 2 ** (bits - 1) - 1 : 2 ** bits - 1; return { t: U, c: [`((${this.to(a, num("f32", k), line).c.map((x, i) => `(${f}(${x},${top})&${2 ** bits - 1})<<${i * bits}`).join("|")})>>>0)`] }; }
      case "unpack2x16snorm": case "unpack2x16unorm": case "unpack4x8snorm": case "unpack4x8unorm": { need(1); const k = name[6] === "2" ? 2 : 4, bits = 32 / k, signed = name.endsWith("snorm"), top = signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1, x = hold(this.to(a, U, line).c[0], "u32"); return { t: num("f32", k), c: Array.from({ length: k }, (_, i) => (signed ? `max((${x}<<${32 - bits * (i + 1)}>>${32 - bits})/${top},-1)` : `((${x}>>>${i * bits}&${top})/${top})`)) }; }
      case "pack4xI8": case "pack4xU8": need(1); return { t: U, c: [`((${this.to(a, num(name === "pack4xU8" ? "u32" : "i32", 4), line).c.map((x, i) => `(${x}&255)<<${i * 8}`).join("|")})>>>0)`] };
      case "unpack4xI8": case "unpack4xU8": { need(1); const x = hold(this.to(a, U, line).c[0], "u32"), u = name === "unpack4xU8"; return { t: num(u ? "u32" : "i32", 4), c: [0, 1, 2, 3].map((i) => (u ? `(${x}>>>${i * 8}&255)` : `(${x}<<${24 - i * 8}>>24)`)) }; }
      case "bitcast": {
        need(1); const to = this.type(e.f.args![0]), v = this.firm(a, line); if (to.k !== "num" || v.t.k !== "num" || to.n !== v.t.n || to.s === "bool" || v.t.s === "bool") return this.fail(line, `bitcast<${nameOf(to)}>( ${nameOf(t)} )`); const from = v.t.s;
        return { t: to, c: v.c.map((x) => (from === to.s ? x : from === "f32" ? `(Xf[0]=${x},X${letter(to.s)}[0])` : to.s === "f32" ? `(X${letter(from)}[0]=${x},Xf[0])` : end(to.s, x))) };
      }
    }
    return this.fail(line, `the function ${name}( )`);
  }

  private atomic(name: string, e: Call): Val {
    const { line } = e, [p, ...rest] = this.list(e.args), r = p.ref; if (r?.k !== "mem" || r.t.k !== "atomic") return this.fail(line, `${name}( ) on what is not atomic`); if (r.m.locked) this.fail(line, `${name}( ) on ${r.m.what}, which is only for reading`);
    const { s } = r.t, t = num(s), at = this.cell(r.m, r.base, r.off, s), v = rest.map((x) => this.keep(this.to(x, t, line).c[0], s)), put = (c: string): void => { this.act(`${at}=${c}`); this.stored(r.m.js); };
    if (name === "atomicStore") { put(v[0]); return this.zero(num("bool", 0)); }
    const old = this.copy(at, s), was: Val = { t, c: [old] }, ops: Record<string, string> = { atomicAdd: "+", atomicSub: "-", atomicAnd: "&", atomicOr: "|", atomicXor: "^" };
    if (name === "atomicLoad") return was; if (name === "atomicExchange") { put(v[0]); return was; } if (ops[name]) { put(this.calc(ops[name], s, old, v[0], line)); return was; } if (name === "atomicMax" || name === "atomicMin") { put(`${name.slice(6).toLowerCase()}(${old},${v[0]})`); return was; }
    if (name === "atomicCompareExchangeWeak") { put(`(${old}===${v[0]}?${v[1]}:${old})`); return { t: { k: "struct", name: "the answer of atomicCompareExchangeWeak", m: [{ name: "old_value", t }, { name: "exchanged", t: num("bool") }] }, c: [old, `(${old}===${v[0]})`] }; }
    return this.fail(line, `the function ${name}( )`);
  }

  // -- Textures: four numbers a texel, and four zeros behind the last one for reads that miss --

  private texture(name: string, e: Call): Val {
    const { line } = e, args = this.list(e.args), [T, second] = args; if (T?.t.k !== "tex") return this.fail(line, `${name}( ) on what is no texture`);
    const { dim, s, format, access } = T.t, b = this.textures.get(T.handle!)!, { w, h, d, levels } = b.store, called = `${b.texture.name || T.handle!} (${w}×${h}×${d}, ${name}, shader line ${line})`, wide = dim === "3d" ? 3 : 2, layers = dim === "2d_array", V = num(s, 4), I = num("i32");
    const whole = (v: Val | undefined, n: number): { c: string[]; s: Kind } => { if (v?.t.k !== "num" || v.t.n !== n || (v.t.s !== "i32" && v.t.s !== "u32" && v.t.s !== "ai")) return this.fail(line, `${v ? nameOf(v.t) : "nothing"} as a place in ${T.t.k === "tex" ? T.t.name : ""}`); const k = v.t.s; return { c: v.c.map((x) => this.keep(x, k)), s: k }; };
    /** Where a texel begins, or `miss` when it lies outside. */
    const texel = (at: Val, layer: Val | undefined, miss: string, l = levels[0]): string => {
      const p = whole(at, wide), q = layers ? whole(layer, 1) : null, all = [...p.c.map((c) => ({ c, s: p.s })), ...(q ? [{ c: q.c[0], s: q.s }] : [])], size = [l.w, l.h, d];
      return this.keep(`(${all.map((x, i) => `${x.s === "u32" ? x.c : `(${x.c}>>>0)`}<${size[i]}`).join("&&")}?((${all[2] ? `(${all[2].c}*${l.h}+${all[1].c})` : all[1].c}*${l.w}+${all[0].c})*4${l.at ? `+${l.at}` : ""}|0):${miss})`, "i32", `${b.js} ${l.at} ${miss[0]} ${all.map((x) => x.c).join()}`);
    };
    /** The copy that texels are counted in. Which one it is has to be known now, only the first may also be asked for by a number that comes later. */
    const level = (v: Val | undefined): Level => { const k = v ? literal(v.c[0]) : 0; if (k !== undefined && levels[k]) return levels[k]; this.act(`if(${v!.c[0]}!==0)small(${JSON.stringify(called)})`); return levels[0]; };
    switch (name) {
      case "textureDimensions": { const l = level(second); return { t: num("u32", wide), c: [l.w, l.h, d].slice(0, wide).map(String) }; }
      case "textureNumLayers": return { t: num("u32"), c: [String(layers ? d : this.fail(line, `textureNumLayers( ${T.t.name} )`))] }; case "textureNumLevels": return b.lacks ? this.fail(line, `${name}( ) of ${called}`) : { t: num("u32"), c: [String(levels.length)] };
      case "textureLoad": {
        if (access === "write") this.fail(line, `textureLoad( ) from ${T.handle}, which is only for writing`); const l = format ? levels[0] : level(args[layers ? 3 : 2]); this.sites.push(`${called}, line ${line}`);
        const at = texel(second, args[2], `lost(${this.sites.length - 1},${w * h * d * 4})|0`, l); return { t: V, c: [0, 1, 2, 3].map((i) => `${b.js}[${i ? `(${at}+${i}|0)` : at}]`) };
      }
      case "textureStore": {
        if (!format || access === "read") this.fail(line, `textureStore( ) to ${T.handle}, which is only for reading`); const v = this.to(args[layers ? 3 : 2], V, line).c.map((x) => this.keep(x, s)), at = texel(second, args[2], "-1");
        const fmt = /^(r|rg|rgba)(8|16|32)(float|unorm|snorm)$/.exec(format); if (!fmt) return this.fail(line, `a storage texture of ${format}`); const [, parts, bits, how] = fmt, top = how === "unorm" ? 2 ** Number(bits) - 1 : 2 ** (Number(bits) - 1) - 1;
        const round = (x: string): string => (how === "float" ? (bits === "16" ? `H[half(${x})]` : x) : `near(min(max(${x},${how === "unorm" ? 0 : -1}),1)*${top})/${top}`);
        this.f.out.push({ k: "if", c: `${at}>=0`, a: [0, 1, 2, 3].map((i) => ({ k: "do", code: `${b.js}[${i ? `(${at}+${i}|0)` : at}]=${i < parts.length ? round(v[i]) : i === 3 ? 1 : 0}` })), b: [] }); this.stored(b.js); return this.zero(num("bool", 0));
      }
      case "textureSample": case "textureSampleLevel": {
        if (second?.t.k !== "sampler" || format || s !== "f32") this.fail(line, `${name}( ${args.map((a) => nameOf(a.t)).join(", ")} )`); const uv = this.to(args[2], num("f32", wide), line).c, tail = args.slice(3), layer = layers ? this.keep(this.to(tail.shift()!, I, line).c[0], "i32") : "0", k = name === "textureSampleLevel" ? this.keep(this.to(tail.shift()!, num("f32"), line).c[0], "f32") : "0", first = literal(k) !== undefined && literal(k)! <= 0;
        const shift = tail.length ? this.to(tail[0], num("i32", wide), line).c.map(literal) : []; if (!first && shift.some((x) => x !== 0)) this.fail(line, `${name}( ) with a step aside at a level that is not 0`); if (!first && b.lacks) this.act(`if(${k}>0)small(${JSON.stringify(called)})`);
        this.act(`${this.sampler(T.handle!, second.handle!, first ? "sample" : "level")}(${uv.map((x, i) => (shift[i] ? `(${x}+${shift[i]! / [w, h, d][i]})` : x)).join()},${layer}${first ? "" : `,${k}`})`); return { t: V, c: [0, 1, 2, 3].map((i) => this.copy(`Q[${i}]`, "f32")) };
      }
    }
    return this.fail(line, `the function ${name}( )`);
  }
  /**
   * A read between texels, written out for one texture and the wrapping and filter of one sampler. Leaves its answer in Q. `sample` reads the texture itself,
   * `copy` one of its smaller copies, `level` mixes the two copies a level lies between.
   */
  private sampler(texture: string, sampler: string, how: "sample" | "copy" | "level"): string {
    const { js, store, texture: of } = this.textures.get(texture)!, by = this.textures.get(sampler)!.texture, name = `${how}_${js}_${this.textures.get(sampler)!.js}`; if (this.samplers.has(name)) return name; this.samplers.add(name);
    const is3 = (of as any).is3DTexture === true || (of as any).isData3DTexture === true, soft = by.minFilter === THREE.LinearFilter || by.minFilter === THREE.LinearMipmapLinearFilter || by.minFilter === THREE.LinearMipmapNearestFilter, axes = (["u", "v", "w"] as const).slice(0, is3 ? 3 : 2);
    if (how === "level") {
      const near = this.sampler(texture, sampler, "sample"), far = this.sampler(texture, sampler, "copy"), pick = (i: string): string => `${far}(${axes.join()},l,L[${i}],L[${i}+1|0],L[${i}+2|0])`, top = store.levels.length - 1;
      // three gives the filter within a copy also between copies.
      this.parts.push(`const L_${name}=new Int32Array([${store.levels.map((l) => `${l.at},${l.w},${l.h}`).join()}]);\nfunction ${name}(${axes.join()},l,k){if(!(k>0)){${near}(${axes.join()},l);return;}const L=L_${name};if(k>${top})k=${top};var i=${soft ? "floor(k)" : "ceil(k-0.5)"}|0,f=${soft ? "k-i" : "0"};i=i*3|0;${pick("i")};if(f>0){var a=Q[0],b=Q[1],c=Q[2],d=Q[3];i=i+3|0;${pick("i")};Q[0]=a*(1-f)+Q[0]*f;Q[1]=b*(1-f)+Q[1]*f;Q[2]=c*(1-f)+Q[2]*f;Q[3]=d*(1-f)+Q[3]*f;}}`); return name;
    }
    const any = how === "copy", smooth = any ? soft : by.magFilter === THREE.LinearFilter, [W, V] = any ? ["W", "V"] : [store.w, store.h], size = [W, V, store.d], wraps = [by.wrapS, by.wrapT, (by as any).wrapR];
    const lines = axes.map((c, i) => {
      const n = size[i], last = typeof n === "number" ? n - 1 : `${n}-1`, round = wraps[i] === THREE.RepeatWrapping, fit = round ? `${c}-=floor(${c});` : wraps[i] === THREE.MirroredRepeatWrapping ? `${c}*=0.5;${c}=1-abs(1-(${c}-floor(${c}))*2);` : `${c}=${c}<0?0:${c}>1?1:${c};`;
      return smooth ? `${fit}var ${c}t=${c}*${n}-0.5,${c}0=floor(${c}t),${c}f=${c}t-${c}0,${c}g=1-${c}f,${c}1;${c}0=${c}0|0;${c}1=${c}0+1|0;if(${c}0<0)${c}0=${round ? last : 0};if(${c}1>=${n})${c}1=${round ? 0 : last};` : `${fit}var ${c}0=floor(${c}*${n})|0;if(${c}0>=${n})${c}0=${round ? 0 : last};`;
    });
    // Texels of one row, rows of one layer. A layer that does not exist becomes the nearest that does.
    const taps = Array.from({ length: smooth ? 1 << axes.length : 1 }, (_, k) => k), at = (k: number): string => `((${is3 ? `(w${k >> 2}*${V}+v${(k >> 1) & 1})` : `(l*${V}+v${(k >> 1) & 1})`}*${W}+u${k & 1})*4${any ? "+B" : ""}|0)`;
    lines.push(is3 ? "" : `l=l<0?0:l>${store.d - 1}?${store.d - 1}:l;`, `var ${taps.map((k) => `a${k}=${at(k)}${smooth ? `,m${k}=${axes.map((c, i) => `${c}${(k >> i) & 1 ? "f" : "g"}`).join("*")}` : ""}`).join()};`);
    lines.push(...[0, 1, 2, 3].map((i) => `Q[${i}]=${taps.map((k) => `${js}[a${k}+${i}|0]${smooth ? `*m${k}` : ""}`).join("+")};`)); this.parts.push(`function ${name}(${axes.join()},l${any ? ",B,W,V" : ""}){${lines.join("\n")}}`); return name;
  }

  // -- Statements --

  private block(list: Stmt[]): void { for (const s of list) this.stmt(s); }
  private truth(e: Expr): string { const v = this.ev(e); return v.t.k === "num" && v.t.s === "bool" && v.t.n === 1 ? v.c[0] : this.fail(e.line, `${nameOf(v.t)} as a condition`); }
  private stmt(s: Stmt): void {
    const { out } = this.f, { line } = s;
    switch (s.k) {
      case "block": this.f.scopes.push(new Map()); this.block(s.body); this.f.scopes.pop(); return;
      case "do": this.ev(s.e); return;
      case "decl": this.declare(s); return;
      case "set": {
        if (!s.a) { this.pin(this.ev(s.b)); return; } if (s.a.k === "id" && this.find(s.a.name, line).k !== "ref") this.fail(line, `a store to ${s.a.name}, which cannot change`); const r = this.place(s.a) ?? this.fail(line, "a store to what is only a value");
        if (!s.op) { this.store(r, this.ev(s.b), line); return; } const old = this.load(r, line), a = this.wild(s.b) ? this.pin(old) : old; this.store(r, this.bin(s.op, a, this.ev(s.b), line), line); return;
      }
      case "if": { const c = this.truth(s.c); out.push({ k: "if", c, a: this.into([], false, () => this.block(s.a)), b: this.into([], false, () => this.block(s.b)) }); return; }
      case "switch": {
        const v = this.ev(s.e), c = this.keep(v.c[0], (v.t as Num).s), cases = s.cases.map((x) => ({ on: x.on.map((o) => (o ? this.ev(o).c[0] : "")), body: this.into([], false, () => this.block(x.body)) })); out.push({ k: "switch", c, cases }); return;
      }
      case "loop": this.loop(s); return;
      case "break": out.push({ k: "jump", code: "break" }); return;
      case "continue": { const l = this.f.loops[this.f.loops.length - 1]; if (l.tail) { l.used = true; out.push({ k: "jump", code: `break ${l.label}` }); } else out.push({ k: "jump", code: "continue" }); return; }
      case "return": { const { ret } = this.f; if (!s.e !== !ret) this.fail(line, "a return that does not fit its function"); this.leave(s.e && ret ? this.to(this.ev(s.e), ret, line) : undefined); return; }
    }
  }
  private declare(s: Extract<Stmt, { k: "decl" }>): void {
    const here = this.f.scopes[this.f.scopes.length - 1], { line, name } = s, given = s.init && this.ev(s.init); let v = given && (s.type ? this.to(given, this.type(s.type), line) : s.how === "const" ? given : this.firm(given, line));
    if (s.how !== "var") {
      if (!v) return this.fail(line, `${name} without a value`); if (v.ref || v.handle) { here.set(name, { k: "val", v }); return; }
      if (holdsArray(v.t)) { v = this.firm(v, line); here.set(name, { k: "ref", r: v.c.every((c) => LITERAL.test(c)) ? { k: "mem", t: v.t, m: { ...this.P, what: name, locked: true }, base: "", off: this.steadyWords(v.t, v.c) } : this.spill(v, line) }); return; }
      here.set(name, { k: "val", v: this.pin(v, name) }); return;
    }
    const t = v ? v.t : s.type ? this.type(s.type) : this.fail(line, `${name} without a type`); let r: Ref;
    if (holdsArray(t)) {
      r = { k: "mem", t, m: { ...this.P, what: name }, base: "", off: this.take(layout(t).size) };
      if (!v) { this.clear(r); here.set(name, { k: "ref", r }); return; }
    } else r = { k: "names", t, names: leaves(t).map((l) => this.local(name, l.s)) };
    if (v) this.store(r, v, line); else this.zero(t).c.forEach((c, i) => { this.f.out.push({ k: "do", to: (r as { names: string[] }).names[i], code: c, pure: true, zero: true }); });
    here.set(name, { k: "ref", r });
  }
  private clear(r: Ref & { k: "mem" }): void { for (const k of new Set(leaves(r.t).map((l) => letter(l.s)))) this.act(`${r.m.js}${k}.fill(0,${r.off},${r.off + layout(r.t).size})`); this.stored(r.m.js); }
  private loop(s: Extract<Stmt, { k: "loop" }>): void {
    const { f } = this; f.scopes.push(new Map()); if (s.init) this.stmt(s.init);
    // Only a `for` counts by itself. Any other loop that never ends would hang the test, where a graphics card gives up.
    const turns = s.init ? "" : this.local("turns", "i32"); if (turns) this.give(turns, "0");
    const body = this.into([], true, () => {
      if (turns) { this.give(turns, `(${turns}+1|0)`); this.act(`if(${turns}>50000000)endless(${s.line})`); }
      if (s.c) { const c = this.truth(s.c); f.out.push({ k: "if", c: `!${c}`, a: [{ k: "jump", code: "break" }], b: [] }); }
      const l: Loop = { label: `next${this.serial++}`, used: false, tail: s.tail.length > 0 || !!s.end }, outer = f.out, inner: Js[] = []; f.loops.push(l); f.out = inner; this.block(s.body); f.loops.pop(); f.out = outer;
      if (l.used) { f.out.push({ k: "block", label: l.label, body: inner }); f.known[f.known.length - 1].map.clear(); } else f.out.push(...inner);
      this.block(s.tail); if (s.end) f.out.push({ k: "if", c: this.truth(s.end), a: [{ k: "jump", code: "break" }], b: [] });
    });
    f.out.push({ k: "loop", body }); f.scopes.pop();
  }

  // -- The entry point --

  private group(): number[] { const main = [...this.m.fns.values()].find((x) => x.attrs.some((a) => a.name === "compute"))!, size = main.attrs.find((a) => a.name === "workgroup_size")!.args.map((a) => this.constant(a)); return [size[0], size[1] ?? 1, size[2] ?? 1]; }
  private entry(): void {
    const main = [...this.m.fns.values()].find((x) => x.attrs.some((a) => a.name === "compute")) ?? this.fail(1, "no compute shader in the text"), [sx, sy, sz] = this.group(), f = this.f = this.frame(null), js: string[] = [], pass: string[] = [];
    const known: Record<string, string[]> = { global_invocation_id: [`x*${sx}+a`, `y*${sy}+b`, `z*${sz}+c`], workgroup_id: ["x", "y", "z"], local_invocation_id: ["a", "b", "c"], num_workgroups: ["nx", "ny", "nz"], local_invocation_index: [`(c*${sy}+b)*${sx}+a`], subgroup_size: ["1"], subgroup_invocation_id: ["0"] };
    for (const p of main.params) { const b = (p.attrs.find((a) => a.name === "builtin")?.args[0] as Id | undefined)?.name ?? "", from = known[b] ?? this.fail(main.line, `@builtin( ${b} )`), t = this.type(p.type), c = leaves(t).map((l) => { const n = this.local(p.name, l.s); this.fixed.add(n); return n; }); js.push(...c); pass.push(...from); f.scopes[1].set(p.name, { k: "val", v: { t, c } }); }
    this.block(main.body); const { out } = f; f.out = []; f.known = [{ far: true, map: new Map() }];
    // Private variables start afresh with every invocation.
    for (const { v, r, used } of this.privates.values()) if (used) { if (v.init) this.store(r, this.ev(v.init), v.line); else this.clear(r as Ref & { k: "mem" }); }
    this.print("main", js, [...f.out, ...out]);
    this.parts.push(`return function(nx,ny,nz){for(var z=0;z<nz;z++)for(var y=0;y<ny;y++)for(var x=0;x<nx;x++){${this.shared ? "Wf.fill(0);Wi.fill(0);Wu.fill(0);" : ""}for(var c=0;c<${sz};c++)for(var b=0;b<${sy};b++)for(var a=0;a<${sx};a++)main(${pass.join()});}}`);
  }

  // -- Making it short, and writing it down --

  private walk(list: Js[], see: (code: string, to?: string) => void): void {
    for (const s of list) {
      if (s.k === "do") see(s.code, s.to); else if (s.k === "jump") see(s.code); else if (s.k === "if") { see(s.c); this.walk(s.a, see); this.walk(s.b, see); }
      else if (s.k === "switch") { see(s.c); for (const c of s.cases) this.walk(c.body, see); } else this.walk(s.body, see);
    }
  }
  private lists(s: Js): Js[][] { return s.k === "if" ? [s.a, s.b] : s.k === "loop" || s.k === "block" ? [s.body] : s.k === "switch" ? s.cases.map((c) => c.body) : []; }
  private prune(list: Js[], drop: (s: Js) => boolean): number {
    let n = 0; for (const s of list) for (const l of this.lists(s)) n += this.prune(l, drop);
    for (let i = list.length - 1; i >= 0; i--) { const s = list[i]; if (drop(s) || (s.k === "if" && !s.a.length && !s.b.length)) { list.splice(i, 1); n++; } } return n;
  }
  private weigh(list: Js[]): number { let n = 0; this.walk(list, (code, to) => { n += this.look(code).weight + (to ? 1 : 0); }); return n; }
  private tally(list: Js[]): Map<string, number> { const n = new Map<string, number>(), add = (x: string): void => void n.set(x, (n.get(x) ?? 0) + 1); this.walk(list, (code, to) => { this.look(code).names.forEach(add); if (to) add(to); }); return n; }
  /** Finds locals that may be read before anything was written to them. Gives back what is surely written at the end, null when the end is never reached. */
  private flow(list: Js[], sure: Set<string>, open: Set<string>): Set<string> | null {
    const see = (code: string): void => { for (const n of this.look(code).names) if (!sure.has(n)) open.add(n); }, both = (a: Set<string> | null, b: Set<string> | null): Set<string> | null => (!a ? b : !b ? a : new Set([...a].filter((n) => b.has(n))));
    for (const s of list) {
      if (s.k === "do") { if (s.zero) continue; see(s.code); if (s.to) sure.add(s.to); } else if (s.k === "jump") { see(s.code); return null; }
      else if (s.k === "if") { see(s.c); const r = both(this.flow(s.a, new Set(sure), open), this.flow(s.b, new Set(sure), open)); if (!r) return null; sure = r; }
      else if (s.k === "switch") { see(s.c); for (const c of s.cases) this.flow(c.body, new Set(sure), open); } else this.flow(s.body, new Set(sure), open);
    }
    return sure;
  }
  private print(name: string, params: string[], body: Js[]): void {
    for (;;) { const seen = new Set<string>(); this.walk(body, (code) => { for (const n of this.look(code).names) seen.add(n); }); if (!this.prune(body, (s) => s.k === "do" && !!s.to && !!s.pure && !seen.has(s.to))) break; }
    const open = new Set<string>(); this.flow(body, new Set(params), open); this.prune(body, (s) => s.k === "do" && !!s.zero && !open.has(s.to!));
    this.shorten(body); this.text(name, params, body);
  }
  /** Moves loops out of a function until it is short enough. `within` is where to look for them: not at the loop a function was just made for. */
  private shorten(body: Js[], within = body): void {
    while (this.weigh(body) > LONGEST) {
      let best: { list: Js[]; i: number; weight: number } | null = null;
      const seek = (list: Js[]): void => list.forEach((s, i) => { if (s.k !== "loop") { for (const l of this.lists(s)) seek(l); return; } const weight = this.weigh([s]); let direct = false; this.walk([s], (code) => { if (code.startsWith("return ") && code !== "return 1") direct = true; }); if (!direct && weight > LONGEST / 40 && (!best || weight > best.weight)) best = { list, i, weight }; });
      seek(within); if (!best) return; this.moveOut(best, body);
    }
  }
  private moveOut({ list, i }: { list: Js[]; i: number }, body: Js[]): void {
    const loop = list[i], inside = this.tally([loop]), all = this.tally(body), open = new Set<string>(), written = new Set<string>(), name = `loop_${this.serial++}`; this.flow([loop], new Set(), open); let exit = "";
    this.walk([loop], (code, to) => { if (to) written.add(to); if (code.startsWith("return")) exit = code; });
    const outs = [...written].filter((n) => all.get(n) !== inside.get(n) || open.has(n)), ins = [...new Set([...open, ...outs])], at = this.take(ins.length);
    const slot = (n: string): string => `P${letter(this.kinds.get(n)!)}[${at + ins.indexOf(n)}]`, bool = (n: string): boolean => this.kinds.get(n) === "bool", put = (names: string[]): Js => ({ k: "do", code: names.map((n) => `${slot(n)}=${bool(n) ? `${n}?1:0` : n}`).join() }), get = (names: string[]): Js[] => names.map((n) => ({ k: "do", to: n, code: bool(n) ? `(${slot(n)}!==0)` : slot(n) }));
    // A return in the middle of the loop has to end the function around it as well.
    if (exit) { const mark = (l: Js[]): void => l.forEach((s) => { if (s.k === "jump" && s.code === "return") s.code = "return 1"; this.lists(s).forEach(mark); }); mark([loop]); }
    const own: Js[] = [...get(ins), loop, ...(outs.length ? [put(outs)] : [])]; list.splice(i, 1, ...(ins.length ? [put(ins)] : []), exit ? { k: "if", c: `${name}()`, a: [{ k: "jump", code: exit }], b: [] } : { k: "do", code: `${name}()` }, ...get(outs)); this.shorten(own, (loop as Js & { k: "loop" }).body); this.text(name, [], own);
  }
  private text(name: string, params: string[], body: Js[]): void {
    const lines: string[] = [], locals = new Set<string>(); this.walk(body, (_, to) => { if (to && !params.includes(to)) locals.add(to); });
    const put = (list: Js[]): void => { for (const s of list) {
      if (s.k === "do") lines.push(`${s.to ? `${s.to}=` : ""}${s.code};`); else if (s.k === "jump") lines.push(`${s.code};`); else if (s.k === "if") { lines.push(`if(${s.c}){`); put(s.a); if (s.b.length) { lines.push("}else{"); put(s.b); } lines.push("}"); }
      else if (s.k === "loop") { lines.push("for(;;){"); put(s.body); lines.push("}"); } else if (s.k === "block") { lines.push(`${s.label}:{`); put(s.body); lines.push("}"); }
      else { lines.push(`switch(${s.c}){`); for (const c of s.cases) { lines.push(`${c.on.map((o) => (o ? `case ${o}:` : "default:")).join("")}{`); put(c.body); lines.push("break;}"); } lines.push("}"); }
    } };
    put(body); this.parts.push(`function ${name}(${params.join()}){${locals.size ? `var ${[...locals].join()};` : ""}\n${lines.join("\n")}\n}`);
  }
}

// ---- Running --------------------------------------------------------------------------------------------------------

interface Program { node: any; module: Module; builder: any; fail: Fail; mark: unknown[]; run: ((x: number, y: number, z: number) => void) | null; make: Maker | null; memory: Record<string, any> }
const channels = new Map<number, number>([[THREE.RGBAFormat, 4], [THREE.RGBAIntegerFormat, 4], [THREE.RGFormat, 2], [THREE.RGIntegerFormat, 2], [THREE.RedFormat, 1], [THREE.RedIntegerFormat, 1]]);
/** The same words seen as three kinds of numbers. */
const views = (a: ArrayBufferView & { length: number }): [Float32Array, Int32Array, Uint32Array] => [new Float32Array(a.buffer, a.byteOffset, a.length), new Int32Array(a.buffer, a.byteOffset, a.length), new Uint32Array(a.buffer, a.byteOffset, a.length)];
/** Never shorter than what V8 keeps outside of its own heap: only the address of such an array is a constant in fast code. */
const room = (name: string, words: number): Record<string, any> => { const n = Math.max(words, 64); return { [`${name}f`]: new Float64Array(n), [`${name}i`]: new Int32Array(n), [`${name}u`]: new Uint32Array(n) }; };

export class CpuCompute {
  /** Throw when an index lies outside its buffer, vector or texture. A graphics card quietly takes the last one, so that is what happens without this. */
  strict = false;
  private readonly programs = new Map<unknown, Program>();
  private readonly stores = new WeakMap<THREE.Texture, Store>();
  private readonly seen = new Set<THREE.Texture>();
  private readonly clock = new THREE.NodeFrame() as any;
  private builders: any = null;

  hasFeature(): boolean { return true; }
  /** Same meaning as `WebGPURenderer.compute`. Like there, whole workgroups run: a count of 10 is 64 invocations when the group has 64. `size` replaces the count of the node. */
  compute(node: THREE.ComputeNode | THREE.ComputeNode[], size: number | number[] | null = null): void { for (const n of Array.isArray(node) ? node : [node]) this.run(n, size); }
  async computeAsync(node: THREE.ComputeNode | THREE.ComputeNode[], size: number | number[] | null = null): Promise<void> { this.compute(node, size); }

  /** What a storage texture holds now: 4 floats a texel, x fastest, then y, then z. It is the memory the shaders work on and not a copy: what a test writes into it, the next shader reads. */
  texels(texture: THREE.Texture): Float32Array { const { data, w, h, d } = this.store(texture); return data instanceof Float32Array ? data.subarray(0, w * h * d * 4) : Float32Array.from(data.subarray(0, w * h * d * 4)); }
  /** A texture that a shader which ran here has bound. */
  textureNamed(name: string): THREE.Texture { for (const t of this.seen) if (t.name === name) return t; throw new Error(`No shader that ran here has a texture named "${name}", only ${[...this.seen].map((t) => `"${t.name}"`).join(", ") || "none at all"}.`); }
  /** The JavaScript a node was turned into, for a look at what is slow. Empty before its first run. */
  source(node: THREE.ComputeNode): string { return this.programs.get(node)?.make?.parts.join("\n") ?? ""; }

  private run(node: any, size: number | number[] | null): void {
    let p = this.programs.get(node); if (!p) { p = this.read(node); this.programs.set(node, p); }
    // three asks uniforms with a callback for their value once a frame or once a picture. Here every run is a new one.
    this.clock.frameId++; this.clock.renderId++; for (const n of p.builder.updateNodes) this.clock.updateNode(n);
    this.bind(p); const count = size ?? node.count, [a, b, c] = node.workgroupSize as number[];
    if (typeof count === "number") { const n = Math.ceil(count / (a * b * c)); if (n > 65535) p.run!(65535, Math.ceil(n / 65535), 1); else p.run!(n, 1, 1); }
    else if (Array.isArray(count)) p.run!(count[0], count[1] ?? 1, count[2] ?? 1); else throw new Error("CpuCompute: the compute node has no count, and one that lies in a buffer is not supported.");
  }

  private read(node: any): Program {
    if (node?.isComputeNode !== true) throw new Error("CpuCompute: compute( ) expects a ComputeNode.");
    if (!this.builders) { const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }; this.builders = new THREE.WebGPURenderer({ canvas } as any); this.builders.hasFeature = () => true; this.clock.renderer = this.builders; }
    const forget = (): void => { node.removeEventListener("dispose", forget); this.programs.delete(node); }; node.addEventListener("dispose", forget); node.onInitFunction?.call(node, { renderer: this });
    const builder = this.builders.backend.createNodeBuilder(node, this.builders); builder.build(); const text = builder.computeShader as string, lines = text.split("\n");
    const fail: Fail = (line, what) => { throw new Error(`CpuCompute does not take ${what}. WGSL of the compute node, line ${line}: ${(lines[line - 1] ?? "").trim().slice(0, 400)}`); };
    return { node, builder, fail, module: new Reader(words(text, fail), fail).module(), mark: [], run: null, make: null, memory: {} };
  }

  /** Looks up what every binding is right now. New arrays or another way to read a texture need new code, new numbers in the uniforms do not. */
  private bind(p: Program): void {
    const uniforms = new Map<string, any>((p.builder.uniforms.compute as any[]).map((u) => [u.name, u])), buffers = new Map<string, number>(), textures = new Map<string, BoundTexture>(), memory: Record<string, any> = {}, mark: unknown[] = [], used = new Map<unknown, string>();
    const share = (thing: unknown, name: string, writes: boolean): void => { const old = used.get(thing); if (old !== undefined && (writes || old.startsWith("!"))) throw new Error(`CpuCompute: ${name} and ${old.replace("!", "")} are the same memory, and the shader writes to it. WebGPU refuses that.`); used.set(thing, (writes ? "!" : "") + name); };
    for (const v of p.module.vars) {
      if (v.space === "storage") {
        const array = this.array(uniforms.get(v.name).value, v.name), [f, i, u] = views(array); buffers.set(v.name, array.length); mark.push(array); share(array, v.name, v.access === "read_write"); memory[`${v.name}_f`] = f; memory[`${v.name}_i`] = i; memory[`${v.name}_u`] = u;
      } else if (v.space === "handle") {
        const sampler = v.type.name === "sampler", u = uniforms.get(sampler ? v.name.replace(/_sampler$/, "") : v.name), node = u?.node, texture = node?.value as THREE.Texture & { wrapR?: number }; if (!texture) p.fail(v.line, `${v.name}, a binding of ${v.type.name}`);
        if (!/^(sampler|texture_(storage_)?(2d|2d_array|3d))$/.test(v.type.name)) p.fail(v.line, `a texture of type ${v.type.name}`); if (node.isStorageTextureNode && node.mipLevel) p.fail(v.line, "a store to a smaller copy of a texture");
        const store = this.store(texture), lacks = store.levels.length === 1 && (texture.generateMipmaps === true || (texture.mipmaps?.length ?? 0) > 0); textures.set(v.name, { js: `T${textures.size}`, texture, store, lacks }); this.seen.add(texture);
        mark.push(store.data, store.w, store.h, store.d, texture.wrapS, texture.wrapT, texture.wrapR, texture.magFilter, texture.minFilter, lacks); if (!sampler) share(texture, v.name, node.isStorageTextureNode === true && node.access !== "readOnly");
      }
    }
    if (!p.run || mark.length !== p.mark.length || mark.some((m, i) => m !== p.mark[i])) this.make(p, buffers, textures, memory, mark);
    for (const [name, { at, t }] of p.make!.uniforms) {
      const { Uf, Ui, Uu } = p.memory, to = (s: Kind): any => (s === "f32" ? Uf : s === "u32" ? Uu : Ui), buffer = uniforms.get(name);
      if (buffer) { const of = (t as { m: { t: Type }[] }).m[0].t, array = buffer.value as ArrayLike<number>, a = to(leaves({ ...of, n: 1 } as Type)[0].s); for (let i = 0; i < array.length; i++) a[at + i] = array[i]; continue; }
      for (const u of p.builder.uniformGroups[name].uniforms) {
        const m = (t as Type & { k: "struct" }).m.find((x) => x.name === u.name)!, value = u.getValue(), flat: number[] = typeof value === "object" ? value.elements ?? (value.isColor ? [value.r, value.g, value.b] : [value.x, value.y, value.z, value.w]) : [Number(value)];
        leaves(m.t, at + offsetOf(t as Type & { k: "struct" }, m.name)).forEach((l, i) => { to(l.s)[l.at] = l.s === "f32" ? Math.fround(flat[i]) : flat[i]; });
      }
    }
  }
  private make(p: Program, buffers: Map<string, number>, textures: Map<string, BoundTexture>, memory: Record<string, any>, mark: unknown[]): void {
    const make = p.make = new Maker(p.module, p.fail, buffers, textures), index = (): string => `${p.memory.Pu[8]}`; p.mark = mark;
    for (const t of textures.values()) memory[t.js] = t.store.data;
    p.memory = { ...tools, ...memory, ...room("P", make.own), ...room("W", make.shared), ...room("U", make.steady), Q: new Float64Array(64),
      out: (site: number, i: number, n: number): number => { if (this.strict) throw new RangeError(`Index ${i} is outside of ${make.sites[site]}: it has ${n}. Invocation ${index()} of ${JSON.stringify(p.node.count)}.`); return n - 1; },
      lost: (site: number, n: number): number => { if (this.strict) throw new RangeError(`textureLoad outside of ${make.sites[site]}. Invocation ${index()}.`); return n; },
      small: (name: string): never => { throw new Error(`CpuCompute: ${name} was read at a level it does not have here. Smaller copies are made only of flat data textures with generateMipmaps, and single texels are read from them only at a constant level.`); },
      endless: (line: number): never => { throw new Error(`CpuCompute: the loop in line ${line} does not end. Invocation ${index()}.`); } };
    for (const { s, at, v } of make.fills) p.memory[`P${letter(s)}`][at] = v;
    p.run = new Function("env", `"use strict";const {${MATHS}}=Math,{${Object.keys(p.memory).join()}}=env;\n${make.parts.join("\n")}`)(p.memory);
  }

  /** The numbers of a buffer as the shader sees them. As three does on the first upload, small whole numbers are widened and triples get a fourth number, in the attribute itself. */
  private array(attribute: any, name: string): Uint32Array | Int32Array | Float32Array {
    const a = attribute.isInterleavedBufferAttribute ? attribute.data : attribute; let { array } = a;
    if (array instanceof Int16Array || array instanceof Int8Array) array = a.array = new Int32Array(array); else if (array instanceof Uint16Array || array instanceof Uint8Array) array = a.array = new Uint32Array(array);
    if (a.itemSize === 3 && !a.isInterleavedBuffer) { const wide = new array.constructor(a.count * 4); for (let i = 0, n = a.count; i < n; i++) wide.set(array.subarray(i * 3, i * 3 + 3), i * 4); a.itemSize = 4; array = a.array = wide; }
    if (!(array instanceof Float32Array || array instanceof Int32Array || array instanceof Uint32Array)) throw new Error(`CpuCompute: ${name} lies in a ${array?.constructor?.name}, which no graphics card has.`); return array;
  }

  private store(texture: THREE.Texture): Store {
    const t = texture as any, { width: w, height: h, depth: d = 1, data = null } = (t.image ?? {}) as { width: number; height: number; depth?: number; data?: ArrayLike<number> | null }; let s = this.stores.get(texture);
    if (!data && !t.isStorageTexture) throw new Error(`CpuCompute: the texture "${t.name}" has no image data to read. Only data textures and storage textures are supported.`);
    if (!(w > 0 && h > 0)) throw new Error(`CpuCompute: the texture "${t.name}" has no size.`);
    const whole = data && t.type === THREE.IntType ? Int32Array : data && t.type === THREE.UnsignedIntType ? Uint32Array : Float32Array;
    const depth = data && whole === Float32Array && t.generateMipmaps && !t.mipmaps?.length && !t.is3DTexture && !t.isData3DTexture ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    if (!s || s.w !== w || s.h !== h || s.d !== d || s.levels.length !== depth || !(s.data instanceof whole)) {
      const levels: Level[] = [{ at: 0, w, h }]; let end = (w * h * d + 1) * 4; for (let k = 1; k < depth; k++) { const l = { at: end, w: Math.max(1, w >> k), h: Math.max(1, h >> k) }; levels.push(l); end += l.w * l.h * d * 4; }
      s = { data: new whole(end), w, h, d, levels, version: -1, source: null }; this.stores.set(texture, s);
    }
    // A texture that was never marked for upload is read afresh each time: a test forgets that easily.
    if (data && (s.version !== t.version || s.source !== data || !t.version)) { this.fill(s, data, t); this.shrink(s, t.type === THREE.UnsignedByteType && t.colorSpace !== THREE.SRGBColorSpace); s.version = t.version; s.source = data; }
    return s;
  }
  /** Makes each smaller copy from the one before, as three does: it draws it with a smoothing sampler, so a texel is the mean of the four it covers. In bytes the mean is rounded again. */
  private shrink({ data, d, levels }: Store, bytes: boolean): void {
    for (let k = 1; k < levels.length; k++) {
      const a = levels[k - 1], b = levels[k], tap = (i: number, n: number, m: number): [number, number, number] => { const t = ((i + 0.5) * n) / m - 0.5, lo = Math.floor(t); return [Math.max(lo, 0), Math.min(lo + 1, n - 1), t - lo]; };
      for (let z = 0; z < d; z++) for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        const [x0, x1, u] = tap(x, a.w, b.w), [y0, y1, v] = tap(y, a.h, b.h), from = (i: number, j: number, c: number): number => data[a.at + ((z * a.h + j) * a.w + i) * 4 + c];
        for (let c = 0; c < 4; c++) { const mean = (from(x0, y0, c) * (1 - u) + from(x1, y0, c) * u) * (1 - v) + (from(x0, y1, c) * (1 - u) + from(x1, y1, c) * u) * v; data[b.at + ((z * b.h + y) * b.w + x) * 4 + c] = bytes ? Math.round(mean * 255) / 255 : mean; }
      }
    }
  }
  private fill({ data: to, w, h, d }: Store, from: ArrayLike<number>, t: any): void {
    const n = channels.get(t.format), linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), plain = !(from instanceof Uint16Array); let read: ((v: number) => number) | undefined;
    if (t.type === THREE.UnsignedByteType) read = (v) => v / 255; else if (t.type === THREE.ByteType) read = (v) => Math.max(v / 127, -1); else if (t.type === THREE.HalfFloatType) read = plain ? (v) => H[half(v)] : (v) => H[v]; else if (t.type === THREE.FloatType || t.type === THREE.IntType || t.type === THREE.UnsignedIntType) read = (v) => v;
    if (!n || !read) throw new Error(`CpuCompute: the texture "${t.name}" has format ${t.format} and type ${t.type}, which is not supported.`);
    const curve = t.colorSpace === THREE.SRGBColorSpace && t.type === THREE.UnsignedByteType && n === 4;
    for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = 0, a = ((z * h + (t.flipY ? h - 1 - y : y)) * w + x) * n, b = ((z * h + y) * w + x) * 4; i < 4; i++) to[b + i] = i >= n ? (i === 3 ? 1 : 0) : curve && i < 3 ? linear(read(from[a + i])) : read(from[a + i]);
  }
}
