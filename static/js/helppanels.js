/* global window */
(function () {
  const HELP = {
    feed: {
      title: "吊次遥测投喂说明 · cobsquay-05",
      lines: [
        "值班员输入明文吊具遥测或 hex: 前缀十六进制，服务端先 COBS 再 SLIP 封帧（END=0xC0，ESC=0xDB）。",
        "页面可切到「原始线帧」模式，直接投喂抓包线字节，用于复现样本 QY-BARE-END-05。",
        "刀5当班选定乙路径（不改口）：吊重肚子里的裸 END 一经检出，立即关入拒帧廊草稿，正式吊次册零增。",
        "随后按裸 END 把同一吊具帧拆成前截/后截，各自补做 COBS+SLIP 转义并重放，单事务一次入账为两条等价吊次。",
        "廊内原始坏帧是只读废段，任何情况下都不能直接升册；正式升册接口另有裸 END 硬闸兜底。",
        "若载荷内含 0xC0，合规链路会转义为 DB DC，正常投喂不受影响（防误杀）。",
      ],
    },
    sandbox: {
      title: "填充帧沙箱说明 · 刀5已落地",
      lines: [
        "沙箱只写入 sandbox_runs，不会直接改动正式吊次册。",
        "试解顺序：校验 SLIP 边界与转义，再对内层做 COBS 解码。",
        "刀5不再返回 pending：帧内存在未转义裸 END 时，填充合规门判 decode_ok=false，偏移逐条列出。",
        "注意：宽容字节往返可能仍还原出「前截+C0+后截」的粘连体——往返成功不等于填充合规，这正是假绿来源。",
        "可点「载入 QY-BARE-END-05」把样本坏帧填入文本框，再点刀5按钮看检出结论。",
        "decode_ok 为 false 时，请到拒帧廊查看同源草稿与处置状态。",
      ],
    },
    formal: {
      title: "正式吊次册说明",
      lines: [
        "升册前要求帧版本已在 frame_versions 登记且 registered=1。",
        "升册会再次做往返 decode，并先过刀5裸 END 硬闸；命中内嵌未转义 END 即拒并关廊。",
        "同一泊位 sequence_no 原子单调递增，双路争用并发也不会撞序号或重复成正式。",
        "刀5修复重放入账的两行带 incident_id=QY-BARE-END-05 与 segment_key=front/rear 溯源标记。",
        "升册成功后 payload_hex 为该截原始载荷十六进制留档，两截等价于样本权威明文。",
      ],
    },
    refuse: {
      title: "拒帧廊说明 · 三表面同源",
      lines: [
        "展示所有被拒帧与 reason_code，禁止与正式册混读假绿。",
        "刀5裸 END 帧以「草稿·待补转义」入廊（lifecycle=draft），事件单 cut5_incidents 是唯一同源。",
        "在草稿行点「补转义·拆帧重放」，修复成功后该行变为「裸END·已补转义入账」并关联两条正式吊次。",
        "廊里废段不会再被当成正式吊次；重复修复幂等，不会重复入账。",
        "常见原因：内嵌END未转义、缺 END、ESC 半截、COBS 码点越界、帧尾垃圾。",
        "种子数据含双 END 空帧样例，不计有效吊次。",
      ],
    },
    lineperf: {
      title: "线速稳定板说明",
      lines: [
        "按泊位录入实测 bps，与车道缺省预算比较。",
        "北岸干线默认预算 128kbps，南岸支线 96kbps，深槽 160kbps。",
        "stable 为 false 时 kit_green 必须为 false（刀14 预埋）。",
        "聚合区展示均值、峰值与越阈次数，便于交接班阅读。",
        "齐套绿仅表示线速未越阈，不代表正式吊次已全部升册。",
      ],
    },
  };

  function renderHelp(key) {
    const block = HELP[key];
    if (!block) {
      return "";
    }
    const items = block.lines.map((l) => "<li>" + l + "</li>").join("");
    return (
      '<aside class="help-panel"><h4>' +
      block.title +
      "</h4><ul>" +
      items +
      "</ul></aside>"
    );
  }

  window.CobsquayHelp = { HELP, renderHelp };
})();