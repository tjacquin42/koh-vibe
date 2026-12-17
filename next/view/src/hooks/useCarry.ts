import { useCallback, useMemo, useRef, useState } from 'react';
import { FILED_MS, useFlash } from './useFlash';

/** An artifact picked up in the Artifacts tab. */
export interface Carried {
  slug: string;
  title: string;
}

/**
 * An artifact on its way from the Artifacts tab to a folder of conversations
 * (09/12). The folders are on another tab: while one is in hand the Sessions
 * tab lights up, opens under it (hooks/useSpringOpen.ts), and the folders
 * there take it as they take one dragged from another folder. Let go of — on
 * a folder or anywhere — the sidebar comes back to the tab it was picked up
 * in, as a folder of the Finder closes again after the drop.
 */
export interface Carry {
  /** The one in hand, from the moment it is picked up until it is let go of. */
  artifact: Carried | undefined;
  take(a: Carried): void;
  /** Opens the tab of the folders under it. */
  open(): void;
  /** Let go of: back to the tab it came from, if the tabs changed for it. Asked twice — by the folder, then by the row — it answers once. */
  drop(): void;
  /** The folder one was just filed in, by name, for the moment its row says so. */
  filed: { slug: string; folder: string } | undefined;
  /** The host has filed it. */
  file(slug: string, folder: string): void;
}

export function useCarry(go: { open(): void; back(): void }): Carry {
  const [artifact, setArtifact] = useState<Carried | undefined>();
  const [filed, flashFiled] = useFlash<{ slug: string; folder: string }>(FILED_MS);
  // What the handlers read: a row out of sight, a folder mid-drop, may hold the callbacks of an earlier draw.
  const held = useRef<Carried | undefined>(undefined);
  const moved = useRef(false);
  const latest = useRef(go);
  latest.current = go;
  const take = useCallback((a: Carried): void => {
    held.current = a;
    setArtifact(a);
  }, []);
  const open = useCallback((): void => {
    if (held.current === undefined) return;
    moved.current = true;
    latest.current.open();
  }, []);
  const drop = useCallback((): void => {
    if (held.current === undefined) return;
    held.current = undefined;
    setArtifact(undefined);
    if (!moved.current) return;
    moved.current = false;
    latest.current.back();
  }, []);
  const file = useCallback((slug: string, folder: string): void => flashFiled({ slug, folder }), [flashFiled]);
  return useMemo(() => ({ artifact, take, open, drop, filed, file }), [artifact, take, open, drop, filed, file]);
}
