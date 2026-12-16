import { RequestHandler, Router } from 'express';
import { ValidationError } from '../errors';
import { LeaveRequestService } from '../services/leaveRequest.service';

function parsePlainObjectBody(rawBody: unknown): Record<string, unknown> {
  if (rawBody === undefined) {
    return {};
  }
  if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ValidationError(
      'INVALID_REQUEST_BODY',
      'Request body must be a JSON object.',
    );
  }
  return rawBody as Record<string, unknown>;
}

export function createLeaveRequestRouter(
  service: LeaveRequestService,
  actorContext: RequestHandler,
): Router {
  const router = Router();

  router.post('/leave-requests/:id/reject', actorContext, async (req, res, next) => {
    try {
      const body = parsePlainObjectBody(req.body);
      const rawId = req.params.id;
      const requestId = Array.isArray(rawId) ? rawId[0] : rawId;
      const result = await service.rejectLeaveRequest(
        req.actor!,
        requestId,
        body.comment,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
