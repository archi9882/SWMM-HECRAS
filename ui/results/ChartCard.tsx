import { type ReactNode, type RefObject, useRef } from "react";
import { Card, type CardProps, IconButton } from "../components";
import styles from "./results.module.css";
import { useSave } from "./save";

export interface ChartCardProps {
  title: string;
  /** 標題旁的說明或名詞。 */
  note?: ReactNode;
  size?: CardProps["size"];
  children(ref: RefObject<SVGSVGElement | null>): ReactNode;
}

/** 有標題、可以存成圖片的卡片。 */
export function ChartCard({ title, note, size, children }: ChartCardProps) {
  const svg = useRef<SVGSVGElement>(null);
  const save = useSave();
  return (
    <Card size={size} className={styles.stack} aria-label={title}>
      <header className={styles.head}>
        <h2>{title}</h2>
        {note && <span className={styles.note}>{note}</span>}
        <IconButton
          icon="download"
          label={`把「${title}」存成圖片`}
          className={styles.save}
          onClick={() => svg.current && save.picture(svg.current, title)}
        />
      </header>
      {children(svg)}
    </Card>
  );
}
