import type { AgentStatus } from '@foundry/shared';
export const STATUS_META: Record<AgentStatus, { label: string; color: string }> = {
  idle: { label: 'Idle', color: '#7dd3fc' }, thinking: { label: 'Thinking', color: '#c4b5fd' }, working: { label: 'Working', color: '#34d399' }, reading: { label: 'Reading', color: '#60a5fa' },
  talking: { label: 'Talking', color: '#f9a8d4' }, listening: { label: 'Listening', color: '#fbcfe8' }, collaborating: { label: 'Collaborating', color: '#f472b6' }, presenting: { label: 'Presenting', color: '#fcd34d' },
  waiting_approval: { label: 'Waiting for approval', color: '#fbbf24' }, blocked: { label: 'Blocked', color: '#fb923c' }, error: { label: 'Error', color: '#f87171' }, celebrating: { label: 'Celebrating', color: '#a3e635' }, paused: { label: 'Paused', color: '#94a3b8' },
};
