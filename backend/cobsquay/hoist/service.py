"""遥测投喂、沙箱试解、正式吊次册写入。"""

from __future__ import annotations

from typing import Any

from cobsquay import db
from cobsquay.berth.service import BerthService
from cobsquay.hoist.pipeline import build_stuffed_frame, parse_payload_input, verify_roundtrip
from cobsquay.stuffing.cobs import cobs_decode
from cobsquay.stuffing.cut05_core import quarantine_frame_conn, scan_bare_ends
from cobsquay.stuffing.cut05_sample import INCIDENT_REASON
from cobsquay.stuffing.slip import slip_decode


class HoistService:
    def feed_telemetry(
        self,
        *,
        berth_id: int,
        hoist_label: str,
        payload_raw: str,
        actor: str,
    ) -> dict[str, Any]:
        payload, perr = parse_payload_input(payload_raw)
        if perr:
            return {"ok": False, "error": perr}
        berth = BerthService().get(berth_id)
        if not berth:
            return {"ok": False, "error": "unknown_berth"}
        built = build_stuffed_frame(payload)
        with db.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO telemetry_feeds
                (berth_id, hoist_label, raw_hex, payload_preview, stuffed_hex, created_by)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    berth_id,
                    hoist_label,
                    payload.hex(),
                    built["payload_preview"],
                    built["stuffed_hex"],
                    actor,
                ),
            )
            feed_id = cur.lastrowid
            BerthService(conn).audit(
                "feed",
                f"泊位{berth['code']} 吊具{hoist_label} 投喂 feed={feed_id}",
                actor,
            )
        return {"ok": True, "feed_id": feed_id, **built, "berth": berth}

    def sandbox_decode(self, *, frame_hex: str, feed_id: int | None = None) -> dict[str, Any]:
        rt = verify_roundtrip(frame_hex)
        slip_err = None
        cobs_err = None
        bare_offsets: list[int] = []
        try:
            frame = bytes.fromhex(frame_hex.replace(" ", ""))
            inner, slip_err = slip_decode(frame, require_boundaries=True)
            if slip_err is None and inner:
                _, cobs_err = cobs_decode(inner)
            # 刀5 填充合规门：宽容往返能还原 ≠ 填充合规；帧内裸 END 必须判不通过，
            # 否则沙箱会把 QY-BARE-END-05 的粘连坏帧画成单笔合格（假绿）。
            bare_offsets = [b["offset"] for b in scan_bare_ends(frame)]
        except ValueError:
            slip_err = "bad_hex"
        stuffing_ok = bool(rt.get("ok")) and not bare_offsets and slip_err is None and cobs_err is None
        with db.transaction() as conn:
            conn.execute(
                """
                INSERT INTO sandbox_runs (feed_id, frame_hex, decode_ok, slip_error, cobs_error, notes)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    feed_id,
                    frame_hex.replace(" ", ""),
                    1 if stuffing_ok else 0,
                    slip_err,
                    cobs_err,
                    "sandbox_probe_cut5_gate" if bare_offsets else "sandbox_probe",
                ),
            )
        return {
            # decode_ok 为填充合规 + 往返通过的严格结论；roundtrip.ok 仅表示宽容字节往返
            "decode_ok": stuffing_ok,
            "lenient_roundtrip_ok": bool(rt.get("ok")),
            "stuffing_ok": stuffing_ok,
            "cut5_reason": INCIDENT_REASON if bare_offsets else None,
            "embedded_end_offsets": bare_offsets,
            "roundtrip": rt,
            "slip_error": slip_err,
            "cobs_error": cobs_err,
        }

    def commit_formal(
        self,
        *,
        feed_id: int,
        frame_version_id: int,
        actor: str,
    ) -> dict[str, Any]:
        with db.transaction() as conn:
            feed = conn.execute(
                "SELECT * FROM telemetry_feeds WHERE id = ?", (feed_id,)
            ).fetchone()
            if not feed:
                return {"ok": False, "error": "unknown_feed"}
            ver = conn.execute(
                "SELECT * FROM frame_versions WHERE id = ? AND registered = 1",
                (frame_version_id,),
            ).fetchone()
            if not ver:
                return {"ok": False, "error": "version_unregistered"}
            # 刀5 主链路硬闸：升册前对线帧做内嵌裸 END 检测。
            # 命中即同事务关入拒帧廊草稿/事件单，正式册零增——
            # 即使绕过投喂页直接调 /api/hoist/formal 也吞并不了两截吊重。
            try:
                candidate_frame = bytes.fromhex(feed["stuffed_hex"].replace(" ", ""))
            except ValueError:
                candidate_frame = b""
            bare = scan_bare_ends(candidate_frame) if candidate_frame else []
            if bare:
                quarantine = quarantine_frame_conn(
                    conn,
                    frame=candidate_frame,
                    source=f"feed:{feed_id}",
                    actor=actor,
                    berth_id=feed["berth_id"],
                    hoist_label=feed["hoist_label"],
                )
                offsets = [b["offset"] for b in bare]
                BerthService(conn).audit(
                    "formal_guard_blocked",
                    f"feed={feed_id} 内嵌裸END offsets={offsets} incident="
                    f"{quarantine['incident_id'] if quarantine else '?'}",
                    actor,
                )
                return {
                    "ok": False,
                    "error": INCIDENT_REASON,
                    "refused": True,
                    "incident_id": quarantine["incident_id"] if quarantine else None,
                    "bare_end_offsets": offsets,
                    "message": "吊重肚子里的裸 END 不能当帧界；已关入拒帧廊草稿，补转义重放前禁止升册",
                }
            rt = verify_roundtrip(feed["stuffed_hex"])
            if not rt.get("ok"):
                conn.execute(
                    """
                    INSERT INTO refuse_frames (source, frame_hex, reason_code, reason_text)
                    VALUES (?, ?, ?, ?)
                    """,
                    (
                        f"feed:{feed_id}",
                        feed["stuffed_hex"],
                        "decode_fail",
                        str(rt.get("error")),
                    ),
                )
                return {"ok": False, "error": "frame_decode_fail", "refused": True}
            seq = BerthService(conn).next_sequence(feed["berth_id"])
            conn.execute(
                """
                INSERT INTO formal_hoist_entries
                (feed_id, berth_id, hoist_label, sequence_no, payload_hex, frame_version_id)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    feed_id,
                    feed["berth_id"],
                    feed["hoist_label"],
                    seq,
                    feed["raw_hex"],
                    frame_version_id,
                ),
            )
            BerthService(conn).audit(
                "formal_commit",
                f"feed={feed_id} seq={seq} ver={ver['label']}",
                actor,
            )
        return {"ok": True, "sequence_no": seq, "version": ver["label"]}

    def list_formal(self, berth_id: int | None = None) -> list[dict[str, Any]]:
        q = """
        SELECT f.id, f.feed_id, f.sequence_no, f.hoist_label, f.payload_hex, f.committed_at,
               f.incident_id, f.segment_key,
               b.code AS berth_code, v.label AS version_label
        FROM formal_hoist_entries f
        JOIN berths b ON b.id = f.berth_id
        LEFT JOIN frame_versions v ON v.id = f.frame_version_id
        """
        args: tuple = ()
        if berth_id is not None:
            q += " WHERE f.berth_id = ?"
            args = (berth_id,)
        q += " ORDER BY f.id DESC LIMIT 200"
        with db.transaction() as conn:
            rows = conn.execute(q, args).fetchall()
        return [dict(r) for r in rows]

    def list_feeds(self, limit: int = 50) -> list[dict[str, Any]]:
        with db.transaction() as conn:
            rows = conn.execute(
                """
                SELECT t.id, t.hoist_label, t.payload_preview, t.stuffed_hex, t.created_at,
                       t.incident_id, t.frame_origin,
                       b.code AS berth_code
                FROM telemetry_feeds t
                JOIN berths b ON b.id = t.berth_id
                ORDER BY t.id DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]