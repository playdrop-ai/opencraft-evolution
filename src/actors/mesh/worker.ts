/** Sculpts meshes away from the main thread. */
import type { StyleId } from "../../contract";
import type { Detail } from "./build";
import { makeMesh } from "./make";
import { transferList } from "./sink";

export interface ForgeJob { id: number; key: string; look: StyleId; detail: Detail }
const scope = self as unknown as { onmessage: (e: MessageEvent<ForgeJob>) => void; postMessage(m: unknown, transfer: Transferable[]): void };
scope.onmessage = ({ data }) => {
  try {
    const mesh = makeMesh(data.key, data.look, data.detail);
    scope.postMessage({ id: data.id, mesh }, [...transferList(mesh.solid), ...(mesh.veil ? transferList(mesh.veil) : [])]);
  } catch (e) { scope.postMessage({ id: data.id, error: String(e) }, []); }
};
