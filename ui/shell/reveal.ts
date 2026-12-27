// 切換新手、進階模式時的圓形展開：新畫面從按下的按鈕往外展開，2 秒。
// 用瀏覽器的 View Transitions；不支援、使用者減少動態效果或關掉動畫時直接切換。

import { flushSync } from "react-dom";

const KEY = "hydro.modeAnimation";
const DURATION_MS = 2000;

export const animationOn = () => localStorage.getItem(KEY) !== "off";

export const setAnimation = (on: boolean) => localStorage.setItem(KEY, on ? "on" : "off");

type WithTransitions = Document & {
  startViewTransition?(update: () => void): { ready: Promise<void> };
};

export function reveal(from: HTMLElement | null, commit: () => void) {
  const doc = document as WithTransitions;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || reduced || !animationOn()) {
    commit();
    return;
  }
  const box = from?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : window.innerWidth / 2;
  const y = box ? box.top + box.height / 2 : 0;
  const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.style.setProperty("--reveal-x", `${x}px`);
  root.style.setProperty("--reveal-y", `${y}px`);
  doc
    .startViewTransition(() => flushSync(commit))
    .ready.then(() =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
        {
          duration: DURATION_MS,
          easing: "cubic-bezier(0.65, 0, 0.35, 1)",
          fill: "forwards",
          pseudoElement: "::view-transition-new(root)",
        },
      ),
    )
    .catch(() => {});
}
