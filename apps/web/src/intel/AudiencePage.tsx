import { useState } from 'react';
import type { CommentThemeDto } from '@foundry/shared';
import { useStore } from '../store';
import { BarList, Donut, C } from '../charts';
import { Banner, Btn, Card, DataTable, Drawer, Empty, KeyFigures, Loading, Section, Tag, fmtDate } from '../ui';
import { intel } from './api';
import { ClaimTag, Conf, Download, NeedBrand, Page, pct, useAct, useBrand, useLoad } from './common';

export function AudienceView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Audience Intelligence" sub="What the audience talks about, asks, wants and pushes back on."><NeedBrand what="audience" /></Page>; }
const tone = (s: number) => (s > 0.15 ? 'positive' : s < -0.15 ? 'negative' : 'mixed');

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab); const { busy, run } = useAct();
  const cm = useLoad(() => intel.commentSummary(b), [b, rev]); const ins = useLoad(() => intel.audience(b), [b, rev]); const perf = useLoad(() => intel.performance(b), [b, rev]); const trends = useLoad(() => intel.facts(b, { stage: 'trends', status: 'grounded' }), [b, rev]);
  const [theme, setTheme] = useState<CommentThemeDto | null>(null); const s = cm.data;
  if (cm.loading && !s) return <Page title="Audience Intelligence"><Loading /></Page>;
  const hasData = !!s && s.total > 0;
  return (
    <Page title="Audience Intelligence" sub="Aggregate themes, sentiment and questions from collected comments. Individual commenters are never profiled."
      right={<><Download href={intel.exportUrl(b, 'audience')}>Export CSV</Download><Btn disabled={!!busy} onClick={() => void run('rb', () => intel.rebuildAudience(b), 'Insights rebuilt').then(() => { ins.reload(); cm.reload(); })}>Rebuild</Btn></>}>
      {!hasData ? <Card><Empty title="No audience data yet" action={<Btn kind="primary" onClick={() => setTab('social')}>Connect an account</Btn>} secondary={<Btn onClick={() => setTab('analysis')}>Import comments</Btn>}>Audience insights come from comments on your authorized accounts or comments you import. Nothing here is estimated or invented.</Empty></Card> : <>
        <KeyFigures items={[{ label: 'Comments analysed', value: s.total.toLocaleString(), note: 'sample size' }, { label: 'Period', value: s.range.from ? `${s.range.from.slice(0, 10)}` : '—', note: s.range.to ? `to ${s.range.to.slice(0, 10)} (${s.range.basis})` : undefined }, { label: 'Themes', value: s.themes.length, note: `${s.languages.length} language${s.languages.length === 1 ? '' : 's'}` }, { label: 'Average sentiment', value: s.avgSentiment.toFixed(2), note: 'range −1 to +1 · approximate' }]} />
        {s.total < 50 && <div style={{ marginTop: 16 }}><Banner kind="warn">Only {s.total} comments were analysed. Themes from a sample this small are directional, not conclusive.</Banner></div>}

        <Section title="Audience themes" sub="Ranked by how many comments discuss them. Select a theme for representative comments.">
          <div className="grid2" style={{ alignItems: 'start' }}>
            <Card title="Most discussed"><BarList rows={s.themes.slice(0, 10).map((t) => ({ label: t.theme, value: t.count, sub: `${t.questions} questions · ${t.objections} objections`, color: t.sentiment > 0.15 ? C.teal : t.sentiment < -0.15 ? C.red : C.cyan }))} fmt={(n) => String(n)} /><div className="legend" style={{ marginTop: 12 }}><span><i style={{ ['--c' as string]: C.teal }} />positive</span><span><i style={{ ['--c' as string]: C.cyan }} />mixed</span><span><i style={{ ['--c' as string]: C.red }} />negative</span></div></Card>
            <Card title="Sentiment distribution"><Donut size={150} parts={[{ label: 'Positive', value: s.positive, color: C.teal }, { label: 'Neutral', value: s.neutral, color: C.slate }, { label: 'Negative', value: s.negative, color: C.red }]} center={<div><b style={{ fontSize: 22 }}>{pct(s.positive / s.total)}</b><div className="dim" style={{ fontSize: 12 }}>positive</div></div>} /><p className="dim" style={{ fontSize: 12.5, marginTop: 12 }}>{s.method}</p></Card>
          </div>
          <div style={{ marginTop: 16 }}><DataTable label="Topic clusters" rows={s.themes} rowKey={(t) => t.id} onRow={setTheme} pageSize={10} cols={[
            { key: 't', header: 'Theme', sort: (a, c) => a.theme.localeCompare(c.theme), render: (t) => <b style={{ fontWeight: 600 }}>{t.theme}</b> }, { key: 'terms', header: 'Related terms', render: (t) => <span className="muted">{t.terms.slice(0, 5).join(', ')}</span> },
            { key: 'n', header: 'Comments', num: true, sort: (a, c) => a.count - c.count, render: (t) => t.count }, { key: 's', header: 'Tone', sort: (a, c) => a.sentiment - c.sentiment, render: (t) => <Tag color={t.sentiment > 0.15 ? C.teal : t.sentiment < -0.15 ? C.red : C.steel}>{tone(t.sentiment)}</Tag> },
            { key: 'q', header: 'Questions', num: true, render: (t) => t.questions }, { key: 'o', header: 'Objections', num: true, render: (t) => t.objections }]} /></div>
        </Section>

        <Section title="What people say" sub="Representative comments, deduplicated, with personal details removed.">
          <div className="grid2">
            <Card title="Questions">{s.sampleQuestions.length ? <ul className="plain">{s.sampleQuestions.slice(0, 8).map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="muted">No questions found.</p>}</Card>
            <Card title="Desires">{s.sampleDesires.length ? <ul className="plain">{s.sampleDesires.slice(0, 8).map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="muted">No comments expressed a clear wish or request.</p>}</Card>
            <Card title="Pain points">{(() => { const pains = s.themes.filter((t) => t.sentiment < -0.15 || t.objections >= 2); return pains.length ? <BarList rows={pains.map((t) => ({ label: t.theme, value: Math.max(t.objections, 1), sub: `${t.count} comments`, color: C.red }))} fmt={(n) => `${n}`} /> : <p className="muted">No negative themes were found.</p>; })()}</Card>
            <Card title="Objections">{s.sampleObjections.length ? <ul className="plain">{s.sampleObjections.slice(0, 8).map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="muted">No objections detected.</p>}</Card>
          </div>
        </Section>

        <Section title="Content preferences and cultural signals">
          <div className="grid2">
            <Card title="Formats vs. account baseline">{(perf.data?.byFormat ?? []).length ? <><BarList rows={(perf.data?.byFormat ?? []).map((x) => ({ label: x.key, value: x.medianIndex, sub: `n=${x.n}`, color: x.medianIndex >= 1 ? C.teal : C.amber }))} fmt={(n) => `${n.toFixed(2)}×`} /><p className="dim" style={{ fontSize: 12.5, marginTop: 10 }}>Median engagement index; 1.00× is the account's typical post. Correlation, not causation.</p></> : <p className="muted">Needs at least three posts per format.</p>}</Card>
            <Card title="Cultural signals">{(trends.data ?? []).length ? <div>{(trends.data ?? []).slice(0, 5).map((f) => <div className="fact" key={f.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start' }}><span className="fact-s" style={{ flex: 1 }}>{f.statement}</span><ClaimTag t={f.claimType} /></div></div>)}</div> : <p className="muted">No trend research yet. Run research with web search enabled.</p>}</Card>
          </div>
        </Section></>}
      {(ins.data ?? []).length > 0 && <Section title="Insights" sub="Each insight states its type, confidence and sample size."><DataTable label="Audience insights" rows={ins.data ?? []} rowKey={(i) => i.id} pageSize={8} cols={[{ key: 's', header: 'Insight', render: (i) => <div style={{ maxWidth: 640 }}>{i.statement}</div> }, { key: 't', header: 'Type', render: (i) => <ClaimTag t={i.claimType} /> }, { key: 'n', header: 'Sample', num: true, render: (i) => i.sampleSize || '—' }, { key: 'c', header: 'Confidence', render: (i) => <Conf v={i.confidence} w={50} /> }]} /></Section>}
      {theme && <Drawer title={theme.theme} sub={`${theme.count} comments · updated ${fmtDate(theme.updatedAt)}`} onClose={() => setTheme(null)}><div className="stack lg"><dl className="kv"><dt>Related terms</dt><dd>{theme.terms.join(', ')}</dd><dt>Tone</dt><dd>{tone(theme.sentiment)} ({theme.sentiment.toFixed(2)})</dd><dt>Questions</dt><dd>{theme.questions}</dd><dt>Objections</dt><dd>{theme.objections}</dd></dl>
        <div><h4 className="sh">Representative comments</h4><div className="stack sm">{theme.examples.map((e, i) => <blockquote className="quote" key={i}>“{e}”</blockquote>)}</div></div></div></Drawer>}
    </Page>
  );
}
