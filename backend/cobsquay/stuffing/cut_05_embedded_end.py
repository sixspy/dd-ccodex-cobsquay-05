"""刀5 · 载荷内嵌 END 未转义禁吞并（cobsquay-05）。

不再是 pending 空桩：注册表 ``POST /api/cuts/5/probe`` 与
``cut_registry.run_cut(5, ...)`` 统一委托 :mod:`cobsquay.stuffing.cut05_core`。

当班唯一口径为乙路径（拒帧廊草稿 → 补转义拆分重放 → 一次入账），
详见 ``cut05_sample.SHIFT_POLICY`` 与仓库根 ``COBSQUAY-05.md``。
"""

from __future__ import annotations

from typing import Any

from cobsquay.stuffing.cut05_core import Cut5Service

CUT_ID = 5
TITLE = "内嵌END未转义"

_service = Cut5Service()


def handle(payload: dict | None = None) -> dict[str, Any]:
    return _service.probe(payload or {})
