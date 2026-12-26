import { useEffect, useState } from "react";
import { getApi, type RecentProject } from "../api";
import { ActionCard, Button, FlowView, IconButton, Legend, Viewport } from "../components";
import { HOME_SCENES } from "./scenes";
import { SCENARIOS } from "./scenarios";
import styles from "./shell.module.css";

export function Home({
  onScenario,
  onOpen,
}: {
  onScenario(id: string): void;
  onOpen(path?: string): void;
}) {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const reload = () =>
    getApi()
      .then((api) => api.recent_projects())
      .then(setRecent)
      // 讀不到清單時就不顯示，首頁其他功能照常
      .catch(() => {});
  useEffect(() => {
    reload();
  }, []);

  return (
    <main className={`${styles.main} ${styles.home}`}>
      <div className={styles.homeHead}>
        <h1 className={styles.homeTitle}>你想知道什麼？</h1>
        <p className={styles.muted}>選一個最像你的問題。</p>
      </div>
      <div className={styles.scenarios}>
        {SCENARIOS.map((scenario) => (
          <ActionCard
            key={scenario.id}
            size="large"
            className={styles.scenario}
            style={{ gridColumn: "auto" }}
            onClick={() => onScenario(scenario.id)}
          >
            <Viewport className={styles.picture}>
              <FlowView
                className={styles.flow}
                label={HOME_SCENES[scenario.id].label}
                scene={HOME_SCENES[scenario.id].scene}
                options={HOME_SCENES[scenario.id].options}
              />
              <div className={styles.legend}>
                <Legend title={HOME_SCENES[scenario.id].legend.title} low="0" high={HOME_SCENES[scenario.id].legend.high} />
              </div>
            </Viewport>
            <span className={styles.scenarioText}>
              <span>
                <span className={styles.cardTitle}>{scenario.title}</span>
                <span className={styles.muted}>{scenario.summary}</span>
              </span>
              <span className={styles.count}>{scenario.questions.length} 題</span>
            </span>
          </ActionCard>
        ))}
      </div>
      <section aria-label="我的專案">
        <div className={styles.sectionHead}>
          <h2>最近的專案</h2>
          <Button size="small" icon="folder" onClick={() => onOpen()}>
            開啟檔案
          </Button>
        </div>
        {recent.length ? (
          <ul className={styles.recent}>
            {recent.map((item) => (
              <li key={item.path}>
                <button
                  type="button"
                  className={styles.recentOpen}
                  title={item.path}
                  onClick={() => onOpen(item.path)}
                >
                  <span className={styles.recentName}>{item.name}</span>
                  <span className={styles.small}>
                    {item.model_type === "urban" ? "下雨和排水" : "河水和淹水"}，
                    {new Date(item.opened_at * 1000).toLocaleString("zh-TW", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </span>
                </button>
                <IconButton
                  icon="close"
                  label={`把「${item.name}」從清單移除，檔案不會刪除`}
                  onClick={async () => {
                    await (await getApi()).forget_recent(item.path);
                    reload();
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>存過或開過的專案會列在這裡。</p>
        )}
      </section>
    </main>
  );
}
