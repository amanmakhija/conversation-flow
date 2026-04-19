import { ErrorCode } from "../types";

/**
 * AppError: Structured operational error with HTTP status code.
 *
 * isOperational = true  → expected, user-facing error (expose message to client)
 * isOperational = false → programming bug (log fully, return generic message)
 */
class AppError extends Error {
  public readonly statusCode: number;
  public readonly status: string;
  public readonly code: ErrorCode;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode: number,
    code: ErrorCode = ErrorCode.INTERNAL_ERROR,
    isOperational = true,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
    this.code = code;
    this.isOperational = isOperational;

    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * ProgrammingError: Unexpected internal error (a bug).
 * Sets isOperational = false so the global handler logs fully
 * but only returns a generic message to the client.
 */
export class ProgrammingError extends AppError {
  constructor(message: string) {
    super(message, 500, ErrorCode.INTERNAL_ERROR, false);
    this.name = "ProgrammingError";
  }
}

export default AppError;
