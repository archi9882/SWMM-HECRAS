"""依代碼載入計算引擎。還沒完成的引擎會列為不可用，不會讓程式打不開。"""

from __future__ import annotations

import logging
from functools import cache
from importlib import import_module
from typing import Literal, NamedTuple

from contracts import Engine, EngineInfo

log = logging.getLogger(__name__)


class Entry(NamedTuple):
    module: str
    name: str
    model_type: Literal["urban", "river"]


ENGINES = {
    "swmm": Entry("engine.urban", "都市排水計算", "urban"),
    "river-steady": Entry("engine.river", "河道水位計算", "river"),
    "hec-ras": Entry("bridge.hecras", "HEC-RAS 進階計算", "river"),
}


@cache
def load_engine(engine_id: str) -> Engine | None:
    """載入失敗時回傳 None，並把原因寫進記錄。"""
    module = ENGINES[engine_id].module
    try:
        return import_module(module).create_engine()
    except ModuleNotFoundError as error:
        if error.name and (module == error.name or module.startswith(error.name + ".")):
            log.info("引擎 %s 尚未加入", engine_id)
        else:
            log.exception("引擎 %s 缺少套件", engine_id)
    except Exception:
        log.exception("引擎 %s 無法載入", engine_id)
    return None


def engine_info(engine_id: str) -> EngineInfo:
    engine = load_engine(engine_id)
    if engine is not None:
        try:
            return engine.info()
        except Exception:
            log.exception("引擎 %s 無法回報狀態", engine_id)
    entry = ENGINES[engine_id]
    return EngineInfo(
        id=engine_id,
        name=entry.name,
        version="",
        model_type=entry.model_type,
        available=False,
        unavailable_reason="這個計算功能目前無法使用。",
    )
