import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * 「?」を押すと説明が開く。画面に文字を並べず、必要な人だけが読めるようにする。Esc と外側のクリックで閉じる。右端では左へ開く。
 * 段落（p）や見出しの中にも置けるように、文中に置ける要素（span と button）だけで作る（details は p の中に置けない）。
 */
export function Help({ children, label = '説明' }: { children: ReactNode; label?: string }) {
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [toLeft, setToLeft] = useState(false);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const rect = root.current?.getBoundingClientRect();
    // 幅 16rem（256px）の説明が、右の端からはみ出すときは、左へ開く
    setToLeft(Boolean(rect && rect.left + 256 > window.innerWidth - 8));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: Event) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <span ref={root} className="relative ml-1 inline-block align-middle text-xs font-normal">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-border text-[10px] text-muted-foreground"
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      <span
          id={id}
          role="note"
          hidden={!open}
          className={`absolute z-[1200] mt-1 block w-64 max-w-[calc(100vw-2rem)] rounded border border-border bg-card p-2 text-left text-xs text-foreground shadow ${toLeft ? 'right-0' : 'left-0'}`}
        >
          {children}
        </span>
    </span>
  );
}
