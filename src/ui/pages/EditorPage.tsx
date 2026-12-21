/** Pagine dell'editor: nuova carta (/aggiungi?mazzo=…) e modifica (/carta/:id). */
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '../layout/AppShell';
import { NoteEditor } from '../../editor/NoteEditor';

function Back() {
  const navigate = useNavigate();
  return (
    <button className="icon-btn back-btn" onClick={() => (history.length > 1 ? navigate(-1) : navigate('/'))} aria-label="Indietro">
      <ArrowLeft size={20} />
    </button>
  );
}

export function AddCardPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const deck = params.get('mazzo');
  return (
    <div className="page page-wide">
      <PageHeader back={<Back />} title="Nuova carta" />
      <NoteEditor initialDeckId={deck} onClose={() => (deck ? navigate(`/mazzo/${deck}`) : navigate(-1))} />
    </div>
  );
}

export function EditCardPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const close = () => (history.length > 1 ? navigate(-1) : navigate('/'));
  return (
    <div className="page page-wide">
      <PageHeader back={<Back />} title="Modifica carta" />
      <NoteEditor key={id} noteId={id} onClose={close} onSaved={close} />
    </div>
  );
}
