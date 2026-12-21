/**
 * Guida alla formattazione: per ogni elemento mostra il codice da scrivere e il risultato.
 * Il pulsante "Copia" copia l'esempio. Sarà apribile anche dall'editor (fase 3).
 */
import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { PageHeader } from '../layout/AppShell';
import { RichContent } from '../../render/RichContent';
import { EXAMPLES, EXAMPLE_IMAGE_NAME, EXAMPLE_IMAGE_SVG } from '../../render/examples';
import { db, hlcNow } from '../../db/db';
import { sha256 } from '../../lib/media';
import './guide.css';

/** Salva l'immagine di esempio usata dalla guida (una volta sola). */
async function ensureExampleImage(): Promise<void> {
  if (await db.media.get(EXAMPLE_IMAGE_NAME)) return;
  const blob = new Blob([EXAMPLE_IMAGE_SVG], { type: 'image/svg+xml' });
  await db.media.put({ id: EXAMPLE_IMAGE_NAME, updatedAt: hlcNow(), mime: blob.type, size: blob.size, hash: await sha256(blob), blob });
}

export function GuidePage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void ensureExampleImage().finally(() => setReady(true));
  }, []);
  return (
    <div className="page guide-page">
      <PageHeader title="Guida alla formattazione" subtitle="Scrivi a sinistra, ottieni a destra. Tutto funziona anche offline." />
      <nav className="guide-toc">
        {EXAMPLES.map((e) => (
          <a key={e.id} href={`#/guida`} onClick={(ev) => (ev.preventDefault(), document.getElementById(`ex-${e.id}`)?.scrollIntoView({ behavior: 'smooth' }))}>
            {e.title}
          </a>
        ))}
      </nav>
      {ready &&
        EXAMPLES.map((e) => (
          <section key={e.id} id={`ex-${e.id}`} className="guide-section">
            <h2>{e.title}</h2>
            {e.note && <p className="hint">{e.note}</p>}
            <div className="guide-pair">
              <CodeBox code={e.code} />
              <div className="guide-result surface">
                <RichContent markdown={e.code} />
              </div>
            </div>
          </section>
        ))}
    </div>
  );
}

function CodeBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="guide-code">
      <button
        className="btn btn-sm btn-ghost guide-copy"
        onClick={() => {
          void navigator.clipboard?.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copiato' : 'Copia'}
      </button>
      <pre>{code}</pre>
    </div>
  );
}
