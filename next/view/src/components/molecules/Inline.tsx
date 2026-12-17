import { useRef, useState, type ReactNode } from 'react';
import { TEXT_MENU } from '../../lib/menu-context';

/** A name typed in place: Enter keeps it, Escape gives up (`undefined`), and so does an emptied field. */
export function NameInput({
  initial,
  label,
  max,
  onDone,
}: {
  initial: string;
  label: string;
  max: number;
  onDone(name: string | undefined): void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (name: string | undefined): void => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  const kept = (): string | undefined => (value.trim() === '' ? undefined : value.trim());
  return (
    <input
      data-vscode-context={TEXT_MENU}
      className="name-input"
      aria-label={label}
      value={value}
      maxLength={max}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(kept());
        if (e.key === 'Escape') finish(undefined);
      }}
      onBlur={() => finish(kept())}
    />
  );
}

/**
 * A question asked in place, for what cannot be undone or acts for real —
 * a red button when it destroys, a plain one when it only acts.
 */
export function Confirm({
  children,
  yes,
  no,
  danger,
  onYes,
  onNo,
}: {
  children: ReactNode;
  yes: string;
  no: string;
  danger: boolean;
  onYes(): void;
  onNo(): void;
}) {
  return (
    <div className={danger ? 'confirm' : 'confirm calm'} role="alertdialog">
      <p>{children}</p>
      <div className="confirm-btns">
        <button type="button" className={danger ? 'btn-danger' : 'btn-go'} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="btn-ghost" onClick={onNo}>
          {no}
        </button>
      </div>
    </div>
  );
}
