import { fileURLToPath } from 'node:url';
import { ResearchSnapshotStore } from '@quant/data-center';
import type { FastifyInstance } from 'fastify';
import { ResearchRunService, RunError, type Preflight } from '../services/research-run-service.js';
import { RunRepository } from '../storage/run-repo.js';

export async function runRoutes(app: FastifyInstance) {
  const root =
    process.env.QUANT_SNAPSHOT_DIR ||
    fileURLToPath(new URL('../../../../runtime/snapshots/', import.meta.url));
  const service = new ResearchRunService(
    app.dataCenter.repos?.researchData,
    app.configService,
    new RunRepository(),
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
