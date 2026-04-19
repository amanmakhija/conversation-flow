import { Request, Response, NextFunction } from "express";
import { Error as MongooseError } from "mongoose";
import logger from "../utils/logger";
import AppError, { ProgrammingError } from "../utils/AppError";
import { ErrorCode } from "../types";

interface MongoServerError extends Error {
  code?: number;
  keyValue?: Record<string, unknown>;
}

function handleCastError(err: MongooseError.CastError): AppError {
  return new AppError(
    `Invalid value for field "${err.path}".`,
    400,
    ErrorCode.INVALID_ID,
  );
}

function handleValidationError(err: MongooseError.ValidationError): AppError {
  const messages = Object.values(err.errors).map((e) => e.message);
  return new AppError(messages.join(". "), 400, ErrorCode.VALIDATION_ERROR);
}

function handleDuplicateKeyError(err: MongoServerError): AppError {
  const field = Object.keys(err.keyValue ?? {})[0] ?? "field";
  return new AppError(
    `Duplicate value for "${field}". Please use a unique value.`,
    409,
    ErrorCode.DUPLICATE_KEY,
  );
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  let error: AppError;

  if (err instanceof AppError) {
    error = err;
  } else if (err instanceof MongooseError.CastError) {
    error = handleCastError(err);
  } else if (err instanceof MongooseError.ValidationError) {
    error = handleValidationError(err);
  } else if ((err as MongoServerError).code === 11000) {
    error = handleDuplicateKeyError(err as MongoServerError);
  } else {
    // Unknown / programming error — wrap without exposing details
    error = new ProgrammingError(err.message || "Internal server error");
  }

  if (!error.isOperational) {
    logger.error("Unexpected error", {
      error: error.message,
      stack: error.stack,
      url: req.originalUrl,
      method: req.method,
    });
  }

  res.status(error.statusCode).json({
    status: error.status,
    code: error.code,
    message: error.isOperational
      ? error.message
      : "Something went wrong. Please try again later.",
    ...(process.env.NODE_ENV === "development" && !error.isOperational
      ? { stack: error.stack }
      : {}),
  });
}
