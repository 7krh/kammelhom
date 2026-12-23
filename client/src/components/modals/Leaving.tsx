import React, { useEffect, useRef, useState } from 'react';

const LEAVE_MS = 150;

/** Keeps a closed window, tray or drawer on screen, out of reach, while it slides away (index.css). */
export const Leaving: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const open = Boolean(children);
  const last = useRef<React.ReactNode>(null);
  const [gone, setGone] = useState(true);
  if (open) last.current = children;

  useEffect(() => {
    if (open) {
      setGone(false);
      return;
    }
    const id = window.setTimeout(() => setGone(true), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [open]);

  if (!open && gone) return null;
  return (
    <div className="contents" data-leaving={open ? undefined : ''} inert={!open}>
      {last.current}
    </div>
  );
};
