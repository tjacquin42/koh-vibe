import type { Ref } from 'react';
import type { Translate } from '../../i18n';
import { ariaKey, KEYS, withKey } from '../../lib/shortcuts';
import { TEXT_MENU } from '../../lib/menu-context';
import { Icon } from '../atoms/Icon';
import { IconButton } from '../atoms/IconButton';

/** The sidebar's search: Escape or its × empties it, and the tabs come back. Its key (⌘F) is said in its placeholder. */
export function SearchBox({ t, query, onChange, inputRef }: { t: Translate; query: string; onChange(q: string): void; inputRef?: Ref<HTMLInputElement> }) {
  return (
    <div className="search">
      <Icon name="search" />
      <input
        ref={inputRef}
        data-vscode-context={TEXT_MENU}
        type="search"
        value={query}
        placeholder={withKey(t('search.placeholder'), KEYS.search, t)}
        aria-keyshortcuts={ariaKey(KEYS.search)}
        aria-label={t('search.label')}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onChange('');
        }}
      />
      {query.length > 0 && <IconButton icon="close" label={t('search.clear')} onClick={() => onChange('')} />}
    </div>
  );
}
