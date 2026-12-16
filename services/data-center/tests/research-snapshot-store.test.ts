import { it, expect } from 'vitest';
import { mkdtemp, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ResearchSnapshotStore, type ResearchSnapshot } from '../src/index.js';

it('按日期与固定字段顺序发布，拒绝篡改与非法路径', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snapshot-'));
  try {
    const store = new ResearchSnapshotStore(dir);
    const a = {
      schemaVersion: 1,
      symbol: '600000.SH',
      exchange: 'SSE',
      benchmark: '000300.SH',
      source: 'aistock',
      adjustment: 'raw',
      sessions: [],
      benchmarkBars: [
        { date: '2026-01-02', close: 1 },
        { date: '2026-01-01', close: 2 },
      ],
    } satisfies ResearchSnapshot;
    const [id, other] = await Promise.all([
      store.publish(a),
      store.publish({
        ...a,
        benchmarkBars: a.benchmarkBars.map(({ date, close }) => ({ close, date })).reverse(),
      }),
    ]);
    expect(id).toBe(other);
    expect(await readdir(dir)).toEqual([id + '.json']);
    expect((await store.read(id)).benchmarkBars[0].close).toBe(2);
    await writeFile(join(dir, id + '.json'), '{}');
    await expect(store.read(id)).rejects.toThrow();
    await expect(store.read('../bad')).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
