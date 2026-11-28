/** The four permission levels every agent action is evaluated against. */
export const PERMISSION_LEVELS = ['autonomous', 'notify', 'approval', 'restricted'] as const;
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];

/** Capability categories. Tools declare which category they belong to. */
export const PERMISSION_CATEGORIES = [
  'research', // web search / fetching public URLs
  'workspace_read',
  'workspace_write',
  'file_delete',
  'data_processing',
  'reporting',
  'draft', // drafting emails/posts (never leaves the machine)
  'messaging', // internal agent-to-agent messages
  'workflow', // inspect / extend the running workflow
  'send_email',
  'publish_social',
  'spend_money',
] as const;
export type PermissionCategory = (typeof PERMISSION_CATEGORIES)[number];

export const DEFAULT_PERMISSIONS: Record<PermissionCategory, PermissionLevel> = {
  research: 'autonomous',
  workspace_read: 'autonomous',
  workspace_write: 'autonomous',
  file_delete: 'approval',
  data_processing: 'autonomous',
  reporting: 'autonomous',
  draft: 'autonomous',
  messaging: 'autonomous',
  workflow: 'autonomous',
  send_email: 'approval',
  publish_social: 'approval',
  spend_money: 'restricted',
};

export const PERMISSION_LABELS: Record<PermissionCategory, string> = {
  research: 'Web research & URL fetching',
  workspace_read: 'Read workspace files',
  workspace_write: 'Create / write workspace files',
  file_delete: 'Delete files',
  data_processing: 'Structured data processing',
  reporting: 'Generate reports',
  draft: 'Draft emails & posts',
  messaging: 'Message other agents',
  workflow: 'Inspect & extend workflows',
  send_email: 'Send email',
  publish_social: 'Publish social media posts',
  spend_money: 'Spend money',
};

/** Strictness ordering — an override can never silently loosen a stricter workspace rule unless explicitly set. */
export const permissionRank: Record<PermissionLevel, number> = { autonomous: 0, notify: 1, approval: 2, restricted: 3 };
