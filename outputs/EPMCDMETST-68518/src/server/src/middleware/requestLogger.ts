import { NextFunction, Request, Response } from 'express';

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  res.on('finish', () => {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    const entry = {
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl,
      actorId: req.actor?.id ?? null,
      statusCode: res.statusCode,
      durationMs: Date.now() - start,
    };
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  });
  next();
}
