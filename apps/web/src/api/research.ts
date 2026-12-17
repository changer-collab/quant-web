import { apiGet, apiPost, apiPut } from './client';

export type ResearchSessionStatus =
  | 'collecting'
  | 'pending_review'
  | 'raw_published'
  | 'wiki_pending_review'
  | 'completed';

export interface ResearchCandidate {
  goal: string;
  initialHypothesis: string;
  implementationChanges: string;
  experiments: string;
  currentConclusion: string;
  failedAttempts: string;
  learnings: string;
  openQuestions: string;
}

export interface ResearchSession {
  id: string;
  strategy: string;
  title: string;
  status: ResearchSessionStatus;
  candidate: ResearchCandidate;
  createdAt: number;
  updatedAt: number;
}

export interface ResearchEvent {
  id: string;
  sessionId?: string;
  eventType: string;
  dedupeKey: string;
  payload: Record<string, unknown>;
  occurredAt: number;
}

export interface ResearchSessionDetail {
  session: ResearchSession;
  events: ResearchEvent[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasStringFields(value: unknown, fields: string[]): boolean {
  return isRecord(value) && fields.every((field) => typeof value[field] === 'string');
}

function isResearchSession(value: unknown): boolean {
  return hasStringFields(value, ['id', 'strategy', 'status']);
}

function isResearchEvent(value: unknown): boolean {
  return (
    hasStringFields(value, ['id', 'eventType']) &&
    isRecord((value as ResearchEvent).payload)
  );
}

function isResearchSessionDetail(value: unknown): boolean {
  return (
    isRecord(value) &&
    isResearchSession(value.session) &&
    Array.isArray(value.events) &&
    value.events.every(isResearchEvent)
  );
}

function isManualInspirationResponse(value: unknown): boolean {
  return (
    isRecord(value) &&
    isResearchSession(value.session) &&
    isResearchEvent(value.event)
  );
}

function isOkResponse(value: unknown): boolean {
  return isRecord(value) && value.ok === true;
}

export function fetchResearchSessions(signal?: AbortSignal): Promise<ResearchSession[]> {
  return apiGet<ResearchSession[]>('/research/sessions', {
    validate: (value) => Array.isArray(value) && value.every(isResearchSession),
    label: 'research sessions',
    signal,
  });
}

export function fetchResearchSession(
  id: string,
  signal?: AbortSignal
): Promise<ResearchSessionDetail> {
  return apiGet<ResearchSessionDetail>(`/research/sessions/${id}`, {
    validate: isResearchSessionDetail,
    label: 'research session detail',
    signal,
  });
}

export function fetchUnassignedResearchEvents(signal?: AbortSignal): Promise<ResearchEvent[]> {
  return apiGet<ResearchEvent[]>('/research/events/unassigned', {
    validate: (value) => Array.isArray(value) && value.every(isResearchEvent),
    label: 'unassigned research events',
    signal,
  });
}

export function addManualInspiration(input: {
  strategy: string;
  title?: string;
  content: string;
}): Promise<{ session: ResearchSession; event: ResearchEvent }> {
  return apiPost<{ session: ResearchSession; event: ResearchEvent }>(
    '/research/sessions/manual-inspiration',
    input,
    {
      validate: isManualInspirationResponse,
      label: 'manual inspiration',
    }
  );
}

export function updateResearchSession(
  id: string,
  update: { title?: string; candidate?: ResearchCandidate }
): Promise<ResearchSession> {
  return apiPut<ResearchSession>(`/research/sessions/${id}`, update, {
    validate: isResearchSession,
    label: 'update research session',
  });
}

export function finishResearchSession(id: string): Promise<ResearchSession> {
  return apiPost<ResearchSession>(`/research/sessions/${id}/finish`, undefined, {
    validate: isResearchSession,
    label: 'finish research session',
  });
}

export function excludeResearchEvent(sessionId: string, eventId: string): Promise<{ ok: true }> {
  return apiPost<{ ok: true }>(
    `/research/sessions/${sessionId}/events/${eventId}/exclude`,
    undefined,
    { validate: isOkResponse, label: 'exclude research event' }
  );
}

export function assignResearchEvent(sessionId: string, eventId: string): Promise<{ ok: true }> {
  return apiPost<{ ok: true }>(
    `/research/sessions/${sessionId}/events/${eventId}/assign`,
    undefined,
    { validate: isOkResponse, label: 'assign research event' }
  );
}
