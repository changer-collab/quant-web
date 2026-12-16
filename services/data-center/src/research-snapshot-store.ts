import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, link, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ResearchRange, ResearchSession } from './research-data.js';

export type ResearchSnapshot = Pick<
  ResearchRange,
  'symbol' | 'exchange' | 'benchmark' | 'source' | 'benchmarkBars'
> & {
  schemaVersion: 1;
  adjustment: 'raw';
  sessions: ResearchSession[];
};

function byDate(a: { date: string }, b: { date: string }) {
  return a.date.localeCompare(b.date);
}
function serialize({
  schemaVersion,
  symbol,
  exchange,
  benchmark,
  source,
  adjustment,
  sessions,
  benchmarkBars,
}: ResearchSnapshot) {
  return Buffer.from(
    JSON.stringify({
      schemaVersion,
      symbol,
      exchange,
      benchmark,
      source,
      adjustment,
      sessions: [...sessions]
        .sort(byDate)
        .map(
          ({
            date,
            status,
            bar,
            previousClose,
            upperLimit,
            lowerLimit,
            lotSize,
            priceTick,
            corporateAction,
            evidenceRef,
          }) => ({
            date,
            status,
            bar: bar && {
              open: bar.open,
              high: bar.high,
              low: bar.low,
              close: bar.close,
              volumeShares: bar.volumeShares,
              turnoverYuan: bar.turnoverYuan,
            },
            previousClose,
            upperLimit,
            lowerLimit,
            lotSize,
            priceTick,
            corporateAction,
            evidenceRef,
          })
        ),
      benchmarkBars: [...benchmarkBars].sort(byDate).map(({ date, close }) => ({ date, close })),
    }),
    'utf8'
  );
}
function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

export class ResearchSnapshotStore {
  constructor(private readonly root: string) {}
  async publish(snapshot: ResearchSnapshot) {
    const bytes = serialize(snapshot);
    const id = digest(bytes);
    await mkdir(this.root, { recursive: true });
    const tmp = resolve(this.root, randomUUID() + '.tmp');
    try {
      await writeFile(tmp, bytes, { flag: 'wx' });
      // 硬链接原子发布，其他进程已发布时校验原文件，不覆盖。
      try {
        await link(tmp, resolve(this.root, id + '.json'));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await this.read(id);
      }
      return id;
    } finally {
      await unlink(tmp).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    }
  }
  async read(id: string): Promise<ResearchSnapshot> {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('非法快照编号');
    const bytes = await readFile(resolve(this.root, id + '.json'));
    if (digest(bytes) !== id) throw new Error('快照校验失败');
    return JSON.parse(bytes.toString('utf8'));
  }
}
