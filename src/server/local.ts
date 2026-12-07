import { NextRequest } from "next/server";
export function guard(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!host) throw new Error("Missing local host");
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`)
    throw new Error("Cross-origin request blocked");
  const hostname = new URL(`http://${host}`).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname))
    throw new Error("Local access only");
}
export const error = (e: unknown) =>
  Response.json(
    { error: e instanceof Error ? e.message : "Request failed" },
    { status: 400 },
  );
