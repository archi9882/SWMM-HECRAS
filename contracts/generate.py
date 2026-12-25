"""從 Python 定義產生 TypeScript 型別，讓畫面和計算使用同一份格式。

uv run python -m contracts.generate
"""

from __future__ import annotations

import ast
import inspect
import json
from pathlib import Path
from typing import Any

import msgspec

from contracts import engine, issues, project, results

OUTPUT = Path(__file__).parent / "generated" / "contracts.ts"
ROOTS = [project.Project, results.RunResult, engine.EngineInfo]
PRIMITIVES = {
    "string": "string",
    "number": "number",
    "integer": "number",
    "boolean": "boolean",
    "null": "null",
}


def _field_docs() -> dict[tuple[str, str], str]:
    """讀出寫在欄位下一行的說明文字。"""
    docs = {}
    for module in (project, issues, results, engine):
        for node in ast.parse(inspect.getsource(module)).body:
            if not isinstance(node, ast.ClassDef):
                continue
            for field, following in zip(node.body, node.body[1:], strict=False):
                if (
                    isinstance(field, ast.AnnAssign)
                    and isinstance(field.target, ast.Name)
                    and isinstance(following, ast.Expr)
                    and isinstance(following.value, ast.Constant)
                ):
                    docs[node.name, field.target.id] = str(following.value.value)
    return docs


def _type(schema: dict[str, Any]) -> str:
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[-1]
    if "enum" in schema:
        return " | ".join(json.dumps(value, ensure_ascii=False) for value in schema["enum"])
    if "anyOf" in schema:
        return " | ".join(_type(option) for option in schema["anyOf"])
    if schema["type"] == "array":
        return f"Array<{_type(schema['items'])}>"
    return PRIMITIVES[schema["type"]]


def _comment(text: str | None, indent: str = "") -> list[str]:
    if not text:
        return []
    lines = inspect.cleandoc(text).splitlines()
    if len(lines) == 1:
        return [f"{indent}/** {lines[0]} */"]
    body = [f"{indent} * {line}".rstrip() for line in lines]
    return [f"{indent}/**", *body, f"{indent} */"]


def generate() -> str:
    _, components = msgspec.json.schema_components(ROOTS, ref_template="#/{name}")
    docs = _field_docs()
    out = [
        "// 自動產生，請勿手改。修改 contracts/*.py 後執行：uv run python -m contracts.generate",
        "",
        f"export const SCHEMA_VERSION = {project.SCHEMA_VERSION};",
    ]
    for name, schema in sorted(components.items()):
        out += ["", *_comment(schema.get("description")), f"export interface {name} {{"]
        for field, spec in schema["properties"].items():
            out += _comment(docs.get((name, field)), "  ")
            out.append(f"  {field}: {_type(spec)};")
        out.append("}")
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(generate(), encoding="utf-8", newline="\n")
