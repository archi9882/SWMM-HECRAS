// 修改專案檔的基本動作。全部回傳新的專案，不改傳進來的那一份。
// Project.assumptions 用陣列位置記錄假設值，所以增刪物件都要經過這裡。

import type { Project, RiverModel, Target, UrbanModel } from "../../contracts/generated/contracts";

export type UrbanProject = Project & { model: UrbanModel };
export type RiverProject = Project & { model: RiverModel };

export const isUrban = (project: Project): project is UrbanProject =>
  project.model.type === "urban";
export const isRiver = (project: Project): project is RiverProject =>
  project.model.type === "river";

export type Selection = Pick<Target, "kind" | "id">;

/** 在複本上修改。 */
export function change<P extends Project>(project: P, mutate: (draft: P) => void): P {
  const draft = structuredClone(project);
  mutate(draft);
  return draft;
}

const covers = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer}/`);

/** 假設可能記在上層，例如 shape 是假設時，shape/diameter_m 也是。 */
export const isAssumed = (project: Project, path: string) =>
  project.assumptions.some((item) => covers(path, item.path) || covers(item.path, path));

export function assume(draft: Project, path: string, label: string): void {
  settle(draft, path);
  draft.assumptions.push({ path, label });
}

/** 使用者自己填了這個值，不再是假設。上層或下層的假設也一併移除。 */
export function settle(draft: Project, path: string): void {
  draft.assumptions = draft.assumptions.filter(
    (item) => !covers(path, item.path) && !covers(item.path, path),
  );
}

/** 依 JSON Pointer 寫入一個值，並移除該處的假設。 */
export function setAt<P extends Project>(project: P, path: string, value: unknown): P {
  return change(project, (draft) => {
    const keys = path.slice(1).split("/");
    const last = keys.pop()!;
    let parent: any = draft;
    for (const key of keys) parent = parent[key];
    parent[last] = value;
    settle(draft, path);
  });
}

/** 刪掉清單裡的一項，後面各項的假設位置跟著往前移。 */
export function removeAt(draft: Project, listPath: string, index: number): void {
  shift(draft, listPath, index, -1);
  list(draft, listPath).splice(index, 1);
}

export function insertAt(draft: Project, listPath: string, index: number, item: unknown): void {
  shift(draft, listPath, index, 1);
  list(draft, listPath).splice(index, 0, item);
}

function list(draft: Project, path: string): unknown[] {
  return path.slice(1).split("/").reduce((value: any, key) => value[key], draft);
}

function shift(draft: Project, listPath: string, index: number, by: 1 | -1): void {
  const prefix = `${listPath}/`;
  draft.assumptions = draft.assumptions.flatMap((item) => {
    if (!item.path.startsWith(prefix)) return [item];
    const [position, ...rest] = item.path.slice(prefix.length).split("/");
    const at = Number(position);
    if (at < index) return [item];
    if (at === index && by < 0) return [];
    return [{ ...item, path: [listPath, at + by, ...rest].join("/") }];
  });
}

/** 改名，假設說明裡的舊名稱也一起換掉。 */
export function rename<P extends Project>(project: P, itemPath: string, name: string): P {
  return change(project, (draft) => {
    const [parent, index] = splitIndex(itemPath);
    const item = list(draft, parent)[index] as { name: string };
    const old = `「${item.name}」`;
    item.name = name;
    for (const assumption of draft.assumptions)
      if (covers(itemPath, assumption.path))
        assumption.label = assumption.label.replace(old, `「${name}」`);
  });
}

function splitIndex(path: string): [string, number] {
  const cut = path.lastIndexOf("/");
  return [path.slice(0, cut), Number(path.slice(cut + 1))];
}

/** 沒有用過的編號，例如 J1、J2。 */
export function freshId(prefix: string, used: Iterable<string>): string {
  const taken = new Set(used);
  let number = 1;
  while (taken.has(`${prefix}${number}`)) number += 1;
  return `${prefix}${number}`;
}

/** 沒有用過的名稱，template 裡的 # 會換成數字。 */
export function freshName(template: string, used: Iterable<string>): string {
  const taken = new Set(used);
  let number = 1;
  while (taken.has(template.replace("#", String(number)))) number += 1;
  return template.replace("#", String(number));
}

export const round = (value: number, digits = 2) => Number(value.toFixed(digits));
