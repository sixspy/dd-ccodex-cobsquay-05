# cobsquay（44）

**所属领域**：系统与存储  
**子方向**：畸形字节流对抗编解码 · 港口吊具遥测  
**帧机理**：COBS + SLIP 字节填充（`END=0xC0`，`ESC=0xDB`，非嵌套 TLV）

## 功能页

登录、吊次遥测投喂、填充帧沙箱、正式吊次册、拒帧廊、线速稳定板。

默认值班账号：`quay01` / `quay01`。

## 本地开发

```bash
cd projects/44-cobsquay
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
set COBSQUAY_DB=data/cobsquay.sqlite
set PYTHONPATH=backend
.venv\Scripts\uvicorn cobsquay.app:app --reload --port 14811
```

浏览器访问：<http://127.0.0.1:14815/>

## 容器一键起

```bash
docker compose up -d --build
```

服务映射端口 **14811**，SQLite 卷挂载至 `/app/data/cobsquay.sqlite`。

## 测试

```bash
set PYTHONPATH=backend
pytest -q
python scripts/count_loc.py
```

## cobsquay-05 · 刀5「内嵌END未转义禁吞并」

样本 **QY-BARE-END-05**（集装箱深槽 B-C3）：吊重两截之间一枚未转义裸 `END=0xC0`，
旧口径提前收帧/宽容吞入，把前截与后截粘成同一行正式吊次且拒帧廊零拒收。

当班选定**乙路径**（`B_refuse_draft_repair`，唯一口径不改口）：
裸 END 检出 → 关入拒帧廊草稿（`cut5_incidents` 事件单为三表面唯一同源）→
正式册零增且升册硬闸拦截 → 按裸 END 拆出两截、各自补 COBS+SLIP 转义 →
单事务重放一次入账为两条逐字节等价的正式吊次（front/rear）→ 廊草稿闭环。

- 处置交接与证据链：[`COBSQUAY-05.md`](./COBSQUAY-05.md)
- 样本：[`fixtures/qy_bare_end_05.json`](./fixtures/qy_bare_end_05.json)
- 专项测试：`tests/test_cut5_embedded_end.py`（12 测，含双路争用）
- 端到端验证器：`scripts/verify_cobsquay_05.py`（`--mode service|http`）
- 前端真实执行冒烟：`scripts/ui_smoke.js`（jsdom + 真实 Vue + 真实 API）
- 实跑报告：`reports/cobsquay-05-verification.md`（HTTP 23 项全绿；service 19 项全绿）、
  `reports/ui-smoke-inspect.json`（18/18）/ `reports/ui-smoke-workflow.json`（9/9）

```bash
PYTHONPATH=backend .venv/bin/python -m pytest tests/test_cut5_embedded_end.py -q
.venv/bin/python scripts/verify_cobsquay_05.py --mode service
```

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `COBSQUAY_DB` | `data/cobsquay.sqlite` | SQLite 路径 |
| `COBSQUAY_SESSION_SECRET` | 开发缺省值 | 登录令牌 HMAC 密钥 |

十五刀说明见 [CUTS.md](./CUTS.md)。