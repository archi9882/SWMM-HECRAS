import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import terms from "../../content/terms.json";
import styles from "./TermTip.module.css";

export interface Term {
  id: string;
  plain: string;
  term: string;
  explain: string;
  effect: string;
}

export function getTerm(id: string): Term {
  const found = (terms as Term[]).find((term) => term.id === id);
  if (!found) throw new Error(`content/terms.json 沒有 ${id}`);
  return found;
}

/** 專業名稱，按了會出現白話說明。 */
export function TermTip({ id }: { id: string }) {
  const term = getTerm(id);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const popId = useId();
  const [place, setPlace] = useState<CSSProperties | null>(null);

  const toggle = () => {
    if (place) return setPlace(null);
    const box = button.current!.getBoundingClientRect();
    const left = Math.max(16, Math.min(box.left, window.innerWidth - 336));
    // 下方空間不夠就往上開
    setPlace(
      box.bottom + 220 < window.innerHeight
        ? { left, top: box.bottom + 6 }
        : { left, bottom: window.innerHeight - box.top + 6 },
    );
  };

  useEffect(() => {
    if (!place) return;
    const close = () => setPlace(null);
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!pop.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // 不要連外層的對話框一起關掉
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", close, true);
    };
  }, [place]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.term}
        aria-expanded={!!place}
        aria-controls={place ? popId : undefined}
        aria-label={`${term.term}是什麼？`}
        onClick={toggle}
      >
        {term.term}
      </button>
      {place &&
        createPortal(
          <div ref={pop} id={popId} role="note" className={styles.pop} style={place}>
            <strong>{term.term}</strong>
            <p>{term.plain}。{term.explain}</p>
            <p>{term.effect}</p>
          </div>,
          // 對話框在最上層，說明要放進去才看得到
          button.current?.closest("dialog") ?? document.body,
        )}
    </>
  );
}
