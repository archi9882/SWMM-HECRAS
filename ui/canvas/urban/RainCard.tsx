import { useState } from "react";
import type { RainSeries, UniformRain } from "../../../contracts/generated/contracts";
import {
  Button,
  Dialog,
  IconButton,
  Notice,
  NumberField,
  SelectField,
  TextField,
} from "../../components";
import styles from "../canvas.module.css";
import { RAINS } from "../content";
import { parseRain } from "../csv";
import { round } from "../project";
import { CsvButton } from "../shared";
import { rainMinutes, rainTotal } from "./ops";

type Rain = UniformRain | RainSeries;

const sameRain = (a: Rain, b: Rain) =>
  a.type === "uniform" && b.type === "uniform"
    ? a.duration_min === b.duration_min && a.total_mm === b.total_mm
    : a.type === "series" &&
      b.type === "series" &&
      a.interval_min === b.interval_min &&
      a.depths_mm.join() === b.depths_mm.join();

export const describeMinutes = (minutes: number) =>
  minutes % 60 === 0 || minutes > 180 ? `${round(minutes / 60, 1)} 小時` : `${round(minutes, 1)} 分鐘`;

/** 每段雨量的長條圖。 */
function RainBars({ rain }: { rain: Rain }) {
  const depths = rain.type === "uniform" ? [rain.total_mm] : rain.depths_mm;
  const top = Math.max(...depths, 0.001);
  const width = 200 / depths.length;
  return (
    <svg className={styles.bars} viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true">
      {depths.map((depth, index) => (
        <rect
          key={index}
          x={index * width + 0.5}
          y={55 - (depth / top) * 52}
          width={Math.max(width - 1, 0.5)}
          height={(depth / top) * 52}
          fill="var(--draw-rain)"
        />
      ))}
      <path d="M0 55.5H200" stroke="var(--draw-ink)" />
    </svg>
  );
}

export function RainCard({ rain, onChange }: { rain: Rain; onChange(rain: Rain): void }) {
  const [editing, setEditing] = useState(false);
  const chosen = RAINS.find((scenario) => sameRain(scenario.rain, rain))?.id ?? "custom";
  return (
    <>
      <SelectField
        label="這場雨有多大"
        term="hyetograph"
        value={chosen}
        options={[
          ...RAINS.map((scenario) => ({ value: scenario.id, label: scenario.label })),
          { value: "custom", label: "自訂" },
        ]}
        onChange={(id) => {
          const scenario = RAINS.find((item) => item.id === id);
          if (scenario) onChange(structuredClone(scenario.rain));
          else setEditing(true);
        }}
      />
      <RainBars rain={rain} />
      <div className={styles.row}>
        <span style={{ flex: 1 }}>
          {describeMinutes(rainMinutes(rain))}下 {rainTotal(rain)} 毫米
        </span>
        <Button size="small" onClick={() => setEditing(true)}>
          {chosen === "custom" ? "編輯雨量" : "自訂雨量"}
        </Button>
      </div>
      {editing && (
        <RainDialog
          rain={rain}
          onClose={() => setEditing(false)}
          onDone={(value) => {
            setEditing(false);
            onChange(value);
          }}
        />
      )}
    </>
  );
}

function RainDialog({
  rain,
  onClose,
  onDone,
}: {
  rain: Rain;
  onClose(): void;
  onDone(rain: RainSeries): void;
}) {
  const [label, setLabel] = useState("自訂雨量");
  const [interval, setInterval] = useState(
    rain.type === "series" ? rain.interval_min : Math.max(Math.round(rain.duration_min), 1),
  );
  const [depths, setDepths] = useState(rain.type === "series" ? rain.depths_mm : [rain.total_mm]);
  // 換上整批資料時，讓輸入框重新開始
  const [batch, setBatch] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const total = round(
    depths.reduce((sum, depth) => sum + depth, 0),
    1,
  );
  return (
    <Dialog
      title="自訂雨量"
      onClose={onClose}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="filled"
            onClick={() =>
              onDone({
                type: "series",
                label: label.trim() || "自訂雨量",
                interval_min: interval,
                depths_mm: depths,
              })
            }
          >
            使用這場雨
          </Button>
        </>
      }
    >
      <TextField label="名稱" value={label} onChange={setLabel} />
      <NumberField
        label="每一段多久"
        unit="分鐘"
        integer
        min={1}
        max={1440}
        value={interval}
        onChange={setInterval}
      />
      <div className={styles.row}>
        <span style={{ flex: 1 }}>
          共 {depths.length} 段，{describeMinutes(interval * depths.length)}下 {total} 毫米
        </span>
        <CsvButton
          onError={setProblem}
          onText={(text) => {
            const series = parseRain(text, interval);
            setProblem(null);
            setInterval(series.interval_min);
            setDepths(series.depths_mm);
            setBatch(batch + 1);
          }}
        >
          匯入 CSV
        </CsvButton>
      </div>
      {problem && <Notice tone="danger">{problem}</Notice>}
      <p className={styles.muted}>
        CSV 可以是兩欄（時間、該段雨量），或只有一欄雨量。雨量的單位是毫米。
      </p>
      <div key={batch} className={styles.rainRows}>
        {depths.slice(0, 300).map((depth, index) => (
          <NumberField
            key={index}
            label={`第 ${index + 1} 段`}
            unit="毫米"
            min={0}
            max={2000}
            value={depth}
            onChange={(value) => setDepths(depths.with(index, value))}
          />
        ))}
      </div>
      {depths.length > 300 && (
        <p className={styles.muted}>只列出前 300 段，其他時段仍會用來計算。</p>
      )}
      <div className={styles.row}>
        <Button size="small" icon="add" onClick={() => setDepths([...depths, 0])}>
          加一段
        </Button>
        <IconButton
          icon="minus"
          label="刪掉最後一段"
          disabled={depths.length <= 1}
          onClick={() => setDepths(depths.slice(0, -1))}
        />
      </div>
    </Dialog>
  );
}
