import { Router } from 'express';
import { LeaveRequestService } from '../services/leaveRequest.service';

export function createUsersRouter(service: LeaveRequestService): Router {
  const router = Router();
  router.get('/users', async (_req, res, next) => {
    try {
      const users = await service.listUsers();
      res.json({ users });
    } catch (err) {
      next(err);
    }
  });
  return router;
}
