import type { XrayDto } from '@foundry/shared';
import { ApiError } from '../api';

async function req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api${path}`, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Cannot reach the Foundry runtime. Is it running?', 0); }
  const text = await res.text(); const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(json?.error?.kind ?? 'error', json?.error?.message ?? res.statusText, res.status);
  return json as T;
}

export interface LocalAiStatus {
  running: boolean; baseUrl: string; models: { name: string; sizeGb: number }[]; connected: string | null; memoryGb: number;
  recommended: { model: string; sizeGb: number; why: string }; pulling: { model: string; percent: number | null; status: string; error: string | null } | null; installUrl: string;
}
export interface XrayStart { url: string; sells: string; platform: 'instagram' | 'tiktok' | 'linkedin' | 'youtube'; brandName?: string; competitors?: string[]; brandId?: string }

export const xray = {
  start: (b: XrayStart) => req<XrayDto>('/xray', 'POST', b),
  demo: () => req<XrayDto>('/xray/demo', 'POST'),
  list: (brandId: string) => req<XrayDto[]>(`/xray/${brandId}`),
  latest: (brandId: string) => req<XrayDto | null>(`/xray/${brandId}/latest`),
  get: (brandId: string, id: string) => req<XrayDto>(`/xray/${brandId}/${id}`),
  htmlUrl: (brandId: string, id: string, anonymous: boolean) => `/api/xray/${brandId}/${id}/export.html${anonymous ? '?anonymous=1' : ''}`,
  cardUrl: (brandId: string, id: string, anonymous: boolean) => `/api/xray/${brandId}/${id}/card.svg${anonymous ? '?anonymous=1' : ''}`,
};
export const localAi = {
  status: () => req<LocalAiStatus>('/local-ai'),
  connect: (model: string, makeDefault = true) => req<LocalAiStatus>('/local-ai/connect', 'POST', { model, makeDefault }),
  pull: (model: string) => req<LocalAiStatus>('/local-ai/pull', 'POST', { model }),
};

/** Turn the SVG share card into a PNG the owner can post anywhere (rendered in the browser, nothing uploaded). */
export async function downloadCardPng(svgUrl: string, filename: string) {
  const svg = await (await fetch(svgUrl)).text();
  const img = new Image(); const src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('Could not draw the card')); img.src = src; });
    const c = document.createElement('canvas'); c.width = 1200; c.height = 630; c.getContext('2d')!.drawImage(img, 0, 0, 1200, 630);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); if (!blob) throw new Error('Could not draw the card');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } finally { URL.revokeObjectURL(src); }
}
