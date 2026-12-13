import { useRef, type CSSProperties, type DragEvent } from 'react';
import { cx } from '../../lib/cx';
import { useFlip } from '../../hooks/useFlip';
import { useIconsOnly } from '../../hooks/useIconsOnly';
import { useReorder } from '../../hooks/useReorder';
import { useSpringOpen } from '../../hooks/useSpringOpen';
import { ariaKey, keyLabel, tabKey } from '../../lib/shortcuts';
import { Icon, type IconName } from '../atoms/Icon';

/**
 * A bar of tabs — the sidebar's, the cockpit's views — one component for
 * both (16/11): an icon each and its name beside it, in the order the user
 * dragged them to (hooks/useReorder.ts). When a name would not fit, every tab
 * shows its icon alone and the name is the tooltip (hooks/useIconsOnly.ts) —
 * never a name cut short.
 *
 * One tab can be where something carried is taken (`dropTarget`, 09/12): it
 * lights up, a bubble under the bar says what for, and it opens once the
 * pointer has stayed over it (hooks/useSpringOpen.ts).
 */
export function TabBar<T extends string>({
  className,
  label,
  order,
  selected,
  icon,
  name,
  iconSize,
  flipKey,
  controls,
  animate,
  onSelect,
  onOrder,
  dropTarget,
  numbered,
}: {
  className: string;
  label: string;
  order: readonly T[];
  /** None while something else covers what the tabs show (a sheet). */
  selected: T | undefined;
  icon: Readonly<Record<T, IconName>>;
  name(id: T): string;
  iconSize?: number;
  /** What tells this bar's tabs from another's when they slide (hooks/useFlip.ts). */
  flipKey: string;
  /** The panel the tabs switch, by id. */
  controls?: string;
  animate: boolean;
  onSelect(id: T): void;
  onOrder(order: T[]): void;
  /** The tab to carry what is in hand to, what the bubble says, and what opening it does. None once it is the tab in front. */
  dropTarget?: { id: T; hint: string; onOpen(): void } | undefined;
  /** Its first nine tabs are reached by their number (lib/shortcuts.ts), said in brackets in their tooltip. */
  numbered?: boolean;
}) {
  const nav = useRef<HTMLElement>(null);
  useFlip(nav, animate);
  const { shown, itemProps, barProps } = useReorder(order, onOrder);
  const iconsOnly = useIconsOnly(nav);
  const spring = useSpringOpen(() => dropTarget?.onOpen());
  const target = dropTarget !== undefined && dropTarget.id !== selected && shown.includes(dropTarget.id) ? dropTarget : undefined;
  return (
    <nav ref={nav} className={cx('tabbar', className, iconsOnly && 'icons-only')} role="tablist" aria-label={label} {...barProps}>
      {shown.map((id, index) => {
        const item = itemProps(id);
        const key = numbered === true ? tabKey(index) : undefined;
        const lit = target?.id === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            data-flip={`${flipKey}:${id}`}
            data-name={name(id)}
            aria-selected={selected === id}
            aria-controls={controls}
            aria-label={iconsOnly ? name(id) : undefined}
            data-tip={key !== undefined ? `${name(id)} (${keyLabel(key)})` : iconsOnly ? name(id) : undefined}
            aria-keyshortcuts={key === undefined ? undefined : ariaKey(key)}
            onClick={() => onSelect(id)}
            {...item}
            {...(lit
              ? {
                  // With the Animations setting on, the halo breathes; off, it only shows.
                  className: cx('tab-target', spring.armed && 'armed', animate && 'moving'),
                  onDragEnter: spring.props.onDragEnter,
                  onDragLeave: spring.props.onDragLeave,
                  // The bar's own drag — its tabs put in order — is not live while something else is carried: each is asked, one answers.
                  onDragOver: (e: DragEvent<HTMLElement>) => {
                    item.onDragOver(e);
                    spring.props.onDragOver(e);
                  },
                  onDrop: (e: DragEvent<HTMLElement>) => {
                    item.onDrop(e);
                    spring.props.onDrop(e);
                  },
                }
              : {})}
          >
            {iconSize === undefined ? <Icon name={icon[id]} /> : <Icon name={icon[id]} size={iconSize} />}
            {!iconsOnly && <span>{name(id)}</span>}
          </button>
        );
      })}
      {target !== undefined && (
        // Under the bar, its arrow under the lit tab; `--at` is how far along the bar that tab stands.
        <span className="tab-hint" role="status" style={{ '--at': (shown.indexOf(target.id) + 0.5) / shown.length } as CSSProperties}>
          {target.hint}
        </span>
      )}
    </nav>
  );
}
