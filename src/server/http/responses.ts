import { NextResponse } from "next/server";
import { ZodError } from "zod/v4";
import { toErrorPayload } from "../services/errors";

export function jsonError(err: unknown): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
          next_step: "Fix the request payload and retry.",
        },
      },
      { status: 400 }
    );
  }
  const payload = toErrorPayload(err);
  return NextResponse.json(
    {
      error: {
        code: payload.code,
        message: payload.message,
        next_step: payload.next_step,
        ...(payload.details ? { details: payload.details } : {}),
      },
    },
    { status: payload.httpStatus }
  );
}
