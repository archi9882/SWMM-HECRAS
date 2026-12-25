import type { ButtonHTMLAttributes } from "react";
import styles from "./Button.module.css";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** filled 是主要動作，一個畫面最多一個。plain 用在工具列。 */
  variant?: "filled" | "tonal" | "outlined" | "text" | "plain" | "danger";
  size?: "medium" | "small";
  icon?: IconName;
}

export function Button({
  variant = "outlined",
  size = "medium",
  icon,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(styles.button, styles[variant], size === "small" && styles.small, className)}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "children" | "size"> {
  icon: IconName;
  label: string;
}

export function IconButton({
  label,
  icon,
  variant = "plain",
  className,
  ...rest
}: IconButtonProps) {
  return (
    <Button
      variant={variant}
      icon={icon}
      aria-label={label}
      title={label}
      className={cx(styles.icon, className)}
      {...rest}
    />
  );
}
