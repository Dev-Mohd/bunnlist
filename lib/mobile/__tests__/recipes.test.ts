import { describe, it, expect } from "vitest";
import { validateRecipe, RecipeUpsert, normalizeSteps, mapRecipe } from "../recipes";

const v60 = {
  title: "صباحية",
  methodCode: "V60",
  hotWaterGrams: 250,
  grindLevel: "mediumFine",
  steps: [
    { kind: "bloom" as const, addedWaterGrams: 50 },
    { kind: "pour" as const, addedWaterGrams: 100 },
    { kind: "pour" as const, addedWaterGrams: 100 },
    { kind: "serve" as const },
  ],
};

describe("validateRecipe", () => {
  it("accepts a pour-over whose pours add up to the hot water", () => {
    expect(validateRecipe(v60)).toEqual([]);
  });
  it("allows 1g of rounding between pours and hot water", () => {
    expect(validateRecipe({ ...v60, hotWaterGrams: 251 })).toEqual([]);
    expect(validateRecipe({ ...v60, hotWaterGrams: 252 })).toEqual(["pourSumDoesNotMatchHotWater"]);
  });
  it("requires a title and hot water for non-espresso", () => {
    expect(validateRecipe({ ...v60, title: "  ", hotWaterGrams: null })).toEqual(["missingTitle", "missingHotWater"]);
  });
  it("rejects water on a non-pour step and zero pours", () => {
    const steps = [{ kind: "swirl" as const, addedWaterGrams: 10 }, { kind: "pour" as const, addedWaterGrams: 0 }];
    expect(validateRecipe({ ...v60, steps })).toEqual([
      "waterOnNonPourStep", "negativeOrZeroWater", "pourSumDoesNotMatchHotWater",
    ]);
  });
  it("espresso needs dose and yield but no pour matching", () => {
    expect(validateRecipe({ title: "شوت", methodCode: "ESPRESSO", grindSetting: "12", steps: [] }))
      .toEqual(["missingEspressoDose", "missingEspressoYield"]);
    expect(validateRecipe({ title: "شوت", methodCode: "ESPRESSO", doseGrams: 18, yieldGrams: 36, grindSetting: "12", steps: [] }))
      .toEqual([]);
  });
  it("requires a grind and, for non-espresso, at least one step", () => {
    expect(validateRecipe({ ...v60, grindLevel: null })).toEqual(["missingGrind"]);
    expect(validateRecipe({ ...v60, grindLevel: null, grindSetting: "24 كليك" })).toEqual([]);
    expect(validateRecipe({ ...v60, steps: [] })).toEqual(["pourSumDoesNotMatchHotWater", "missingSteps"]);
  });
});

describe("RecipeUpsert", () => {
  it("accepts a minimal draft and fills defaults", () => {
    const r = RecipeUpsert.parse({ clientId: "c1", methodCode: "V60" });
    expect(r.title).toBe("");
    expect(r.temperature).toBe("hot");
    expect(r.steps).toEqual([]);
    expect(r.publish).toBe(false);
  });
  it("accepts the competition-sheet fields and new step kinds", () => {
    const r = RecipeUpsert.parse({
      clientId: "c", methodCode: "V60", grinderModel: "comandante-c40", grindLevel: "mediumFine", grindMicrons: 720,
      brewer: "V60 02", filterType: "abaca", roastLevel: "light", restDays: 14,
      steps: [{ kind: "stir" }, { kind: "pour", addedWaterGrams: 50, pourStyle: "circular", pourSpeed: "slow" }, { kind: "press" }],
    });
    expect(r.steps[1].pourStyle).toBe("circular");
    expect(r.brewer).toBe("V60 02");
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", grindLevel: "powder" }).success).toBe(false);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", restDays: -1 }).success).toBe(false);
  });

  it("accepts water, result and milk fields within sane bounds", () => {
    const r = RecipeUpsert.parse({
      clientId: "c", methodCode: "ESPRESSO", waterType: "mineralRecipe", waterTdsPpm: 90, beverageTds: 9.5,
      milkDrink: "flatWhite", milkType: "oat", milkGrams: 120,
    });
    expect(r.milkDrink).toBe("flatWhite");
    expect(r.waterBrand).toBe("");
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", waterTdsPpm: -5 }).success).toBe(false);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", milkDrink: "mocha" }).success).toBe(false);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", beverageTds: 0 }).success).toBe(false);
  });

  it("rejects bad methods, step kinds, temperatures and too many steps", () => {
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "MOKA" }).success).toBe(false);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", steps: [{ kind: "drip" }] }).success).toBe(false);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", waterTempC: 120 }).success).toBe(false);
    const many = Array.from({ length: 21 }, () => ({ kind: "pour", addedWaterGrams: 10 }));
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", steps: many }).success).toBe(false);
  });
});

describe("normalizeSteps", () => {
  it("drops malformed stored steps and fills nulls", () => {
    expect(normalizeSteps([{ kind: "pour", addedWaterGrams: 50 }, { kind: "nope" }, "x"])).toEqual([
      { kind: "pour", addedWaterGrams: 50, seconds: null, note: "", pourStyle: null, pourSpeed: null,
        tempC: null, addition: null, additionTemp: null },
    ]);
    expect(normalizeSteps(null)).toEqual([]);
  });

  it("keeps a pour's own temperature and ice or dilution additions", () => {
    expect(normalizeSteps([
      { kind: "pour", addedWaterGrams: 100, tempC: 88 },
      { kind: "serve", addedWaterGrams: 20, addition: "dilute", additionTemp: "room" },
    ])).toEqual([
      { kind: "pour", addedWaterGrams: 100, seconds: null, note: "", pourStyle: null, pourSpeed: null, tempC: 88, addition: null, additionTemp: null },
      { kind: "serve", addedWaterGrams: 20, seconds: null, note: "", pourStyle: null, pourSpeed: null, tempC: null, addition: "dilute", additionTemp: "room" },
    ]);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", steps: [{ kind: "pour", tempC: 120 }] }).success).toBe(false);
    expect(RecipeUpsert.safeParse({ clientId: "c", methodCode: "V60", steps: [{ kind: "serve", addition: "milk" }] }).success).toBe(false);
    const base = { title: "t", methodCode: "V60", doseGrams: 15, hotWaterGrams: 100, grindLevel: "medium" };
    expect(validateRecipe({ ...base, steps: [{ kind: "pour", addedWaterGrams: 100 }, { kind: "serve", addedWaterGrams: 20, addition: "dilute" }] }))
      .not.toContain("waterOnNonPourStep");
    expect(validateRecipe({ ...base, steps: [{ kind: "pour", addedWaterGrams: 100 }, { kind: "serve", addedWaterGrams: 20 }] }))
      .toContain("waterOnNonPourStep");
  });
});

describe("mapRecipe", () => {
  it("marks ownership and never exposes the account id", () => {
    const row = {
      id: "r1", accountId: "a1", clientId: "c1", lotId: null, title: "t", methodCode: "V60", temperature: "iced",
      doseGrams: 15, hotWaterGrams: 150, iceGrams: 100, yieldGrams: null, waterTempC: 94, grinder: "", grindSetting: "",
      grinderModel: null, grindLevel: "medium", grindMicrons: null, brewer: "", filterType: null, roastLevel: "light", restDays: 10,
      waterType: "bottled", waterBrand: "نوفا", waterTdsPpm: 110, beverageTds: 1.35, milkDrink: null, milkType: null, milkGrams: null,
      notes: "", steps: [], sourceId: null, sourceVersion: null, version: 2, state: "published",
      publishedAt: new Date("2026-10-24T00:00:00Z"), updatedAt: new Date("2026-10-24T01:00:00Z"),
    };
    const mine = mapRecipe(row, "a1", null, "محمد");
    expect(mine.isMine).toBe(true);
    expect(mine.temperature).toBe("iced");
    expect(mine).not.toHaveProperty("accountId");
    expect(mapRecipe(row, "a2", null, "محمد").isMine).toBe(false);
    expect(mapRecipe(row, null, null, "محمد").isMine).toBe(false);
  });
});

import { newShareCode, normalizeShareCode, shareRecipe, recipeByShareCode, recipeById, SHARE_CODE_LENGTH } from "../recipes";

describe("share codes", () => {
  it("draws six unambiguous characters", () => {
    for (let i = 0; i < 50; i++) expect(newShareCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(newShareCode(() => 0)).toBe("A".repeat(SHARE_CODE_LENGTH));
  });
  it("reads a typed code whatever its case or spacing", () => {
    expect(normalizeShareCode(" ab-cd 23 ")).toBe("ABCD23");
    expect(normalizeShareCode("ABC")).toBeNull();
    expect(normalizeShareCode("ABCDE0")).toBeNull(); // no zero in the alphabet
    expect(normalizeShareCode("ABCDEFG")).toBeNull();
  });
  it("gives the owner the same code each time and hides other people's recipes", async () => {
    const row = { accountId: "me", state: "draft", shareCode: null as string | null };
    const prisma = {
      mobileRecipe: {
        findUnique: async () => row,
        updateMany: async ({ data }: { data: { shareCode: string } }) => { row.shareCode = data.shareCode; return { count: 1 }; },
      },
    } as never;
    const first = await shareRecipe(prisma, "me", "r1");
    expect(first.url).toBe(`https://bunnlist.com/r/${first.code}`);
    expect((await shareRecipe(prisma, "me", "r1")).code).toBe(first.code);
    await expect(shareRecipe(prisma, "someone-else", "r1")).rejects.toMatchObject({ reason: "recipe_not_found" });
  });
  it("draws again when a code is taken", async () => {
    let calls = 0;
    const prisma = {
      mobileRecipe: {
        findUnique: async () => ({ accountId: "me", state: "published", shareCode: null }),
        updateMany: async () => { if (calls++ === 0) throw Object.assign(new Error("dup"), { code: "P2002" }); return { count: 1 }; },
      },
    } as never;
    expect((await shareRecipe(prisma, "me", "r1")).code).toHaveLength(6);
    expect(calls).toBe(2);
  });
  it("a bad or deleted code reads as missing", async () => {
    const prisma = { mobileRecipe: { findUnique: async () => ({ id: "r", state: "deleted" }) } } as never;
    await expect(recipeByShareCode(prisma, "nope", null)).rejects.toMatchObject({ reason: "recipe_not_found" });
    await expect(recipeByShareCode(prisma, "ABCD23", null)).rejects.toMatchObject({ reason: "recipe_not_found" });
  });
});

describe("opening a recipe by its id", () => {
  it("hides what is missing, deleted, someone else's draft, or taken down", async () => {
    const lookup = (row: unknown, removed: unknown = null) => ({
      mobileRecipe: { findUnique: async () => row }, mobileReport: { findFirst: async () => removed },
    }) as never;
    await expect(recipeById(lookup(null), "r", null)).rejects.toMatchObject({ reason: "recipe_not_found" });
    await expect(recipeById(lookup({ id: "r", accountId: "a", state: "deleted" }), "r", "a")).rejects.toMatchObject({ reason: "recipe_not_found" });
    await expect(recipeById(lookup({ id: "r", accountId: "a", state: "draft" }), "r", "b")).rejects.toMatchObject({ reason: "recipe_not_found" });
    await expect(recipeById(lookup({ id: "r", accountId: "a", state: "published" }, { id: "rep" }), "r", "b")).rejects.toMatchObject({ reason: "recipe_not_found" });
  });
});
