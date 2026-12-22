import type { Diet, DishCheckInput, DishCheckResult, SafetyConstraints } from "./types";

const DIET_RANK: Record<Diet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

export const CANONICAL_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "egg",
  "soy",
  "shellfish",
  "fish",
  "sesame",
  "mustard",
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

const ALLERGEN_ALIASES: Record<string, CanonicalAllergen[]> = {
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  moongphali: ["peanut"],
  mungfali: ["peanut"],
  singdana: ["peanut"],

  tree_nut: ["tree_nut"],
  tree_nuts: ["tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  treenut: ["tree_nut"],
  treenuts: ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  kaju: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  badam: ["tree_nut"],
  pistachio: ["tree_nut"],
  pistachios: ["tree_nut"],
  pista: ["tree_nut"],
  walnut: ["tree_nut"],
  walnuts: ["tree_nut"],
  akhrot: ["tree_nut"],
  hazelnut: ["tree_nut"],
  hazelnuts: ["tree_nut"],
  pecan: ["tree_nut"],
  pecans: ["tree_nut"],
  macadamia: ["tree_nut"],
  "pine nut": ["tree_nut"],
  "pine nuts": ["tree_nut"],

  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  "nut allergy": ["peanut", "tree_nut"],

  dairy: ["dairy"],
  milk: ["dairy"],
  doodh: ["dairy"],
  paneer: ["dairy"],
  ghee: ["dairy"],
  butter: ["dairy"],
  makkhan: ["dairy"],
  curd: ["dairy"],
  dahi: ["dairy"],
  yogurt: ["dairy"],
  yoghurt: ["dairy"],
  cheese: ["dairy"],
  cream: ["dairy"],
  malai: ["dairy"],
  khoya: ["dairy"],
  mawa: ["dairy"],
  lassi: ["dairy"],
  kulfi: ["dairy"],
  rasmalai: ["dairy"],
  "gulab jamun": ["dairy"],
  custard: ["dairy"],
  lactose: ["dairy"],
  whey: ["dairy"],
  casein: ["dairy"],

  gluten: ["gluten"],
  wheat: ["gluten"],
  gehu: ["gluten"],
  atta: ["gluten"],
  maida: ["gluten"],
  barley: ["gluten"],
  rye: ["gluten"],
  semolina: ["gluten"],
  suji: ["gluten"],
  sooji: ["gluten"],
  rava: ["gluten"],
  naan: ["gluten"],
  roti: ["gluten"],
  paratha: ["gluten"],
  kulcha: ["gluten"],
  bhature: ["gluten"],
  bhatura: ["gluten"],
  puri: ["gluten"],
  noodle: ["gluten"],
  noodles: ["gluten"],
  bread: ["gluten"],
  pav: ["gluten"],
  brownie: ["gluten"],

  egg: ["egg"],
  eggs: ["egg"],
  anda: ["egg"],
  ande: ["egg"],
  omelette: ["egg"],
  omelet: ["egg"],
  bhurji: ["egg"],

  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  soybeans: ["soy"],
  tofu: ["soy"],
  edamame: ["soy"],
  tamari: ["soy"],
  miso: ["soy"],

  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  jhinga: ["shellfish"],
  shrimp: ["shellfish"],
  shrimps: ["shellfish"],
  crab: ["shellfish"],
  crabs: ["shellfish"],
  kekda: ["shellfish"],
  lobster: ["shellfish"],
  lobsters: ["shellfish"],
  squid: ["shellfish"],
  calamari: ["shellfish"],
  mussel: ["shellfish"],
  mussels: ["shellfish"],
  clam: ["shellfish"],
  clams: ["shellfish"],
  oyster: ["shellfish"],
  oysters: ["shellfish"],

  fish: ["fish"],
  fishes: ["fish"],
  machli: ["fish"],
  machhli: ["fish"],
  salmon: ["fish"],
  tuna: ["fish"],
  pomfret: ["fish"],
  rohu: ["fish"],
  surmai: ["fish"],
  hilsa: ["fish"],
  cod: ["fish"],
  anchovy: ["fish"],
  anchovies: ["fish"],

  sesame: ["sesame"],
  til: ["sesame"],
  tahini: ["sesame"],

  mustard: ["mustard"],
  sarson: ["mustard"],
  rai: ["mustard"],
  kasundi: ["mustard"],
};

const ALLERGEN_KEYWORDS: Record<CanonicalAllergen, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "moongphali", "mungfali", "singdana"],
  tree_nut: [
    "tree nut",
    "tree nuts",
    "cashew",
    "cashews",
    "kaju",
    "almond",
    "almonds",
    "badam",
    "pistachio",
    "pistachios",
    "pista",
    "walnut",
    "walnuts",
    "akhrot",
    "hazelnut",
    "hazelnuts",
    "pecan",
    "pecans",
    "macadamia",
    "pine nut",
    "pine nuts",
  ],
  dairy: [
    "dairy",
    "milk",
    "doodh",
    "paneer",
    "ghee",
    "butter",
    "makkhan",
    "curd",
    "dahi",
    "yogurt",
    "yoghurt",
    "cheese",
    "cream",
    "malai",
    "khoya",
    "mawa",
    "lassi",
    "kulfi",
    "rasmalai",
    "gulab jamun",
    "custard",
    "lactose",
    "whey",
    "casein",
  ],
  gluten: [
    "gluten",
    "wheat",
    "gehu",
    "atta",
    "maida",
    "barley",
    "rye",
    "semolina",
    "suji",
    "sooji",
    "rava",
    "naan",
    "roti",
    "paratha",
    "kulcha",
    "bhature",
    "bhatura",
    "puri",
    "noodle",
    "noodles",
    "bread",
    "pav",
    "brownie",
  ],
  egg: ["egg", "eggs", "anda", "ande", "omelette", "omelet", "bhurji"],
  soy: ["soy", "soya", "soybean", "soybeans", "tofu", "edamame", "tamari", "miso"],
  shellfish: [
    "shellfish",
    "prawn",
    "prawns",
    "jhinga",
    "shrimp",
    "shrimps",
    "crab",
    "crabs",
    "kekda",
    "lobster",
    "lobsters",
    "squid",
    "calamari",
    "mussel",
    "mussels",
    "clam",
    "clams",
    "oyster",
    "oysters",
  ],
  fish: [
    "fish",
    "fishes",
    "machli",
    "machhli",
    "salmon",
    "tuna",
    "pomfret",
    "rohu",
    "surmai",
    "hilsa",
    "cod",
    "anchovy",
    "anchovies",
  ],
  sesame: ["sesame", "til", "tahini"],
  mustard: ["mustard", "sarson", "rai", "kasundi"],
};

const MEAT_SEAFOOD_KEYWORDS = [
  "chicken",
  "mutton",
  "lamb",
  "goat",
  "beef",
  "pork",
  "fish",
  "prawn",
  "prawns",
  "shrimp",
  "shrimps",
  "crab",
  "crabs",
  "lobster",
  "keema",
  "murgh",
  "gosht",
  "meat",
  "seafood",
  "nonveg",
  "non-veg",
];

const JAIN_RESTRICTED_KEYWORDS = [
  "onion",
  "onions",
  "pyaz",
  "kanda",
  "garlic",
  "lasoon",
  "lahsun",
  "potato",
  "potatoes",
  "aloo",
  "batata",
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function singularize(token: string): string {
  if (token.endsWith("ies") && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.endsWith("es") && token.length > 4) {
    return token.slice(0, -2);
  }
  if (token.endsWith("s") && token.length > 3 && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

export function normalizeAllergenToken(raw: string): string[] {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) {
    return [];
  }
  const direct = ALLERGEN_ALIASES[cleaned];
  if (direct) {
    return [...direct];
  }
  const underscored = cleaned.replace(/\s+/g, "_");
  const underAlias = ALLERGEN_ALIASES[underscored];
  if (underAlias) {
    return [...underAlias];
  }
  const singular = singularize(cleaned);
  const singAlias = ALLERGEN_ALIASES[singular];
  if (singAlias) {
    return [...singAlias];
  }
  return [singular];
}

export function normalizeAllergenList(items: readonly string[]): string[] {
  const out = new Set<string>();
  for (const item of items) {
    for (const token of normalizeAllergenToken(item)) {
      out.add(token);
    }
  }
  return Array.from(out);
}

export function tightenDiet(base: Diet, requested?: Diet | null): Diet {
  if (!requested) {
    return base;
  }
  return DIET_RANK[requested] > DIET_RANK[base] ? requested : base;
}

export function mergeSafetyConstraints(
  base: SafetyConstraints,
  override?: { diet?: Diet | null; allergens?: readonly string[] | null } | null
): SafetyConstraints {
  const diet = tightenDiet(base.diet, override?.diet);
  const allergens = normalizeAllergenList([
    ...base.allergens,
    ...(override?.allergens ?? []),
  ]);
  return { diet, allergens };
}

function stripNegatedKeywords(text: string): string {
  return text
    .replace(/\b(?:no|without|free of|bina|excluding|exclude)\s+[a-z0-9_ -]{1,24}/gi, " ")
    .replace(/\b[a-z0-9_]+-free\b/gi, " ");
}

function hasWholeWordKeyword(text: string, keyword: string): boolean {
  const pattern = new RegExp(`\\b${escapeRegex(keyword)}\\b`, "i");
  return pattern.test(text);
}

function matchesAnyKeyword(text: string, keywords: readonly string[]): string | null {
  for (const kw of keywords) {
    if (hasWholeWordKeyword(text, kw)) {
      return kw;
    }
  }
  return null;
}

export function checkDish(
  dish: DishCheckInput,
  constraints: SafetyConstraints
): DishCheckResult {
  const combinedRaw = `${dish.name} ${dish.description ?? ""}`.toLowerCase();
  const combined = stripNegatedKeywords(combinedRaw);
  const normalizedDishAllergens =
    dish.allergens === null ? null : normalizeAllergenList(dish.allergens);

  const meatMatch = matchesAnyKeyword(combined, MEAT_SEAFOOD_KEYWORDS);
  const eggWordMatch = matchesAnyKeyword(combined, ALLERGEN_KEYWORDS.egg);

  if (constraints.diet === "jain") {
    if (dish.vegType !== "veg" || !dish.jainFriendly) {
      return {
        ok: false,
        code: "DIET_VIOLATION",
        reason: "Not Jain-friendly",
      };
    }
    if (meatMatch || eggWordMatch || normalizedDishAllergens?.includes("egg")) {
      return {
        ok: false,
        code: "DIET_VIOLATION",
        reason: "Not Jain-friendly (contains non-veg or egg)",
      };
    }
    const jainMatch = matchesAnyKeyword(combined, JAIN_RESTRICTED_KEYWORDS);
    if (jainMatch) {
      return {
        ok: false,
        code: "DIET_VIOLATION",
        reason: `Not Jain-friendly (contains ${jainMatch})`,
      };
    }
  } else if (constraints.diet === "veg") {
    if (dish.vegType !== "veg") {
      return {
        ok: false,
        code: "DIET_VIOLATION",
        reason: `Incompatible with vegetarian diet (${dish.vegType})`,
      };
    }
    if (meatMatch || eggWordMatch || normalizedDishAllergens?.includes("egg")) {
      return {
        ok: false,
        code: "DIET_VIOLATION",
        reason: "Contains egg or meat/seafood",
      };
    }
  } else if (constraints.diet === "eggetarian") {
    if (dish.vegType === "nonveg" || meatMatch) {
      return {
        ok: false,
        code: "DIET_VIOLATION",
        reason: "Contains meat or seafood (not eggetarian)",
      };
    }
  }

  const excludedAllergens = normalizeAllergenList(constraints.allergens);
  if (excludedAllergens.length > 0) {
    if (normalizedDishAllergens === null) {
      return {
        ok: false,
        code: "ALLERGEN_MISSING",
        reason: "Allergen information is missing for this dish",
      };
    }

    for (const allergen of excludedAllergens) {
      if (normalizedDishAllergens.includes(allergen)) {
        return {
          ok: false,
          code: "ALLERGEN_VIOLATION",
          reason: `Contains ${allergen}`,
        };
      }
      const keywords =
        allergen in ALLERGEN_KEYWORDS
          ? ALLERGEN_KEYWORDS[allergen as CanonicalAllergen]
          : [allergen, `${allergen}s`];
      const keywordHit = matchesAnyKeyword(combined, keywords);
      if (keywordHit) {
        return {
          ok: false,
          code: "ALLERGEN_VIOLATION",
          reason: `Contains ${allergen} (${keywordHit})`,
        };
      }
    }
  }

  return { ok: true };
}
