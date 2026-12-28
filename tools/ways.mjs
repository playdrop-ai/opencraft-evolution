/**
 * The ways in on the title, for the tools that press them. The first one goes on in the newest world, or begins a Survival world when there is
 * none. The second one is Creative on a first visit and the list of worlds later. The last one always leads to friends.
 */
export const WAY = { first: ".oc-way.is-main", second: ".oc-way:nth-child(2)", friends: ".oc-way:last-child" };
/** The keys of a player without a mouse: dig, set down, open the pack. As in src/input/bindings.ts. */
export const KEY = { dig: "Enter", place: "ShiftRight", pack: "KeyE" };
