/**
 * Finds variables that a shader reads on a way on which nobody has set them. A graphics card does not complain about
 * that, it takes zero or whatever lies there. three writes such text when a value is first asked for inside a branch,
 * and then again after it.
 */

/** A variable without a value. */
const DECLARED = /^(?:var(?:<private>)?\s+\w+\s*:[^=]*|(?:highp |mediump |lowp )?(?:float|int|uint|bool|[iub]?vec[234]|mat[234])\s+\w+(?:\s*,\s*\w+)*)$/;

/** Names of the variables in WGSL or GLSL text that are read before every way to that line has set them. */
export function readUnset(text: string): string[] {
  const own = text.replace(/\b(?:uniform|struct)\s+\w+\s*\{[^}]*\}/g, ""), names = new Set([...own.matchAll(/^\s*var(?:<private>)?\s+(\w+)\s*:[^=;]*;/gm), ...own.matchAll(/^\s*(?:highp |mediump |lowp )?(?:float|int|uint|bool|[iub]?vec[234]|mat[234])\s+(\w+(?:\s*,\s*\w+)*)\s*;/gm)].flatMap((m) => m[1].split(/\s*,\s*/)));
  const word = /[A-Za-z_]\w*/g, wrong = new Set<string>();
  /** What is set so far, one set for each open brace. `before` is what the branches ahead of this one have all set. */
  const open: { set: Set<string>; before?: Set<string>; last?: boolean }[] = [{ set: new Set() }];
  const known = (name: string): boolean => open.some((o) => o.set.has(name));
  const read = (part: string): void => { for (const [name] of part.replace(/\.\w+/g, "").matchAll(word)) if (names.has(name) && !known(name)) wrong.add(name); };
  let closed: Set<string> | undefined;
  const plain = text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""), body = plain.slice(plain.search(/\bmain\s*\(/));
  // Statements end at a semicolon, blocks at braces. The head of a `for` holds semicolons of its own.
  for (const [piece] of body.replace(/for\s*\([^{]*\)/g, (m) => m.replace(/;/g, ",")).matchAll(/[^;{}]*[;{}]/g)) {
    const end = piece[piece.length - 1], code = piece.slice(0, -1).trim();
    if (end === "{") {
      if (!code.startsWith("main")) read(code);
      open.push({ set: new Set(), before: /^else\b/.test(code) ? closed : undefined, last: code === "else" });
    } else if (end === "}") {
      const { set, before, last } = open.pop()!;
      if (!open.length) break;
      // Set in every branch is set after them, if there is one for every case.
      closed = before ? new Set([...set].filter((name) => before.has(name))) : set;
      if (last) for (const name of closed) open[open.length - 1].set.add(name);
      continue;
    } else if (!DECLARED.test(code)) {
      const m = code.match(/^([A-Za-z_]\w*)((?:\.\w+|\[[^\]]*\])*)\s*=(?!=)([\s\S]*)$/);
      if (!m) read(code);
      else { read(m[3]); if (names.has(m[1])) open[open.length - 1].set.add(m[1]); }
    }
    closed = undefined;
  }
  return [...wrong];
}
