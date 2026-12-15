import { useState } from 'react';
import { useStore } from '../store';
import { Banner, Btn, DataTable, Empty, Field, Loading, Modal, Section, Status, Tag, ago, ask } from '../ui';
import { intel } from './api';
import { NeedBrand, Page, PLATFORMS, num, useAct, useBrand, useLoad } from './common';

const Plat = ({ p }: { p: string }) => <span className={`plat ${p}`} title={p} aria-hidden>{p.slice(0, 2).toUpperCase()}</span>;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Connected, authorized accounts are kept strictly apart from public profiles that were merely discovered. */
export function SocialView() {
  const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Social Accounts" sub="Connect the accounts you own so Foundry can read their posts and performance."><NeedBrand what="social accounts" /></Page>;
}
function Inner({ b }: { b: string }) {
  const brand = useStore((s) => s.brands.find((x) => x.id === b)); const setTab = useStore((s) => s.setTab);
  const acc = useLoad(() => intel.accounts(b), [b]); const caps = useLoad(() => intel.caps(), []); const z = useLoad(() => (caps.data?.zernio ? intel.zernioAccounts() : Promise.resolve(null)), [caps.data?.zernio]);
  const { busy, run } = useAct(); const [note, setNote] = useState<{ platform: string; handle: string } | null>(null);
  const linked = (acc.data ?? []).filter((a) => a.authorized); const discovered = (acc.data ?? []).filter((a) => !a.authorized); const unlinked = (z.data ?? []).filter((a) => !a.linkedBrandId);
  const zErr = z.error;
  return (
    <Page title="Social Accounts" sub="Foundry reads posts, metrics and comments only from accounts you authorize through Zernio, and never from private or logged-in sessions."
      right={linked.length > 0 ? <Btn kind="primary" icon="reset" disabled={busy === 'sync'} onClick={() => void run('sync', () => intel.sync(b), 'Sync queued: posts, metrics and comments are being fetched')}>{busy === 'sync' ? 'Queuing…' : 'Sync all'}</Btn> : undefined}>
      {!caps.data?.zernio && <Banner kind="warn" action={<Btn small kind="primary" onClick={() => setTab('env')}>Connect Zernio</Btn>}><b>Zernio is not connected.</b> Add a Zernio key to authorize accounts. Without one you can still analyse your own posts by importing a CSV export in the Content Library.</Banner>}
      {linked.some((a) => (a as { status?: string }).status === 'needs_reconnect') && <Banner kind="bad"><b>Reconnect needed.</b> Publishing to {linked.filter((a) => (a as { status?: string }).status === 'needs_reconnect').map((a) => `@${a.handle}`).join(', ')} was refused because the authorization expired or was revoked. Reconnect the account in Zernio, then press “Sync all” and retry the post.</Banner>}
      {zErr && <Banner kind="bad">Could not list Zernio accounts: {zErr}</Banner>}

      <Section title="Connected accounts" sub={`Authorized and assigned to ${brand?.name ?? 'this brand'}. Foundry can read these.`}>
        {acc.loading && !acc.data ? <Loading /> : <DataTable label="Connected accounts" rows={linked} rowKey={(a) => a.id} pageSize={10} empty={<Empty compact title="No connected accounts">{caps.data?.zernio ? 'Link an account from the Zernio list below to collect its available posts and performance data.' : 'Connect a supported account to collect its available posts and performance data.'}</Empty>} cols={[
          { key: 'p', header: 'Platform', render: (a) => <span className="hstack nowrap" style={{ gap: 10 }}><Plat p={a.platform} />{cap(a.platform)}</span>, sort: (a, c) => a.platform.localeCompare(c.platform) },
          { key: 'n', header: 'Account', render: (a) => <div><b style={{ fontWeight: 600 }}>@{a.handle}</b>{a.displayName && <div className="muted" style={{ fontSize: 12.5 }}>{a.displayName} · {num(a.followers)} followers</div>}</div> },
          { key: 'b', header: 'Brand', render: () => brand?.name }, { key: 'perm', header: 'Permission', render: () => <div><Status color="var(--teal)">Authorized via Zernio</Status><div className="dim" style={{ fontSize: 12 }}>Read posts, metrics, comments. Publishing needs your approval.</div></div> },
          { key: 'sync', header: 'Last sync', sort: (a, c) => (a.lastSyncedAt ?? '').localeCompare(c.lastSyncedAt ?? ''), render: (a) => a.lastSyncedAt ? ago(a.lastSyncedAt) : <span className="dim">Never</span> },
          { key: 'ins', header: 'Collected', render: (a) => <span className="muted">{a.contentItems} posts</span> },
          { key: 'err', header: 'Status', render: (a) => a.syncError ? <span style={{ color: 'var(--red)', fontSize: 13 }} title={a.syncError}>{a.syncError.slice(0, 60)}</span> : <span className="dim">OK</span> },
          { key: 'act', header: '', render: (a) => <span className="hstack nowrap"><Btn small disabled={!!busy} onClick={() => void run(`s-${a.id}`, () => intel.sync(b, a.id), `Syncing @${a.handle}`)}>Sync</Btn><Btn small kind="ghost" disabled={!!busy} onClick={async () => { if (await ask(`Disconnect @${a.handle} from ${brand?.name}? Collected posts are kept.`)) void run(`u-${a.id}`, () => intel.unlink(b, a.id), 'Disconnected').then(acc.reload); }}>Disconnect</Btn></span> }]} />}
      </Section>

      {caps.data?.zernio && <Section title="Available in Zernio" sub="Accounts in your Zernio workspace that are not assigned to a brand. Each account can belong to one brand only.">
        {z.loading && !z.data ? <Loading /> : <DataTable label="Zernio accounts" rows={z.data ?? []} rowKey={(a) => a.id} pageSize={10} empty={<Empty compact title="No accounts in Zernio yet">Connect an account inside Zernio first, then return here to assign it to a brand.</Empty>} cols={[
          { key: 'p', header: 'Platform', render: (a) => <span className="hstack nowrap" style={{ gap: 10 }}><Plat p={a.platform} />{cap(a.platform)}</span> }, { key: 'n', header: 'Account', render: (a) => <b style={{ fontWeight: 600 }}>@{a.username ?? a.id}</b> }, { key: 'f', header: 'Followers', num: true, render: (a) => num(a.followers) },
          { key: 'st', header: 'Assignment', render: (a) => a.linkedBrandId === b ? <Tag color="#0f7a24">This brand</Tag> : a.linkedBrandId ? <Tag>Another brand</Tag> : <span className="dim">Unassigned</span> },
          { key: 'a', header: '', render: (a) => a.linkedBrandId ? null : <Btn small kind="primary" disabled={!!busy || !a.active} onClick={() => void run(`l-${a.id}`, () => intel.link(b, a.id), 'Account connected to this brand').then(() => { acc.reload(); z.reload(); })}>Connect</Btn> }]} />}
        {unlinked.length === 0 && (z.data ?? []).length > 0 && <p className="dim" style={{ fontSize: 13, marginTop: 8 }}>Every Zernio account is already assigned.</p>}
      </Section>}

      <Section title="Discovered profiles" sub="Public profiles found on the brand's website or noted by you. They are not authorized, so Foundry does not read their content." right={<Btn small icon="plus" onClick={() => setNote({ platform: 'instagram', handle: '' })}>Note a profile</Btn>}>
        <DataTable label="Discovered profiles" rows={discovered} rowKey={(a) => a.id} pageSize={10} empty={<Empty compact title="No discovered profiles">Research lists the social profiles it finds on the brand's website here.</Empty>} cols={[
          { key: 'p', header: 'Platform', render: (a) => <span className="hstack nowrap" style={{ gap: 10 }}><Plat p={a.platform} />{cap(a.platform)}</span> }, { key: 'h', header: 'Profile', render: (a) => a.url ? <a href={a.url} target="_blank" rel="noreferrer noopener">@{a.handle}</a> : `@${a.handle}` },
          { key: 's', header: 'Found via', render: (a) => a.source }, { key: 'st', header: 'Status', render: () => <Status color="var(--text-3)">Not authorized · not analysed</Status> },
          { key: 'a', header: '', render: (a) => <button className="linkbtn" onClick={() => void run(`d-${a.id}`, () => intel.removeAccount(b, a.id)).then(acc.reload)}>Remove</button> }]} />
      </Section>
      {note && <Modal onClose={() => setNote(null)} label="Note a profile"><h2>Note a profile</h2><p className="muted">Recorded for reference only. To analyse it, authorize it in Zernio and connect it above.</p>
        <div className="grid2"><Field label="Platform"><select value={note.platform} onChange={(e) => setNote({ ...note, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></Field><Field label="Handle"><input value={note.handle} onChange={(e) => setNote({ ...note, handle: e.target.value })} placeholder="@brand" /></Field></div>
        <div className="modal-f"><Btn onClick={() => setNote(null)}>Cancel</Btn><Btn kind="primary" disabled={!note.handle.trim()} onClick={() => void run('add', () => intel.addAccount(b, note), 'Profile noted').then(() => { setNote(null); acc.reload(); })}>Save</Btn></div></Modal>}
    </Page>
  );
}
