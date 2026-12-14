import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const confirmDialog = useRef(null);

  useEffect(() => {
    if (!confirmState) return;
    const dialog = confirmDialog.current;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (trigger?.isConnected) trigger.focus();
    };
  }, [confirmState]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message, type = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => dismissToast(id), 4000);
    },
    [dismissToast]
  );

  const confirm = useCallback(({ title, message, confirmLabel = 'Confirm', danger = false }) => {
    return new Promise((resolve) => {
      setConfirmState({
        title,
        message,
        confirmLabel,
        danger,
        onResolve: (result) => {
          setConfirmState(null);
          resolve(result);
        },
      });
    });
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, confirm }}>
      {children}

      {/* Non-blocking Toasts Stack */}
      <div aria-live="polite" aria-atomic="false" className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-[9000] flex max-w-[calc(100vw-2rem)] flex-col gap-2 pointer-events-none sm:bottom-4 sm:max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl shadow-lg border text-xs font-semibold ${
              t.type === 'success'
                ? 'bg-emerald-950 text-emerald-50 border-emerald-700'
                : t.type === 'error'
                ? 'bg-rose-950 text-rose-50 border-rose-700'
                : 'bg-[#0B1F3A] text-white border-slate-700'
            }`}
          >
            {t.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : t.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed">{t.message}</span>
            <button
              onClick={() => dismissToast(t.id)}
              className="text-white/60 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Styled Confirmation Dialog */}
      {confirmState && (
        <dialog ref={confirmDialog} aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message"
          onCancel={(event) => { event.preventDefault(); confirmState.onResolve(false); }}
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl backdrop:bg-slate-950/60 backdrop:backdrop-blur-xs">
          <div className="space-y-4">
            <div>
              <h3 id="confirm-dialog-title" className="text-sm font-extrabold text-[#0B1F3A]">{confirmState.title}</h3>
              <p id="confirm-dialog-message" className="text-xs text-slate-600 mt-1.5 leading-relaxed">{confirmState.message}</p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                autoFocus
                type="button"
                onClick={() => confirmState.onResolve(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => confirmState.onResolve(true)}
                className={`px-4 py-2 rounded-lg text-xs font-extrabold text-white cursor-pointer ${
                  confirmState.danger
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#0B1F3A] hover:bg-[#132E53]'
                }`}
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
