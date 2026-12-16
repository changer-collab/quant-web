import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, bridge } from './aistock-bridge.mjs';

const recent = async () => ['20251231', '20260105', '20260106'];
function fixture() {
  const trade_date = '20260105';
  return {
    daily: [
      {
        trade_date,
        open: 10,
        high: 10,
        low: 10,
        close: 10,
        pre_close: 10,
        vol: 1.23,
        amount: 1.23,
      },
    ],
    stk_limit: [trade_date, '20260106'].map((trade_date) => ({
      trade_date,
      pre_close: 10,
      up_limit: 11,
      down_limit: 9,
    })),
    adj_factor: ['20251231', trade_date, '20260106'].map((trade_date) => ({
      trade_date,
      adj_factor: 1,
    })),
    suspend_d: [{ trade_date: '20260106', suspend_type: 'S' }],
    index_daily: [trade_date, '20260106'].map((trade_date) => ({ trade_date, close: 4000 })),
    dividend: [],
  };
}
const load = (rows) => snapshot('2026-01-01', '2026-01-06', recent, async (api) => rows[api]);
test('试点窗口和鉴权', async (t) => {
  const { calendars, daily } = await load(fixture());
  assert.equal(calendars.get(2026).holidays.length, 363);
  assert.equal(daily.get('2026-01-06').sessions[0].status, 'suspended');
  const server = bridge('test', calendars, daily);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url =
    'http://127.0.0.1:' +
    server.address().port +
    '/internal/quantforge/v1/daily?exchange=SSE&symbols=600519.SH&benchmark=000300.SH&date=2026-01-05';
  assert.equal((await fetch(url)).status, 403);
  const { data } = await (await fetch(url, { headers: { 'X-Internal-Token': 'test' } })).json();
  assert.equal(data.sessions[0].bar.volumeShares, 123);
  assert.equal(data.sessions[0].bar.turnoverYuan, 1230);
});
test('拒绝证据缺失或冲突', async () => {
  for (const change of [
    (r) => r.adj_factor.shift(),
    (r) => r.adj_factor.pop(),
    (r) => r.adj_factor[1].adj_factor++,
    (r) => r.dividend.push({ div_proc: '实施', ex_date: '20260105' }),
    (r) => r.suspend_d.pop(),
    (r) => r.index_daily.pop(),
  ]) {
    const rows = fixture();
    change(rows);
    await assert.rejects(load(rows));
  }
});
