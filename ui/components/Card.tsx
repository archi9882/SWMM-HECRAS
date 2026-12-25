import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import styles from "./Card.module.css";
import { cx } from "./cx";

interface Look {
  /** 在 CardWall 裡的寬度：整排、三分之二、一半、三分之一。 */
  size?: "large" | "medium" | "half" | "small";
  tone?: "surface" | "tonal" | "dim";
}

const look = ({ size = "large", tone = "surface" }: Look) =>
  cx(styles.card, styles[size], tone !== "surface" && styles[tone]);

/** 卡片牆，裡面放 Card 或 ActionCard。 */
export function CardWall({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.wall, className)}>{children}</div>;
}

export interface CardProps extends HTMLAttributes<HTMLElement>, Look {
  /** 沒有內距，給滿版的圖用。 */
  flush?: boolean;
}

export function Card({ size, tone, flush, className, ...rest }: CardProps) {
  return (
    <section
      className={cx(look({ size, tone }), flush && styles.flush, className)}
      {...rest}
    />
  );
}

export type ActionCardProps = ButtonHTMLAttributes<HTMLButtonElement> & Look;

/** 整張都可以按的卡片。 */
export function ActionCard({ size = "small", tone, className, ...rest }: ActionCardProps) {
  return (
    <button
      type="button"
      className={cx(look({ size, tone }), styles.action, className)}
      {...rest}
    />
  );
}
