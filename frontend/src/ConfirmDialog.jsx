import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import './confirm-dialog.css';

export default function ConfirmDialog({ request, onClose }) {
  const dialog = useRef(null), titleId = useId(), descriptionId = useId();
  useEffect(() => {
    if (!request) return;
    const previous = document.activeElement;
    dialog.current.showModal();
    return () => { previous?.focus({ preventScroll: true }); };
  }, [request]);
  if (!request) return null;
  return createPortal(<dialog ref={dialog} className="repiano-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <h2 id={titleId}>{request.title}</h2>
    <p id={descriptionId}>{request.message}</p>
    <div className="repiano-dialog-actions">
      <button type="button" autoFocus onClick={onClose}>Cancelar</button>
      <button type="button" className="dialog-confirm" onClick={() => { onClose(); request.onConfirm(); }}>{request.confirmLabel}</button>
    </div>
  </dialog>, document.body);
}
