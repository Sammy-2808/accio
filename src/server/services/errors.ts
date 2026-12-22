export type ServiceErrorCode =
  | "PROFILE_NOT_FOUND"
  | "INVALID_CITY"
  | "RESTAURANT_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "DISH_NOT_FOUND"
  | "DIET_VIOLATION"
  | "ALLERGEN_MISSING"
  | "ALLERGEN_VIOLATION"
  | "CART_EMPTY"
  | "CART_ITEM_NOT_FOUND"
  | "CART_RESTAURANT_CONFLICT"
  | "OVER_BUDGET"
  | "CONFIRMATION_NOT_FOUND"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_INVALIDATED"
  | "CONFIRMATION_ALREADY_USED"
  | "CART_CHANGED_AFTER_PREVIEW"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "ORDER_NOT_FOUND"
  | "ORDER_CANNOT_CANCEL"
  | "RATE_LIMITED"
  | "UNAUTHORIZED"
  | "VALIDATION_ERROR";

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly nextStep: string;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    code: ServiceErrorCode;
    message: string;
    nextStep: string;
    httpStatus?: number;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "ServiceError";
    this.code = params.code;
    this.nextStep = params.nextStep;
    this.httpStatus = params.httpStatus ?? 400;
    this.details = params.details;
  }
}

export function toErrorPayload(err: unknown): {
  code: string;
  message: string;
  next_step: string;
  httpStatus: number;
  details?: Record<string, unknown>;
} {
  if (err instanceof ServiceError) {
    return {
      code: err.code,
      message: err.message,
      next_step: err.nextStep,
      httpStatus: err.httpStatus,
      details: err.details,
    };
  }
  return {
    code: "INTERNAL_ERROR",
    message: "An unexpected error occurred while processing the request.",
    next_step: "Retry the operation or check your input parameters.",
    httpStatus: 500,
  };
}
