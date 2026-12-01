// Emberfall Vale — tuning constants. One place for every number that shapes
// how the game feels: the length of a day, how fast hunger bites, what each
// craft costs and what the wolves can do.
//
// v2 balance (from the 1 Dec playtest): Day 1 must be long enough and the
// campfire cheap enough that a brand-new player builds it on the first run —
// one pine plus one boulder is all it takes, and both grow beside spawn.
export const CONFIG = {
  worldRadius: 46,
  dayLengthSec: 240,          // one full day/night cycle, in real seconds
  dawnStart: 0.0,             // day fraction: 0.00 dawn, 0.25 noon, 0.50 dusk, 0.75 midnight
  nightStart: 0.52,           // fraction of the day when wolves begin to hunt
  nightEnd: 0.96,             // fraction when the sun returns and wolves flee
  playerSpeed: 7.2,
  playerRunSpeed: 11.0,
  gatherRange: 3.6,
  gatherRangeSlack: 0.6,      // E and click share one reach: edge distance
  wolfPriorityRange: 7.0,     // E attacks a wolf inside this, never a node
  cookRange: 9,               // cooking works anywhere the firelight reaches
  shelterCollisionRadius: 2.2,// the tent is solid — nobody stands on its roof
  campfireCollisionRadius: 1.1, // and nobody stands inside the flames
  wolfLungeRange: 5.5,        // a circling wolf lunges when the player comes this close
  wolfLungeDuration: 3.0,     // seconds a lunge lasts before the wolf falls back
  gatherHitsTree: 3,
  gatherHitsRock: 3,
  woodPerTree: 5,             // one pine covers the campfire (4 wood) with 1 spare
  stonePerRock: 3,
  berriesPerBush: 3,
  fibrePerTuft: 2,
  wolfSpeed: 5.4,
  wolfHealth: 2,              // hatchet hits to drive a wolf off (was 3)
  wolfDamage: 8,              // was 12 — a bite hurts, it no longer ends a run
  wolfAttackRange: 2.1,
  wolfAttackCooldownSec: 2.2, // was 1.4 — a wolf bites, then backs off
  wolvesPerNight: 3,          // was 4
  wolfSpawnGapSec: 14,        // seconds between night spawns, so they never gang up
  campfireLightRadius: 9,     // wolves will not close inside this of a lit fire
  hungerDrainPerSec: 0.5,     // day rate; night rate is 1.5x
  starveDamagePerSec: 0.8,    // was 2.0 — hunger 0 is a warning, not a 10-second death
  coldDamagePerSec: 1.6,      // at night, away from fire or shelter
  warmthRegenPerSec: 6.0,     // near a lit campfire
  fireHealPerSec: 1.5,        // health slowly returns beside a lit campfire
  torchWarmthFactor: 0.5,     // a lit torch halves the night cold drain
  berryHunger: 26,
  berryHeal: 6,               // berries mend a little as well as feed
  cookedHunger: 48,
  cookedHeal: 25,             // was 12 — a cooked meal is the real heal
  rawHunger: 10,
  sleepHungerCost: 30,
  recipes: {
    campfire: { wood: 4, stone: 3 },   // was 5 wood — one pine is enough
    torch:    { wood: 2, fibre: 1 },
    cooked:   { meat: 1 },
    shelter:  { wood: 6, fibre: 3 },   // was 8 + 4 — reachable on day 1-2
    eat:      { berry: 1 },
  },
  // Deterministic world layout so every playthrough (and every screenshot)
  // opens on the same valley.
  treeCount: 46,
  rockCount: 22,
  bushCount: 18,
  tuftCount: 30,
  stumpRegrowSec: 240,       // was 90 — a spent node stays spent for a while
};
