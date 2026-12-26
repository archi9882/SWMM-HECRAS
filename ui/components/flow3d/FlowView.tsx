import { type CanvasHTMLAttributes, useEffect, useRef } from "react";
import { Flow3D, type Flow3DOptions, runLoop, type Scene } from "./engine.js";

export interface FlowViewProps extends Omit<CanvasHTMLAttributes<HTMLCanvasElement>, "onClick"> {
  /** 每一格都會呼叫，回傳這一刻要畫的樣子。 */
  scene(clock: number): Scene;
  options?: Flow3DOptions;
  /** 點到物件時，給 engine.js 的物件代號。拖曳轉動後放開不算。 */
  onPick?(id: string | null): void;
  /** 給看不到畫面的人的說明。 */
  label: string;
}

/** 立體視窗。看不見時不畫；使用者要求減少動態效果時停在靜止畫面。 */
export function FlowView({ scene, options = {}, onPick, label, ...rest }: FlowViewProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(scene);
  latest.current = scene;
  const view = useRef<Flow3D | null>(null);
  const settings = JSON.stringify(options);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.getContext !== "function" || !el.getContext("2d")) return;
    const flow = new Flow3D(el, JSON.parse(settings));
    view.current = flow;
    let clock = 0;
    const stop = runLoop(
      () => [{ v: flow, s: () => latest.current(clock) }],
      (dt, moving) => {
        if (moving) clock += dt;
      },
    );
    return () => {
      stop();
      view.current = null;
    };
  }, [settings]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      onClick={(event) => {
        const flow = view.current;
        if (!onPick || !flow || flow.dragged) return;
        const box = event.currentTarget.getBoundingClientRect();
        onPick(flow.pick(event.clientX - box.left, event.clientY - box.top));
      }}
      {...rest}
    />
  );
}
