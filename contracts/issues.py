"""檢查與計算時發現的問題，畫面用它說明哪裡不對、怎麼改，並跳到該物件。"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Literal

from contracts.project import Base


class Target(Base, kw_only=True):
    """問題所在的物件。"""

    kind: Literal[
        "catchment",
        "junction",
        "outfall",
        "conduit",
        "pond",
        "orifice",
        "rain",
        "simulation",
        "reach",
        "section",
        "flow_profile",
    ]
    id: str | None = None
    """rain 與 simulation 沒有 id。"""
    field: str | None = None
    """欄位名稱，例如 length_m。"""


class Issue(Base, kw_only=True):
    severity: Literal["error", "warning"]
    """error 代表不能計算或結果不可用。"""
    code: str
    """給程式判斷用的固定代碼，格式為「來源.名稱」，例如 model.no_outfall。"""
    message: str
    """白話說明哪裡不對。"""
    fix: str | None = None
    """白話說明怎麼改。"""
    target: Target | None = None


def has_errors(issues: Iterable[Issue]) -> bool:
    return any(issue.severity == "error" for issue in issues)
