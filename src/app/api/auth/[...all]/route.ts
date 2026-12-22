import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";
import { getClientIp } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { enforceRateLimit } from "@/server/services/rate-limit-service";

const handler = toNextJsHandler(auth);

export async function GET(request: Request) {
  return handler.GET(request);
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    await enforceRateLimit(`auth:${ip}`, 30, 60);
    return await handler.POST(request);
  } catch (err) {
    return jsonError(err);
  }
}
