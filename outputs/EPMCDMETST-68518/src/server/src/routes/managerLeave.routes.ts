import { RequestHandler, Router } from 'express';
import { ValidationError } from '../errors';
import { LeaveRequestService } from '../services/leaveRequest.service';

export function createManagerLeaveRouter(
  service: LeaveRequestService,
  actorContext: RequestHandler,
): Router {
  const router = Router();

  router.get('/manager/leave-requests', actorContext, async (req, res, next) => {
    try {
      const rawStatus = req.query.status;
      if (Array.isArray(rawStatus)) {
        throw new ValidationError(
          'INVALID_STATUS_FILTER',
          'Duplicate status query parameter is not allowed.',
        );
      }
      const statusFilter = typeof rawStatus === 'string' && rawStatus.length > 0 ? rawStatus : 'Pending';
      const requests = await service.listPendingForManager(req.actor!, statusFilter);
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
