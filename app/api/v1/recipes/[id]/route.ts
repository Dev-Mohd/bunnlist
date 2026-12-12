import { prisma } from "@/lib/prisma";
import { authenticate } from "@/lib/mobile/authGuard";
import { requireAccessSecret } from "@/lib/mobile/deps";
import { assertCanPost } from "@/lib/mobile/adminUsers";
import { handle, readJson } from "@/lib/mobile/respond";
import { parseBody } from "@/lib/mobile/schemas";
import { changeRecipeState, recipeById, RecipeStateChange } from "@/lib/mobile/recipes";

// GET /api/v1/recipes/[id] — one recipe, to open it from a profile or a feed. Public for
// published recipes; a valid bearer also shows the caller their own, and their like.
// PATCH /api/v1/recipes/[id] — publish / unpublish / delete one of the caller's
// recipes. Publishing is validated (422); invalid transitions are 409.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    const viewerId = req.headers.get("authorization")
      ? await authenticate(req, requireAccessSecret()).catch(() => null)
      : null;
    return { recipe: await recipeById(prisma, id, viewerId) };
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    const accountId = await authenticate(req, requireAccessSecret());
    const { state } = parseBody(RecipeStateChange, await readJson(req));
    // A suspended account can still unpublish or delete, not publish.
    if (state === "published") await assertCanPost(prisma, accountId);
    return changeRecipeState(prisma, accountId, id, state);
  });
}
