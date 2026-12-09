from __future__ import annotations

from typing import Any

from cobsquay import db
from cobsquay.stuffing.cut05_core import Cut5Service, diagnose_frame
from cobsquay.stuffing.cut05_sample import INCIDENT_REASON
from cobsquay.stuffing.slip import slip_decode


class RefuseService:
    def list_entries(self, limit: int = 100) -> list[dict[str, Any]]:
        with db.transaction() as conn:
            rows = conn.execute(
                """
                SELECT id, source, frame_hex, reason_code, reason_text, created_at,
                       incident_id, lifecycle_status, metadata_json
                FROM refuse_frames ORDER BY id DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
        out = []
        for r in rows:
            item = dict(r)
            item["display_status"] = self._display_status(
                item["reason_code"], item.get("lifecycle_status")
            )
            out.append(item)
        return out

    def _display_status(self, code: str, lifecycle: str | None = None) -> str:
        if code == INCIDENT_REASON:
            if lifecycle == "closed_repaired":
                return "裸END·已补转义入账"
            return "裸END·廊草稿"
        mapping = {
            "decode_fail": "拒收",
            "missing_end": "缺END",
            "missing_leading_end": "缺起始END",
            "missing_trailing_end": "缺结束END",
            "empty_frame": "空帧",
            "esc_truncated": "ESC半截",
            "esc_bad_follow": "ESC后继非法",
            "tail_garbage": "尾垃圾",
            "bad_hex": "十六进制非法",
        }
        return mapping.get(code, "拒收")

    def ingest_probe(self, frame_hex: str, source: str = "manual", actor: str = "quay01") -> dict[str, Any]:
        normalized = frame_hex.replace(" ", "")
        try:
            frame = bytes.fromhex(normalized)
        except ValueError:
            return self._store(source, frame_hex, "bad_hex", "十六进制非法")

        # 刀5：裸 END 帧不做普通拒收登记，统一汇入 cut5 事件单（乙路径草稿），
        # 保证拒帧廊、刀探测、正式册三表面同源。
        diag = diagnose_frame(frame)
        if diag["detected"]:
            return Cut5Service().intake(
                frame_hex=normalized,
                source=source if source != "ui" else "refuse-ui",
                actor=actor,
            )

        _, slip_err = slip_decode(frame, require_boundaries=True)
        if slip_err:
            return self._store(source, normalized, slip_err, f"SLIP 检失败: {slip_err}")
        inner, _ = slip_decode(frame, require_boundaries=True)
        if not inner:
            return self._store(source, normalized, "empty_frame", "双 END 空帧 / 零载荷，不计有效吊次")
        return {"ok": True, "accepted": False, "reason": None, "diagnosis": diag}

    def _store(self, source: str, frame_hex: str, code: str, text: str) -> dict[str, Any]:
        with db.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO refuse_frames (source, frame_hex, reason_code, reason_text)
                VALUES (?, ?, ?, ?)
                """,
                (source, frame_hex, code, text),
            )
            rid = cur.lastrowid
        return {"ok": True, "refuse_id": rid, "reason_code": code, "reason_text": text}

    def summary(self) -> dict[str, Any]:
        with db.transaction() as conn:
            total = conn.execute("SELECT COUNT(*) FROM refuse_frames").fetchone()[0]
            by_code = conn.execute(
                """
                SELECT reason_code, COUNT(*) AS c FROM refuse_frames
                GROUP BY reason_code ORDER BY c DESC
                """
            ).fetchall()
            drafts = conn.execute(
                "SELECT COUNT(*) FROM refuse_frames WHERE lifecycle_status = 'draft'"
            ).fetchone()[0]
            repaired = conn.execute(
                "SELECT COUNT(*) FROM refuse_frames WHERE lifecycle_status = 'closed_repaired'"
            ).fetchone()[0]
        return {
            "total": total,
            "by_code": [dict(r) for r in by_code],
            "draft_count": drafts,
            "closed_repaired_count": repaired,
        }
