import { apiGet, apiPost, apiPut, apiDelete } from './client';

export interface ApiFactor {
  id: string;
  name: string;
  formula: string;
  category: string;
  modes: string[];
  frequency: string;
  status: string;
  version: string;
}

export function fetchFactors(signal?: AbortSignal): Promise<ApiFactor[]> {
  return apiGet<ApiFactor[]>('/factors', { signal });
}

export function fetchFactor(id: string, signal?: AbortSignal): Promise<ApiFactor> {
  return apiGet<ApiFactor>(`/factors/${id}`, { signal });
}

export function createFactor(
  factor: Omit<ApiFactor, 'version'> & { version?: string }
): Promise<ApiFactor> {
  return apiPost<ApiFactor>('/factors', factor);
}

export function updateFactor(id: string, updates: Partial<ApiFactor>): Promise<ApiFactor> {
  return apiPut<ApiFactor>(`/factors/${id}`, updates);
}

export function deleteFactor(id: string): Promise<void> {
  return apiDelete(`/factors/${id}`);
}
