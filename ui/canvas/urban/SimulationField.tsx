import { NumberField } from "../../components";
import { setAt, type UrbanProject } from "../project";
import { Advanced } from "../shared";

/** 模擬多久、多久記錄一次。 */
export function SimulationField({
  project,
  onEdit,
  open,
}: {
  project: UrbanProject;
  onEdit(project: UrbanProject, key?: string): void;
  open: boolean;
}) {
  const { duration_min, report_step_s } = project.model.simulation;
  const set = (field: string, value: number) => {
    const path = `/model/simulation/${field}`;
    onEdit(setAt(project, path, value), path);
  };
  return (
    <Advanced open={open}>
      <NumberField
        label="模擬多久"
        unit="分鐘"
        min={0}
        exclusiveMin
        value={duration_min}
        onChange={(value) => set("duration_min", value)}
        help="從開始下雨算起"
      />
      <NumberField
        label="多久記錄一次"
        unit="秒"
        integer
        min={1}
        value={report_step_s}
        onChange={(value) => set("report_step_s", value)}
      />
    </Advanced>
  );
}
