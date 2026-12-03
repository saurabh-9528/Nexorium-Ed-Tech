import { NextResponse } from "next/server";
import { ZodError } from "zod";
import crypto from "node:crypto";

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "PAYMENT_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNPROCESSABLE_ENTITY"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details: unknown;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    details: unknown = null
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export function apiSuccess<T>(
  data: T,
  status = 200,
  pagination?: PaginationMeta,
  requestId: string = crypto.randomUUID()
): NextResponse {
  return NextResponse.json(
    {
      success: true,
      data,
      meta: {
        requestId,
        ...(pagination ? { pagination } : {}),
      },
    },
    { status }
  );
}

export function formatSafeError(
  error: unknown,
  requestId: string = crypto.randomUUID()
): {
  status: number;
  body: {
    success: false;
    error: {
      code: ApiErrorCode;
      message: string;
      details: unknown;
    };
    meta: { requestId: string };
  };
} {
  if (error instanceof ApiError) {
    return {
      status: error.statusCode,
      body: {
        success: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
        meta: { requestId },
      },
    };
  }

  if (error instanceof ZodError) {
    return {
      status: 400,
      body: {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          details: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        meta: { requestId },
      },
    };
  }

  // Never leak raw Error messages, SQL errors, or stack traces to clients.
  return {
    status: 500,
    body: {
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred. Please try again later.",
        details: null,
      },
      meta: { requestId },
    },
  };
}

export function handleApiError(
  error: unknown,
  requestId: string = crypto.randomUUID()
): NextResponse {
  const formatted = formatSafeError(error, requestId);
  if (formatted.status >= 500) {
    console.error(`[API_ERROR][${requestId}]`, error);
  }
  return NextResponse.json(formatted.body, { status: formatted.status });
}
