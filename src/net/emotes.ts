/** Ways to be understood without typing. There is no free text anywhere in a shared world. */
/** `icon` is one of the line icons in src/ui/icons.ts. */
export interface Emote { id: string; label: string; icon: string }
export const EMOTES: readonly Emote[] = [
  { id: "hail", label: "Hail!", icon: "friends" },
  { id: "well_made", label: "Well made", icon: "check" },
  { id: "with_me", label: "With me", icon: "arrow" },
  { id: "hold_here", label: "Hold here", icon: "rest" },
  { id: "need_light", label: "Need light", icon: "lamp" },
  { id: "need_food", label: "Hungry", icon: "eat" },
  { id: "thanks", label: "Thank you", icon: "leaf" },
  { id: "laugh", label: "Ha!", icon: "sun" },
];
export type PingKind = "here" | "look" | "gather" | "danger";
export const PINGS: readonly { id: PingKind; label: string; color: string }[] = [
  { id: "here", label: "Come here", color: "#5fb2ad" },
  { id: "look", label: "Look at this", color: "#f0c96a" },
  { id: "gather", label: "Gather this", color: "#8bbf6a" },
  { id: "danger", label: "Careful", color: "#e8705a" },
];
