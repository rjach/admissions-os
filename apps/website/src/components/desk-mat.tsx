import { type ReactNode } from 'react';
import { FolderArt } from './home/sketches';

/**
 * The dark desk mat that closes a page: one invitation, with a student file lying on it.
 *
 * @param hand - An optional handwritten line above the title.
 * @param children - The buttons.
 */
export function DeskMat({
  hand,
  title,
  lede,
  children,
}: {
  hand?: string;
  title: ReactNode;
  lede: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="callout callout-home rise">
      <div className="callout-copy">
        {hand ? <p className="hand callout-hand">{hand}</p> : null}
        <h2 className="title">{title}</h2>
        <p className="lede">{lede}</p>
        <div className="actions">{children}</div>
      </div>
      <FolderArt />
    </div>
  );
}
