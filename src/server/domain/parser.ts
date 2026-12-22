import { normalizeAllergenList } from "./safety";
import type { Diet } from "./types";

export interface ParsedConstraints {
  diet?: Diet;
  allergens: string[];
  budgetInr?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
}

const EXCLUSION_ALLERGEN_PATTERNS: Array<{ pattern: RegExp; allergens: string[] }> = [
  { pattern: /\b(?:moongphali|mungfali|peanuts?|groundnuts?)\b/i, allergens: ["peanut"] },
  { pattern: /\b(?:kaju|cashews?|badam|almonds?|pista|pistachios?|walnuts?|tree[\s_-]?nuts?)\b/i, allergens: ["tree_nut"] },
  { pattern: /\bnuts?\b/i, allergens: ["peanut", "tree_nut"] },
  { pattern: /\b(?:dairy|milk|doodh|paneer|ghee|butter|curd|dahi|cheese|cream|lactose)\b/i, allergens: ["dairy"] },
  { pattern: /\b(?:gluten|wheat|maida|atta)\b/i, allergens: ["gluten"] },
  { pattern: /\b(?:eggs?|anda|ande)\b/i, allergens: ["egg"] },
  { pattern: /\b(?:soy|soya|soybeans?|tofu)\b/i, allergens: ["soy"] },
  { pattern: /\b(?:shellfish|prawns?|shrimps?|crabs?|lobsters?|jhinga)\b/i, allergens: ["shellfish"] },
  { pattern: /\b(?:fish|machli)\b/i, allergens: ["fish"] },
  { pattern: /\b(?:sesame|til|tahini)\b/i, allergens: ["sesame"] },
  { pattern: /\b(?:mustard|sarson|rai)\b/i, allergens: ["mustard"] },
];

const EXCLUSION_TRIGGERS = [
  /\b(?:no|without|exclude|excluding|avoid|skip|free of|allergic to|allergy to|allergy|intolerant to)\s+([^.,;!\n]{1,60})/gi,
  /\b([a-z][a-z_-]{1,24})[\s-]+free\b/gi,
  /\bbina\s+([^.,;!\n]{1,40})/gi,
  /\b([a-z][a-z\s_-]{1,30}?)\s+ke\s+bina\b/gi,
  /\b([a-z][a-z\s_-]{1,30}?)\s+(?:mat\s+dalna|nahi\s+chahiye|na\s+ho)\b/gi,
];

function extractAllergensFromFragment(fragment: string): string[] {
  const found: string[] = [];
  for (const entry of EXCLUSION_ALLERGEN_PATTERNS) {
    if (entry.pattern.test(fragment)) {
      found.push(...entry.allergens);
    }
  }
  if (found.length === 0) {
    const cleaned = fragment
      .trim()
      .toLowerCase()
      .replace(/\b(?:food|items?|dishes?|anything|please|hai|me|ko)\b/g, "")
      .trim();
    if (cleaned && /^[a-z][a-z_-]{1,24}$/.test(cleaned)) {
      found.push(...normalizeAllergenList([cleaned]));
    }
  }
  return found;
}

export function parseUserMessage(text: string): ParsedConstraints {
  const allergens = new Set<string>();
  let diet: Diet | undefined;

  if (/\bjain\b/i.test(text)) {
    diet = "jain";
  } else if (/\bvegan\b/i.test(text)) {
    diet = "veg";
    allergens.add("dairy");
    allergens.add("egg");
  } else if (/\beggetarian\b/i.test(text)) {
    diet = "eggetarian";
  } else if (/\b(?:non[\s-]?veg|non[\s-]?vegetarian)\b/i.test(text)) {
    diet = "nonveg";
  } else if (
    /\b(?:pure\s+veg|veg\s+only|vegetarian|i\s+am\s+veg|shakahari)\b/i.test(text)
  ) {
    diet = "veg";
  }

  for (const trigger of EXCLUSION_TRIGGERS) {
    const regex = new RegExp(trigger.source, trigger.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const fragment = match[1] ?? "";
      for (const a of extractAllergensFromFragment(fragment)) {
        allergens.add(a);
      }
    }
  }

  let budgetInr: number | undefined;
  const budgetPatterns = [
    /(?:₹|rs\.?|inr)\s*(\d{2,6})/i,
    /\b(?:under|below|within|max|maximum|budget(?:\s+of)?|upto|up to|less than|<=)\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})(?!\s*(?:min|mins|minute|minutes|km|kg|g|ml)\b)/i,
    /\b(\d{2,6})\s*(?:ke\s+andar|ke\s+neeche|tak|rupees|inr)\b/i,
  ];
  for (const p of budgetPatterns) {
    const m = p.exec(text);
    if (m?.[1]) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0) {
        budgetInr = val;
        break;
      }
    }
  }

  let maxEtaMinutes: number | undefined;
  const etaPatterns = [
    /\b(?:in|within|under|below|arrives in|deliver(?:y|ed)? in|max)\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i,
    /\b(\d{1,3})\s*(?:min|mins|minute|minutes)\s*(?:ke\s+andar|tak|mein|or less)\b/i,
  ];
  for (const p of etaPatterns) {
    const m = p.exec(text);
    if (m?.[1]) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0) {
        maxEtaMinutes = val;
        break;
      }
    }
  }

  let minSpice: number | undefined;
  let maxSpice: number | undefined;
  if (/\b(?:less spicy|not spicy|mild|light|kam teekha|kam mirch|no spice)\b/i.test(text)) {
    maxSpice = 2;
  } else if (/\b(?:extra spicy|very spicy|bahut teekha|super spicy)\b/i.test(text)) {
    minSpice = 4;
  } else if (/\b(?:spicy|teekha|tikha|hot)\b/i.test(text)) {
    minSpice = 3;
  }

  return {
    diet,
    allergens: normalizeAllergenList(Array.from(allergens)),
    budgetInr,
    maxEtaMinutes,
    minSpice,
    maxSpice,
  };
}

const AFFIRMATIVE_PATTERN =
  /^(?:yes|yeah|yep|yup|confirm|confirmed|go ahead|place(?:\s+the)?\s+order|order it|do it|proceed|ok(?:ay)?(?:\s+confirm)?|sure|haan|ha|haan\s+kar\s+do|kar\s+do|kardo|theek\s+hai(?:\s+kar\s+do)?|ji\s+haan)[.!?\s]*$/i;

export function isAffirmativeOrderConfirmation(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 60) {
    return false;
  }
  return AFFIRMATIVE_PATTERN.test(trimmed);
}
