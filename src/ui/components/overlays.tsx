/**
 * Sovrapposizioni riutilizzabili:
 *  - toast (avvisi in basso, con pulsante "Annulla" opzionale)
 *  - dialoghi modali (su telefono appaiono come pannello dal basso)
 *  - conferma e richiesta testo via promessa: `await confirm({...})`, `await prompt({...})`
 *  - menu a comparsa
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './components.css';

/* ===================== Toast ===================== */

interface ToastItem {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'default' | 'error';
}

interface ToastApi {
  show: (message: string, opts?: { actionLabel?: string; onAction?: () => void; duration?: number; tone?: 'default' | 'error' }) => void;
}

const ToastCtx = createContext<ToastApi>({ show: () => {} });
export const useToast = () => useContext(ToastCtx);

let toastSeq = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback<ToastApi['show']>(
    (message, opts = {}) => {
      const id = toastSeq++;
      setItems((l) => [...l.slice(-2), { id, message, actionLabel: opts.actionLabel, onAction: opts.onAction, tone: opts.tone }]);
      setTimeout(() => dismiss(id), opts.duration ?? (opts.onAction ? 6000 : 3500));
    },
    [dismiss],
  );
  return (
    <ToastCtx.Provider value={{ show }}>
      {children}
      {createPortal(
        <div className="toast-stack" role="status" aria-live="polite">
          {items.map((t) => (
            <div key={t.id} className={`toast ${t.tone === 'error' ? 'toast-error' : ''}`}>
              <span>{t.message}</span>
              {t.actionLabel && (
                <button
                  className="toast-action"
                  onClick={() => {
                    t.onAction?.();
                    dismiss(t.id);
                  }}
                >
                  {t.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

/* ===================== Dialog ===================== */

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  width = 460,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    // focus sul primo campo
    setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>('[data-autofocus], input, textarea, select, button.btn-primary');
      el?.focus();
    }, 30);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="dialog-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" ref={ref} style={{ maxWidth: width }}>
        {title && (
          <div className="dialog-head">
            <h2>{title}</h2>
            <button className="icon-btn sm" onClick={onClose} aria-label="Chiudi">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ===================== Confirm / Prompt via promessa ===================== */

interface ConfirmOpts {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}
interface PromptOpts {
  title: string;
  label?: string;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
  hint?: string;
}

interface DialogsApi {
  confirm: (o: ConfirmOpts) => Promise<boolean>;
  prompt: (o: PromptOpts) => Promise<string | null>;
}

const DialogsCtx = createContext<DialogsApi>({
  confirm: async () => false,
  prompt: async () => null,
});
export const useDialogs = () => useContext(DialogsCtx);

type Pending =
  | { kind: 'confirm'; opts: ConfirmOpts; resolve: (v: boolean) => void }
  | { kind: 'prompt'; opts: PromptOpts; resolve: (v: string | null) => void };

export function DialogsProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [text, setText] = useState('');

  const confirm = useCallback((opts: ConfirmOpts) => new Promise<boolean>((resolve) => setPending({ kind: 'confirm', opts, resolve })), []);
  const prompt = useCallback(
    (opts: PromptOpts) =>
      new Promise<string | null>((resolve) => {
        setText(opts.initial ?? '');
        setPending({ kind: 'prompt', opts, resolve });
      }),
    [],
  );

  const close = (ok: boolean) => {
    if (!pending) return;
    if (pending.kind === 'confirm') pending.resolve(ok);
    else pending.resolve(ok && text.trim() ? text.trim() : null);
    setPending(null);
  };

  return (
    <DialogsCtx.Provider value={{ confirm, prompt }}>
      {children}
      <Dialog
        open={!!pending}
        onClose={() => close(false)}
        title={pending?.opts.title}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => close(false)}>
              Annulla
            </button>
            <button
              className={`btn ${pending?.kind === 'confirm' && pending.opts.danger ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => close(true)}
              disabled={pending?.kind === 'prompt' && !text.trim()}
            >
              {pending?.opts.confirmLabel ?? 'Conferma'}
            </button>
          </>
        }
      >
        {pending?.kind === 'confirm' && pending.opts.message && <div className="muted">{pending.opts.message}</div>}
        {pending?.kind === 'prompt' && (
          <form
            className="field"
            onSubmit={(e) => {
              e.preventDefault();
              close(true);
            }}
          >
            {pending.opts.label && <label htmlFor="prompt-input">{pending.opts.label}</label>}
            <input
              id="prompt-input"
              className="input"
              value={text}
              placeholder={pending.opts.placeholder}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              data-autofocus
            />
            {pending.opts.hint && <span className="hint">{pending.opts.hint}</span>}
          </form>
        )}
      </Dialog>
    </DialogsCtx.Provider>
  );
}

/* ===================== Menu ===================== */

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * Menu a comparsa ancorato a un elemento. Su schermi stretti appare come pannello dal basso,
 * più comodo da raggiungere col pollice.
 */
export function Menu({
  anchor,
  items,
  onClose,
}: {
  anchor: HTMLElement | null;
  items: (MenuItem | 'sep')[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const mobile = window.matchMedia('(max-width: 720px)').matches;

  useLayoutEffect(() => {
    if (!anchor || mobile) return;
    const r = anchor.getBoundingClientRect();
    const menu = ref.current;
    const mw = menu?.offsetWidth ?? 220;
    const mh = menu?.offsetHeight ?? 200;
    let left = r.right - mw;
    if (left < 8) left = Math.min(r.left, window.innerWidth - mw - 8);
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    setPos({ top, left });
  }, [anchor, mobile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!anchor) return null;
  return createPortal(
    <div className={`menu-overlay ${mobile ? 'sheet' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="menu"
        role="menu"
        style={mobile ? undefined : { top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      >
        {items.map((it, i) =>
          it === 'sep' ? (
            <div key={i} className="menu-sep" />
          ) : (
            <button
              key={i}
              role="menuitem"
              className={`menu-item ${it.danger ? 'danger' : ''}`}
              disabled={it.disabled}
              onClick={() => {
                onClose();
                it.onSelect();
              }}
            >
              {it.icon && <span className="menu-icon">{it.icon}</span>}
              {it.label}
            </button>
          ),
        )}
      </div>
    </div>,
    document.body,
  );
}
