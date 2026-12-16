import { fileURLToPath } from 'node:url';
import { ResearchSnapshotStore } from '@quant/data-center';
import type { FastifyInstance } from 'fastify';
import { ResearchRunService, RunError, type Preflight } from '../services/research-run-service.js';
import { RunRepository } from '../storage/run-repo.js';

export async function runRoutes(app: FastifyInstance) {
  const root =
    process.env.QUANT_SNAPSHOT_DIR ||
    fileURLToPath(new URL('../../../../runtime/snapshots/', import.meta.url));
  const runs = new RunRepository();
  app.addHook('preHandler', async () => {
    runs.expire();
  });
  app.get<{ Querystring: Parameters<RunRepository['list']>[0] }>('/', async (req) =>
    runs.list(req.query)
  );
  app.get<{ Params: { runId: string } }>('/:runId', async (req, reply) => {
    const row = runs.list({ runId: req.params.runId })[0];
    if (!row) return reply.code(404).send({ code: 'RUN_NOT_FOUND' });
    return { ...row, attempts: runs.attempts(row.runId), runInput: runs.getInput(row.runInputId) };
  });
  app.post<{ Body: { idempotencyKey: string; runInputId: string } }>('/', async (req, reply) => {
    if (Object.keys(req.body ?? {}).some((k) => !['idempotencyKey', 'runInputId'].includes(k)))
      return reply.code(400).send({ code: 'INVALID_REQUEST' });
    const result = runs.submit(req.body?.idempotencyKey, req.body?.runInputId);
    return reply.code(202).send(result);
  });
  app.post<{ Params: { runId: string }; Body: { idempotencyKey: string } }>(
    '/:runId/retry',
    async (req, reply) => {
      if (Object.keys(req.body ?? {}).some((k) => k !== 'idempotencyKey'))
        return reply.code(400).send({ code: 'INVALID_REQUEST' });
      const result = runs.submit(req.body?.idempotencyKey, req.params.runId, true);
      return reply.code(202).send(result);
    }
  );
  const service = new ResearchRunService(
    app.dataCenter.repos?.researchData,
    app.configService,
    runs,
    new ResearchSnapshotStore(root)
  );
  app.setErrorHandler((error, _req, reply) => {
    if (!(error instanceof RunError)) throw error;
    const { code, message, date } = error;
    return reply
      .code(code === 'CONFIG_HASH_CONFLICT' ? 409 : 422)
      .send({ code, message, issues: [{ code, message, date }] });
  });
  app.post<{ Body: Preflight }>('/preflight', (req) => service.preflight(req.body));
  app.get<{ Params: { runInputId: string } }>('/preview/:runInputId', async (req, reply) => {
    const result = await service.preview(req.params.runInputId);
    return result ?? reply.code(404).send({ code: 'RUN_INPUT_NOT_FOUND' });
  });
}
