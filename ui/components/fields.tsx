import { type ReactNode, useEffect, useId, useState } from "react";
import { cx } from "./cx";
import styles from "./fields.module.css";
import { TermTip } from "./TermTip";

export interface FieldProps {
  label: string;
  /** content/terms.json 的 id，會顯示專業名稱與說明按鈕。 */
  term?: string;
  help?: ReactNode;
  error?: string | null;
  /** 這個值是「我不知道」套用的建議值。 */
  assumed?: boolean;
}

function Field({
  id,
  label,
  term,
  help,
  error,
  assumed,
  extra,
  children,
}: FieldProps & { id: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <div className={styles.label}>
        <label htmlFor={id}>{label}</label>
        {term && <TermTip id={term} />}
        {assumed && (
          <span className={styles.assumed} title="這是軟體先幫你填的建議值，改過就不再是假設。">
            假設
          </span>
        )}
        {extra}
      </div>
      {children}
      {error ? (
        <span id={`${id}-note`} className={styles.error} role="alert">
          {error}
        </span>
      ) : (
        help && (
          <span id={`${id}-note`} className={styles.note}>
            {help}
          </span>
        )
      )}
    </div>
  );
}

/** 去掉浮點數誤差，例如 0.1 + 0.2。 */
export const tidy = (value: number) => Number(value.toPrecision(10));

export interface NumberFieldProps extends FieldProps {
  value: number | null;
  /** 只會收到合格的數字。 */
  onChange(value: number): void;
  unit?: string;
  /** 顯示的數字是 value 的幾倍，例如公尺以公分顯示就填 100。min 和 max 用原本的單位。 */
  scale?: number;
  min?: number;
  max?: number;
  /** 必須大於 min，不能剛好相等。 */
  exclusiveMin?: boolean;
  integer?: boolean;
  disabled?: boolean;
}

export function NumberField({
  value,
  onChange,
  unit,
  scale = 1,
  min,
  max,
  exclusiveMin,
  integer,
  disabled,
  error,
  ...field
}: NumberFieldProps) {
  const id = useId();
  const show = (v: number | null) => (v === null ? "" : String(tidy(v * scale)));
  const [text, setText] = useState(show(value));
  const [problem, setProblem] = useState<string | null>(null);

  const parse = (raw: string): number | string => {
    // 注音輸入法常打出全形數字
    const normal = raw.normalize("NFKC").replaceAll(",", "").trim();
    const number = Number(normal);
    if (normal === "" || !Number.isFinite(number)) return "請輸入數字。";
    if (integer && !Number.isInteger(number)) return "請輸入整數。";
    const real = tidy(number / scale);
    if (min !== undefined && (exclusiveMin ? real <= min : real < min))
      return exclusiveMin ? `要大於 ${show(min)}。` : `不能小於 ${show(min)}。`;
    if (max !== undefined && real > max) return `不能大於 ${show(max)}。`;
    return real;
  };

  // 復原、換選別的物件時，外面的值會變。使用者打到一半的「1.」不要被改成「1」。
  useEffect(() => {
    if (parse(text) !== value) {
      setText(show(value));
      setProblem(null);
    }
  }, [value, scale]);

  return (
    <Field id={id} error={problem ?? error} {...field}>
      <div className={cx(styles.box, (problem ?? error) && styles.invalid)}>
        <input
          id={id}
          className={styles.input}
          inputMode={integer ? "numeric" : "decimal"}
          autoComplete="off"
          value={text}
          disabled={disabled}
          aria-invalid={!!(problem ?? error)}
          aria-describedby={problem || error || field.help ? `${id}-note` : undefined}
          onChange={(event) => {
            setText(event.target.value);
            const result = parse(event.target.value);
            setProblem(typeof result === "string" ? result : null);
            if (typeof result === "number" && result !== value) onChange(result);
          }}
          onBlur={() => {
            if (problem && value !== null) {
              setText(show(value));
              setProblem(`${problem}已改回 ${show(value)}。`);
            } else if (!problem) setText(show(value));
          }}
        />
        {unit && <span className={styles.unit}>{unit}</span>}
      </div>
    </Field>
  );
}

export interface TextFieldProps extends FieldProps {
  value: string;
  onChange(value: string): void;
}

export function TextField({ value, onChange, error, ...field }: TextFieldProps) {
  const id = useId();
  return (
    <Field id={id} error={error} {...field}>
      <div className={cx(styles.box, error && styles.invalid)}>
        <input
          id={id}
          className={styles.input}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </Field>
  );
}

export interface SelectFieldProps<T extends string> extends FieldProps {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange(value: T): void;
}

export function SelectField<T extends string>({
  value,
  options,
  onChange,
  error,
  ...field
}: SelectFieldProps<T>) {
  const id = useId();
  return (
    <Field id={id} error={error} {...field}>
      <div className={cx(styles.box, error && styles.invalid)}>
        <select
          id={id}
          className={styles.input}
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </Field>
  );
}

export interface SliderProps extends FieldProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** 顯示目前的值，例如 (v) => `${v} 公分`。 */
  format?(value: number): string;
  onChange(value: number): void;
}

export function Slider({
  value,
  min,
  max,
  step,
  format = String,
  onChange,
  error,
  ...field
}: SliderProps) {
  const id = useId();
  return (
    <Field
      id={id}
      error={error}
      extra={<span className={styles.sliderValue}>{format(value)}</span>}
      {...field}
    >
      <input
        id={id}
        type="range"
        className={styles.slider}
        value={value}
        min={min}
        max={max}
        step={step}
        aria-valuetext={format(value)}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </Field>
  );
}
