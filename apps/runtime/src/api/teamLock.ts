import type { NextFunction, Request, Response } from 'express';

/**
 * The AI team is fixed. Owners may only choose models (per agent or workspace
 * default), add environment keys, and pick the type of content per project.
 * Everything that changes how agents behave (roles, personalities, instructions,
 * permissions, tools, harness profiles, skills, prompt variants, improvement
 * proposals, eval suites) is refused here.
 *
 * FOUNDRY_UNLOCK_TEAM=1 turns this off for developers and the test suite only.
 */
/** Lower case, single slashes, no trailing slash: the one spelling every path check compares against. */
export const canonicalPath = (p: string) => (p.toLowerCase().replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1'));

export const teamLocked = () => process.env.FOUNDRY_UNLOCK_TEAM !== '1';

const AGENT_MODEL_KEYS = new Set(['modelConfigId', 'fallbackModelConfigIds']);
const LOCKED_SETTINGS = ['permissions', 'maxHelpRequestsPerTask', 'maxMessagesPerWorkflow', 'maxTasksPerPlan', 'maxRevisions'];
const LOCKED: [string, RegExp][] = [
  ['POST', /^\/api\/agents\/?$/],
  ['DELETE', /^\/api\/agents\/[^/]+\/?$/],
  ['*', /^\/api\/harness\/(profiles|skills)(\/|$)/],
  ['POST', /^\/api\/harness\/versions\/[^/]+\/activate\/?$/],
  ['*', /^\/api\/evals\/(suites|cases)(\/|$)/],
  ['*', /^\/api\/improvement\/proposals(\/|$)/],
  ['*', /^\/api\/studio-lab\/variants(\/|$)/],
];

function agentPatchAllowed(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== 'config')) return false;
  const c = b.config;
  if (!c || typeof c !== 'object') return false;
  return Object.keys(c).every((k) => AGENT_MODEL_KEYS.has(k));
}

const refuse = (res: Response, what: string) => res.status(403).json({ error: { kind: 'permission', message: `${what} is fixed in Foundry. You can choose models, add keys in Providers, and pick the type of content for each project.` } });

export function teamLock(req: Request, res: Response, next: NextFunction) {
  if (!teamLocked() || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  // routing is case-sensitive and strict, so other spellings never reach a handler; normalise anyway, as a second line
  const path = canonicalPath(req.path);
  if (req.method === 'PATCH' && /^\/api\/agents\/[^/]+\/?$/.test(path)) return agentPatchAllowed(req.body) ? next() : refuse(res, 'The AI team setup');
  if (req.method === 'PATCH' && path === '/api/settings' && req.body && typeof req.body === 'object' && LOCKED_SETTINGS.some((k) => k in req.body)) return refuse(res, 'Agent permissions and team behaviour');
  if (LOCKED.some(([m, re]) => (m === '*' || m === req.method) && re.test(path))) return refuse(res, 'Agent behaviour');
  next();
}
