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

/** Pick a default once per account rather than once per seat. Only the
 * resulting public skin name is shared, never the account number. */
export function accountSkin(skin: Skin | undefined, userId?: number | null): Skin {
  if (isSkin(skin)) return skin;
  return userId && Number.isSafeInteger(userId) && userId > 0 && userId % 2 === 0 ? "nat" : "josh";
}
