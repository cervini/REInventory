/* global globalThis */

export const adjectives = [
  "ancient", "brave", "calm", "divine", "eager",
  "fierce", "green", "hollow", "iron", "jolly",
  "keen", "lost", "misty", "neon", "odd",
  "pale", "quiet", "royal", "silent", "twisted",
  "unknown", "violet", "wild", "young", "zealous",
  "crimson", "dark", "frozen", "golden", "hidden",
  "amber", "arcane", "ashen", "astral", "azure",
  "barren", "bitter", "black", "blazing", "bleak",
  "blessed", "blind", "bold", "bright", "broken",
  "bronze", "burning", "carved", "celestial", "chilling",
  "cinder", "cobalt", "cold", "copper", "corrupt",
  "cracked", "cursed", "daring", "dawn", "deep",
  "dire", "distant", "dread", "drifting", "dusk",
  "dusty", "eerie", "elder", "emerald", "endless",
  "eternal", "ethereal", "faded", "fallen", "fated",
  "feral", "fiery", "fleeting", "forged", "forsaken",
  "frigid", "frosty", "gilded", "glacial", "gleaming",
  "gloomy", "glowing", "grand", "grave", "gray",
  "grim", "haunted", "hazy", "heavy", "high",
  "holy", "humble", "hungry", "icy", "ivory",
  "jade", "jagged", "last", "living", "lone",
  "looming", "loyal", "lucid", "lunar", "magic",
  "mighty", "molten", "mossy", "mournful", "murky",
  "mystic", "narrow", "nimble", "noble", "northern",
  "obsidian", "oaken", "ominous", "onyx", "ornate",
  "phantom", "primal", "proud", "radiant", "ragged",
  "rapid", "restless", "risen", "roaming", "ruined",
  "runic", "rusty", "sacred", "savage", "scarlet",
  "secret", "serene", "shadow", "shattered", "shining",
  "silver", "solemn", "somber", "spectral", "stormy",
];

export const nouns = [
  "angel", "blade", "castle", "hydra", "eagle",
  "flame", "ghost", "hammer", "island", "jewel",
  "knight", "lion", "moon", "night", "owl",
  "pearl", "queen", "raven", "star", "tower",
  "unicorn", "viper", "wolf", "yeti", "zone",
  "forest", "gate", "haven", "ice", "jungle",
  "abyss", "aegis", "altar", "amber", "anvil",
  "arch", "arrow", "ash", "atlas", "axe",
  "banner", "bard", "basilisk", "bastion", "beacon",
  "bear", "beast", "bell", "boar", "bone",
  "bough", "bow", "bridge", "brook", "cairn",
  "canyon", "cavern", "chalice", "chasm", "citadel",
  "claw", "cliff", "cloak", "cloud", "cobra",
  "comet", "compass", "core", "crag", "crest",
  "crown", "crypt", "crystal", "dagger", "dawn",
  "demon", "desert", "drake", "dragon", "dream",
  "druid", "dune", "dusk", "echo", "eclipse",
  "ember", "empire", "fable", "falcon", "fang",
  "feather", "fen", "fjord", "flint", "forge",
  "fortress", "fountain", "fox", "frost", "gale",
  "gargoyle", "gauntlet", "glacier", "glade", "goblin",
  "golem", "gorge", "griffin", "grove", "harbor",
  "harp", "hawk", "hearth", "helm", "herald",
  "hill", "horn", "hound", "keep", "key",
  "king", "kraken", "labyrinth", "lake", "lance",
  "lantern", "laurel", "ledge", "legend", "lichen",
  "lotus", "lute", "lynx", "mage", "mantle",
  "marsh", "mask", "meadow", "mirror", "mist",
  "monolith", "moor", "mountain", "nexus", "oak",
  "obelisk", "ocean", "oracle", "orb", "phoenix",
];

export const verbs = [
  "walker", "hunter", "seeker", "keeper", "slayer",
  "dancer", "dreamer", "weaver", "rider", "breaker",
  "caller", "finder", "guard", "maker", "watcher",
  "bearer", "bringer", "caster", "diver", "eater",
  "archer", "ascendant", "artisan", "augur", "avenger",
  "baker", "bandit", "banisher", "barker", "brawler",
  "brewer", "broker", "builder", "burner", "butcher",
  "captain", "carver", "catcher", "champion", "chanter",
  "chaser", "chief", "chronicler", "cleaver", "cleric",
  "climber", "collector", "commander", "conjurer", "conqueror",
  "corsair", "courier", "crafter", "crawler", "crusader",
  "curer", "cutter", "dealer", "defender", "delver",
  "drifter", "driver", "duelist", "enchanter", "envoy",
  "escort", "exile", "explorer", "falconer", "farer",
  "fencer", "fletcher", "flier", "forager", "forger",
  "founder", "gazer", "glider", "grazer", "grinder",
  "guardian", "guide", "harvester", "healer", "hearer",
  "herder", "hermit", "hoarder", "howler", "inquisitor",
  "jester", "joiner", "judge", "jumper", "kicker",
  "knitter", "lancer", "leader", "leaper", "listener",
  "loader", "looter", "lurker", "mancer", "marcher",
  "mariner", "marshal", "mason", "master", "mender",
  "merchant", "miner", "minstrel", "monk", "mover",
  "mystic", "nomad", "observer", "outlaw", "paladin",
  "pathfinder", "pilgrim", "pioneer", "pirate", "planner",
  "poacher", "preacher", "prowler", "raider", "ranger",
  "reaper", "reaver", "rebel", "reckoner", "rescuer",
  "rogue", "roamer", "runner", "sage", "sailor",
  "savior", "scavenger", "scholar", "scout", "scribe",
  "sculptor", "seer", "sentinel", "shaper", "warden",
];

const getRandomIndex = (max) => {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    let value;
    do {
      globalThis.crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % max;
  }
  return Math.floor(Math.random() * max);
};

/**
 * Generates a human-readable string in the format "adjective-noun-verb".
 * Uses 150 x 150 x 150 = 3,375,000 possible combinations.
 * Example: "ancient-wolf-walker"
 */
export const generateJoinCode = () => {
  const adj = adjectives[getRandomIndex(adjectives.length)];
  const noun = nouns[getRandomIndex(nouns.length)];
  const verb = verbs[getRandomIndex(verbs.length)];

  return `${adj}-${noun}-${verb}`;
};
