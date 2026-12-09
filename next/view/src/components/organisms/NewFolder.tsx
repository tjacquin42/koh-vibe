import { useState } from 'react';
import type { ViewCtx } from '../../context';
import { NewField } from '../molecules/NewField';

/** « New folder », at the foot of the folders: a click turns it into the field that names it. */
export function NewFolder({ ctx }: { ctx: ViewCtx }) {
  const [naming, setNaming] = useState(false);
  return (
    <NewField
      label={ctx.t('folder.new')}
      naming={naming}
      onOpen={() => setNaming(true)}
      onDone={(name) => {
        setNaming(false);
        if (name !== undefined) void ctx.act({ kind: 'folder.create', name });
      }}
    />
  );
}
