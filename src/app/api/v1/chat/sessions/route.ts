import { NextResponse } from "next/server";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import {
  getChatSessionMessages,
  listChatSessions,
} from "@/server/services/chat-service";

export async function GET(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId");
    if (sessionId) {
      const messages = await getChatSessionMessages(authCtx.userId, sessionId);
      return NextResponse.json({ messages });
    }
    const sessions = await listChatSessions(authCtx.userId);
    return NextResponse.json({ sessions });
  } catch (err) {
    return jsonError(err);
  }
}
