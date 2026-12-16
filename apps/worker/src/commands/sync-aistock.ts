import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataCenter } from '@quant/data-center/storage';
import { AiStockAdapter, AiStockSyncError, syncAiStock } from '@quant/data-collector';
import { resolveDbPath } from '../db-path.js';
async function main() {
  const env = fileURLToPath(new URL('../../../../.env', import.meta.url));
  if (existsSync(env)) process.loadEnvFile(env);
  const {
    values: { exchange, symbols, benchmark, from, through, repair },
  } = parseArgs({
    options: {
      exchange: { type: 'string' },
      symbols: { type: 'string' },
      benchmark: { type: 'string' },
      from: { type: 'string' },
      through: { type: 'string' },
      repair: { type: 'boolean' },
    },
  });
  if (
    (exchange !== 'SSE' && exchange !== 'SZSE' && exchange !== 'BSE') ||
    !symbols ||
    !benchmark ||
    !from ||
    !through
  )
    throw new AiStockSyncError('INVALID_BATCH');
  const adapter = new AiStockAdapter({
    baseUrl: process.env.AISTOCK_BASE_URL ?? '',
    token: process.env.AISTOCK_INTERNAL_TOKEN ?? '',
  });
  const dc = await createDataCenter({ dbPath: resolveDbPath(), persistence: 'immediate' });
  try {
    const { researchData: marketData, calendars, watermarks } = dc.repos;
    console.log(
      await syncAiStock({
        adapter,
        marketData,
        calendars,
        watermarks,
        exchange,
        symbols: symbols.split(','),
        benchmark,
        from,
        through,
        repair,
      })
    );
  } finally {
    await dc.close();
  }
}
main().catch((error) => {
  console.error(error instanceof AiStockSyncError ? error.message : 'SYNC_FAILED');
  process.exitCode = 1;
});
