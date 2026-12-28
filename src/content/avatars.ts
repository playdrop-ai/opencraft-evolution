/** Public skin identifiers supported by PlayDrop's Avatar Kit. No user, URL, grant or custom asset crosses the room. */
export const SKINS = [
  "ade", "astro", "cap", "firy", "foxy", "got", "josh", "nat", "rob",
  "roy", "santa", "sharky", "sol", "spart", "super", "vamp", "winter", "wol",
] as const;
export type Skin = (typeof SKINS)[number];
const supported: ReadonlySet<string> = new Set(SKINS);
export const isSkin = (value: unknown): value is Skin => typeof value === "string" && supported.has(value);

/** Only a built-in profile selection from the host may choose an avatar. */
export function profileSkin(ref: unknown): Skin | undefined {
  if (typeof ref !== "string" || ref.length > 80) return;
  const key = /^asset:playdrop\/([a-z]+)(?:@r\d+)?$/.exec(ref)?.[1];
  return isSkin(key) ? key : undefined;
}
