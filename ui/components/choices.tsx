import { type CSSProperties, type ReactNode, useId } from "react";
import styles from "./choices.module.css";
import { cx } from "./cx";

export interface Choice<T extends string> {
  value: T;
  label: string;
  description?: string;
  /** 放在上方的圖。 */
  picture?: ReactNode;
  /** 右側小字，例如「建議」。 */
  tag?: string;
}

export interface ChoiceCardsProps<T extends string> {
  /** 給螢幕報讀器的題目。 */
  label: string;
  options: ReadonlyArray<Choice<T>>;
  /** 還沒選是 null。 */
  value: T | null;
  onChange(value: T): void;
  /** 每張卡片至少多寬，放得下就會並排。不填就一排一張。 */
  minWidth?: number;
}

export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
  minWidth,
}: ChoiceCardsProps<T>) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={styles.cards}
      style={minWidth ? ({ "--choice-min": `${minWidth}px` } as CSSProperties) : undefined}
    >
      {options.map((option) => (
        <label
          key={option.value}
          className={cx(styles.choice, !!option.picture && styles.withPicture)}
        >
          {option.picture && <span className={styles.picture}>{option.picture}</span>}
          <span className={styles.row}>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span className={styles.text}>
              <span className={styles.name}>{option.label}</span>
              {option.description && (
                <span className={styles.description}>{option.description}</span>
              )}
            </span>
            {option.tag && <span className={styles.tag}>{option.tag}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

export interface SegmentedProps<T extends string> {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange(value: T): void;
}

/** 二到五個短選項的切換，也用來當分頁。 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<T>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={styles.segmented}>
      {options.map((option) => (
        <label key={option.value} className={styles.segment}>
          <input
            type="radio"
            name={name}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
