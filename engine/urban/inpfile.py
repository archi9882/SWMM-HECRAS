"""讀寫完整的 SWMM .inp，所有段落照原樣保留，寫回後 SWMM 讀到的內容不變。

斷詞照 SWMM 5.2 的 getTokens：分號之後都是註解；空白和 Tab 分隔欄位；
雙引號包住的欄位可以有空白，"" 是空欄位。[TITLE] 例外，整行就是一個值。
"""

from __future__ import annotations

import re

from contracts import SwmmModel, SwmmRow, SwmmSection

ENCODINGS = ("utf-8", "cp950", "latin-1")
"""依序嘗試。Big5 是繁體中文 Windows 的預設，latin-1 不會失敗，當最後的退路。"""

_SECTION = re.compile(r"\[\s*([^\]]+?)\s*\]")
_TOKEN = re.compile(r'"([^"]*)"?|([^\s"]\S*)')
_FREE_TEXT = {"TITLE"}


class InpFileError(Exception):
    """.inp 讀不進來。訊息是可以直接顯示的中文。"""


def read_inp(data: bytes) -> SwmmModel:
    if data.startswith(b"\xef\xbb\xbf"):
        data = data[3:]
    for encoding in ENCODINGS:
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if "\x00" in text:
        raise InpFileError("這個檔案不是 SWMM 的 .inp 文字檔。")
    sections: list[SwmmSection] = []
    current: SwmmSection | None = None
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if header := _SECTION.fullmatch(stripped):
            current = SwmmSection(name=header[1].upper(), rows=[])
            sections.append(current)
            continue
        if current is None:
            # 第一個段落之前的文字，SWMM 不讀，留著寫回
            current = SwmmSection(name="", rows=[])
            sections.append(current)
        current.rows.append(_row(stripped, current.name))
    if not any(section.name for section in sections):
        raise InpFileError("這個檔案裡沒有任何 SWMM 段落，可能不是 .inp 檔。")
    return SwmmModel(sections=sections, encoding=encoding)


def _row(line: str, section: str) -> SwmmRow:
    data, semicolon, comment = line.partition(";")
    note = comment if semicolon else None
    data = data.strip()
    if not data:
        return SwmmRow(values=[], comment=note)
    if section in _FREE_TEXT:
        # SWMM 把標題整行當文字
        return SwmmRow(values=[data], comment=note)
    values = [m[1] if m[1] is not None else m[2] for m in _TOKEN.finditer(data)]
    return SwmmRow(values=values, comment=note)


def write_inp(model: SwmmModel) -> bytes:
    """寫成 Windows 換行，SWMM 圖形介面才能正常開啟。"""
    lines: list[str] = []
    for section in model.sections:
        if section.name:
            lines.append(f"[{section.name}]")
        for row in section.rows:
            lines.append(_line(row, free_text=section.name in _FREE_TEXT))
        lines.append("")
    text = "\r\n".join(lines) + "\r\n"
    try:
        return text.encode(model.encoding)
    except UnicodeEncodeError as error:
        raise InpFileError(
            f"「{error.object[error.start : error.end]}」無法存成這個檔案原本的文字編碼"
            f"（{model.encoding}），請改用英文或數字。"
        ) from error


def _line(row: SwmmRow, *, free_text: bool) -> str:
    if free_text:
        text = " ".join(row.values)
    else:
        text = "\t".join(_quote(value) for value in row.values)
    if row.comment is not None:
        text = f"{text}\t;{row.comment}" if text else f";{row.comment}"
    return text


def _quote(value: str) -> str:
    spaced = not value or re.search(r"\s", value)
    if '"' in value and (spaced or value.startswith('"')):
        raise InpFileError(f"欄位「{value}」不能同時有雙引號和空白，也不能以雙引號開頭。")
    return f'"{value}"' if spaced else value


def external_files(model: SwmmModel) -> list[str]:
    """計算時要讀的外部檔案，例如雨量檔。背景圖只影響顯示，不列入。"""
    found = []
    for section in model.sections:
        for row in section.rows:
            v = [value.upper() for value in row.values]
            if section.name == "FILES" and len(v) >= 3 and v[0] == "USE":
                found.append(row.values[2])
            elif section.name == "RAINGAGES" and len(v) >= 6 and v[4] == "FILE":
                found.append(row.values[5])
            elif section.name == "TIMESERIES" and len(v) >= 3 and v[1] == "FILE":
                found.append(row.values[2])
            elif section.name == "TEMPERATURE" and len(v) >= 2 and v[0] == "FILE":
                found.append(row.values[1])
    return found
