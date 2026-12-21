import { runPoll } from "@/lib/pipeline";

function isAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

export async function POST(req: Request) {
  if (!isAuthorized(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const summary = await runPoll();
  return Response.json(summary);
}

export async function GET(req: Request) {
  return POST(req);
}