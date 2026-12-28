/**
 * Compares lib/touched.mjs with the source of a game, by asking TypeScript what every class there really has. Private
 * members count, parents count, and what a member is follows from its type, so a name that was moved, renamed or thrown
 * out is found without opening the game. It takes about two seconds.
 */
import { join } from "node:path";
import { TOUCHED, stepsOf, told } from "./touched.mjs";

export async function goneFrom(root, touched = TOUCHED) {
  const { default: ts } = await import("typescript"), files = Object.values(touched).map((t) => join(root, t.file));
  const program = ts.createProgram([...new Set(files)], { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true, noEmit: true, strict: true, skipLibCheck: true, types: [] }), check = program.getTypeChecker();
  const found = [];
  for (const [who, { file, members }] of Object.entries(touched)) {
    const source = program.getSourceFile(join(root, file));
    let home = null;
    const look = (node) => { if (ts.isClassDeclaration(node) && node.name?.text === who) home = node; else ts.forEachChild(node, look); };
    if (source) look(source);
    if (!home) { found.push(`${who} (it is no class of ${file} any more)`); continue; }
    const type = check.getTypeAtLocation(home);
    /** One step along: a member, or one of a list. An open type says yes to every name, and that would be no answer. */
    const step = (of, name) => {
      const at = check.getNonNullableType(of);
      if (name === "[]") return check.getIndexTypeOfType(at, ts.IndexKind.Number);
      const member = check.getPropertyOfType(at, name);
      return member && check.getTypeOfSymbolAtLocation(member, home);
    };
    for (const [path, names] of Object.entries(members)) {
      let at = type;
      for (const s of stepsOf(path)) at = at && step(at, s);
      if (!at) { found.push(told(who, path)); continue; }
      for (const n of names) if (!step(at, n.replace("?", ""))) found.push(told(who, path, n));
    }
  }
  return found;
}
