import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeLkMobile } from "@/lib/phone";

/**
 * One source of truth for every pet / rehome form rule (client rules in public/app.js mirror these).
 * Each failing request answers 400 { error, fields: { <name>: "<first message>" } }.
 */
export const SPECIES = ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"] as const;
export const SEX = ["MALE", "FEMALE", "UNKNOWN"] as const;
export const MAX_PHOTOS = 5;

/** Returns the first message per field. Unknown keys become a field error instead of a crash. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") { for (const key of issue.keys) fields[key] ??= "This field is not allowed."; continue; }
    const name = issue.path.length ? String(issue.path[0]) : "form";
    fields[name] ??= issue.message;
  }
  return fields;
}

export function validationError(error: z.ZodError, message = "Please fix the highlighted fields.") {
  return NextResponse.json({ error: message, fields: fieldErrors(error) }, { status: 400 });
}

export function fieldsError(fields: Record<string, string>, message = "Please fix the highlighted fields.") {
  return NextResponse.json({ error: message, fields }, { status: 400 });
}

// ---- reusable field rules --------------------------------------------------
const noAngle = (value: string) => !/[<>]/.test(value);
const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be ${max} characters or fewer.`).nullable().optional();

export const nameField = z.string({ error: "Enter a name." }).trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer.").refine(noAngle, "A name can't contain < or >.");
const speciesField = z.enum(SPECIES, { error: "Choose a species." });
const breedField = optionalText(100, "Breed").refine((v) => !v || noAngle(v), "Breed can't contain < or >.");
const weightField = z.number({ error: "Enter the weight as a number, e.g. 12.5." })
  .min(0.01, "Weight must be more than 0.").max(500, "Weight must be 500 kg or less.")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals.").nullable().optional();

const YEARS_BACK = 40;
export function birthDateProblem(date: Date, now = new Date()): string | null {
  if (date.getTime() > now.getTime()) return "Birth date can't be in the future.";
  if (date.getTime() < now.getTime() - YEARS_BACK * 366 * 86_400_000) return `Birth date can't be more than ${YEARS_BACK} years ago.`;
  return null;
}
const birthDateField = z.string({ error: "Enter a valid date." })
  .refine((v) => /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v) && !Number.isNaN(Date.parse(v)), "Enter a valid date.")
  .refine((v) => { const d = new Date(v); return Number.isNaN(d.getTime()) || d.getTime() <= Date.now(); }, "Birth date can't be in the future.")
  .refine((v) => { const d = new Date(v); return Number.isNaN(d.getTime()) || birthDateProblem(d) !== `Birth date can't be more than ${YEARS_BACK} years ago.`; }, `Birth date can't be more than ${YEARS_BACK} years ago.`)
  .nullable().optional();

// ---- private "My pets" profile (OWNED) -------------------------------------
export const petCreateSchema = z.strictObject({
  name: nameField,
  species: speciesField,
  breed: breedField,
  birthDate: birthDateField,
  sex: z.enum(SEX, { error: "Choose male, female or not sure." }).optional(),
  weightKg: weightField,
  description: optionalText(4000, "Description"),
  medicalNotes: optionalText(8000, "Medical notes")
});

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const vaccination = z.object({ name: z.string().trim().min(1, "Enter the vaccine name.").max(100), date: isoDay, nextDue: isoDay.nullable().optional() }).strict();
export const petUpdateSchema = z.strictObject({
  name: nameField.optional(),
  species: speciesField.optional(),
  breed: breedField,
  birthDate: birthDateField,
  sex: z.enum(SEX, { error: "Choose male, female or not sure." }).optional(),
  weightKg: weightField,
  description: optionalText(4000, "Description"),
  medicalNotes: optionalText(8000, "Medical notes"),
  allergies: z.array(z.string().trim().min(1).max(100)).max(30, "Up to 30 allergies.").optional(),
  medications: z.array(z.string().trim().min(1).max(150)).max(30, "Up to 30 medications.").optional(),
  vaccinations: z.array(vaccination).max(60, "Up to 60 vaccinations.").optional()
});

// ---- "Rehome a pet" (separate record, reviewed by staff) --------------------
const PRICE = /(?:^|[^a-z0-9])(?:rs\.?|lkr|රු\.?)\s*\d/i;
const noPrice = (v?: string | null) => !v || !PRICE.test(v);
const NO_PRICE_MSG = "Please remove prices. Adoption on Dodoo is free.";
const triState = z.enum(["YES", "NO", "UNSURE"], { error: "Choose Yes, No or Not sure." });
export const triToBool = (v: "YES" | "NO" | "UNSURE") => (v === "YES" ? true : v === "NO" ? false : null);

export const rehomeFields = {
  name: nameField,
  species: speciesField,
  sex: z.enum(SEX, { error: "Choose male, female or not sure." }),
  breed: breedField,
  weightKg: weightField,
  birthYear: z.number({ error: "Choose the year." }).int().min(new Date().getFullYear() - YEARS_BACK, "That year is too long ago.").max(new Date().getFullYear(), "Birth year can't be in the future."),
  birthMonth: z.number({ error: "Choose the month." }).int().min(1, "Choose the month.").max(12, "Choose the month."),
  birthDay: z.number().int().min(1).max(31).nullable().optional(),
  title: z.string({ error: "Enter a title." }).trim().min(5, "Title needs at least 5 characters.").max(120, "Title must be 120 characters or fewer.").refine(noAngle, "Title can't contain < or >.").refine(noPrice, NO_PRICE_MSG),
  story: z.string({ error: "Tell their story." }).trim().min(30, "Please write at least 30 characters.").max(6000, "Keep the story under 6000 characters.").refine(noPrice, NO_PRICE_MSG),
  adoptionDetails: z.string().trim().max(3000, "Keep this under 3000 characters.").refine(noPrice, NO_PRICE_MSG).nullable().optional(),
  city: z.string({ error: "Enter the city." }).trim().min(2, "Enter the city.").max(100, "City must be 100 characters or fewer.").regex(/^[\p{L}][\p{L}\s.\-]*$/u, "Use letters only (no digits or symbols)."),
  contactPhone: z.string({ error: "Enter a mobile number." }).refine((v) => normalizeLkMobile(v) !== null, "Enter a Sri Lankan mobile number, e.g. 071 234 5678.").transform((v) => normalizeLkMobile(v)!),
  neutered: triState,
  vaccinated: triState
};
export const rehomeSchema = z.strictObject({
  ...rehomeFields,
  consent: z.literal(true, { error: "Please confirm the statement to continue." })
}).superRefine((v, ctx) => {
  const day = v.birthDay ?? 1;
  const date = new Date(Date.UTC(v.birthYear, v.birthMonth - 1, day));
  if (date.getUTCMonth() !== v.birthMonth - 1) { ctx.addIssue({ code: "custom", path: ["birthDay"], message: "That day doesn't exist in this month." }); return; }
  const problem = birthDateProblem(new Date(Date.UTC(v.birthYear, v.birthMonth - 1, 1)));
  if (problem) ctx.addIssue({ code: "custom", path: ["birthYear"], message: problem });
});
/** Edit of an existing listing: the same rules, without the consent tick. */
export const listingEditSchema = z.strictObject(rehomeFields).superRefine((v, ctx) => {
  const date = new Date(Date.UTC(v.birthYear, v.birthMonth - 1, v.birthDay ?? 1));
  if (date.getUTCMonth() !== v.birthMonth - 1) ctx.addIssue({ code: "custom", path: ["birthDay"], message: "That day doesn't exist in this month." });
  else { const p = birthDateProblem(new Date(Date.UTC(v.birthYear, v.birthMonth - 1, 1))); if (p) ctx.addIssue({ code: "custom", path: ["birthYear"], message: p }); }
});
export const listingActionSchema = z.strictObject({ action: z.enum(["pause", "resume"], { error: "Choose pause or resume." }) });

export type RehomeInput = z.infer<typeof rehomeSchema>;
export type ListingEditInput = z.infer<typeof listingEditSchema>;

/** Birth date stored for a rehome animal: first day of the month when the day is unknown. */
export const rehomeBirthDate = (v: { birthYear: number; birthMonth: number; birthDay?: number | null }) => new Date(Date.UTC(v.birthYear, v.birthMonth - 1, v.birthDay ?? 1));

// ---- admin decisions -------------------------------------------------------
export const adminDecisionSchema = z.strictObject({
  decision: z.enum(["approve", "reject", "unpublish"], { error: "Choose approve, reject or unpublish." }),
  reason: z.string().trim().max(500, "Keep the reason under 500 characters.").optional()
}).superRefine((v, ctx) => {
  if ((v.decision === "reject" || v.decision === "unpublish") && (v.reason ?? "").length < 5) ctx.addIssue({ code: "custom", path: ["reason"], message: "Write a reason of at least 5 characters." });
});

export const photoRemoveSchema = z.strictObject({ key: z.string().min(1).max(300).optional(), url: z.string().min(1).max(600).optional() })
  .refine((v) => v.key || v.url, "Say which photo to remove.");
