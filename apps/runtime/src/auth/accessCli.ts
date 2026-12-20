import path from 'node:path';
import { AccessStore, accessOptionsFromEnv } from './access.js';

/**
 * Operator command for the waiting list, run on the server (it reads the same settings as the server):
 *   node apps/runtime/dist/auth/accessCli.js list
 *   node apps/runtime/dist/auth/accessCli.js admit-next [count]     admit the oldest waiting people, up to the free slots
 *   node apps/runtime/dist/auth/accessCli.js admit <userId>
 *   node apps/runtime/dist/auth/accessCli.js revoke <userId>
 *   node apps/runtime/dist/auth/accessCli.js extend <userId> <days>
 * In Docker: docker exec <container> node apps/runtime/dist/auth/accessCli.js list
 */
const env = { ...process.env, OVELLE_ACCESS_CONTROL: '1' };
const opts = accessOptionsFromEnv(env)!;
const dataDir = process.env.OVELLE_DATA_DIR ?? process.env.FOUNDRY_DATA_DIR ?? path.resolve('data');
const store = new AccessStore(path.join(dataDir, 'access.db'), opts);
const [cmd, a, b] = process.argv.slice(2);
try {
  switch (cmd) {
    case 'list': {
      const l = store.list(); console.log(`${l.slotsTotal - l.slotsFree} of ${l.slotsTotal} places in use · window ${l.days} days`);
      for (const m of l.members) console.log(`${m.status.padEnd(8)} ${m.userId}${m.email ? `  ${m.email}` : ''}  requested ${m.requestedAt.slice(0, 16)}${m.expiresAt ? `  until ${m.expiresAt.slice(0, 16)}` : ''}${m.batch ? `  batch ${m.batch}` : ''}`);
      break;
    }
    case 'admit-next': { const r = store.admitNext(a ? Number(a) : undefined); console.log(`Batch ${r.batch}: admitted ${r.admitted.length}${r.admitted.length ? `\n${r.admitted.join('\n')}` : ''}\nFree places left: ${r.slotsFree}`); break; }
    case 'admit': if (!a) throw new Error('Give a user id'); console.log(store.admit(a) ? 'Admitted' : 'No free place'); break;
    case 'revoke': if (!a) throw new Error('Give a user id'); console.log(store.revoke(a) ? 'Revoked' : 'Nothing to revoke'); break;
    case 'extend': if (!a || !b) throw new Error('Give a user id and a number of days'); console.log(store.extend(a, Number(b)) ? 'Extended' : 'Not an active member, or days out of range (1-365)'); break;
    default: console.log('Commands: list | admit-next [count] | admit <userId> | revoke <userId> | extend <userId> <days>');
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { store.close(); }
