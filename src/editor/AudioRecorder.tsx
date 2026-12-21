/** Registrazione audio dal microfono (MediaRecorder), per allegare la pronuncia o una spiegazione a voce. */
import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { Dialog } from '../ui/components/overlays';

function pickMime(): string {
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  return options.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) ?? '';
}

export function AudioRecorder({ onClose, onDone }: { onClose: () => void; onDone: (f: File) => void }) {
  const [state, setState] = useState<'idle' | 'rec' | 'error'>('idle');
  const [error, setError] = useState('');
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);

  const stopAll = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => () => stopAll(), []);
  useEffect(() => {
    if (state !== 'rec') return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  const start = async () => {
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickMime();
      const r = new MediaRecorder(stream.current, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        stopAll();
        const type = (r.mimeType || mime || 'audio/webm').split(';')[0];
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunks.current, { type });
        const d = new Date();
        const name = `registrazione-${d.toISOString().slice(0, 19).replace(/[-:T]/g, '')}.${ext}`;
        onDone(new File([blob], name, { type }));
      };
      r.start();
      rec.current = r;
      setSecs(0);
      setState('rec');
    } catch (e) {
      setError((e as Error).name === 'NotAllowedError' ? 'Permesso per il microfono negato. Consentilo nelle impostazioni del browser.' : `Microfono non disponibile (${(e as Error).message}).`);
      setState('error');
    }
  };

  const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  return (
    <Dialog
      open
      onClose={() => {
        rec.current?.state === 'recording' && (rec.current.onstop = null, rec.current.stop());
        stopAll();
        onClose();
      }}
      title="Registra audio"
      width={360}
    >
      <div className="recorder">
        {state === 'error' ? (
          <p className="recorder-error">{error}</p>
        ) : state === 'rec' ? (
          <>
            <div className="recorder-time">
              <span className="rec-dot" /> {mm}
            </div>
            <button className="btn btn-danger btn-lg" onClick={() => rec.current?.stop()}>
              <Square size={18} fill="currentColor" /> Ferma e inserisci
            </button>
          </>
        ) : (
          <>
            <p className="hint">La registrazione viene salvata nella carta e funziona anche offline.</p>
            <button className="btn btn-primary btn-lg" onClick={() => void start()}>
              <Mic size={18} /> Inizia a registrare
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
