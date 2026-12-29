/** The maker: the state of one player body. Plain data, so it saves, restores and hashes without help. */
import { CARRIED, GRID, MOST, SLOT, type ActionId, type Avatar, type FishingLine, type PlayerInput, type Vec3 } from "../contract";
import { isSkin, type Skin } from "../content/avatars";
import type { BoostKind } from "../content/items";
import { BODY, LIFE } from "./tuning";
import { emptySlots, type Slots } from "./inventory";
import type { Row } from "./laying";

export const MAKER_ID = 1;
/** Every slot that belongs to a maker: what is carried, and the crafting grid behind it. */
export const OWN = CARRIED + GRID;

export interface Boost { kind: BoostKind; left: number }
export interface Maker {
  id: number;
  x: number; y: number; z: number;
  /** Position and look one tick ago, for interpolation. */
  px: number; py: number; pz: number; pyaw: number; ppitch: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  ground: boolean; crouching: boolean; sprinting: boolean; flying: boolean; gliding: boolean; climbing: boolean;
  /** 0 dry, 1 water, 2 glowspring, 3 lava at the waist; and whether the eyes are under. */
  liquid: 0 | 1 | 2 | 3; under: boolean;
  /** Height the eyes still have to catch up after climbing a step, so stairs feel smooth. */
  ease: number; pease: number;
  /** Highest point since leaving the ground. */
  peak: number;
  /** Ticks on the ground and ticks under the glider, and whether jump must be let go before it hops again. */
  footed: number; aloft: number; jumpLock: boolean;
  coyote: number; jumpBuffer: number; jumpWas: boolean; flyWas: boolean; useWas: boolean; crouchWas: boolean;
  stride: number; nextStep: number;
  action: ActionId; actionTick: number;
  /** Short actions such as a strike keep showing until this tick. */
  gesture: ActionId | null; gestureEnd: number;
  slot: number;
  /** Points, two to a heart or a piece of food. `lasting` keeps the food up, `effort` wears on it, `air` runs from 1 to 0. */
  health: number; food: number; lasting: number; effort: number; air: number;
  /** Ticks since health last came back or hunger last bit, ticks that clothes still burn, and ticks since the last bite of fire, thorns or a wall. */
  mend: number; fire: number; bite: number;
  hurt: number; calm: number; shield: number;
  boosts: Boost[];
  /** `held` while the button does it: letting go ends it, and holding on goes over to the next bite. */
  meal: { slot: number; item: string; left: number; held?: boolean } | null;
  dig: { x: number; y: number; z: number; face: number; amount: number; point?: Vec3 } | null;
  /** Brazier being coaxed alight while use is held, 0..1. */
  kindle: { x: number; y: number; z: number; amount: number } | null;
  cooldown: number; useCooldown: number;
  /** A tap commits one stroke. Swapping tools or losing the target before
   * contact must never damage a different creature or consume a new tool. */
  stroke?: { left: number; slot: number; item: string | null; target: number };
  primaryHeld?: boolean;
  /** Ticks a bow has been drawn, and ticks a shield has been up. */
  draw: number; guard: number;
  /** Row of blocks being drawn while use is held. */
  row: Row | null;
  /** This press has done its one thing, such as opening a door or setting a lamp, and places nothing more. */
  pressDone: boolean;
  grapple: Vec3 | null;
  fishing: FishingLine | null;
  /** Creature being ridden, or 0. */
  ride: number;
  /** Ticks left of a rest, or 0, and the way somebody lies in bed, from the foot to the head. */
  rest: number; lie: number;
  /** Where somebody wakes: beside their bed, or at camp. */
  home: Vec3; camp: Vec3;
  /** Where the things lie that a faint has cost, for as long as any of them lie there. See tendLost(). */
  fallen: Fallen | null;
  /** Where somebody got up again in the first night, and the seconds in which nothing comes near. See peace.ts. */
  peace?: { x: number; z: number; left: number } | null;
  /** Closed in for the night, and told so. */
  housed?: boolean;
  /** Slots 0 to 49 of SLOT in the contract. */
  slots: Slots;
}

/** The way back to lost things: the place, and the minutes until they are gone. 0 for what waits however long it takes. */
export interface Fallen extends Vec3 { minutes: number }

/** Do not carry an unfinished attack through sleep, respawn or reconnection. */
export function cancelStroke(p: Maker): void { delete p.stroke; p.primaryHeld = false; }

export function createMaker(at: Vec3): Maker {
  return {
    id: MAKER_ID, x: at.x, y: at.y, z: at.z, px: at.x, py: at.y, pz: at.z, pyaw: 0, ppitch: 0,
    vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    ground: false, crouching: false, sprinting: false, flying: false, gliding: false, climbing: false,
    liquid: 0, under: false, ease: 0, pease: 0, peak: at.y,
    footed: 0, aloft: 0, jumpLock: false, coyote: 0, jumpBuffer: 0, jumpWas: false, flyWas: false, useWas: false, crouchWas: false,
    stride: 0, nextStep: 1.6, action: "idle", actionTick: 0, gesture: null, gestureEnd: 0, slot: 0,
    health: MOST.health, food: LIFE.start.food, lasting: LIFE.start.lasting, effort: 0, air: 1, mend: 0, fire: 0, bite: 0,
    hurt: 0, calm: 9999, shield: 0,
    boosts: [], meal: null, dig: null, kindle: null, cooldown: 0, useCooldown: 0, draw: 0, guard: 0, row: null, pressDone: false, grapple: null, fishing: null, ride: 0, rest: 0, lie: 0,
    home: { ...at }, camp: { ...at }, fallen: null, slots: emptySlots(OWN),
  };
}

/** Whoever sleeps lies with their head on the bed, also under a ceiling that nobody could stand up to. */
export const eyeHeight = (p: Maker) => (p.rest > 0 ? BODY.lyingEye : p.crouching ? BODY.crouchEye : BODY.eye);
export const boosted = (p: Maker, kind: BoostKind) => p.boosts.some((b) => b.kind === kind);
export const heldItem = (p: Maker): string | null => p.slots[p.slot]?.item ?? null;
/** Unselected seats alternate between Josh and Nat. The local bodies keep the game playable while the kit loads or offline. */
const BUILDER: Avatar = Object.freeze({ body: "builder" }), SECOND: Avatar = Object.freeze({ body: "second" });
const equipped = new Map<Skin, readonly [Avatar, Avatar]>();
export function avatarOf(id: number, skin?: Skin): Avatar {
  if (!isSkin(skin)) skin = id & 1 ? "josh" : "nat";
  let pair = equipped.get(skin);
  if (!pair) {
    pair = [Object.freeze({ ...SECOND, playdrop: skin }), Object.freeze({ ...BUILDER, playdrop: skin })];
    equipped.set(skin, pair);
  }
  return pair[id & 1];
}
export const offItem = (p: Maker): string | null => p.slots[SLOT.offhand]?.item ?? null;
/** What somebody wears, from the head down. */
export const wornBy = (p: Maker): [string | null, string | null, string | null, string | null] =>
  [0, 1, 2, 3].map((i) => p.slots[SLOT.armor + i]?.item ?? null) as [string | null, string | null, string | null, string | null];

export const NO_INPUT: PlayerInput = {
  tick: 0, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false,
  primary: false, secondary: false, slot: 0, flyToggle: false,
};
