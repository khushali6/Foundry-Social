import type { AgentStatus } from '@foundry/shared';
/** Status dots use the four Relate status colours: blue = in motion, amber = waiting, mint = done/healthy, coral = problem; slate for idle/paused. */
const BLUE = '#1d6f91', AMBER = '#ffa64d', MINT = '#16ca2e', CORAL = '#f26052', SLATE = '#6b7280';
export const STATUS_META: Record<AgentStatus, { label: string; color: string }> = {
  idle: { label: 'Idle', color: SLATE }, thinking: { label: 'Thinking', color: BLUE }, working: { label: 'Working', color: BLUE }, reading: { label: 'Reading', color: BLUE },
  talking: { label: 'Talking', color: BLUE }, listening: { label: 'Listening', color: BLUE }, collaborating: { label: 'Collaborating', color: BLUE }, presenting: { label: 'Presenting', color: BLUE },
  waiting_approval: { label: 'Waiting for approval', color: AMBER }, blocked: { label: 'Blocked', color: AMBER }, error: { label: 'Error', color: CORAL }, celebrating: { label: 'Celebrating', color: MINT }, paused: { label: 'Paused', color: SLATE },
};
