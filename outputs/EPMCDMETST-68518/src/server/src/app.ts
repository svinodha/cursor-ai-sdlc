import express, { Express } from 'express';
import { createActorContextMiddleware } from './middleware/actorContext';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { IClock, ILeaveRepository, systemClock } from './repositories/leave.repository';
import { createEmployeeLeaveRouter } from './routes/employeeLeave.routes';
import { createHealthRouter } from './routes/health.routes';
import { createLeaveRequestRouter } from './routes/leaveRequest.routes';
import { createManagerLeaveRouter } from './routes/managerLeave.routes';
import { createUsersRouter } from './routes/users.routes';
import { LeaveRequestService } from './services/leaveRequest.service';

export interface AppDependencies {
  repository: ILeaveRepository;
  clock?: IClock;
}

export function createApp({ repository, clock = systemClock }: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(express.json({ limit: '16kb' }));
  app.use(requestLogger);

  const service = new LeaveRequestService(repository, clock);
  const actorContext = createActorContextMiddleware(repository);

  app.use('/api', createHealthRouter());
  app.use('/api', createUsersRouter(service));
  app.use('/api', createManagerLeaveRouter(service, actorContext));
  app.use('/api', createLeaveRequestRouter(service, actorContext));
  app.use('/api', createEmployeeLeaveRouter(service, actorContext));

  app.use(errorHandler);

  return app;
}
