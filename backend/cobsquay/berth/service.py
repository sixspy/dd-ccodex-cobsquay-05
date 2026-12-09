"""泊位与岸线车道查询。"""

from __future__ import annotations

from typing import Any

from cobsquay import db


def list_berths() -> list[dict[str, Any]]:
    with db.transaction() as conn:
        rows = conn.execute(
            "SELECT id, code, name, lane FROM berths ORDER BY code"
        ).fetchall()
    return [dict(r) for r in rows]


class BerthService:
    def __init__(self, conn=None):
        self._conn = conn

    def get(self, berth_id: int) -> dict[str, Any] | None:
        if self._conn:
            row = self._conn.execute(
                "SELECT id, code, name, lane FROM berths WHERE id = ?", (berth_id,)
            ).fetchone()
            return dict(row) if row else None
        with db.transaction() as conn:
            return BerthService(conn).get(berth_id)

    def next_sequence(self, berth_id: int) -> int:
        """原子分配泊位内下一吊次序号。

        走 berth_sequence 单行 upsert（单语句自增，SQLite 写锁串行化），
        刀5 双路争用并发重放时不会双双读到同一 MAX 而撞 UNIQUE。
        调用方若已持有事务连接，upsert 随该事务一起提交/回滚。
        """
        conn = self._conn or db.connect()
        own = self._conn is None
        try:
            row = conn.execute(
                """
                INSERT INTO berth_sequence (berth_id, next_seq)
                VALUES (
                    ?,
                    (SELECT COALESCE(MAX(sequence_no), 0) + 1
                     FROM formal_hoist_entries WHERE berth_id = ?)
                )
                ON CONFLICT(berth_id) DO UPDATE SET next_seq = berth_sequence.next_seq + 1
                RETURNING next_seq
                """,
                (berth_id, berth_id),
            ).fetchone()
            return int(row[0])
        finally:
            if own:
                conn.close()

    def audit(self, action: str, detail: str, actor: str) -> None:
        conn = self._conn or db.connect()
        own = self._conn is None
        try:
            conn.execute(
                "INSERT INTO hoist_audit (action, detail, actor) VALUES (?, ?, ?)",
                (action, detail, actor),
            )
            if own:
                conn.commit()
        finally:
            if own:
                conn.close()