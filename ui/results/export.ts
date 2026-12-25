/** 把圖存成 PNG、把表格存成 CSV。 */

import { getApi } from "../api";
import { type Table, toCsv } from "./table";

const COPIED = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linejoin",
  "stroke-linecap",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
  "paint-order",
];

/** 樣式表不會跟著 SVG 存出去，所以把用到的樣式直接寫在每個元素上。 */
export function standaloneSvg(svg: SVGSVGElement, title: string): { text: string; width: number; height: number } {
  const { width, height } = svg.viewBox.baseVal;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll<SVGElement>("*")];
  const to = [copy, ...copy.querySelectorAll<SVGElement>("*")];
  from.forEach((element, i) => {
    const style = getComputedStyle(element);
    for (const name of COPIED) to[i].style.setProperty(name, style.getPropertyValue(name));
    to[i].removeAttribute("class");
  });
  for (const hidden of copy.querySelectorAll("[data-screen-only]")) hidden.remove();

  const top = 44;
  const page = getComputedStyle(document.documentElement);
  const color = (name: string) => page.getPropertyValue(name).trim();
  const ns = "http://www.w3.org/2000/svg";
  const outer = document.createElementNS(ns, "svg");
  outer.setAttribute("xmlns", ns);
  outer.setAttribute("viewBox", `0 0 ${width} ${height + top}`);
  outer.setAttribute("width", String(width));
  outer.setAttribute("height", String(height + top));
  const paper = document.createElementNS(ns, "rect");
  paper.setAttribute("width", "100%");
  paper.setAttribute("height", "100%");
  paper.setAttribute("fill", color("--color-surface"));
  const heading = document.createElementNS(ns, "text");
  heading.setAttribute("x", "16");
  heading.setAttribute("y", "29");
  heading.setAttribute("font-size", "18");
  heading.setAttribute("font-weight", "700");
  heading.setAttribute("font-family", getComputedStyle(document.body).fontFamily);
  heading.setAttribute("fill", color("--color-text"));
  heading.textContent = title;
  copy.setAttribute("y", String(top));
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  outer.append(paper, heading, copy);
  return { text: new XMLSerializer().serializeToString(outer), width, height: height + top };
}

export async function savePicture(svg: SVGSVGElement, title: string, name: string): Promise<string | null> {
  const { text, width, height } = standaloneSvg(svg, title);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const api = await getApi();
  return api.save_export(`${name}.png`, canvas.toDataURL("image/png").split(",")[1]);
}

export async function saveTables(tables: Table[], name: string): Promise<string | null> {
  const bytes = new TextEncoder().encode(toCsv(tables));
  let binary = "";
  // 一次展開整個陣列會超過函式的參數上限
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const api = await getApi();
  return api.save_export(`${name}.csv`, btoa(binary));
}
