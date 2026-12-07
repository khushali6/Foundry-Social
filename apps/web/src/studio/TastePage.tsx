import { useState } from 'react';
import { Banner, Btn, Card, Empty, Field, KeyFigures, Loading, Tag, ago } from '../ui';
import { NeedBrand, Page, useAct, useBrand, useLoad } from '../intel/common';
import { studio } from './api';

export function TasteView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Brand taste" sub="What the team has learned about your taste."><NeedBrand what="brand taste" /></Page>; }

/** Everything that steers ideas besides research: owner feedback, creative references, the learned voice, post history and asset rights. */
function Inner({ b }: { b: string }) {
  const { busy, run } = useAct();
  const fb = useLoad(() => studio.feedback(b), [b]); const refs = useLoad(() => studio.references(b), [b]);
  const voice = useLoad(() => studio.voice(b), [b]); const hist = useLoad(() => studio.history(b), [b]); const media = useLoad(() => studio.media(b), [b]);
  const [note, setNote] = useState(''); const [r, setR] = useState({ title: '', url: '', note: '', why: '' });
  return (
    <Page title="Brand taste" sub="Your feedback, the references you like, the voice learned from your real posts and how your past posts performed. All of it shapes ideas and scoring — visibly, never as a prediction of reach.">
      <Card title="What you told us" right={<small className="muted">Every reject, change request and edit is remembered</small>}>
        {fb.loading && !fb.data ? <Loading /> : <div className="stack" style={{ gap: 10 }}>
          {(fb.data?.lessons ?? []).length > 0 && <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>{fb.data!.lessons.map((l) => <Tag key={l.area} title={l.notes.join('\n')}>{l.area} · {l.count}×</Tag>)}</div>}
          {!(fb.data?.items ?? []).length ? <Empty compact title="No feedback yet">Reject, request changes or edit a project and it shows up here.</Empty> :
            <table className="beats"><thead><tr><th>When</th><th>Kind</th><th>Note</th><th /></tr></thead><tbody>{fb.data!.items.slice(0, 40).map((x) => <tr key={x.id} style={{ opacity: x.active ? 1 : 0.5 }}>
              <td style={{ whiteSpace: 'nowrap' }}>{ago(x.createdAt)}</td><td><Tag>{x.kind}</Tag> <small className="muted">{x.area}</small></td><td>{x.note}</td>
              <td><Btn small kind="ghost" onClick={() => void run(`f:${x.id}`, () => studio.setFeedback(b, x.id, !x.active), x.active ? 'Ignored from now on' : 'Used again').then(fb.reload)}>{x.active ? 'Ignore' : 'Use'}</Btn></td></tr>)}</tbody></table>}
          <div className="hstack" style={{ gap: 8 }}><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a standing note, e.g. “never use puns”" maxLength={600} aria-label="Feedback note" />
            <Btn onClick={() => void run('note', () => studio.addFeedback(b, note.trim()), 'Saved').then(() => { setNote(''); fb.reload(); })} disabled={note.trim().length < 3 || busy === 'note'}>Add</Btn></div>
        </div>}
      </Card>

      <Card title="Creative references" right={<small className="muted">Cited as inspiration, never copied</small>}>
        <div className="stack" style={{ gap: 10 }}>
          {refs.loading && !refs.data ? <Loading /> : !(refs.data ?? []).length ? <Empty compact title="No references">Add ads or posts you admire and say what you like about them. Ideas may cite them; ideas too close to one are rejected.</Empty> :
            <div className="stack" style={{ gap: 6 }}>{refs.data!.map((x) => <div key={x.id} className="hstack" style={{ gap: 8, alignItems: 'baseline' }}><b style={{ fontWeight: 600 }}>{x.title}</b><span className="muted grow">{x.note}{x.why ? ` — ${x.why}` : ''}</span>{x.url && <a href={x.url} target="_blank" rel="noreferrer noopener">link</a>}
              <Btn small kind="ghost" onClick={() => void run(`r:${x.id}`, () => studio.removeReference(b, x.id), 'Removed').then(refs.reload)}>Remove</Btn></div>)}</div>}
          <div className="grid2">
            <Field label="Title"><input value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} maxLength={160} /></Field>
            <Field label="Link (optional)"><input value={r.url} onChange={(e) => setR({ ...r, url: e.target.value })} placeholder="https://…" /></Field>
            <Field label="What happens in it"><input value={r.note} onChange={(e) => setR({ ...r, note: e.target.value })} maxLength={1500} /></Field>
            <Field label="What you like about it"><input value={r.why} onChange={(e) => setR({ ...r, why: e.target.value })} maxLength={600} /></Field>
          </div>
          <div><Btn onClick={() => void run('ref', () => studio.addReference(b, { title: r.title.trim(), url: r.url.trim() || null, note: r.note.trim(), why: r.why.trim() }), 'Reference added').then(() => { setR({ title: '', url: '', note: '', why: '' }); refs.reload(); })} disabled={r.title.trim().length < 2 || r.note.trim().length < 10 || busy === 'ref'}>Add reference</Btn></div>
        </div>
      </Card>

      <div className="grid2">
        <Card title="Voice learned from your posts">
          {voice.loading && !voice.data ? <Loading /> : voice.data ? (voice.data.posts < 5 ? <Banner kind="warn">{voice.data.summary}</Banner> : <div className="stack" style={{ gap: 8 }}>
            <p style={{ margin: 0 }}>{voice.data.summary}</p>
            <KeyFigures items={[{ label: 'Posts read', value: voice.data.posts }, { label: 'Words / post', value: Math.round(voice.data.avgWords) }, { label: 'Emoji / post', value: voice.data.emojiPerPost.toFixed(1) }, { label: 'Hashtags / post', value: voice.data.hashtagsPerPost.toFixed(1) }]} />
            {voice.data.phrases.length > 0 && <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>{voice.data.phrases.map((x) => <Tag key={x}>{x}</Tag>)}</div>}
          </div>) : null}
        </Card>
        <Card title="What worked for you before">
          {hist.loading && !hist.data ? <Loading /> : hist.data ? <div className="stack" style={{ gap: 8 }}>
            <small className="muted">{hist.data.note}</small>
            {[['Hook styles', hist.data.hookStyles], ['Concept types', hist.data.archetypes], ['Formats', hist.data.formats]].map(([label, rows]) => (rows as typeof hist.data.formats).length ? <div key={label as string}><b style={{ fontWeight: 600 }}>{label as string}</b>
              <div className="hstack" style={{ flexWrap: 'wrap', gap: 6, marginTop: 4 }}>{(rows as typeof hist.data.formats).map((x) => <Tag key={x.key} color={x.medianIndex >= 1.1 ? '#5fc9b8' : x.medianIndex <= 0.9 ? '#e3b45f' : undefined} title={`${x.n} posts`}>{x.key.replace(/_/g, ' ')} · {x.medianIndex.toFixed(2)}×</Tag>)}</div></div> : null)}
          </div> : null}
        </Card>
      </div>

      <Card title="Your media and rights" right={<small className="muted">Only items with confirmed rights are used in production or as music</small>}>
        {media.loading && !media.data ? <Loading /> : !(media.data ?? []).length ? <Empty compact title="No uploads">Upload photos, clips and music in Library.</Empty> :
          <table className="beats"><thead><tr><th>File</th><th>Tags (used to match shots)</th><th>Rights</th></tr></thead><tbody>{media.data!.map((m) => <tr key={m.id}>
            <td>{m.filename}<br /><small className="muted">{m.mime}</small></td>
            <td><TagEdit value={m.tags} onSave={(tags) => void run(`t:${m.id}`, () => studio.setRights(b, m.id, { tags }), 'Tags saved').then(media.reload)} /></td>
            <td><label className="hstack" style={{ gap: 6 }}><input type="checkbox" checked={m.rightsConfirmed} onChange={(e) => void run(`m:${m.id}`, () => studio.setRights(b, m.id, { rightsConfirmed: e.target.checked }), 'Saved').then(media.reload)} />I own or licensed it for social use</label></td></tr>)}</tbody></table>}
      </Card>
    </Page>
  );
}

function TagEdit({ value, onSave }: { value: string[]; onSave: (t: string[]) => void }) {
  const [v, setV] = useState(value.join(', '));
  const tags = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
  return <div className="hstack" style={{ gap: 6 }}><input value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. serum, bathroom, morning" aria-label="Tags" /><Btn small onClick={() => onSave(tags)} disabled={tags.join(',') === value.join(',')}>Save</Btn></div>;
}
