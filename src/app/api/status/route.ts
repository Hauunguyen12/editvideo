import { NextRequest } from "next/server";
import { guard, error } from "@/server/local";
import buildState from "../../../../scripts/build-state.cjs";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try {
    guard(request);
    return Response.json(
      {
        stale:
          process.env.NODE_ENV === "production" &&
          process.env.NEXT_PUBLIC_VIBE_BUILD_FINGERPRINT !==
            buildState.fingerprint(process.cwd()),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return error(e);
  }
}
