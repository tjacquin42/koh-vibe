import type { ReactNode } from 'react';

/** The small heading over a part of a tab that does not fold: « Limits », « By project ». */
export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="sec sec-label">{children}</h2>;
}

/** A heading with how many it holds beside it, over a part that does not fold: the sections of a conversation's sheet. */
export function SectionTitle({ children, count }: { children: ReactNode; count: number }) {
  return (
    <h2 className="sec">
      {children} <span className="n">{count}</span>
    </h2>
  );
}
