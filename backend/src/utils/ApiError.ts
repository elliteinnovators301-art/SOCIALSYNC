import { ERROR_CODES, HTTP_STATUS, type ErrorCode } from "../constants/httpStatus";

export interface ErrorDetailItem {
  field?: string;
  message: string;
}

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode | string;
  public readonly errors: ErrorDetailItem[];
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    message: string,
    code: ErrorCode | string = ERROR_CODES.BAD_REQUEST,
    errors: ErrorDetailItem[] = [],
    isOperational = true
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace?.(this, this.constructor);
  }

  static badRequest(
    message: string,
    code: ErrorCode | string = ERROR_CODES.BAD_REQUEST,
    errors: ErrorDetailItem[] = []
  ): ApiError {
    return new ApiError(HTTP_STATUS.BAD_REQUEST, message, code, errors);
  }

  static forbidden(
    message = "Forbidden",
    code: ErrorCode | string = ERROR_CODES.CORS_ORIGIN_DENIED
  ): ApiError {
    return new ApiError(HTTP_STATUS.FORBIDDEN, message, code);
  }

  static notFound(message = "Resource not found"): ApiError {
    return new ApiError(HTTP_STATUS.NOT_FOUND, message, ERROR_CODES.NOT_FOUND);
  }

  static conflict(
    message: string,
    code: ErrorCode | string = ERROR_CODES.DUPLICATE_KEY,
    errors: ErrorDetailItem[] = []
  ): ApiError {
    return new ApiError(HTTP_STATUS.CONFLICT, message, code, errors);
  }

  static internal(message = "Internal server error"): ApiError {
    return new ApiError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message,
      ERROR_CODES.INTERNAL_SERVER_ERROR,
      [],
      false
    );
  }
}
