import { NextFunction, Request, Response } from 'express';
import { ApiErrorResponse } from '../../../shared/types';
import { AppError } from '../errors';

interface BodyParserSyntaxError extends SyntaxError {
  status?: number;
  type?: string;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response<ApiErrorResponse>,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  const syntaxErr = err as BodyParserSyntaxError | undefined;
  if (
    syntaxErr instanceof SyntaxError &&
    (syntaxErr.status === 400 || syntaxErr.type === 'entity.parse.failed')
  ) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
    return;
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[server] Unexpected error:', err);
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred.',
    },
  });
}
