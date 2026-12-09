import { useState } from 'react';
import type { ViewCtx } from '../../context';
import { useOver } from '../../hooks/useOver';
import { NewField } from '../molecules/NewField';
import type { ArtifactDnd, ArtifactDrag } from './artifact-dnd';

/**
 * « New folder », right under the « By project » heading, as the
 * conversations have theirs (16/11): a click turns it into the field that
 * names it, and the folder exists though nothing is filed in it yet. An
 * artifact dropped on it goes straight into the folder it then names.
 * Escape, or an empty name, changes nothing.
 */
export function NewProject({ ctx, dnd }: { ctx: ViewCtx; dnd: ArtifactDnd }) {
  /** Naming a folder: for the artifact dropped here, or — `'empty'` — for none. */
  const [naming, setNaming] = useState<ArtifactDrag | 'empty' | undefined>();
  const { drag } = dnd;
  const [over, setOver] = useOver<true>(drag !== undefined);
  return (
    <NewField
      label={ctx.t('folder.new')}
      naming={naming !== undefined}
      onOpen={() => setNaming('empty')}
      onDone={(name) => {
        setNaming(undefined);
        if (name === undefined || naming === undefined) return;
        if (naming === 'empty') void ctx.act({ kind: 'artifact.newProject', name });
        else dnd.file(naming, name);
      }}
      className={over && 'drop-in'}
      drop={{
        onDragOver: (e) => {
          if (drag === undefined) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (!over) setOver(true);
        },
        onDragLeave: () => setOver(undefined),
        onDrop: (e) => {
          if (drag === undefined) return;
          e.preventDefault();
          setNaming(drag);
          dnd.setDrag(undefined);
        },
      }}
    />
  );
}
