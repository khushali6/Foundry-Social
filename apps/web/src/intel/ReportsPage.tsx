import { useState } from 'react';
import { useStore } from '../store';
import { Banner, Btn, Card, DataTable, Drawer, Empty, Loading, Section, SearchInput, Tag, fmtDate } from '../ui';
import { intel } from './api';
import { Download, NeedBrand, Page, useAct, useBrand, useLoad } from './common';

const KINDS: Record<string, string> = { brand: 'Brand intelligence', campaign: 'Campaign', performance: 'Performance & learning' };
const CSVS = ['facts', 'sources', 'content', 'audience', 'performance'];

export function ReportsView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Reports" sub="Frozen, citable documents."><NeedBrand what="reports" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab); const { busy, run } = useAct();
  const list = useLoad(() => intel.reports(b), [b, rev]); const camps = useLoad(() => intel.campaigns(b), [b, rev]);
  const [kind, setKind] = useState('brand'); const [ref, setRef] = useState(''); const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(null); const [gen, setGen] = useState(false);
  const rows = (list.data ?? []).filter((r) => !q || `${r.title} ${r.kind}`.toLowerCase().includes(q.toLowerCase()));
  const cur = (list.data ?? []).find((r) => r.id === open);
  const generate = () => run('g', () => intel.createReport(b, kind, ref || undefined), 'Report generated').then((r) => { list.reload(); setGen(false); if (r) setOpen((r as { id: string }).id); });
  return (
    <Page title="Reports" sub="Each report freezes the evidence at generation time — sources, methodology, coverage and limitations — so it can be reviewed later exactly as it was." right={<Btn kind="primary" onClick={() => setGen(!gen)}>{gen ? 'Close' : 'New report'}</Btn>}>
      {gen && <Card title="Generate a report"><div className="toolbar" style={{ margin: 0 }}>
        <select value={kind} onChange={(e) => { setKind(e.target.value); setRef(''); }} aria-label="Report kind">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        {kind === 'campaign' && <select value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Campaign"><option value="">Choose campaign…</option>{(camps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <Btn kind="primary" disabled={busy === 'g' || (kind === 'campaign' && !ref)} onClick={() => void generate()}>{busy === 'g' ? 'Generating…' : 'Generate'}</Btn></div>
        <p className="muted" style={{ fontSize: 13, margin: '10px 0 0' }}>{kind === 'brand' ? 'Uses the latest research run. Run research first for grounded content.' : kind === 'campaign' ? 'Covers the campaign, its drafts, publishing and the evidence it cites.' : 'Measured performance, learnings, guidelines and audience.'}</p></Card>}
      <Section title="Library" right={<SearchInput value={q} onChange={setQ} placeholder="Search reports" />}>
        {list.loading && !list.data ? <Loading /> : !(list.data ?? []).length ? <Card><Empty title="No reports yet" action={<Btn kind="primary" onClick={() => setGen(true)}>Generate a report</Btn>} secondary={<Btn onClick={() => setTab('research')}>Run research</Btn>}>Reports are documents built from your research, campaigns or performance data. Nothing is generated until you ask.</Empty></Card> :
          <DataTable label="Reports" rows={rows} rowKey={(r) => r.id} onRow={(r) => setOpen(r.id)} pageSize={10} initialSort={{ key: 'created', dir: -1 }} cols={[
            { key: 'title', header: 'Title', sort: (a, c) => a.title.localeCompare(c.title), render: (r) => <b style={{ fontWeight: 600 }}>{r.title}</b> },
            { key: 'kind', header: 'Type', render: (r) => <Tag>{KINDS[r.kind] ?? r.kind}</Tag> },
            { key: 'period', header: 'Research period', render: (r) => { const p = r.data.period as { from?: string | null; to?: string | null } | undefined; return p?.from ? <span style={{ whiteSpace: 'nowrap' }}>{p.from.slice(0, 10)} → {(p.to ?? '').slice(0, 10)}</span> : '—'; } },
            { key: 'author', header: 'Author', render: (r) => String(r.data.author ?? '—') },
            { key: 'verdict', header: 'Evidence', render: (r) => { const v = r.data.verdict as string | undefined; return v ? <Tag color={v === 'strong' ? '#5fc9b8' : v === 'partial' ? '#e3b45f' : '#8a99ab'}>{v}</Tag> : '—'; } },
            { key: 'created', header: 'Created', sort: (a, c) => a.createdAt.localeCompare(c.createdAt), render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.createdAt)}</span> }]} />}
      </Section>
      <Section title="Data exports" sub="Plain CSV files of what Foundry holds for this brand. Secrets and private tokens are never included.">
        <div className="hstack" style={{ flexWrap: 'wrap' }}>{CSVS.map((w) => <Download key={w} href={intel.exportUrl(b, w)}>{w}.csv</Download>)}</div>
      </Section>
      {cur && <Drawer wide title={cur.title} sub={`${KINDS[cur.kind] ?? cur.kind} · ${fmtDate(cur.createdAt)}`} onClose={() => setOpen(null)}
        footer={<><Btn kind="danger" onClick={() => void run('d', () => intel.deleteReport(b, cur.id), 'Report deleted').then(() => { setOpen(null); list.reload(); })}>Delete</Btn><a className="btn" href={intel.reportHtmlUrl(b, cur.id)} target="_blank" rel="noreferrer noopener">Open in new tab</a><Btn kind="primary" onClick={() => { const f = document.getElementById('report-frame') as HTMLIFrameElement | null; f?.contentWindow?.focus(); f?.contentWindow?.print(); }}>Print / Save as PDF</Btn></>}>
        <Banner>The document below is a frozen snapshot. Use Print and choose “Save as PDF” to export it.</Banner>
        <iframe id="report-frame" title={cur.title} src={intel.reportHtmlUrl(b, cur.id)} sandbox="allow-same-origin allow-modals" className="docframe" />
      </Drawer>}
    </Page>
  );
}
