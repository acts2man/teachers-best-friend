import { z } from "zod";
import { HttpError, apiError, owningTeacherId, readWorkspace } from "@/lib/teacher-server";
import type { Workspace } from "@/lib/teacher-types";

const query = z.object({
  framework: z.string().min(1).max(100),
  grade: z.string().regex(/^\d{1,2}$/).transform(Number),
});

/**
 * One framework and grade of the shared standards library, for a screen showing
 * a grade the classroom does not use yet (lib/shared-standards.ts). Read through
 * readWorkspace so a standard has exactly the shape it has in the workspace.
 */
export async function GET(request: Request) {
  try {
    const id = await owningTeacherId();
    const asked = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!asked.success) throw new HttpError(400, "Choose a framework and a grade.");
    const { framework, grade } = asked.data;
    const saved = await readWorkspace(id);
    return Response.json(
      {
        standards: ((saved?.data as Workspace | undefined)?.sharedStandards ?? []).filter(
          (s) => s.framework === framework && s.grade === grade,
        ),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
