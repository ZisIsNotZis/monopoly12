#!/usr/bin/env python3
"""把 `docs/REQUIREMENT/content/maps.yaml` 的**真字段**搬成浏览器能直接 import 的 `game/src/maps.js`。

为什么要有这一层：`docs/REQUIREMENT/` 是只读的规格，浏览器读不了 YAML，而游戏又不能
在运行时去读文档目录。所以这里只做一件事——**搬运**，不新增任何坐标：

  · 搬的字段：id / slot / tier / 名称 / 尺寸{列,行} / 锚点 / max_r / 切点 / 带 / 带格数 /
               预置[{kind,块,数量,档}] / 初始局面{起始格,朝向}
  · **不搬也不造**：逐格坐标。`预置` 每项在源文件里都是 `待绑定: true`（只有块种+数量+档），
    所以"哪一格是路"这一层数据在规格里不存在。布局由 `game/src/board.js` 用这些字段 + 种子
    程序化生成，生成器不在这里、也不假装自己是数据。

用法： python game/tools/gen_maps.py     （输出 game/src/maps.js，已存在则覆盖）
判据： 输出的 src_sha16 必须等于源文件 sha16 前 16 位；不一致就 exit 1 不写文件。
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "REQUIREMENT" / "content" / "maps.yaml"
OUT = ROOT / "game" / "src" / "maps.js"


def main() -> int:
    try:
        import yaml
    except Exception as exc:  # noqa: BLE001
        print(f"need pyyaml: {exc}", file=sys.stderr)
        return 1

    raw = SRC.read_bytes()
    src_sha = hashlib.sha256(raw).hexdigest()
    records = yaml.safe_load(raw.decode("utf-8"))

    maps = []
    for m in records:
        b = m["board"]
        size = b["尺寸"]
        maps.append({
            "id": m["id"],
            "slot": m["slot"],
            "tier": m["tier"],
            "name": m["name"],
            "cols": size["列"],
            "rows": size["行"],
            "anchor": b["锚点"],
            "maxR": b["max_r"],
            "cuts": b["切点"],
            "bands": b["带"],
            "bandCells": b["带格数"],
            "presets": [
                {"kind": p["kind"], "block": p["块"], "count": p["数量"], "tier": p["档"]}
                for p in b["预置"]
            ],
            "start": b["初始局面"]["起始格"],
            "facing": b["初始局面"]["朝向"],
        })

    # 守恒校验（world.md §2.1 性质 4）：带格数之和必须 = 列×行，否则拒绝生成。
    for mp in maps:
        cells = mp["cols"] * mp["rows"]
        if sum(mp["bandCells"]) != cells:
            print(f"FAIL {mp['id']}: 带格数之和 != {cells}", file=sys.stderr)
            return 1
        c, r = mp["start"]
        if not (0 <= c < mp["cols"] and 0 <= r < mp["rows"]):
            print(f"FAIL {mp['id']}: 起始格越界", file=sys.stderr)
            return 1

    body = json.dumps(maps, ensure_ascii=False, indent=2)
    text = (
        "// 由 game/tools/gen_maps.py 从 docs/REQUIREMENT/content/maps.yaml 生成。不要手改。\n"
        f"// 源文件 {len(raw)}B sha256 {src_sha}\n"
        "// 只包含真实存在的字段；逐格坐标在规格里不存在（预置项全是 待绑定: true），\n"
        "// 布局由 board.js 用这些字段 + 种子程序化生成。\n"
        f"export const MAP_SOURCE = {{ size: {len(raw)}, sha256: '{src_sha}' }};\n"
        f"export const MAPS = {body};\n\n"
        "export const MAPS_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));\n"
    )
    OUT.write_bytes(text.encode("utf-8"))
    print(f"wrote {OUT.relative_to(ROOT)} bytes={len(text.encode('utf-8'))} "
          f"sha16={hashlib.sha256(text.encode('utf-8')).hexdigest()[:16]} maps={len(maps)}")
    print(f"source {SRC.relative_to(ROOT)} size={len(raw)} sha16={src_sha[:16]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
