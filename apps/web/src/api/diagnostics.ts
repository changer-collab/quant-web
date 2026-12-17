import { apiGet } from './client';
import type { DiagnosticResult } from '../data/types';

/** 获取单个诊断结果（失败返回 null） */
export function fetchDiagnostic(
  resultId: string,
  signal?: AbortSignal
): Promise<DiagnosticResult | null> {
  return apiGet<DiagnosticResult>(`/diagnostics/${encodeURIComponent(resultId)}`, {
    signal,
  }).catch(() => null);
}

/** 按策略名称获取诊断历史（失败返回空数组） */
export function fetchDiagnosticsByStrategy(
  strategyName: string,
  signal?: AbortSignal
): Promise<DiagnosticResult[]> {
  return apiGet<DiagnosticResult[]>(`/diagnostics?strategy=${encodeURIComponent(strategyName)}`, {
    signal,
  }).catch(() => []);
}
