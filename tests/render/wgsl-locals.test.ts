import { describe, expect, it, vi } from "vitest";
import { fitWebKitShaders, immutableLocals } from "../../src/render/core/wgsl-locals";

const fragment = (flow: string, names = 1) => `
fn helper() -> f32 {
  var nodeVar0 : f32;
  nodeVar0 = 1.0;
  return nodeVar0;
}
@fragment
fn main() -> @location(0) vec4<f32> {
  var output : vec4<f32>;
${Array.from({ length: names }, (_, i) => "  var nodeVar" + i + " : vec4<f32>;").join("\n")}
${flow}
  return output;
}`;

describe("WebKit WGSL temporary storage", () => {
  it("keeps the declared type and evaluation order inside the assigning branch", () => {
    const body = fragment(`  nodeVar0 = vec4f(helper());
  if (nodeVar0.x > 0.0) {
    nodeVar1 = vec4f(0.8);
    output = nodeVar1 + nodeVar0;
  }`, 2);
    const result = immutableLocals(body);
    expect(result).toContain("var nodeVar0 : f32;");
    expect(result).toContain(`  let nodeVar0 : vec4<f32> = vec4f(helper());
  if (nodeVar0.x > 0.0) {
    let nodeVar1 : vec4<f32> = vec4f(0.8);
    output = nodeVar1 + nodeVar0;`);
    expect(result).not.toContain("var nodeVar1");
    expect(immutableLocals(result)).toBe(result);
  });

  it.each([
    "  output = nodeVar0;\n  nodeVar0 = output;",
    "  nodeVar0 = nodeVar0 + output;",
    "  nodeVar0 = vec4f(1);\n  nodeVar0 = vec4f(2);",
    "  nodeVar0 = vec4f(1);\n  nodeVar0.x = 2.0;",
    "  nodeVar0 = vec4f(1);\n  nodeVar0[1] += 1.;",
    "  nodeVar0 = vec4f(1);\n  store(&nodeVar0);",
    "  if (cond) {\n    nodeVar0 = vec4f(1);\n  }\n  output = nodeVar0;",
    "  if (cond) {\n    nodeVar0 = vec4f(1);\n  } else {\n    output = nodeVar0;\n  }",
    "  if (cond) {\n    nodeVar0 = vec4f(1);\n  } else {\n    nodeVar0 = vec4f(2);\n  }",
  ])("leaves mutable or out-of-scope values alone (%s)", (body) => {
    const source = fragment(body);
    expect(immutableLocals(source)).toBe(source);
  });

  it("counts whole identifiers and ignores braces in comments", () => {
    const source = fragment("  nodeVar1 = vec4f(1); // }\n  nodeVar10 = nodeVar1;\n  nodeVar10.x = 0.0;", 11);
    const out = immutableLocals(source);
    expect(out).toContain("let nodeVar1 : vec4<f32> = vec4f(1); // }");
    expect(out).toContain("var nodeVar10 : vec4<f32>;");
  });

  it("ignores texture bindings and other functions outside the entry point", () => {
    const code = `@group(0) @binding(0) var image : texture_2d<f32>;
fn helper2() { var colors : array<vec4<f32>, 600>; }
` + fragment("  nodeVar0 = vec4f(1);");
    const backend = { createProgram: (stage: { stage: string; name: string; code: string }) => {
      expect(stage.code).toBe(code);
    } };
    fitWebKitShaders(backend);
    backend.createProgram({ name: "tiny", stage: "fragment", code });
  });

  it("accounts for large matrix and array locals below 512 declarations", () => {
    const backend = { createProgram: (stage: { stage: string; name: string; code: string }) => {
      expect(stage.code).toContain("let nodeVar0 : vec4<f32> = vec4f(1);");
    } };
    fitWebKitShaders(backend);
    for (const extra of [
      Array.from({ length: 128 }, (_, i) => "  var matrix" + i + " : mat4x4<f32>;").join("\n"),
      "  var palette : array<vec4<f32>, 512>;",
    ]) {
      const code = fragment(extra + "\n  nodeVar0 = vec4f(1);");
      backend.createProgram({ name: "large", stage: "fragment", code });
    }
  });

  it("keeps the stage and restores its original key even if compilation throws", () => {
    const n = 612, flow = Array.from({ length: n }, (_, i) => "  nodeVar" + i + " = vec4f(1);").join("\n");
    const small = fragment("  nodeVar0 = vec4f(1);"), large = fragment(flow, n);
    const stage = { name: "real-ground-near", stage: "fragment", code: large };
    const createProgram = vi.fn((seen: typeof stage) => {
      expect(seen).toBe(stage);
      expect(seen.code.match(/let nodeVar/g)).toHaveLength(n);
      throw new Error("synthetic compiler error");
    });
    const backend = { createProgram };
    fitWebKitShaders(backend);
    expect(() => backend.createProgram(stage)).toThrow("synthetic compiler error");
    expect(stage.code).toBe(large);
    createProgram.mockImplementation((seen) => { expect(seen.code).toBe(large); throw new Error("vertex"); });
    stage.stage = "vertex";
    expect(() => backend.createProgram(stage)).toThrow("vertex");
    createProgram.mockImplementation((seen) => { expect(seen.code).toBe(small); throw new Error("small"); });
    stage.stage = "fragment"; stage.code = small;
    expect(() => backend.createProgram(stage)).toThrow("small");
  });
});
