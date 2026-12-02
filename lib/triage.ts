/**
 * Rule-based red-flag check for the health assistant. It runs on the server before any
 * AI model is called, and it errs on the side of "see a vet now".
 * Not a diagnosis: it only decides whether to show the emergency message.
 */

export type TriageLevel = "urgent" | "vet-soon" | "general";

/** Lower-case, unify apostrophes/quotes and whitespace so "can’t" matches "can't". */
export function normalise(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032\u0060\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

// English red flags (matched on normalised text). Keep these broad: a false alarm is far
// cheaper than a missed emergency.
const URGENT_EN: RegExp[] = [
  /breath|breathing|panting heavily|gasping|choking|chok(e|ed)|blue (gums|tongue)|pale (gums|tongue)|white gums/,
  /collaps|faint|unconscious|unresponsive|passed out|not moving|won'?t wake|can'?t wake/,
  /seiz|convuls|fitting|twitching uncontrollably|tremor/,
  /bleed|blood|haemorrhag|hemorrhag/,
  /poison|toxic|toxin|venom|snake ?bite|bitten by a snake|scorpion|bee sting.*swell|swell.*(face|throat)/,
  /(ate|eaten|eat|swallowed|licked|chewed|got into|drank)\b.*\b(chocolate|grape|raisin|xylitol|onion|garlic|rat ?(poison|bait)|antifreeze|bleach|paracetamol|acetaminophen|ibuprofen|medicine|medication|pills?|tablets?|insecticide|pesticide|slug pellet|battery|batteries|lily|lilies|mushroom|bone|sock|toy|string|needle)/,
  /(chocolate|grape|raisin|xylitol|rat ?poison|antifreeze|paracetamol|ibuprofen)/,
  /(can'?t|cannot|can not|unable to|won'?t|doesn'?t|does not|not able to) (stand|walk|get up|move|breathe|pee|urinate|poop)/,
  /paralys|dragging (his|her|its|their)? ?(back )?legs|hind legs (not|won'?t)/,
  /bloat|swollen (belly|stomach|abdomen)|distended|retching|trying to vomit|dry heav/,
  /hit by (a )?(car|vehicle|bike|motorbike|tuk)|road accident|fell from|broken (bone|leg)|fracture/,
  /heat ?stroke|overheat|burn(ed|t)?\b|electrocut|drown/,
  /straining to (pee|urinate)|no urine|not peed|can'?t pee|blocked bladder/,
  /vomit(ing)? blood|blood in (vomit|stool|poo|urine|pee)|black (stool|poo|tarry)/,
  /(eye|eyeball).*(out|popped|bulging)|severe pain|screaming|crying in pain|yelping in pain/,
  /labou?r.*(hours|stuck)|giving birth.*(stuck|hours)|puppy stuck|kitten stuck/,
  /not eat(ing)? for (2|3|4|5|two|three|four|five|several) days|hasn'?t eaten in (2|3|4|5|two|three|several) days/
];

// Sinhala red flags (Unicode, matched as substrings).
const URGENT_SI: string[] = [
  "හුස්ම", // breath / breathing
  "හති", // panting / breathless
  "ක්ලාන්ත", // fainting
  "සිහිය නැති", "සිහි නැති", // unconscious
  "වලිප්පු", "වලිප්පුව", "අපස්මාර", // seizure / convulsion
  "ලේ ගල", "ලේ ගැල", "ලේ එන", "ලේ වැ", "ලේ යන", "ලේ සහිත", "ලෙයින්", "රුධිර", // bleeding / blood
  "වස කෑ", "වස කා", "වස බී", "වසක්", "වස දී", "වස වෙලා", "වස වී", "විෂ කෑ", "විෂ සහිත", "විෂ වී", "විෂ ශරීර", // poison / toxic ("වස" alone would match "වසර" = year)
  "චොකලට්", "මිදි", "මී වස", "මී බෙහෙත්", // chocolate, grapes, rat poison
  "පැනඩෝල්", "පැරසිටමෝල්", "බෙහෙත් පෙති", // paracetamol / pills
  "නැගිටින්න බැ", "නැඟිටින්න බැ", "නැගිටින්නේ නැ", "ඇවිදින්න බැ", "ඇවිදින්නේ නැ", "හිටගන්න බැ", // can't stand / walk
  "සර්ප", "නයා", "පොළඟ", "තෙල් කටුස්සා", "සපා කෑ", // snake (naya, polanga), bitten
  "වාහනයක", "හැප්පු", "අනතුර", // vehicle, hit, accident
  "කැඩුණ", "කැඩිලා", // broken
  "බඩ ඉදිමී", "බඩ ඉදිමු", "බඩ පිම්බ", // bloated belly
  "මුත්‍රා කරන්න බැ", "චූ කරන්න බැ", // can't urinate
  "ලේ වමනය", "වමනයේ ලේ" // vomiting blood
];

// Romanised Sinhala ("Singlish") that people often type.
const URGENT_SINGLISH = /\bhusma|kalantha|sihiya nathi|walippu|\ble yanawa|\ble enawa|\bwasa (kala|kaa|kewa)|negitinna ba|nagitinna ba|awidinna ba|\bpolanga|\bsarpa/;

const VET_SOON = /\b(vomit|diarr|loose (stool|motion)|not eating|won'?t eat|letharg|limp|lump|swelling|swollen|fever|hot ears|cough|sneez|discharge|pus\b|wound|infect|itch|scratch|rash|hair loss|eyes?\b|ears?\b|weight loss|drinking a lot|peeing a lot)|වමන|පාචන|කන්නේ නැ|උණ|කැසීම|තුවාල|කොර/;

export function triage(message: string): TriageLevel {
  const text = normalise(message);
  if (URGENT_EN.some((re) => re.test(text))) return "urgent";
  if (URGENT_SI.some((term) => text.includes(term))) return "urgent";
  if (URGENT_SINGLISH.test(text)) return "urgent";
  if (VET_SOON.test(text)) return "vet-soon";
  return "general";
}

export const TRIAGE_REPLIES: Record<TriageLevel, { en: string; si: string }> = {
  urgent: {
    en: "These signs could be an emergency. Please contact or go to an emergency veterinarian now. If your pet may have eaten something toxic, bring the packet or a photo of it. I can’t assess or diagnose your pet here.",
    si: "මේවා හදිසි තත්ත්වයක ලකුණු විය හැක. කරුණාකර දැන්ම හදිසි පශු වෛද්‍යවරයෙකු අමතන්න හෝ වෙත යන්න."
  },
  "vet-soon": {
    en: "I’m sorry your pet isn’t feeling well. I can’t diagnose from a message, so please book a visit with your veterinarian soon — today if it is getting worse, your pet seems in pain, or it has lasted more than a day. Note when it started and any changes you have seen. If breathing problems, collapse, bleeding or a possible poisoning appear, treat it as an emergency.",
    si: "කරුණාකර ඉක්මනින් ඔබේ පශු වෛද්‍යවරයා හමුවන්න."
  },
  general: {
    en: "Thanks for telling me. I can’t diagnose your pet from a message, so if you are unsure or worried at all, the safest choice is to contact your veterinarian. Watch for changes in eating, drinking, energy, breathing or toilet habits, and call a vet straight away if anything gets worse.",
    si: "ඔබට සැකයක් ඇත්නම් ඔබේ පශු වෛද්‍යවරයා අමතන්න."
  }
};
