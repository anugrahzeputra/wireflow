export interface BrandState {
  name: string;
  colors: Record<string, string>;
  typography: {
    fontFamily: string;
    scale: Record<string, string>;
  };
  radius: Record<string, string>;
  notes?: string;
}

export interface FlowScreen {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlowEdge {
  from: string;
  to: string;
  label?: string;
}

export interface FlowsState {
  version: 1;
  screens: FlowScreen[];
  edges: FlowEdge[];
}

export interface WireframeComment {
  id: string;
  screen: string;
  x: number;
  y: number;
  selector?: string;
  body: string;
  status: 'open' | 'resolved';
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface BrainState {
  brand: BrandState;
  flows: FlowsState;
  comments: {
    version: 1;
    comments: WireframeComment[];
  };
  screens: string[];
  changelog: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchBrainState(): Promise<BrainState> {
  return requestJson<BrainState>('/api/state');
}

export function createComment(payload: {
  screen: string;
  x: number;
  y: number;
  body: string;
}): Promise<WireframeComment> {
  return requestJson<WireframeComment>('/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function patchComment(
  id: string,
  payload: { body?: string; status?: 'open' | 'resolved' },
): Promise<WireframeComment> {
  return requestJson<WireframeComment>(`/api/comments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function saveFlows(flows: FlowsState): Promise<FlowsState> {
  return requestJson<FlowsState>('/api/flows', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(flows),
  });
}
