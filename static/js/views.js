/* global Vue */
(function () {
  const { defineComponent } = Vue;

  const LoginView = defineComponent({
    name: "LoginView",
    props: ["api"],
    emits: ["login", "toast"],
    data() {
      return {
        username: "quay01",
        password: "quay01",
        loading: false,
        health: null,
      };
    },
    mounted() {
      this.api.health().then((h) => (this.health = h)).catch(() => {});
    },
    methods: {
      async submit() {
        this.loading = true;
        try {
          const user = await this.api.login(this.username, this.password);
          this.$emit("login", user);
        } catch (e) {
          this.$emit("toast", e.message || "登录失败");
        } finally {
          this.loading = false;
        }
      },
    },
    template: `
    <section class="panel login-panel">
      <h1>码头值班登录</h1>
      <p class="muted">账号 quay01 / quay01 · COBS/SLIP 填充帧遥测</p>
      <form class="form-grid" @submit.prevent="submit">
        <label>值班账号<input v-model="username" autocomplete="username" /></label>
        <label>口令<input v-model="password" type="password" autocomplete="current-password" /></label>
        <button class="primary" :disabled="loading">{{ loading ? '校验中…' : '进入控制台' }}</button>
      </form>
      <p class="footnote" v-if="health">服务状态 {{ health.status }} · 库 {{ health.db }}</p>
      <p class="footnote mission-tag">当班任务 cobsquay-05 · 样本 QY-BARE-END-05 · 口径：内嵌END未转义禁吞并（乙路径）</p>
    </section>`,
  });

  const Cut5PolicyBanner = {
    props: ["state", "repairing"],
    emits: ["repair"],
    template: `
    <div class="cut5-banner" :class="state && state.status === 'repaired' ? 'is-repaired' : 'is-draft'">
      <div class="cut5-banner-head">
        <span class="cut5-code">cobsquay-05</span>
        <strong>QY-BARE-END-05 · 集装箱深槽 B-C3 · 裸END未转义</strong>
        <span v-if="state && state.status === 'repaired'" class="pill ok">已补转义·两截入账</span>
        <span v-else-if="state && state.status === 'draft'" class="pill warn">拒帧廊草稿·正式册零增</span>
        <span v-else class="pill bad">事件单未建立</span>
      </div>
      <p class="muted small">当班选定口径唯一：<b>乙路径</b>（裸END→拒帧廊草稿→拆帧补转义重放→单事务一次入账），不与甲路径混用、不改口。三表面同源于 cut5_incidents 事件单。</p>
      <div v-if="state" class="cut5-kv">
        <span>粘连前册面行数：<b>{{ state.incident ? state.incident.baseline_formal_count : 0 }}</b></span>
        <span>事件状态：<b>{{ state.status }}</b></span>
        <span>正式吊次：<b>{{ state.formal_count }}</b> / 期望 {{ state.expected_segment_count }}</span>
        <span>廊记录：<b>{{ state.gallery_count }}</b> 条</span>
        <span>同源一致：<b :class="state.terminal_consistent ? 'text-ok' : 'text-bad'">{{ state.terminal_consistent ? '是' : '否' }}</b></span>
      </div>
      <div v-if="state && state.status === 'draft'" class="cut5-actions">
        <button class="primary" :disabled="repairing" @click="$emit('repair', state.incident_id)">
          {{ repairing ? '拆帧重放中…' : '拆帧 · 补转义 · 一次入账（两截等价重放）' }}
        </button>
        <span class="muted small">预算 {{ state.incident ? state.incident.budget_ms : 1000 }}ms</span>
      </div>
      <div v-if="state && state.status === 'repaired' && state.formal_rows.length" class="cut5-seq">
        <span v-for="row in state.formal_rows" :key="row.id" class="seg-chip">
          序{{ row.sequence_no }} · {{ row.segment_key }} · {{ row.payload_hex.slice(0, 24) }}…
        </span>
      </div>
    </div>`,
  };

  const FeedView = defineComponent({
    name: "FeedView",
    components: { Cut5PolicyBanner },
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        berths: [],
        feeds: [],
        form: { berth_id: 1, hoist_label: "HOIST-01", payload: "QCARGO-吊具姿态|北岸|序列001" },
        lastResult: null,
        mode: "payload",
        sample: null,
        rawHex: "",
        cut5: null,
        repair: null,
        state5: null,
        busy5: false,
        repairing: false,
      };
    },
    async mounted() {
      await this.refresh();
      try {
        const s = await this.api.cut5Sample();
        this.sample = s.sample;
      } catch (e) { /* 刀5元数据不可用时不阻塞常规投喂 */ }
      await this.refreshState5();
    },
    methods: {
      async refresh() {
        try {
          const b = await this.api.berths();
          this.berths = b.items || [];
          if (this.berths.length && !this.form.berth_id) {
            this.form.berth_id = this.berths[0].id;
          }
          const f = await this.api.feeds();
          this.feeds = f.items || [];
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async refreshState5() {
        try {
          this.state5 = await this.api.cut5State();
        } catch (e) { /* ignore */ }
      },
      async submitFeed() {
        try {
          const res = await this.api.feed({
            berth_id: Number(this.form.berth_id),
            hoist_label: this.form.hoist_label,
            payload: this.form.payload,
          });
          this.lastResult = res;
          this.$emit("toast", res.ok ? "投喂成功，已生成 SLIP 帧" : "投喂失败");
          await this.refresh();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      loadSample() {
        this.mode = "rawframe";
        this.rawHex = this.sample ? this.sample.malformed_frame_hex : "";
        this.cut5 = null;
        this.repair = null;
      },
      async intakeCut5() {
        if (!this.rawHex.trim()) {
          this.$emit("toast", "请先填入原始线帧 hex");
          return;
        }
        this.busy5 = true;
        try {
          const isCanonical = this.sample && this.rawHex.trim().replace(/\s/g, "") === this.sample.malformed_frame_hex;
          const res = await this.api.cut5Intake({
            frame_hex: this.rawHex.trim(),
            sample_id: isCanonical ? this.sample.sample_id : null,
            source: "feed-ui",
          });
          this.cut5 = res;
          this.repair = null;
          if (res.ok === false) {
            this.$emit("toast", "帧 hex 非法或处置失败：" + (res.error || "unknown"));
          } else if (res.detected) {
            this.$emit("toast", "检出裸END：已关入拒帧廊草稿，正式吊次册零增");
          } else {
            this.$emit("toast", "该帧未检出内嵌裸 END（填充合规）");
          }
          await this.refresh();
          await this.refreshState5();
        } catch (e) {
          this.$emit("toast", e.message);
        } finally {
          this.busy5 = false;
        }
      },
      async repairCut5(incidentId) {
        this.repairing = true;
        try {
          const res = await this.api.cut5Repair({ incident_id: incidentId || "QY-BARE-END-05" });
          this.repair = res;
          if (res.ok) {
            this.$emit("toast", `拆帧重放完成：${res.formal.length} 条等价吊次入账，耗时 ${res.replay_ms}ms`);
          } else {
            this.$emit("toast", "修复未完成：" + (res.error || "unknown"));
          }
          await this.refresh();
          await this.refreshState5();
        } catch (e) {
          this.$emit("toast", e.message);
        } finally {
          this.repairing = false;
        }
      },
      originBadge(row) {
        if (row.frame_origin === "cut5_raw") return { text: "裸帧草稿", cls: "bad" };
        if (row.frame_origin === "cut5_replay") return { text: "刀5重放", cls: "ok" };
        return { text: "常规", cls: "" };
      },
    },
    computed: {
      helpHtml() {
        return window.CobsquayHelp ? window.CobsquayHelp.renderHelp("feed") : "";
      },
      diag() {
        return this.cut5 && this.cut5.diagnosis ? this.cut5.diagnosis : null;
      },
    },
    template: `
    <section class="split">
      <div class="panel">
        <h2>吊次遥测投喂</h2>
        <p class="muted">明文载荷经 COBS 再 SLIP 封帧；也可切到原始线帧模式复现 QY-BARE-END-05 裸 END 坏帧。</p>

        <cut5-policy-banner :state="state5" :repairing="repairing" @repair="repairCut5"></cut5-policy-banner>

        <div class="mode-toggle" role="tablist">
          <button :class="['mode-btn', { active: mode === 'payload' }]" @click="mode = 'payload'">载荷投喂（自动转义）</button>
          <button :class="['mode-btn', { active: mode === 'rawframe' }]" @click="mode = 'rawframe'">原始线帧投喂 · QY-BARE-END-05</button>
        </div>

        <form v-if="mode === 'payload'" class="form-grid" @submit.prevent="submitFeed">
          <label>泊位
            <select v-model="form.berth_id">
              <option v-for="b in berths" :key="b.id" :value="b.id">{{ b.code }} · {{ b.name }}</option>
            </select>
          </label>
          <label>吊具标号<input v-model="form.hoist_label" /></label>
          <label>载荷文本<textarea v-model="form.payload" rows="4"></textarea></label>
          <button class="primary">生成填充帧并入库</button>
        </form>
        <div v-if="lastResult && lastResult.ok && mode === 'payload'" class="result-card">
          <h3>最近帧摘要</h3>
          <p>feed #{{ lastResult.feed_id }} · 长 {{ lastResult.stuffed_len }} 字节</p>
          <pre class="hex">{{ lastResult.stuffed_hex }}</pre>
        </div>

        <div v-if="mode === 'rawframe'" class="cut5-workflow">
          <div class="inline-form">
            <button class="ghost" type="button" @click="loadSample">一键载入样本 QY-BARE-END-05</button>
            <span class="muted small" v-if="sample">泊位 {{ sample.berth_code }} · {{ sample.lane }} · 吊具 {{ sample.hoist_label }} · 坏帧 {{ sample.malformed_frame_len }}B · 裸END偏移 {{ sample.bare_end_offsets.join(',') }}</span>
          </div>
          <label>原始线帧 HEX（抓包字节，裸 END 未转义）
            <textarea v-model="rawHex" rows="6" class="mono"></textarea>
          </label>
          <div class="inline-form">
            <button class="primary" :disabled="busy5" @click="intakeCut5">{{ busy5 ? '检出中…' : '检出裸END · 关入拒帧廊草稿' }}</button>
          </div>

          <div v-if="diag && diag.detected" class="result-card bad">
            <h3>检出结论：内嵌 END 未转义（{{ diag.reason_code }}）</h3>
            <p>裸 END 线偏移：<span class="mono">{{ diag.bare_end_offsets.join(', ') }}</span>（全帧 END 标记：{{ diag.end_marker_offsets.join(', ') }}）</p>
            <p class="muted">该位置<b>不是帧界</b>；旧口径会提前收帧/宽容吞入，把两截吊重粘成一行。</p>
            <table class="seg-table">
              <thead><tr><th>拆分段</th><th>长度</th><th>权威载荷 hex</th></tr></thead>
              <tbody>
                <tr v-for="seg in diag.recovery.segments" :key="seg.index">
                  <td>第{{ seg.index + 1 }}截</td>
                  <td>{{ seg.payload_len }}</td>
                  <td class="mono small">{{ seg.payload_hex }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="repair && repair.ok" class="result-card ok">
            <h3>拆帧重放完成 · 等价校验通过</h3>
            <p>耗时 <b>{{ repair.replay_ms }} ms</b> / 预算 {{ repair.budget_ms }} ms · 预算内：{{ repair.within_budget ? '是' : '否' }} · 幂等：{{ repair.idempotent ? '是（未重复入账）' : '否（本次入账）' }}</p>
            <table class="seg-table">
              <thead><tr><th>正式序</th><th>截段</th><th>正式吊次 payload hex</th></tr></thead>
              <tbody>
                <tr v-for="f in repair.formal" :key="f.formal_id">
                  <td>{{ f.sequence_no }}</td><td>{{ f.segment_key }}</td>
                  <td class="mono small">{{ f.payload_hex }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="repair && !repair.ok" class="result-card bad">
            <h3>重放未完成：{{ repair.error }}</h3>
            <p class="muted">事件保持草稿，正式册未增；排除问题后可重试。</p>
          </div>
        </div>

        <div v-html="helpHtml"></div>
      </div>
      <div class="panel table-panel">
        <h3>近期投喂</h3>
        <table>
          <thead><tr><th>ID</th><th>泊位</th><th>吊具</th><th>预览</th><th>溯源</th><th>时间</th></tr></thead>
          <tbody>
            <tr v-for="row in feeds" :key="row.id">
              <td>{{ row.id }}</td><td>{{ row.berth_code }}</td><td>{{ row.hoist_label }}</td>
              <td class="mono">{{ row.payload_preview }}</td>
              <td><span :class="['pill', originBadge(row).cls]">{{ originBadge(row).text }}</span></td>
              <td>{{ row.created_at }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>`,
  });

  const SandboxView = defineComponent({
    name: "SandboxView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        feeds: [],
        frameHex: "",
        feedId: null,
        result: null,
        cuts: [],
        sample: null,
        cut5Probe: null,
      };
    },
    async mounted() {
      try {
        const f = await this.api.feeds();
        this.feeds = f.items || [];
        if (this.feeds[0]) {
          this.feedId = this.feeds[0].id;
          this.frameHex = this.feeds[0].stuffed_hex;
        }
        const c = await this.api.cuts();
        this.cuts = c.items || [];
        const s = await this.api.cut5Sample();
        this.sample = s.sample;
      } catch (e) {
        this.$emit("toast", e.message);
      }
    },
    methods: {
      pickFeed(id) {
        const row = this.feeds.find((x) => x.id === id);
        if (row) this.frameHex = row.stuffed_hex;
      },
      loadSample() {
        if (this.sample) {
          this.frameHex = this.sample.malformed_frame_hex;
          this.feedId = null;
          this.cut5Probe = null;
          this.result = null;
          this.$emit("toast", "已载入 QY-BARE-END-05 裸 END 坏帧，可试解或点刀5");
        }
      },
      async runDecode() {
        try {
          this.result = await this.api.sandbox({ frame_hex: this.frameHex, feed_id: this.feedId });
          if (this.result.decode_ok) {
            this.$emit("toast", "沙箱试解通过（填充合规）");
          } else if (this.result.cut5_reason) {
            this.$emit("toast", "试解未过：检出内嵌裸 END，不得判合格");
          } else {
            this.$emit("toast", "试解失败，见详情");
          }
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async probeCut(id) {
        if (id === 5) {
          await this.runCut5Probe();
          return;
        }
        try {
          const r = await this.api.cutProbe(id, { frame_hex: this.frameHex });
          this.$emit("toast", "刀" + id + " → " + r.status);
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async runCut5Probe() {
        try {
          const r = await this.api.cutProbe(5, { frame_hex: this.frameHex });
          this.cut5Probe = r;
          if (r.status === "detected") {
            this.$emit("toast", "刀5 检出裸END → 事件单 " + r.incident_id + " 已入廊草稿");
          } else if (r.status === "error") {
            this.$emit("toast", "刀5 探测失败：" + (r.error || "bad_frame"));
          } else {
            this.$emit("toast", "刀5：该帧填充合规，未检出裸END");
          }
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>填充帧沙箱</h2>
      <p class="muted">在此试解 SLIP+COBS，不写正式吊次册；刀5 已落地裸 END 填充合规门，其余十四刀仍为 pending。</p>
      <div class="sandbox-grid">
        <label>关联投喂
          <select v-model="feedId" @change="pickFeed(Number(feedId))">
            <option :value="null">（不关联投喂 / 手工帧）</option>
            <option v-for="f in feeds" :key="f.id" :value="f.id">#{{ f.id }} {{ f.hoist_label }}</option>
          </select>
        </label>
        <label>帧十六进制<textarea v-model="frameHex" rows="6" class="mono"></textarea></label>
        <div class="inline-form">
          <button class="primary" @click="runDecode">试解帧</button>
          <button class="ghost" type="button" @click="loadSample">载入 QY-BARE-END-05 样本</button>
          <button class="ghost" type="button" @click="runCut5Probe">单独跑刀5检测</button>
        </div>
      </div>
      <div v-if="result" class="result-card" :class="{ ok: result.decode_ok, bad: !result.decode_ok }">
        <h3>试解结果 · 填充合规：{{ result.decode_ok ? '通过' : '不通过' }}</h3>
        <p v-if="result.cut5_reason" class="text-bad">刀5 拦截：{{ result.cut5_reason }} · 裸 END 偏移 {{ (result.embedded_end_offsets || []).join(', ') }}</p>
        <p v-else>通过：{{ result.decode_ok ? '是' : '否' }}</p>
        <p class="muted small">宽容字节往返可还原：{{ result.lenient_roundtrip_ok ? '是（但不代表填充合规）' : '否' }}</p>
        <p v-if="result.slip_error">SLIP：{{ result.slip_error }}</p>
        <p v-if="result.cobs_error">COBS：{{ result.cobs_error }}</p>
        <p v-if="result.roundtrip && result.roundtrip.payload_hex">往返载荷 {{ result.roundtrip.payload_hex }}</p>
      </div>
      <div v-if="cut5Probe" class="result-card" :class="cut5Probe.status === 'detected' ? 'bad' : (cut5Probe.status === 'error' ? 'bad' : 'ok')">
        <h3>刀5 探测结论：{{ cut5Probe.status }} <span class="muted small">{{ cut5Probe.policy_label }}</span></h3>
        <template v-if="cut5Probe.status === 'detected'">
          <p>事件单 <b class="mono">{{ cut5Probe.incident_id }}</b> · 廊草稿 #{{ cut5Probe.refuse_id }} · 原始投喂 feed #{{ cut5Probe.feed_id }}</p>
          <p>裸 END 偏移：<span class="mono">{{ cut5Probe.diagnosis.bare_end_offsets.join(', ') }}</span></p>
          <p class="muted">两截恢复载荷：</p>
          <table class="seg-table">
            <tbody>
              <tr v-for="seg in cut5Probe.diagnosis.recovery.segments" :key="seg.index">
                <td>第{{ seg.index + 1 }}截（{{ seg.payload_len }}B）</td>
                <td class="mono small">{{ seg.payload_hex }}</td>
              </tr>
            </tbody>
          </table>
          <p class="footnote">到「拒帧廊」或「吊次遥测投喂」页可执行拆帧补转义重放；正式册在修复前零增。</p>
        </template>
        <p v-else-if="cut5Probe.status === 'error'" class="text-bad">帧十六进制无法解析：{{ cut5Probe.error }}</p>
        <p v-else class="muted">未发现帧内未转义裸 END，检测通过。</p>
      </div>
      <div class="cuts-grid">
        <button v-for="c in cuts" :key="c.cut_id" :class="['ghost', { 'cut5-btn': c.cut_id === 5 }]" @click="probeCut(c.cut_id)">
          刀{{ c.cut_id }} {{ c.title }}{{ c.cut_id === 5 ? ' · 已落地' : '' }}
        </button>
      </div>
    </section>`,
  });

  const FormalView = defineComponent({
    name: "FormalView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return { items: [], feedId: "", versionId: 1, state5: null };
    },
    async mounted() {
      await this.load();
      await this.loadState5();
    },
    methods: {
      async load() {
        try {
          const res = await this.api.formalList();
          this.items = res.items || [];
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async loadState5() {
        try {
          this.state5 = await this.api.cut5State();
        } catch (e) { /* ignore */ }
      },
      async commit() {
        try {
          const res = await this.api.formalCommit({
            feed_id: Number(this.feedId),
            frame_version_id: Number(this.versionId),
          });
          if (res.ok) {
            this.$emit("toast", "已写入正式册 序" + res.sequence_no);
          } else if (res.error === "embedded_end_unescaped") {
            this.$emit("toast", "刀5硬闸：裸END帧禁止升册，已关入拒帧廊草稿");
          } else {
            this.$emit("toast", res.error || "失败");
          }
          await this.load();
          await this.loadState5();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>正式吊次册</h2>
      <p class="muted">仅填充合规（过刀5裸END硬闸）且版本已登记之投喂可升册；同一泊位序号原子递增。</p>

      <div v-if="state5 && state5.incident" class="cut5-banner" :class="state5.status === 'repaired' ? 'is-repaired' : 'is-draft'">
        <div class="cut5-banner-head">
          <span class="cut5-code">QY-BARE-END-05</span>
          <span v-if="state5.status === 'repaired'" class="pill ok">两截已等价入账 · {{ state5.formal_count }} 行</span>
          <span v-else class="pill warn">草稿待修复 · 正式册零增</span>
        </div>
        <div class="cut5-kv">
          <span>粘连前册面行数：<b>{{ state5.incident.baseline_formal_count }}</b></span>
          <span>本事件正式行：<b>{{ state5.formal_count }}</b></span>
          <span>同源一致：<b :class="state5.terminal_consistent ? 'text-ok' : 'text-bad'">{{ state5.terminal_consistent ? '是' : '否' }}</b></span>
        </div>
      </div>

      <div class="inline-form">
        <label class="inline-label">投喂 ID<input v-model="feedId" /></label>
        <label class="inline-label">帧版本<input v-model="versionId" type="number" min="1" /></label>
        <button class="primary" @click="commit">确认升册</button>
        <button class="ghost" @click="load(); loadState5()">刷新</button>
      </div>
      <table>
        <thead><tr><th>序</th><th>泊位</th><th>吊具</th><th>版本</th><th>载荷</th><th>刀5溯源</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="row.id">
            <td>{{ row.sequence_no }}</td>
            <td>{{ row.berth_code }}</td>
            <td>{{ row.hoist_label }}</td>
            <td>{{ row.version_label }}</td>
            <td class="mono">{{ row.payload_hex }}</td>
            <td>
              <span v-if="row.incident_id" class="mono small">
                <span :class="['pill', row.segment_key ? 'ok' : 'warn']">{{ row.incident_id }}{{ row.segment_key ? ' / ' + row.segment_key : '' }}</span>
              </span>
              <span v-else class="muted small">—</span>
            </td>
            <td>{{ row.committed_at }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  const RefuseView = defineComponent({
    name: "RefuseView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return { items: [], summary: {}, probeHex: "", sample: null, repairingId: null, busyCanonical: false };
    },
    async mounted() {
      await this.reload();
      try {
        const s = await this.api.cut5Sample();
        this.sample = s.sample;
        this.probeHex = s.sample.malformed_frame_hex;
      } catch (e) { /* ignore */ }
    },
    methods: {
      async reload() {
        try {
          const res = await this.api.refuseList();
          this.items = res.items || [];
          this.summary = res.summary || {};
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async probe() {
        if (!this.probeHex.trim()) {
          this.$emit("toast", "请输入待探测帧 hex");
          return;
        }
        try {
          const res = await this.api.refuseProbe({ frame_hex: this.probeHex.trim(), source: "ui" });
          if (res.detected) {
            this.$emit("toast", "检出裸END，已汇入事件单 " + res.incident_id + " 草稿");
          } else if (res.reason_code) {
            this.$emit("toast", "已登记：" + res.reason_code);
          } else {
            this.$emit("toast", "已探测帧：未发现拒收原因");
          }
          await this.reload();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async repairRow(row) {
        this.repairingId = row.incident_id;
        try {
          const res = await this.api.cut5Repair({ incident_id: row.incident_id });
          if (res.ok) {
            this.$emit("toast", `已补转义重放入账 ${res.formal.length} 条 · ${res.replay_ms}ms`);
          } else {
            this.$emit("toast", "修复失败：" + (res.error || "unknown"));
          }
          await this.reload();
        } catch (e) {
          this.$emit("toast", e.message);
        } finally {
          this.repairingId = null;
        }
      },
      async repairCanonical() {
        this.busyCanonical = true;
        try {
          const res = await this.api.cut5Repair({ incident_id: "QY-BARE-END-05" });
          this.$emit("toast", res.ok ? `QY-BARE-END-05 重放完成：${res.formal.length} 条等价吊次` : "修复失败：" + res.error);
          await this.reload();
        } catch (e) {
          this.$emit("toast", e.message);
        } finally {
          this.busyCanonical = false;
        }
      },
      lifecyclePill(row) {
        if (row.reason_code === "embedded_end_unescaped") {
          return row.lifecycle_status === "closed_repaired"
            ? { text: "已补转义入账", cls: "ok" }
            : { text: "草稿·待补转义", cls: "warn" };
        }
        return { text: row.display_status || "拒收", cls: "bad" };
      },
    },
    template: `
    <section class="panel">
      <h2>拒帧廊</h2>
      <p class="muted">展示被拒帧与原因，禁止与正式册混读假绿；刀5裸END帧以草稿入廊，补转义重放闭环后关联正式吊次。</p>
      <p>累计 {{ summary.total || 0 }} 条 · 草稿 {{ summary.draft_count || 0 }} · 已补转义闭环 {{ summary.closed_repaired_count || 0 }}</p>

      <div class="cut5-banner is-draft">
        <div class="cut5-banner-head">
          <span class="cut5-code">cobsquay-05</span>
          <strong>QY-BARE-END-05 廊上处置（乙路径）</strong>
          <button class="primary compact" :disabled="busyCanonical" @click="repairCanonical">{{ busyCanonical ? '重放中…' : '对 QY-BARE-END-05 执行补转义拆帧重放' }}</button>
        </div>
        <p class="muted small">按钮等价于在下方草稿行上点「补转义·重放」；重复执行幂等，不会重复入账。廊内原始废帧不可直接升册。</p>
      </div>

      <div class="inline-form">
        <input v-model="probeHex" class="mono wide" placeholder="粘贴可疑帧 hex（默认已填 QY-BARE-END-05 坏帧）" />
        <button @click="probe">探测并登记</button>
      </div>
      <table>
        <thead><tr><th>来源</th><th>原因</th><th>生命周期</th><th>说明</th><th>帧</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="row.id">
            <td class="mono small">{{ row.source }}<br /><span v-if="row.incident_id" class="muted">{{ row.incident_id }}</span></td>
            <td><span class="pill bad">{{ row.display_status }}</span></td>
            <td><span :class="['pill', lifecyclePill(row).cls]">{{ lifecyclePill(row).text }}</span></td>
            <td>{{ row.reason_text }}</td>
            <td class="mono small">{{ row.frame_hex }}</td>
            <td>
              <button v-if="row.incident_id && row.lifecycle_status === 'draft'" class="ghost compact"
                      :disabled="repairingId === row.incident_id" @click="repairRow(row)">
                {{ repairingId === row.incident_id ? '重放中…' : '补转义·拆帧重放' }}
              </button>
              <span v-else-if="row.incident_id && row.lifecycle_status === 'closed_repaired'" class="text-ok small">已闭环</span>
              <span v-else class="muted small">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  const LinePerfView = defineComponent({
    name: "LinePerfView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        board: { samples: [], aggregate: {} },
        form: { berth_id: 1, bps: 110000, budget_bps: 128000 },
        berths: [],
      };
    },
    async mounted() {
      try {
        const b = await this.api.berths();
        this.berths = b.items || [];
      } catch (e) {
        /* ignore */
      }
      await this.refresh();
    },
    methods: {
      async refresh() {
        try {
          this.board = await this.api.lineBoard();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async sample() {
        try {
          await this.api.lineSample({
            berth_id: Number(this.form.berth_id),
            bps: Number(this.form.bps),
            budget_bps: Number(this.form.budget_bps),
          });
          this.$emit("toast", "已记录线速采样");
          await this.refresh();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>线速稳定板</h2>
      <p class="muted">对比预算线速与实测，越阈不得标齐套绿。</p>
      <div class="stats">
        <div class="stat">均值 {{ Number(board.aggregate.avg_bps || 0).toFixed(0) }} bps</div>
        <div class="stat">峰值 {{ Number(board.aggregate.peak_bps || 0).toFixed(0) }} bps</div>
        <div class="stat">越阈次数 {{ board.aggregate.over_count || 0 }}</div>
      </div>
      <div class="inline-form">
        <select v-model="form.berth_id">
          <option v-for="b in berths" :key="b.id" :value="b.id">{{ b.code }}</option>
        </select>
        <input v-model="form.bps" type="number" placeholder="实测 bps" />
        <input v-model="form.budget_bps" type="number" placeholder="预算 bps" />
        <button class="primary" @click="sample">录入采样</button>
      </div>
      <table>
        <thead><tr><th>泊位</th><th>实测</th><th>预算</th><th>稳定</th><th>齐套</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="s in board.samples" :key="s.id">
            <td>{{ s.berth_code }}</td>
            <td>{{ s.bps }}</td>
            <td>{{ s.budget_bps }}</td>
            <td>{{ s.stable_label }}</td>
            <td><span :class="['pill', s.kit_green && s.stable ? 'ok' : 'warn']">{{ s.kit_label }}</span></td>
            <td>{{ s.sampled_at }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  window.CobsquayViews = {
    LoginView,
    FeedView,
    SandboxView,
    FormalView,
    RefuseView,
    LinePerfView,
  };
})();
