import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const symbol = '600519.SH';
const benchmark = '000300.SH';
const compact = (date) => date.replaceAll('-', '');
const iso = (date) => date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
function check(ok, message) {
  if (!ok) throw Error(message);
}
function shift(day, n) {
  const d = new Date(day);
  check(d.toISOString().slice(0, 10) === day, 'date');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function evidence(source, value) {
  return (
    'aistock:' +
    source +
    ':sha256:' +
    createHash('sha256').update(JSON.stringify(value)).digest('hex')
  );
}

export async function calendarFor(year, recent) {
  const start = year + '-01-01';
  const end = year + '-12-31';
  const days = new Set();
  let cursor = end;
  let anchor;
  while (!anchor) {
    const page = (await recent(cursor)).map(iso).sort();
    check(page.length && page.length <= 10, 'recent');
    for (const date of page) {
      shift(date, 0);
      check(date <= cursor && !days.has(date), 'calendar overlap');
      if (date < start) anchor = date;
      else days.add(date);
    }
    cursor = shift(page[0], -1);
  }
  const tradingDays = [...days].sort();
  const holidays = [];
  for (let d = start; d <= end; d = shift(d, 1)) {
    if (!days.has(d)) holidays.push(d);
  }
  return {
    year,
    exchange: 'SSE',
    tradingDays,
    holidays,
    anchor,
    evidenceRef: evidence('recent', tradingDays),
  };
}

export function batches(dates, rows) {
  const tables = {};
  for (const [key, list] of Object.entries(rows)) {
    if (key === 'dividend') continue;
    const table = new Map();
    for (const row of list) {
      const day = iso(row.trade_date);
      check(!table.has(day), key + ' duplicate');
      table.set(day, row);
    }
    tables[key] = table;
  }
  const [anchor, ...window] = dates;
  const factor = tables.adj_factor.get(anchor)?.adj_factor;
  check(Number.isFinite(factor) && factor > 0, 'anchor');
  for (const event of rows.dividend) {
    if (event.div_proc !== '实施') continue;
    check(
      event.ex_date && (iso(event.ex_date) <= anchor || iso(event.ex_date) > dates.at(-1)),
      'dividend'
    );
  }
  const hash = evidence('tushare', { dates, rows });
  const result = new Map();
  for (const date of window) {
    const quote = tables.daily.get(date);
    const limit = tables.stk_limit.get(date);
    const index = tables.index_daily.get(date);
    const suspended = tables.suspend_d.get(date)?.suspend_type === 'S';
    check(tables.adj_factor.get(date)?.adj_factor === factor, 'adj_factor ' + date);
    check(Boolean(quote) !== suspended, 'status ' + date);
    check(
      limit && limit.pre_close > 0 && (!quote || quote.pre_close === limit.pre_close),
      'stk_limit ' + date
    );
    check(index?.close > 0, 'index_daily ' + date);
    if (quote) check(Number.isFinite(quote.vol) && Number.isFinite(quote.amount), 'units ' + date);
    const bar = quote
      ? {
          open: quote.open,
          high: quote.high,
          low: quote.low,
          close: quote.close,
          volumeShares: Math.round(quote.vol * 100),
          turnoverYuan: quote.amount * 1000,
        }
      : null;
    result.set(date, {
      exchange: 'SSE',
      date,
      priceBasis: 'raw',
      units: { volume: 'shares', turnover: 'yuan' },
      sessions: [
        {
          symbol,
          date,
          status: suspended ? 'suspended' : 'trading',
          bar,
          previousClose: limit.pre_close,
          upperLimit: limit.up_limit,
          lowerLimit: limit.down_limit,
          lotSize: 100,
          priceTick: 0.01,
          corporateAction: 'none',
          evidenceRef: hash + ':' + symbol + ':' + date,
        },
      ],
      benchmark: {
        symbol: benchmark,
        date,
        close: index.close,
        evidenceRef: hash + ':' + benchmark + ':' + date,
      },
    });
  }
  return result;
}
export function bridge(token, calendars, daily) {
  check(token?.trim(), 'token');
  return createServer((req, res) => {
    function reply(code, data) {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code, data }));
    }
    if (req.method !== 'GET' || req.headers['x-internal-token'] !== token) return reply(403);
    const [path, query] = req.url.split('?');
    const params = new URLSearchParams(query);
    if (params.get('exchange') !== 'SSE') return reply(400);
    let data;
    if (path === '/internal/quantforge/v1/calendar')
      data = calendars.get(Number(params.get('year')));
    if (
      path === '/internal/quantforge/v1/daily' &&
      params.get('symbols') === symbol &&
      params.get('benchmark') === benchmark
    )
      data = daily.get(params.get('date'));
    reply(data ? 200 : 404, data);
  });
}

export async function snapshot(from, through, recent, request) {
  shift(from, 0);
  shift(through, 0);
  check(from <= through, 'window');
  const calendars = new Map();
  const days = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(through.slice(0, 4)); year++) {
    const { anchor, ...calendar } = await calendarFor(year, recent);
    if (!calendars.size) days.push(anchor);
    days.push(...calendar.tradingDays);
    const availableThrough =
      calendar.tradingDays.filter((day) => day >= from && day <= through).at(-1) ?? null;
    calendars.set(year, { ...calendar, availableThrough });
  }
  const dates = days.filter((day) => day >= from && day <= through);
  check(dates.length, 'empty');
  dates.unshift(days[days.indexOf(dates[0]) - 1]);
  const fields = {
    daily: 'trade_date,open,high,low,close,pre_close,vol,amount',
    stk_limit: 'trade_date,pre_close,up_limit,down_limit',
    suspend_d: 'trade_date,suspend_type',
    adj_factor: 'trade_date,adj_factor',
    dividend: 'div_proc,ex_date',
    index_daily: 'trade_date,close',
  };
  const rows = {};
  for (const [api, columns] of Object.entries(fields)) {
    const params = { ts_code: api === 'index_daily' ? benchmark : symbol };
    if (api !== 'dividend')
      Object.assign(params, { start_date: compact(dates[0]), end_date: compact(through) });
    rows[api] = await request(api, params, columns);
    check(Array.isArray(rows[api]), api);
  }
  return { calendars, daily: batches(dates, rows) };
}

async function get(path, code, headers) {
  const res = await fetch('http://127.0.0.1:56790' + path, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  check(res.ok, 'AiStock HTTP ' + res.status);
  const body = await res.json();
  check(body.code === code, 'AiStock response');
  return body.data;
}

async function main() {
  const [helper, from, through, port = '56791'] = process.argv.slice(2);
  const { tushareRequest } = createRequire(import.meta.url)(helper);
  const token = process.env.AISTOCK_INTERNAL_TOKEN;
  const upstream = process.env.INTERNAL_API_TOKEN || process.env.INTERNAL_TOKEN;
  check(token?.trim() && upstream && process.env.TUSHARE_TOKEN, 'credentials');
  const { calendars, daily } = await snapshot(
    from,
    through,
    (date) => get('/api/agent/trading-calendar/recent?date=' + date + '&count=10', 0),
    async (api, params, fields) => {
      if (api !== 'index_daily') {
        try {
          return await tushareRequest(api, params, fields);
        } catch {
          throw Error('Tushare ' + api);
        }
      }
      const { start_date, end_date } = params;
      const query = new URLSearchParams({ start_date, end_date });
      const data = await get('/internal/index/000300/kline?' + query, 200, {
        'X-Internal-Token': upstream,
      });
      return data.rows;
    }
  );
  bridge(token, calendars, daily).listen(Number(port), '127.0.0.1', () => {
    console.log('QuantForge SSE ready', port, from, through, daily.size);
  });
}

if (import.meta.main) await main();
