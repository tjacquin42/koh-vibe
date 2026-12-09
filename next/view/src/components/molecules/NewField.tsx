import type { ButtonHTMLAttributes } from 'react';
import { MAX_NAME } from '../../../../src/shared/actions';
import { cx } from '../../lib/cx';
import { Icon } from '../atoms/Icon';
import { NameInput } from './Inline';

/**
 * « New folder » — of conversations, of artifacts: a dashed line that a
 * click turns into the field that names it. Whoever uses it keeps whether it
 * is being named (`naming`), and hears the name — nothing for Escape or an
 * empty one. `drop`: what it does with something carried onto it.
 */
export function NewField({
  label,
  naming,
  onOpen,
  onDone,
  className,
  drop,
}: {
  label: string;
  naming: boolean;
  onOpen(): void;
  onDone(name: string | undefined): void;
  className?: string | false;
  drop?: Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>;
}) {
  if (naming) {
    return (
      <div className="new-folder open">
        <Icon name="plus" />
        <NameInput initial="" max={MAX_NAME} label={label} onDone={onDone} />
      </div>
    );
  }
  return (
    <button type="button" className={cx('new-folder', className)} onClick={onOpen} {...drop}>
      <Icon name="plus" /> {label}
    </button>
  );
}
