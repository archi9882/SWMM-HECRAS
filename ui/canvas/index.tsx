import { isRiver, isUrban } from "./project";
import { RiverCanvas } from "./river/RiverCanvas";
import type { CanvasProps } from "./types";
import { UrbanCanvas } from "./urban/UrbanCanvas";

export { emptyRiver } from "./river/ops";
export { emptyUrban } from "./urban/ops";

export function Canvas({ project, ...rest }: CanvasProps) {
  if (isUrban(project)) return <UrbanCanvas project={project} {...rest} />;
  if (isRiver(project)) return <RiverCanvas project={project} {...rest} />;
  return null;
}
