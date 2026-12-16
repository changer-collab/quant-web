import { useState } from 'react';
import type { UiCopy } from '../appData';
import { apiGet } from '../api/client';
import { fetchInstruments } from '../api/data';
import { useApi } from '../hooks/useApi';
import s from '../styles/data-coverage.module.css';

interface Counts {
  actualCount: number;
  totalExpected: number;
  symbol?: string;
  source?: string;
}

export function DataCoveragePanel({ ui }: { ui: UiCopy }) {
  const instruments = useApi(fetchInstruments);
  const [symbol, setSymbol] = useState('');
  const [source, setSource] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const coverage = useApi(async () => {
    const query = new URLSearchParams({
      source: source.trim(),
      symbol,
      start: String(Date.parse(start + 'T00:00:00+08:00')),
      end: String(Date.parse(end + 'T23:59:59.999+08:00')),
    });
    const counts = await apiGet<Counts>('/data/coverage?' + query);
    return { counts, symbol, source: source.trim(), start, end };
  }, false);
  const response = coverage.data;
  const result =
    response?.symbol === symbol &&
    response.source === source.trim() &&
    response.start === start &&
    response.end === end &&
    response.counts.symbol === symbol &&
    response.counts.source === source.trim()
      ? response.counts
      : undefined;
  const fields = ui.release;
  return (
    <section className={s.panel}>
      <h3>{ui.dataCoverageTitle}</h3>
      {instruments.loading ? (
        <p>{ui.navigation.loading}</p>
      ) : instruments.error ? (
        <p>{ui.navigation.loadError}</p>
      ) : !instruments.data?.length ? (
        <p>{fields.noInstruments}</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void coverage.reload();
          }}
        >
          <label>
            {fields.symbol}
            <select value={symbol} onChange={(event) => setSymbol(event.target.value)} required>
              <option value="">—</option>
              {instruments.data.map((instrument) => (
                <option key={instrument.symbol} value={instrument.symbol}>
                  {instrument.symbol} · {instrument.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {fields.source}
            <input value={source} onChange={(event) => setSource(event.target.value)} required />
          </label>
          <label>
            {fields.start}
            <input
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              required
            />
          </label>
          <label>
            {fields.end}
            <input
              type="date"
              min={start}
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={!source.trim() || coverage.loading}>
            {fields.query}
          </button>
        </form>
      )}
      {coverage.loading ? (
        <p>{ui.navigation.loading}</p>
      ) : coverage.error ? (
        <p>{ui.navigation.loadError}</p>
      ) : result && result.totalExpected > 0 && Number.isFinite(result.actualCount) ? (
        <p>
          {fields.actual} {result.actualCount} · {fields.expected} {result.totalExpected}
        </p>
      ) : (
        <p className={s.empty}>{fields.coverage}</p>
      )}
    </section>
  );
}
