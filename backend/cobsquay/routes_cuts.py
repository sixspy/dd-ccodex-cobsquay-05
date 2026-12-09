"""十五刀注册表：挂载 POST，默认 pending；刀5(cobsquay-05) 已落地乙路径控制。"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from cobsquay import cut_registry
from cobsquay.routes_auth import require_user
from cobsquay.stuffing import cut_01_end_missing
from cobsquay.stuffing import cut_02_esc_half
from cobsquay.stuffing import cut_03_double_end_empty
from cobsquay.stuffing import cut_04_stuff_wrap
from cobsquay.stuffing import cut_05_embedded_end
from cobsquay.stuffing import cut_06_cobs_oob
from cobsquay.stuffing import cut_07_tail_garbage
from cobsquay.stuffing import cut_08_interleaved_esc
from cobsquay.stuffing import cut_09_version_unreg
from cobsquay.stuffing import cut_10_len_lie
from cobsquay.stuffing import cut_11_esc_boundary
from cobsquay.stuffing import cut_12_sandbox_race
from cobsquay.stuffing import cut_13_log_halfwrite
from cobsquay.stuffing import cut_14_line_budget
from cobsquay.stuffing import cut_15_refuse_mix_green
from cobsquay.stuffing.cut05_core import Cut5Service
from cobsquay.stuffing.cut05_sample import SAMPLE_ID, load_sample

CutHandler = Callable[[dict | None], dict[str, Any]]

CUT_HANDLERS: dict[int, CutHandler] = {
    1: cut_01_end_missing.handle,
    2: cut_02_esc_half.handle,
    3: cut_03_double_end_empty.handle,
    4: cut_04_stuff_wrap.handle,
    5: cut_05_embedded_end.handle,
    6: cut_06_cobs_oob.handle,
    7: cut_07_tail_garbage.handle,
    8: cut_08_interleaved_esc.handle,
    9: cut_09_version_unreg.handle,
    10: cut_10_len_lie.handle,
    11: cut_11_esc_boundary.handle,
    12: cut_12_sandbox_race.handle,
    13: cut_13_log_halfwrite.handle,
    14: cut_14_line_budget.handle,
    15: cut_15_refuse_mix_green.handle,
}

CUT_TITLES: dict[int, str] = {
    1: "END缺失",
    2: "ESC半截",
    3: "双END空帧",
    4: "填充回绕",
    5: "内嵌END未转义",
    6: "COBS码点越界",
    7: "帧尾垃圾",
    8: "交错ESC双写",
    9: "版本未登记",
    10: "填充长度谎称",
    11: "断在ESC边界",
    12: "双沙箱争用",
    13: "吊次日志半写恢复",
    14: "线速预算越阈齐套绿",
    15: "拒帧廊混读假绿",
}

router = APIRouter(prefix="/api/cuts", tags=["cuts"])
_cut5 = Cut5Service()


class CutProbeBody(BaseModel):
    note: str | None = None
    frame_hex: str | None = None


class Cut5IntakeBody(BaseModel):
    frame_hex: str | None = None
    sample_id: str | None = SAMPLE_ID
    berth_id: int | None = None
    hoist_label: str | None = None
    source: str = "cut5-ui"
    incident_id: str | None = None


class Cut5RepairBody(BaseModel):
    incident_id: str | None = SAMPLE_ID


@router.get("/")
def list_all(_user=Depends(require_user)):
    return {"items": cut_registry.list_cuts()}


@router.post("/{cut_id}/probe")
def probe_cut(cut_id: int, body: CutProbeBody | None = None, _user=Depends(require_user)):
    payload = body.model_dump() if body else None
    return cut_registry.run_cut(cut_id, payload)


# ---- 刀5 cobsquay-05 专用工作流（乙路径） -------------------------------


@router.get("/5/sample")
def cut5_sample(_user=Depends(require_user)):
    return {"sample": load_sample()}


@router.get("/5/state")
def cut5_state(incident_id: str | None = None, _user=Depends(require_user)):
    return _cut5.state(incident_id or SAMPLE_ID)


@router.get("/5/incidents")
def cut5_incidents(_user=Depends(require_user)):
    return {"items": _cut5.list_incidents()}


@router.post("/5/intake")
def cut5_intake(body: Cut5IntakeBody, user=Depends(require_user)):
    return _cut5.intake(
        frame_hex=body.frame_hex,
        sample_id=body.sample_id,
        berth_id=body.berth_id,
        hoist_label=body.hoist_label,
        source=body.source,
        actor=user["username"],
        incident_id=body.incident_id,
    )


@router.post("/5/repair")
def cut5_repair(body: Cut5RepairBody, user=Depends(require_user)):
    return _cut5.repair(incident_id=body.incident_id or SAMPLE_ID, actor=user["username"])
