import type { PrismaClient } from "@prisma/client";
import { likeStates } from "./likes";
import { z } from "zod";
import { ApiError } from "./errors";
import { award, revoke } from "./points";
import { creditNames } from "./profile";
import { publicSocials, type Socials } from "./founders";
import { recipeBrewCounts } from "./recipeStats";
import { activityVisibleTo } from "./social";
import { BREW_METHOD_CODES, canTransition, EXPERIENCE_STATES, type ExperienceState } from "./experiences";

// Brew recipes from the app. Mirrors BunnListCore's Recipe: an optional lot (none = a
// general recipe), per-step water additions with the total derived, and the same
// publish validation. Drafts always save; publishing (and editing a published
// recipe) must pass validation. Same lifecycle as experiences; deleted is final.

export type RecipeState = ExperienceState;
export const RECIPE_STATES = EXPERIENCE_STATES;

export const STEP_KINDS = ["bloom", "pour", "wait", "swirl", "stir", "press", "serve"] as const;
export type StepKind = (typeof STEP_KINDS)[number];
const addsWater = (kind: StepKind) => kind === "bloom" || kind === "pour";

export const POUR_STYLES = ["center", "circular", "spiral"] as const;
export const POUR_SPEEDS = ["slow", "medium", "fast"] as const;
/** A step that adds ice or dilution water after brewing (kind "serve"); its grams don't count as brew water. */
export const STEP_ADDITIONS = ["ice", "dilute"] as const;
export const ADDITION_TEMPS = ["room", "hot", "cold"] as const;
export const GRIND_LEVELS = [
  "extraFine", "fine", "mediumFine", "medium", "mediumCoarse", "coarse", "extraCoarse",
] as const;
export const FILTER_TYPES = ["paperWhite", "paperBrown", "abaca", "cloth", "metal"] as const;
export const ROAST_LEVELS = ["light", "medium", "dark"] as const;
export const WATER_TYPES = ["bottled", "filtered", "mineralRecipe", "tap"] as const;
export const MILK_DRINKS = ["macchiato", "cortado", "flatWhite", "cappuccino", "latte"] as const;
export const MILK_TYPES = ["whole", "skim", "lactoseFree", "oat", "almond", "soy"] as const;

const grams = z.number().positive().max(10000).nullable().optional();

export const RecipeStepInput = z.object({
  kind: z.enum(STEP_KINDS),
  addedWaterGrams: z.number().max(10000).nullable().optional(),
  seconds: z.number().int().min(0).max(36000).nullable().optional(),
  note: z.string().max(300).default(""),
  pourStyle: z.enum(POUR_STYLES).nullable().optional(),
  pourSpeed: z.enum(POUR_SPEEDS).nullable().optional(),
  /** This pour's own water temperature; null uses the recipe's. */
  tempC: z.number().min(0).max(100).nullable().optional(),
  addition: z.enum(STEP_ADDITIONS).nullable().optional(),
  additionTemp: z.enum(ADDITION_TEMPS).nullable().optional(),
});
export type RecipeStepInput = z.infer<typeof RecipeStepInput>;

export const RecipeUpsert = z.object({
  clientId: z.string().min(1).max(100),
  lotSlug: z.string().min(1).max(200).nullable().optional(),
  title: z.string().max(80).default(""),
  methodCode: z.enum(BREW_METHOD_CODES),
  temperature: z.enum(["hot", "iced"]).default("hot"),
  doseGrams: grams,
  hotWaterGrams: grams,
  iceGrams: grams,
  yieldGrams: grams,
  waterTempC: z.number().min(0).max(100).nullable().optional(),
  grinder: z.string().max(60).default(""),
  grindSetting: z.string().max(60).default(""),
  grinderModel: z.string().max(40).nullable().optional(),
  grindLevel: z.enum(GRIND_LEVELS).nullable().optional(),
  grindMicrons: z.number().int().min(50).max(2000).nullable().optional(),
  brewer: z.string().max(40).default(""),
  filterType: z.enum(FILTER_TYPES).nullable().optional(),
  roastLevel: z.enum(ROAST_LEVELS).nullable().optional(),
  restDays: z.number().int().min(0).max(365).nullable().optional(),
  waterType: z.enum(WATER_TYPES).nullable().optional(),
  waterBrand: z.string().max(40).default(""),
  waterTdsPpm: z.number().int().min(0).max(1000).nullable().optional(),
  beverageTds: z.number().min(0.1).max(20).nullable().optional(),
  milkDrink: z.enum(MILK_DRINKS).nullable().optional(),
  milkType: z.enum(MILK_TYPES).nullable().optional(),
  milkGrams: z.number().positive().max(1000).nullable().optional(),
  notes: z.string().max(2000).default(""),
  steps: z.array(RecipeStepInput).max(20).default([]),
  sourceId: z.string().min(1).max(100).nullable().optional(),
  publish: z.boolean().default(false),
});
export type RecipeUpsert = z.infer<typeof RecipeUpsert>;

export const RecipeStateChange = z.object({ state: z.enum(RECIPE_STATES) });

export type RecipeProblem =
  | "missingTitle"
  | "missingHotWater"
  | "pourSumDoesNotMatchHotWater"
  | "negativeOrZeroWater"
  | "missingEspressoDose"
  | "missingEspressoYield"
  | "waterOnNonPourStep"
  | "missingGrind"
  | "missingSteps";

export interface RecipeFields {
  title: string;
  methodCode: string;
  doseGrams?: number | null;
  hotWaterGrams?: number | null;
  yieldGrams?: number | null;
  grindSetting?: string;
  grindLevel?: string | null;
  steps: { kind: StepKind; addedWaterGrams?: number | null; addition?: string | null }[];
}

const MATCH_TOLERANCE_GRAMS = 1;

/** Same rules, in the same order, as Recipe.validate() in the app. */
export function validateRecipe(r: RecipeFields): RecipeProblem[] {
  const problems: RecipeProblem[] = [];
  if (!r.title.trim()) problems.push("missingTitle");
  // Ice and dilution steps carry grams that aren't brew water.
  if (r.steps.some((s) => !addsWater(s.kind) && s.addedWaterGrams != null && !s.addition)) problems.push("waterOnNonPourStep");
  const pours = r.steps.filter((s) => addsWater(s.kind) && s.addedWaterGrams != null).map((s) => s.addedWaterGrams as number);
  if (pours.some((g) => g <= 0)) problems.push("negativeOrZeroWater");

  if (r.methodCode === "ESPRESSO") {
    if (!(r.doseGrams && r.doseGrams > 0)) problems.push("missingEspressoDose");
    if (!(r.yieldGrams && r.yieldGrams > 0)) problems.push("missingEspressoYield");
  } else {
    if (!(r.hotWaterGrams && r.hotWaterGrams > 0)) {
      problems.push("missingHotWater");
      return [...problems, ...standardProblems(r)];
    }
    const poured = pours.reduce((a, b) => a + b, 0);
    if (Math.abs(poured - r.hotWaterGrams) > MATCH_TOLERANCE_GRAMS) problems.push("pourSumDoesNotMatchHotWater");
  }
  return [...problems, ...standardProblems(r)];
}

/** The publish standard: anyone must be able to repeat it — a grind and, unless espresso, steps. */
function standardProblems(r: RecipeFields): RecipeProblem[] {
  const out: RecipeProblem[] = [];
  if (!r.grindLevel && !(r.grindSetting ?? "").trim()) out.push("missingGrind");
  if (r.methodCode !== "ESPRESSO" && r.steps.length === 0) out.push("missingSteps");
  return out;
}

function notPublishable(problems: RecipeProblem[]): ApiError {
  return ApiError.unprocessable(`not_publishable:${problems.join(",")}`);
}

export interface MobileRecipeLot { slug: string; nameAr: string; roasterNameAr: string }

export interface MobileRecipeStep {
  kind: StepKind;
  addedWaterGrams: number | null;
  seconds: number | null;
  note: string;
  pourStyle: string | null;
  pourSpeed: string | null;
  tempC: number | null;
  addition: (typeof STEP_ADDITIONS)[number] | null;
  additionTemp: (typeof ADDITION_TEMPS)[number] | null;
}

export interface MobileRecipe {
  id: string;
  clientId: string;
  title: string;
  methodCode: string;
  temperature: "hot" | "iced";
  lot: MobileRecipeLot | null;
  doseGrams: number | null;
  hotWaterGrams: number | null;
  iceGrams: number | null;
  yieldGrams: number | null;
  waterTempC: number | null;
  grinder: string;
  grindSetting: string;
  grinderModel: string | null;
  grindLevel: string | null;
  grindMicrons: number | null;
  brewer: string;
  filterType: string | null;
  roastLevel: string | null;
  restDays: number | null;
  waterType: string | null;
  waterBrand: string;
  waterTdsPpm: number | null;
  beverageTds: number | null;
  milkDrink: string | null;
  milkType: string | null;
  milkGrams: number | null;
  notes: string;
  steps: MobileRecipeStep[];
  sourceId: string | null;
  sourceVersion: number | null;
  version: number;
  state: RecipeState;
  authorName: string;
  /** The author's @username (to open their profile), founder number and, for founders, their accounts. */
  authorUsername?: string | null;
  authorFounder?: number | null;
  authorSocials?: Socials | null;
  /** «حضّرها N شخص»: people other than the author who brewed it (published recipes). */
  brewedCount?: number;
  isMine: boolean;
  /** "أعجبني" count and whether the viewer gave one (lists only). */
  likeCount?: number;
  likedByMe?: boolean;
  publishedAt: string | null;
  updatedAt: string;
}

type RecipeRow = {
  id: string; accountId: string; clientId: string; lotId: string | null; title: string; methodCode: string;
  temperature: string; doseGrams: number | null; hotWaterGrams: number | null; iceGrams: number | null;
  yieldGrams: number | null; waterTempC: number | null; grinder: string; grindSetting: string; notes: string;
  grinderModel: string | null; grindLevel: string | null; grindMicrons: number | null; brewer: string;
  filterType: string | null; roastLevel: string | null; restDays: number | null;
  waterType: string | null; waterBrand: string; waterTdsPpm: number | null; beverageTds: number | null;
  milkDrink: string | null; milkType: string | null; milkGrams: number | null;
  steps: unknown; sourceId: string | null; sourceVersion: number | null; version: number; state: string;
  publishedAt: Date | null; updatedAt: Date;
};

export function normalizeSteps(raw: unknown): MobileRecipeStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s) => {
    const parsed = RecipeStepInput.safeParse(s);
    if (!parsed.success) return [];
    const { kind, addedWaterGrams, seconds, note, pourStyle, pourSpeed, tempC, addition, additionTemp } = parsed.data;
    return [{
      kind, addedWaterGrams: addedWaterGrams ?? null, seconds: seconds ?? null, note,
      pourStyle: pourStyle ?? null, pourSpeed: pourSpeed ?? null,
      tempC: tempC ?? null, addition: addition ?? null, additionTemp: additionTemp ?? null,
    }];
  });
}

export function mapRecipe(
  row: RecipeRow, viewerId: string | null, lot: MobileRecipeLot | null, authorName: string,
): MobileRecipe {
  return {
    id: row.id,
    clientId: row.clientId,
    title: row.title,
    methodCode: row.methodCode,
    temperature: row.temperature === "iced" ? "iced" : "hot",
    lot,
    doseGrams: row.doseGrams,
    hotWaterGrams: row.hotWaterGrams,
    iceGrams: row.iceGrams,
    yieldGrams: row.yieldGrams,
    waterTempC: row.waterTempC,
    grinder: row.grinder,
    grindSetting: row.grindSetting,
    grinderModel: row.grinderModel,
    grindLevel: row.grindLevel,
    grindMicrons: row.grindMicrons,
    brewer: row.brewer,
    filterType: row.filterType,
    roastLevel: row.roastLevel,
    restDays: row.restDays,
    waterType: row.waterType,
    waterBrand: row.waterBrand,
    waterTdsPpm: row.waterTdsPpm,
    beverageTds: row.beverageTds,
    milkDrink: row.milkDrink,
    milkType: row.milkType,
    milkGrams: row.milkGrams,
    notes: row.notes,
    steps: normalizeSteps(row.steps),
    sourceId: row.sourceId,
    sourceVersion: row.sourceVersion,
    version: row.version,
    state: row.state as RecipeState,
    authorName,
    isMine: viewerId !== null && row.accountId === viewerId,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Attach lot summaries and author names in two batched queries. */
async function present(prisma: PrismaClient, rows: RecipeRow[], viewerId: string | null): Promise<MobileRecipe[]> {
  if (rows.length === 0) return [];
  const lotIds = [...new Set(rows.map((r) => r.lotId).filter((id): id is string => !!id))];
  const userIds = [...new Set(rows.map((r) => r.accountId))];
  const [lots, users] = await Promise.all([
    lotIds.length
      ? prisma.coffeeLot.findMany({
          where: { id: { in: lotIds }, publishedAt: { not: null } },
          select: { id: true, slug: true, nameAr: true, roaster: { select: { nameAr: true } } },
        })
      : Promise.resolve([]),
    creditNames(prisma, userIds),
  ]);
  const lotById = new Map(lots.map((l) => [l.id, { slug: l.slug, nameAr: l.nameAr, roasterNameAr: l.roaster?.nameAr ?? "" }]));
  const [profiles, brewed] = await Promise.all([
    prisma.mobileProfile.findMany({
      where: { accountId: { in: userIds } }, select: { accountId: true, username: true, founderNumber: true, socials: true },
    }),
    recipeBrewCounts(prisma, rows.filter((r) => r.state === "published").map((r) => ({ id: r.id, accountId: r.accountId }))),
  ]);
  const profileById = new Map(profiles.map((p) => [p.accountId, p]));
  return rows.map((r) => {
    const p = profileById.get(r.accountId);
    return {
      ...mapRecipe(r, viewerId, r.lotId ? lotById.get(r.lotId) ?? null : null, users.get(r.accountId) ?? "مستخدم"),
      authorUsername: p?.username ?? null,
      authorFounder: p?.founderNumber ?? null,
      authorSocials: publicSocials(p),
      brewedCount: brewed.get(r.id) ?? 0,
    };
  });
}

async function lotIdForSlug(prisma: PrismaClient, slug: string): Promise<string> {
  const lot = await prisma.coffeeLot.findFirst({ where: { slug, publishedAt: { not: null } }, select: { id: true } });
  if (!lot) throw ApiError.unprocessable("lot_not_found");
  return lot.id;
}

export async function listMyRecipes(prisma: PrismaClient, accountId: string): Promise<MobileRecipe[]> {
  const rows = await prisma.mobileRecipe.findMany({
    where: { accountId, state: { not: "deleted" } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  return withLikes(prisma, await present(prisma, rows as RecipeRow[], accountId), accountId);
}

async function withLikes(prisma: PrismaClient, recipes: MobileRecipe[], viewerId: string | null): Promise<MobileRecipe[]> {
  const states = await likeStates(prisma, "recipe", recipes.map((r) => r.id), viewerId);
  return recipes.map((r) => ({ ...r, likeCount: states.get(r.id)?.count ?? 0, likedByMe: states.get(r.id)?.liked ?? false }));
}

/** Published recipes from everyone, newest first; optionally only those for one lot. */
export async function exploreRecipes(
  prisma: PrismaClient, viewerId: string | null, lotSlug?: string | null,
): Promise<MobileRecipe[]> {
  const lotId = lotSlug ? await lotIdForSlug(prisma, lotSlug) : undefined;
  const rows = await prisma.mobileRecipe.findMany({
    where: { state: "published", ...(lotId ? { lotId } : {}) },
    orderBy: { publishedAt: "desc" },
    take: 80,
  });
  // A private account's recipes are for its followers.
  const visible = await activityVisibleTo(prisma, viewerId, rows.map((r) => r.accountId));
  const shown = rows.filter((r) => visible.has(r.accountId)).slice(0, 50);
  return withLikes(prisma, await present(prisma, shown as RecipeRow[], viewerId), viewerId);
}

/**
 * One recipe by its id, for opening it from a profile or a feed. The owner sees it in any
 * state; everyone else only when it is published, still up, and its author's activity is theirs to see.
 */
export async function recipeById(prisma: PrismaClient, id: string, viewerId: string | null): Promise<MobileRecipe> {
  const row = await prisma.mobileRecipe.findUnique({ where: { id } });
  if (!row || row.state === "deleted") throw ApiError.unprocessable("recipe_not_found");
  if (row.accountId !== viewerId) {
    if (row.state !== "published") throw ApiError.unprocessable("recipe_not_found");
    const removed = await prisma.mobileReport.findFirst({ where: { targetType: "recipe", targetId: row.id, status: "removed" }, select: { id: true } });
    if (removed) throw ApiError.unprocessable("recipe_not_found");
    // A private account's recipes are for its followers.
    const visible = await activityVisibleTo(prisma, viewerId, [row.accountId]);
    if (!visible.has(row.accountId)) throw ApiError.unprocessable("recipe_not_found");
  }
  const [mapped] = await withLikes(prisma, await present(prisma, [row as RecipeRow], viewerId), viewerId);
  return mapped;
}

/** Create, or edit by clientId (bumps version). `publish` also publishes a draft. */
export async function saveRecipe(prisma: PrismaClient, accountId: string, input: RecipeUpsert): Promise<MobileRecipe> {
  const lotId = input.lotSlug ? await lotIdForSlug(prisma, input.lotSlug) : null;
  const steps = input.steps.map((s) => ({
    kind: s.kind, addedWaterGrams: s.addedWaterGrams ?? null, seconds: s.seconds ?? null, note: s.note.trim(),
    pourStyle: s.pourStyle ?? null, pourSpeed: s.pourSpeed ?? null,
    tempC: s.tempC ?? null, addition: s.addition ?? null, additionTemp: s.additionTemp ?? null,
  }));
  const fields = {
    lotId,
    title: input.title.trim(),
    methodCode: input.methodCode,
    temperature: input.temperature,
    doseGrams: input.doseGrams ?? null,
    hotWaterGrams: input.hotWaterGrams ?? null,
    iceGrams: input.iceGrams ?? null,
    yieldGrams: input.yieldGrams ?? null,
    waterTempC: input.waterTempC ?? null,
    grinder: input.grinder.trim(),
    grindSetting: input.grindSetting.trim(),
    grinderModel: input.grinderModel?.trim() || null,
    grindLevel: input.grindLevel ?? null,
    grindMicrons: input.grindMicrons ?? null,
    brewer: input.brewer.trim(),
    filterType: input.filterType ?? null,
    roastLevel: input.roastLevel ?? null,
    restDays: input.restDays ?? null,
    waterType: input.waterType ?? null,
    waterBrand: input.waterBrand.trim(),
    waterTdsPpm: input.waterTdsPpm ?? null,
    beverageTds: input.beverageTds ?? null,
    // Milk only makes sense on espresso drinks.
    milkDrink: input.methodCode === "ESPRESSO" ? input.milkDrink ?? null : null,
    milkType: input.methodCode === "ESPRESSO" && input.milkDrink ? input.milkType ?? null : null,
    milkGrams: input.methodCode === "ESPRESSO" && input.milkDrink ? input.milkGrams ?? null : null,
    notes: input.notes.trim(),
    steps,
  };
  const problems = validateRecipe(fields);

  const existing = await prisma.mobileRecipe.findUnique({
    where: { accountId_clientId: { accountId, clientId: input.clientId } },
  });

  let row;
  if (!existing) {
    let source: { sourceId: string; sourceVersion: number } | null = null;
    if (input.sourceId) {
      const original = await prisma.mobileRecipe.findUnique({ where: { id: input.sourceId } });
      const visible = original && (original.state === "published" || original.accountId === accountId);
      if (!visible) throw ApiError.unprocessable("source_not_found");
      source = { sourceId: original.id, sourceVersion: original.version };
    }
    if (input.publish && problems.length) throw notPublishable(problems);
    row = await prisma.mobileRecipe.create({
      data: {
        accountId, clientId: input.clientId, ...fields, ...(source ?? {}),
        state: input.publish ? "published" : "draft",
        publishedAt: input.publish ? new Date() : null,
      },
    });
  } else {
    const from = existing.state as RecipeState;
    if (from === "deleted") throw ApiError.conflict("recipe_deleted");
    const publishing = input.publish && canTransition(from, "published");
    if (publishing) await assertNotTakenDown(prisma, existing.id);
    // A published recipe must stay valid; drafts may be saved incomplete.
    if ((publishing || from === "published") && problems.length) throw notPublishable(problems);
    row = await prisma.mobileRecipe.update({
      where: { id: existing.id },
      data: {
        ...fields,
        version: { increment: 1 },
        revision: { increment: 1 },
        ...(publishing ? { state: "published", publishedAt: new Date() } : {}),
      },
    });
  }
  if (row.state === "published") await award(prisma, accountId, "recipe", row.id);
  const [mapped] = await present(prisma, [row as RecipeRow], accountId);
  return mapped;
}

/** A recipe an admin removed after a report stays down; its author can't re-publish it. */
async function assertNotTakenDown(prisma: PrismaClient, id: string): Promise<void> {
  const removed = await prisma.mobileReport.findFirst({ where: { targetType: "recipe", targetId: id, status: "removed" }, select: { id: true } });
  if (removed) throw ApiError.conflict("recipe_removed");
}

export async function changeRecipeState(
  prisma: PrismaClient, accountId: string, id: string, to: RecipeState,
): Promise<MobileRecipe> {
  const existing = await prisma.mobileRecipe.findUnique({ where: { id } });
  // Someone else's recipe reads as missing, never as forbidden.
  if (!existing || existing.accountId !== accountId) throw ApiError.unprocessable("recipe_not_found");
  if (!canTransition(existing.state as RecipeState, to)) throw ApiError.conflict("invalid_transition");
  if (to === "published") {
    await assertNotTakenDown(prisma, id);
    const problems = validateRecipe({
      ...existing, steps: normalizeSteps(existing.steps),
    });
    if (problems.length) throw notPublishable(problems);
  }
  const row = await prisma.mobileRecipe.update({
    where: { id },
    data: {
      state: to,
      revision: { increment: 1 },
      ...(to === "published" ? { publishedAt: new Date() } : {}),
    },
  });
  if (to === "published") await award(prisma, accountId, "recipe", id);
  if (to === "deleted") await revoke(prisma, accountId, "recipe", id);
  const [mapped] = await present(prisma, [row as RecipeRow], accountId);
  return mapped;
}

/** Published recipes written by founders, most liked first. */
export async function founderRecipes(prisma: PrismaClient, viewerId: string | null, limit = 30): Promise<MobileRecipe[]> {
  const founders = await prisma.mobileProfile.findMany({ where: { founderNumber: { not: null } }, select: { accountId: true } });
  if (founders.length === 0) return [];
  const rows = await prisma.mobileRecipe.findMany({
    where: { state: "published", accountId: { in: founders.map((f) => f.accountId) } },
    orderBy: { publishedAt: "desc" },
    take: 120,
  });
  const visible = await activityVisibleTo(prisma, viewerId, rows.map((r) => r.accountId));
  const shown = await withLikes(prisma, await present(prisma, rows.filter((r) => visible.has(r.accountId)) as RecipeRow[], viewerId), viewerId);
  return shown.sort((a, b) => (b.likeCount ?? 0) + (b.brewedCount ?? 0) - ((a.likeCount ?? 0) + (a.brewedCount ?? 0))).slice(0, limit);
}

// MARK: Sharing by code

/** Letters and digits that can't be mistaken for one another when read aloud or typed. */
const SHARE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const SHARE_CODE_LENGTH = 6;

export function newShareCode(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < SHARE_CODE_LENGTH; i++) code += SHARE_ALPHABET[Math.floor(random() * SHARE_ALPHABET.length)];
  return code;
}

/** What someone typed or pasted, as a code: upper-cased, spaces and dashes dropped; null when it can't be one. */
export function normalizeShareCode(raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== SHARE_CODE_LENGTH || [...code].some((c) => !SHARE_ALPHABET.includes(c))) return null;
  return code;
}

export const shareUrl = (code: string) => `https://bunnlist.com/r/${code}`;

/** The owner's code for one of their recipes, made on first ask and the same ever after. */
export async function shareRecipe(prisma: PrismaClient, accountId: string, id: string): Promise<{ code: string; url: string }> {
  const existing = await prisma.mobileRecipe.findUnique({ where: { id }, select: { accountId: true, state: true, shareCode: true } });
  if (!existing || existing.accountId !== accountId || existing.state === "deleted") throw ApiError.unprocessable("recipe_not_found");
  if (existing.shareCode) return { code: existing.shareCode, url: shareUrl(existing.shareCode) };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newShareCode();
    try {
      // Only fills an empty code, so two asks at once end with the same one.
      const done = await prisma.mobileRecipe.updateMany({ where: { id, shareCode: null }, data: { shareCode: code } });
      if (done.count === 0) {
        const now = await prisma.mobileRecipe.findUnique({ where: { id }, select: { shareCode: true } });
        if (now?.shareCode) return { code: now.shareCode, url: shareUrl(now.shareCode) };
      } else return { code, url: shareUrl(code) };
    } catch (e) {
      // Another recipe already has this code: draw again.
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
  }
  throw ApiError.conflict("share_code_unavailable");
}

/** The recipe a code opens: any state but deleted or taken down, since its owner chose to share it. */
export async function recipeByShareCode(prisma: PrismaClient, rawCode: string, viewerId: string | null): Promise<MobileRecipe> {
  const code = normalizeShareCode(rawCode);
  if (!code) throw ApiError.unprocessable("recipe_not_found");
  const row = await prisma.mobileRecipe.findUnique({ where: { shareCode: code } });
  if (!row || row.state === "deleted") throw ApiError.unprocessable("recipe_not_found");
  const removed = await prisma.mobileReport.findFirst({ where: { targetType: "recipe", targetId: row.id, status: "removed" }, select: { id: true } });
  if (removed) throw ApiError.unprocessable("recipe_not_found");
  const [mapped] = await present(prisma, [row as RecipeRow], viewerId);
  return mapped;
}
