import { NextFunction, Request, Response } from 'express';
import { User } from '../../../shared/types';
import { UnauthorizedError } from '../errors';
import { ILeaveRepository } from '../repositories/leave.repository';

declare global {
  namespace Express {
    interface Request {
      actor?: User;
    }
  }
}

export function createActorContextMiddleware(repository: ILeaveRepository) {
  return async function actorContext(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const rawHeader = req.header('X-User-Id');
      const userId = rawHeader?.trim();
      if (!userId) {
        throw new UnauthorizedError(
          'ACTOR_REQUIRED',
          'Missing X-User-Id header. Please select an active user.',
        );
      }

      const user = await repository.findUserById(userId);
      if (!user) {
        throw new UnauthorizedError(
          'ACTOR_NOT_FOUND',
          `Unknown user '${userId}' in X-User-Id header.`,
        );
      }

      req.actor = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
