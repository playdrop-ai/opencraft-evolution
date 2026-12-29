/**
 * Makes three's shader builder remember the type of a node. three r183 works a type out anew for every node above it,
 * down to the leaves each time, so the cost of a large shader grows with the square of its depth and faster where parts
 * are shared: one Toon material took half a second in one piece, in the middle of play. A node graph no longer changes
 * once its text is being written, so an answer given in that stage stays true until the stage ends. The shader text is
 * the same to the letter; tests/render/node-types.test.ts holds that.
 */
import { ConditionalNode, JoinNode, MathNode, OperatorNode, SplitNode, VarNode, NodeBuilder, REVISION, type Node } from "three/webgpu";

type Typed = { getNodeType(builder: NodeBuilder, output?: string | null): string };
const known = new WeakMap<NodeBuilder, Map<Typed, string>>();
let installed = false;

/**
 * In r183 NodeBuilder.addNode scans the builder's append-only array on
 * every visit. Real's terrain shaders revisit thousands of shared nodes.
 * Index by identity while preserving insertion order and registering a hash
 * just once per node. Keep the index scoped to that one shader build.
 */
function indexBuilderNodes(): void {
  const indexes = new WeakMap<NodeBuilder, Set<Node>>();
  NodeBuilder.prototype.addNode = function (node) {
    let seen = indexes.get(this);
    if (!seen || seen.size !== this.nodes.length) {
      seen = new Set(this.nodes);
      indexes.set(this, seen);
    }
    if (seen.has(node)) return;
    seen.add(node);
    this.nodes.push(node);
    this.setHashNode(node, node.getHash(this));
  };
}

/** Safe to call more than once. The nodes with several children are enough: every long walk goes through them. */
export function rememberNodeTypes(): void {
  if (installed) return;
  installed = true;
  if (REVISION === "183") indexBuilderNodes();
  for (const kind of [OperatorNode, MathNode, ConditionalNode, JoinNode, SplitNode, VarNode]) {
    const proto = kind.prototype as unknown as Typed, work = proto.getNodeType;
    proto.getNodeType = function (this: Typed, builder, output) {
      if ((builder as unknown as { buildStage: string | null }).buildStage !== "generate") return work.call(this, builder, output);
      let types = known.get(builder);
      if (!types) known.set(builder, (types = new Map()));
      let type = types.get(this);
      // "void" depends on what the caller asks for, so it is not an answer to keep.
      if (type === undefined && (type = work.call(this, builder, output)) !== "void") types.set(this, type);
      return type;
    };
  }
}
