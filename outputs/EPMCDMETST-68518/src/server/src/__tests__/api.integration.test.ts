import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { InMemoryLeaveRepository } from '../repositories/inMemoryLeave.repository';
import { IClock } from '../repositories/leave.repository';

const FIXED_ISO = '2026-12-16T12:00:00.000Z';
const fixedClock: IClock = {
  now: () => new Date(FIXED_ISO),
};

function makeTestApp() {
  const repository = new InMemoryLeaveRepository();
  const app = createApp({ repository, clock: fixedClock });
  return { app, repository };
}

describe('Leave Rejection API integration', () => {
  it('GET /api/health returns 200 ok with nosniff header', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('GET /api/users lists seeded personas', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(5);
    expect(res.body.users.find((u: { id: string }) => u.id === 'emp-1')?.managerName).toBe(
      'Alice Chen',
    );
  });

  it('returns 401 when X-User-Id is missing or unknown', async () => {
    const { app } = makeTestApp();
    const missing = await request(app).get('/api/manager/leave-requests');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('ACTOR_REQUIRED');

    const unknown = await request(app)
      .get('/api/manager/leave-requests')
      .set('X-User-Id', 'unknown-user');
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.code).toBe('ACTOR_NOT_FOUND');
  });

  it('GET /api/manager/leave-requests returns only Pending direct-report requests', async () => {
    const { app } = makeTestApp();
    const res = await request(app)
      .get('/api/manager/leave-requests')
      .set('X-User-Id', 'mgr-1');

    expect(res.status).toBe(200);
    expect(res.body.requests.map((r: { id: string }) => r.id)).toEqual(['lr-102', 'lr-101']);

    const invalidFilter = await request(app)
      .get('/api/manager/leave-requests?status=Unknown')
      .set('X-User-Id', 'mgr-1');
    expect(invalidFilter.status).toBe(400);
    expect(invalidFilter.body.error.code).toBe('INVALID_STATUS_FILTER');
  });

  it('POST /api/leave-requests/:id/reject happy path with comment, empty body, and balance invariance', async () => {
    const { app, repository } = makeTestApp();
    const balancesBefore = await repository.listLeaveBalancesByEmployeeId('emp-1');

    const res = await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'mgr-1')
      .send({ comment: '  High sprint load  ' });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Leave request for Carol Davis has been rejected.');
    expect(res.body.leaveRequest).toMatchObject({
      id: 'lr-101',
      status: 'Rejected',
      managerComment: 'High sprint load',
      rejectedBy: 'mgr-1',
      rejectedByName: 'Alice Chen',
      rejectedAt: FIXED_ISO,
    });

    const balancesAfter = await repository.listLeaveBalancesByEmployeeId('emp-1');
    expect(balancesAfter).toEqual(balancesBefore);

    // Empty body without Content-Type (F-5) succeeds and stores null comment
    const emptyBodyRes = await request(app)
      .post('/api/leave-requests/lr-102/reject')
      .set('X-User-Id', 'mgr-1');

    expect(emptyBodyRes.status).toBe(200);
    expect(emptyBodyRes.body.leaveRequest.managerComment).toBeNull();
  });

  it('POST /api/leave-requests/:id/reject rejects malformed JSON, JSON array [], non-string comment, and >500 chars with 400 (F-5)', async () => {
    const { app } = makeTestApp();

    const malformed = await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'mgr-1')
      .set('Content-Type', 'application/json')
      .send('{ bad json');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('INVALID_JSON');

    const arrayBody = await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'mgr-1')
      .set('Content-Type', 'application/json')
      .send('[]');
    expect(arrayBody.status).toBe(400);
    expect(arrayBody.body.error.code).toBe('INVALID_REQUEST_BODY');

    const nonString = await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'mgr-1')
      .send({ comment: 42 });
    expect(nonString.status).toBe(400);
    expect(nonString.body.error.code).toBe('INVALID_COMMENT_TYPE');

    const tooLong = await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'mgr-1')
      .send({ comment: 'z'.repeat(501) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe('COMMENT_TOO_LONG');
  });

  it('enforces 403 for employee and non-direct-report manager, 404 for unknown ID, and 409 for non-Pending', async () => {
    const { app } = makeTestApp();

    const byEmployee = await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'emp-1')
      .send({});
    expect(byEmployee.status).toBe(403);
    expect(byEmployee.body.error.code).toBe('FORBIDDEN_ROLE');

    const byOtherManager = await request(app)
      .post('/api/leave-requests/lr-201/reject')
      .set('X-User-Id', 'mgr-1')
      .send({});
    expect(byOtherManager.status).toBe(403);
    expect(byOtherManager.body.error.code).toBe('NOT_DIRECT_REPORT');

    const notFound = await request(app)
      .post('/api/leave-requests/lr-does-not-exist/reject')
      .set('X-User-Id', 'mgr-1')
      .send({});
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('LEAVE_REQUEST_NOT_FOUND');

    const alreadyApproved = await request(app)
      .post('/api/leave-requests/lr-103/reject')
      .set('X-User-Id', 'mgr-1')
      .send({});
    expect(alreadyApproved.status).toBe(409);
    expect(alreadyApproved.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(alreadyApproved.body.error.details).toEqual({
      leaveRequestId: 'lr-103',
      currentStatus: 'Approved',
    });
  });

  it('serializes concurrent double-reject calls so exactly one succeeds (200) and one conflicts (409)', async () => {
    const { app } = makeTestApp();

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/leave-requests/lr-101/reject')
        .set('X-User-Id', 'mgr-1')
        .send({ comment: 'First' }),
      request(app)
        .post('/api/leave-requests/lr-101/reject')
        .set('X-User-Id', 'mgr-1')
        .send({ comment: 'Second' }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
  });

  it('GET /api/employee/leave-history returns employee history & balances and forbids managers (F-3)', async () => {
    const { app } = makeTestApp();

    const asManager = await request(app)
      .get('/api/employee/leave-history')
      .set('X-User-Id', 'mgr-1');
    expect(asManager.status).toBe(403);
    expect(asManager.body.error.code).toBe('FORBIDDEN_ROLE');

    // Reject lr-101 first, then verify employee history reflects it
    await request(app)
      .post('/api/leave-requests/lr-101/reject')
      .set('X-User-Id', 'mgr-1')
      .send({ comment: 'Staffing conflict' });

    const asEmployee = await request(app)
      .get('/api/employee/leave-history')
      .set('X-User-Id', 'emp-1');
    expect(asEmployee.status).toBe(200);
    expect(asEmployee.body.employee.name).toBe('Carol Davis');
    expect(asEmployee.body.balances.find((b: { leaveType: string }) => b.leaveType === 'Annual')).toEqual({
      leaveType: 'Annual',
      totalDays: 20,
      usedDays: 4,
      remainingDays: 16,
    });
    const lr101 = asEmployee.body.requests.find((r: { id: string }) => r.id === 'lr-101');
    expect(lr101.status).toBe('Rejected');
    expect(lr101.managerComment).toBe('Staffing conflict');
    expect(lr101.rejectedByName).toBe('Alice Chen');
    expect(lr101.rejectedAt).toBe(FIXED_ISO);
  });
});
