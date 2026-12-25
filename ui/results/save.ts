import { createContext, useContext } from "react";
import type { Table } from "./table";

export interface Save {
  picture(svg: SVGSVGElement, title: string): void;
  tables(tables: Table[], title: string): void;
}

/** 存檔由 ResultsPage 提供，成功或失敗的訊息顯示在頁面上方。 */
export const SaveContext = createContext<Save>({ picture() {}, tables() {} });
export const useSave = () => useContext(SaveContext);
