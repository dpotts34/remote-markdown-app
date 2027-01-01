import type { ComponentChildren } from 'preact';

interface Props {
  title: string;
  confirm: string;
  cancel: string;
  busy?: boolean;
  onConfirm(): void;
  onCancel(): void;
  children: ComponentChildren;
}

export function ConfirmDialog({ title, confirm, cancel, busy = false, onConfirm, onCancel, children }: Props) {
  return <div class="confirm-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="confirm-heading" class="panel confirm-panel">
    <h1 id="confirm-heading">{title}</h1>
    {children}
    <button type="button" onClick={onConfirm} disabled={busy}>{confirm}</button>
    <button type="button" class="secondary-button" onClick={onCancel} disabled={busy}>{cancel}</button>
  </section></div>;
}

export function DiscardDraftDialog({ onConfirm, onCancel }: Pick<Props, 'onConfirm' | 'onCancel'>) {
  return <ConfirmDialog title="Discard this draft?" confirm="Discard for good" cancel="Keep draft" onConfirm={onConfirm} onCancel={onCancel}>
    <p>Your unsaved changes will be removed from this phone.</p>
  </ConfirmDialog>;
}
