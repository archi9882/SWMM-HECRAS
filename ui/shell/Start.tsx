import { ActionCard, Button, CardWall } from "../components";
import type { Example, Scenario } from "./scenarios";
import styles from "./shell.module.css";

/** 選起點：先看範例，或從零開始回答問題。 */
export function Start({
  scenario,
  example,
  onExample,
  onWizard,
  onBack,
}: {
  scenario: Scenario;
  example: Example;
  onExample(): void;
  onWizard(): void;
  onBack(): void;
}) {
  return (
    <main className={`${styles.main} ${styles.home}`}>
      <div>
        <Button variant="text" size="small" icon="back" onClick={onBack} style={{ padding: 0 }}>
          換一個情況
        </Button>
        <h1>{scenario.title}</h1>
      </div>
      <CardWall>
        <ActionCard size="half" onClick={onExample}>
          <span className={styles.muted}>第一次用，建議先看範例</span>
          <span className={styles.cardTitle}>{example.title}</span>
          <span>{example.summary}</span>
          <span className={styles.muted}>已經建好的模型，馬上看結果，再改一個數字試試。</span>
        </ActionCard>
        <ActionCard size="half" onClick={onWizard}>
          <span className={styles.muted}>從零開始</span>
          <span className={styles.cardTitle}>回答 {scenario.questions.length} 題，畫出自己的模型</span>
          <span>不知道的題目可以跳過，軟體會先用建議值代替。</span>
        </ActionCard>
      </CardWall>
    </main>
  );
}
