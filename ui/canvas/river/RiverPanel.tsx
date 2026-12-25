import type { CrossSection } from "../../../contracts/generated/contracts";
import { Button, IconButton, NumberField, SelectField } from "../../components";
import styles from "../canvas.module.css";
import { parseSection } from "../csv";
import { change, isAssumed, type RiverProject, round, settle } from "../project";
import { Advanced, CsvButton, NameInput } from "../shared";
import type { FieldError } from "../types";
import {
  addPoint,
  BED_MATERIALS,
  bankLevel,
  editSection,
  isBank,
  lowest,
  movePoint,
  moveSection,
  reachOf,
  replacePoints,
  SECTIONS,
  stationRange,
  whyKeepPoint,
} from "./ops";

export interface RiverPanelProps {
  project: RiverProject;
  index: number;
  point: number | null;
  onPoint(index: number | null): void;
  onEdit(project: RiverProject, key?: string): void;
  onRename(name: string): void;
  onAdd(): void;
  onDelete(): void;
  onMessage(text: string | null): void;
  errorOf: FieldError;
}

export function RiverPanel(props: RiverPanelProps) {
  const { project, index, onPoint, onEdit, onMessage, errorOf } = props;
  const reach = reachOf(project);
  const section = reach.sections[index];
  const path = `${SECTIONS}/${index}`;
  const [minStation, maxStation] = stationRange(reach, index);
  const last = index === reach.sections.length - 1;

  const edit = (field: string, mutate: (section: CrossSection) => void, key = field) =>
    onEdit(editSection(project, section.id, field, mutate), key && `${path}/${key}`);

  const height = (side: "left" | "right") => round(bankLevel(section, side) - lowest(section));
  const width = round(section.right_bank_x_m - section.left_bank_x_m);
  const bed = section.roughness.channel;

  const materials = BED_MATERIALS.map((item) => ({ value: String(item.n), label: item.label }));
  if (!materials.some((item) => Number(item.value) === bed))
    materials.unshift({ value: String(bed), label: `自訂（n = ${bed}）` });

  const everywhere = () =>
    onEdit(
      change(project, (draft) => {
        reachOf(draft).sections.forEach((other, i) => {
          other.roughness = { ...section.roughness };
          if (i !== index) settle(draft, `${SECTIONS}/${i}/roughness`);
        });
      }),
    );

  return (
    <div className={styles.details}>
      <div className={styles.about}>
        <span className={styles.kind}>選到的斷面</span>
        <NameInput value={section.name} onChange={props.onRename} />
        <p>
          岸頂之間寬 {width} 公尺，左岸比河底高 {height("left")} 公尺，右岸高 {height("right")}{" "}
          公尺。拖拉圖上的圓點就能改形狀。
        </p>
        <div className={styles.row}>
          <Button size="small" icon="add" onClick={props.onAdd}>
            {last ? "在上游加斷面" : "在下游加斷面"}
          </Button>
          <Button size="small" variant="danger" icon="delete" onClick={props.onDelete}>
            刪除斷面
          </Button>
          <CsvButton
            onError={onMessage}
            onText={(text) => {
              const points = parseSection(text);
              onPoint(null);
              edit("points", (draft) => replacePoints(draft, points), "");
              onMessage("已經換成檔案裡的形狀。左岸和右岸是軟體猜的，請確認位置對不對。");
            }}
          >
            匯入 CSV
          </CsvButton>
        </div>
      </div>
      <div key={section.id} className={styles.values}>
        <PointFields {...props} section={section} edit={edit} />
        <div className={styles.grid}>
          <NumberField
            label="離最下游多遠"
            unit="公尺"
            min={minStation}
            max={maxStation}
            value={section.station_m}
            assumed={isAssumed(project, `${path}/station_m`)}
            error={errorOf("station_m")}
            onChange={(value) =>
              onEdit(moveSection(project, section.id, value), `${path}/station_m`)
            }
          />
          <SelectField
            label="河裡是什麼樣子"
            term="roughness"
            value={String(bed)}
            options={materials}
            assumed={isAssumed(project, `${path}/roughness/channel`)}
            error={errorOf("roughness")}
            onChange={(value) =>
              edit("roughness/channel", (draft) => {
                draft.roughness.channel = Number(value);
              })
            }
          />
        </div>
        <div className={styles.row} style={{ marginTop: "var(--space-3)" }}>
          <Button size="small" onClick={everywhere}>
            河裡的樣子套用到全部斷面
          </Button>
        </div>
        <Advanced>
          {(
            [
              ["channel", "河道水流受阻的程度"],
              ["left", "左岸外水流受阻的程度"],
              ["right", "右岸外水流受阻的程度"],
            ] as const
          ).map(([side, label]) => (
            <NumberField
              key={side}
              label={label}
              term={side === "channel" ? "roughness" : undefined}
              min={0}
              exclusiveMin
              max={1}
              value={section.roughness[side]}
              assumed={isAssumed(project, `${path}/roughness/${side}`)}
              onChange={(value) =>
                edit(`roughness/${side}`, (draft) => {
                  draft.roughness[side] = value;
                })
              }
            />
          ))}
          {!last &&
            (
              [
                ["left_length_m", "左岸外到下一個斷面"],
                ["right_length_m", "右岸外到下一個斷面"],
              ] as const
            ).map(([field, label]) => (
              <NumberField
                key={field}
                label={label}
                unit="公尺"
                min={0}
                exclusiveMin
                value={section[field] ?? round(section.station_m - reach.sections[index + 1].station_m)}
                help={section[field] === null ? "和河道一樣長" : "河道彎曲時，兩岸的距離會不同"}
                onChange={(value) =>
                  edit(field, (draft) => {
                    draft[field] = value;
                  })
                }
              />
            ))}
          <NumberField
            label="河道變窄時的損失"
            min={0}
            max={1}
            value={section.contraction}
            onChange={(value) => edit("contraction", (draft) => void (draft.contraction = value))}
            help="束縮係數，一般用 0.1"
          />
          <NumberField
            label="河道變寬時的損失"
            min={0}
            max={1}
            value={section.expansion}
            onChange={(value) => edit("expansion", (draft) => void (draft.expansion = value))}
            help="擴張係數，一般用 0.3"
          />
        </Advanced>
      </div>
    </div>
  );
}

/** 選到斷面上某一點時才出現。 */
function PointFields({
  section,
  point,
  onPoint,
  onMessage,
  edit,
}: RiverPanelProps & {
  section: CrossSection;
  edit(field: string, mutate: (section: CrossSection) => void, key?: string): void;
}) {
  if (point === null || !section.points[point]) return null;
  const { x_m, z_m } = section.points[point];
  const { left, right } = isBank(section, point);
  const setBank = (side: "left" | "right") => {
    const wrong = side === "left" ? x_m >= section.right_bank_x_m : x_m <= section.left_bank_x_m;
    if (wrong) return onMessage("左岸要在右岸的左邊。");
    onMessage(null);
    edit(`${side}_bank_x_m`, (draft) => {
      draft[`${side}_bank_x_m`] = x_m;
    });
  };
  return (
    <div style={{ marginBottom: "var(--space-4)" }}>
      <div className={styles.grid} key={point}>
        <NumberField
          label={`第 ${point + 1} 點離左邊多遠`}
          unit="公尺"
          value={x_m}
          min={section.points[point - 1]?.x_m}
          max={section.points[point + 1]?.x_m}
          onChange={(x) => edit("points", (draft) => movePoint(draft, point, x, z_m), `x${point}`)}
        />
        <NumberField
          label="這一點的高度"
          term="elevation"
          unit="公尺"
          value={z_m}
          onChange={(z) => edit("points", (draft) => movePoint(draft, point, x_m, z), `z${point}`)}
        />
      </div>
      <div className={styles.row} style={{ marginTop: "var(--space-2)" }}>
        <Button size="small" disabled={left} onClick={() => setBank("left")}>
          設為左岸
        </Button>
        <Button size="small" disabled={right} onClick={() => setBank("right")}>
          設為右岸
        </Button>
        <Button
          size="small"
          icon="add"
          onClick={() => {
            edit("points", (draft) => void addPoint(draft, point), "");
            onPoint(Math.min(point, section.points.length - 2) + 1);
          }}
        >
          旁邊加一點
        </Button>
        <IconButton
          icon="delete"
          label="刪除這一點"
          onClick={() => {
            const reason = whyKeepPoint(section, point);
            onMessage(reason);
            if (reason) return;
            onPoint(null);
            edit("points", (draft) => void draft.points.splice(point, 1), "");
          }}
        />
      </div>
    </div>
  );
}
