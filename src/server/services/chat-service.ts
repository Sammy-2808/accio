import { randomUUID } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { chatMessages, chatSessions } from "../db/schema";
import { inrToPaise, paiseToInr } from "../domain/pricing";
import { mergeSafetyConstraints } from "../domain/safety";
import type { Diet } from "../domain/types";

export interface ChatSessionState {
  id: string;
  userId: string;
  title: string;
  parsedDiet: Diet | null;
  parsedAllergens: string[];
  parsedBudgetPaise: number | null;
  parsedMaxEtaMinutes: number | null;
  pendingOverBudget: boolean;
  pendingHighValueConfirmationId: string | null;
  lastPreviewConfirmationId: string | null;
  lastPreviewTurn: number;
  turnCount: number;
}

function mapSession(row: typeof chatSessions.$inferSelect): ChatSessionState {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    parsedDiet: (row.parsedDiet as Diet | null) ?? null,
    parsedAllergens: row.parsedAllergens,
    parsedBudgetPaise: row.parsedBudgetPaise,
    parsedMaxEtaMinutes: row.parsedMaxEtaMinutes,
    pendingOverBudget: row.pendingOverBudget,
    pendingHighValueConfirmationId: row.pendingHighValueConfirmationId,
    lastPreviewConfirmationId: row.lastPreviewConfirmationId,
    lastPreviewTurn: row.lastPreviewTurn,
    turnCount: row.turnCount,
  };
}

export async function getOrCreateChatSession(
  userId: string,
  sessionId?: string
): Promise<ChatSessionState> {
  if (sessionId) {
    const existing = await db.query.chatSessions.findFirst({
      where: and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)),
    });
    if (existing) {
      return mapSession(existing);
    }
  }

  const newId = sessionId || `chat_${randomUUID()}`;
  const now = new Date();
  const [inserted] = await db
    .insert(chatSessions)
    .values({
      id: newId,
      userId,
      title: "Twiggy Genie",
      parsedDiet: null,
      parsedAllergens: [],
      parsedBudgetPaise: null,
      parsedMaxEtaMinutes: null,
      pendingOverBudget: false,
      pendingHighValueConfirmationId: null,
      lastPreviewConfirmationId: null,
      lastPreviewTurn: 0,
      turnCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: chatSessions.id })
    .returning();

  if (inserted) {
    return mapSession(inserted);
  }

  const existingAfter = await db.query.chatSessions.findFirst({
    where: and(eq(chatSessions.id, newId), eq(chatSessions.userId, userId)),
  });
  if (existingAfter) {
    return mapSession(existingAfter);
  }

  const fallbackId = `chat_${randomUUID()}`;
  const [fallback] = await db
    .insert(chatSessions)
    .values({
      id: fallbackId,
      userId,
      title: "Twiggy Genie",
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return mapSession(fallback);
}

export async function updateChatSessionConstraints(
  userId: string,
  sessionId: string,
  patch: {
    parsedDiet?: Diet;
    parsedAllergens?: string[];
    budgetInr?: number;
    maxEtaMinutes?: number;
    incrementTurn?: boolean;
    pendingOverBudget?: boolean;
    pendingHighValueConfirmationId?: string | null;
    lastPreviewConfirmationId?: string | null;
    lastPreviewTurn?: number;
    title?: string;
  }
): Promise<ChatSessionState> {
  const current = await getOrCreateChatSession(userId, sessionId);

  const merged = mergeSafetyConstraints(
    {
      diet: current.parsedDiet ?? "nonveg",
      allergens: current.parsedAllergens,
    },
    {
      diet: patch.parsedDiet,
      allergens: patch.parsedAllergens,
    }
  );

  const nextDiet: Diet | null =
    current.parsedDiet === null && !patch.parsedDiet ? null : merged.diet;

  const nextBudgetPaise =
    patch.budgetInr !== undefined ? inrToPaise(patch.budgetInr) : current.parsedBudgetPaise;

  const nextMaxEta =
    patch.maxEtaMinutes !== undefined ? patch.maxEtaMinutes : current.parsedMaxEtaMinutes;

  const nextTurnCount = patch.incrementTurn ? current.turnCount + 1 : current.turnCount;

  const [updated] = await db
    .update(chatSessions)
    .set({
      title: patch.title ?? current.title,
      parsedDiet: nextDiet,
      parsedAllergens: merged.allergens,
      parsedBudgetPaise: nextBudgetPaise,
      parsedMaxEtaMinutes: nextMaxEta,
      pendingOverBudget:
        patch.pendingOverBudget !== undefined
          ? patch.pendingOverBudget
          : current.pendingOverBudget,
      pendingHighValueConfirmationId:
        patch.pendingHighValueConfirmationId !== undefined
          ? patch.pendingHighValueConfirmationId
          : current.pendingHighValueConfirmationId,
      lastPreviewConfirmationId:
        patch.lastPreviewConfirmationId !== undefined
          ? patch.lastPreviewConfirmationId
          : current.lastPreviewConfirmationId,
      lastPreviewTurn:
        patch.lastPreviewTurn !== undefined ? patch.lastPreviewTurn : current.lastPreviewTurn,
      turnCount: nextTurnCount,
      updatedAt: new Date(),
    })
    .where(and(eq(chatSessions.id, current.id), eq(chatSessions.userId, userId)))
    .returning();

  return mapSession(updated);
}

export async function appendChatMessage(
  userId: string,
  sessionId: string,
  role: "user" | "assistant" | "system",
  parts: unknown[]
): Promise<void> {
  await db.insert(chatMessages).values({
    id: `msg_${randomUUID()}`,
    sessionId,
    userId,
    role,
    partsJson: parts,
    createdAt: new Date(),
  });
}

export async function listChatSessions(userId: string) {
  const rows = await db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.userId, userId))
    .orderBy(desc(chatSessions.updatedAt))
    .limit(20);
  return rows.map((r) => ({
    ...mapSession(r),
    parsedBudgetInr: r.parsedBudgetPaise ? paiseToInr(r.parsedBudgetPaise) : null,
  }));
}

export async function getChatSessionMessages(userId: string, sessionId: string) {
  const rows = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.userId, userId)))
    .orderBy(asc(chatMessages.createdAt));

  return rows.map((r) => ({
    id: r.id,
    role: r.role as "user" | "assistant" | "system",
    parts: Array.isArray(r.partsJson) ? r.partsJson : [],
    createdAt: r.createdAt.toISOString(),
  }));
}
