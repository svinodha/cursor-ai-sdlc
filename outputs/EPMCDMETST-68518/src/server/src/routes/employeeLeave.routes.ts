import { RequestHandler, Router } from 'express';
import { LeaveRequestService } from '../services/leaveRequest.service';

export function createEmployeeLeaveRouter(
  service: LeaveRequestService,
  actorContext: RequestHandler,
): Router {
  const router = Router();

  router.get('/employee/leave-history', actorContext, async (req, res, next) => {
    try {
      const history = await service.getEmployeeLeaveHistory(req.actor!);
      res.json(history);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
