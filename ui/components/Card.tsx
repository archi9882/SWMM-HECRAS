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

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, "title">, Look {
  /** 沒有內距，給滿版的圖用。 */
  flush?: boolean;
  /** 面板上方的標題列，像 CFD 軟體的面板名稱。 */
  title?: ReactNode;
  /** 標題列右邊的按鈕。 */
  actions?: ReactNode;
  /** 有標題列時，內容區的 class。 */
  bodyClassName?: string;
}

export function Card({
  size,
  tone,
  flush,
  title,
  actions,
  className,
  bodyClassName,
  children,
  ...rest
}: CardProps) {
  const titled = title !== undefined;
  return (
    <section
      className={cx(look({ size, tone }), titled ? styles.titled : flush && styles.flush, className)}
      {...rest}
    >
      {titled ? (
        <>
          <header className={styles.head}>
            <h2>{title}</h2>
            {actions && <div className={styles.actions}>{actions}</div>}
          </header>
          <div className={cx(styles.body, flush && styles.flush, bodyClassName)}>{children}</div>
        </>
      ) : (
        children
      )}
    </section>
  );
}

/** 深色的模型視窗，放立體圖或平面圖。 */
export function Viewport({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx(styles.viewport, className)} {...rest} />;
}

/** 疊在深色視窗上的小面板，放圖例、模型清單或工具。 */
export function ViewChip({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx(styles.chip, className)} {...rest} />;
}

/** 顏色代表數值時的色帶。 */
export function Legend({ title, low, high }: { title: ReactNode; low: ReactNode; high: ReactNode }) {
  return (
    <div className={styles.legend}>
      <span className={styles.legendTitle}>{title}</span>
      <span aria-hidden="true" className={styles.ramp} />
      <span className={styles.legendEnds}>
        <span>{low}</span>
        <span>{high}</span>
      </span>
    </div>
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
