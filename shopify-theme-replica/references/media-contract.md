# 动态媒体：采集、绑定与实际播放

曾发生：商品的六个电脑/手机视频已在 Files 中 READY，区块 schema 和脚本也支持视频，但模板 JSON 只连接了 image/mobile_image。页面因此输出 JPG，播放脚本查不到 video。不能据“已上传、代码存在、截图正确”判断动态媒体通过。

## 运行要求

1. 检查源页面运行后的媒体。视频可能由接口、懒加载或组件脚本插入，初始 HTML 中为零不等于页面没有视频。记录有效选项与 URL hash、显示分支及断点；隐藏的其他型号/材质分支不能当成当前可见内容。
2. 为每个动态位置、电脑/手机分支记录源类型、实际地址、触发方式、静音/循环/控件等行为。区分 video、动图、CSS/SVG、canvas、逐帧序列或自定义元素；不要把所有动态效果都当视频。
3. 将原资源 → 目标文件/商品字段 → section 或 block 设置 → 实际输出元素 → 运行状态逐级对应。检查实际模板设置，而不只看 schema；字段或文件存在不能证明模板已经连接。
4. 运行报告使用新版 `check-run.mjs --init` 生成的 version 2，不降级报告来绕过媒体检查。任务内保存 `media-contract.json`，按 capture/predeploy/delivery 三阶段运行。静态页面也填写完整盘点证据，确实无动态内容才可使用空 slots。
5. 源视频在默认可见位置自动播放时，真实页面必须输出 video、解码成功、无需点击且 currentTime 随时间变化。封面、首帧、poster、gif 文件名、播放脚本存在都不算播放证明。分别验证各断点实际使用的资源及暂停/恢复、滚出/返回等源行为；CSS/canvas 等用真实时间序列的变换/帧状态证明。
6. 只有用户明确批准，才能降为静态图，并保存具体决定证据。抓不到原视频、托管失败、浏览器阻断或源行为不明时保留失败状态并反馈，不自行截首帧冒充完整复刻。

## 合同格式与命令

所有文件路径相对合同文件所在任务目录，位于任务目录内。`inventoryEvidence` 与 source.evidence 指向真实源清单/动态 DOM/接口采集结果，不是随便一个非空文件。脚本不能发现被人为遗漏的源区块，仍需对照源站逐区块审查。

```json
{
  "version": 1,
  "inventoryReviewed": true,
  "inventoryEvidence": ["capture/source-media.json"],
  "observationsFile": "runtime-media.json",
  "slots": [{
    "id": "feature_desktop",
    "viewport": [1440, 950],
    "source": {
      "kind": "video", "animated": true, "trigger": "autoplay",
      "muted": true, "loop": true, "controls": false,
      "urls": ["https://example.com/demo.mp4"],
      "evidence": ["capture/source-media.json"]
    },
    "target": {
      "kind": "video",
      "binding": {
        "template": "theme/templates/product.shared.json",
        "section": "feature", "setting": "video",
        "schema": "theme/sections/feature.liquid",
        "expression": "{{ product.metafields.detail.feature_video.value }}"
      }
    }
  }]
}
```

若设置位于 block，binding 增加实际 block ID。外部视频 URL 仅在实际限制明确且已说明依赖时使用 `externalVideo:true` 配合 URL 设置。CSS/canvas/序列等不走视频设置时，以 `binding.implementationFiles` 数组指向当前任务中的实现文件，并提供真实运行状态证据，不能只提供文件存在证据。

运行结果文件必须来自实际浏览器采样。例如：

```json
{"results":[{"id":"feature_desktop","viewport":[1440,950],"samples":[
  {"tag":"VIDEO","src":"https://example.com/imported.mp4","readyState":4,"videoWidth":1280,"visible":true,"time":1.2,"paused":false,"autoplay":true,"muted":true,"loop":true,"controls":false},
  {"tag":"VIDEO","src":"https://example.com/imported.mp4","readyState":4,"videoWidth":1280,"visible":true,"time":1.8,"paused":false,"autoplay":true,"muted":true,"loop":true,"controls":false}
]}]}
```

非视频动画的样本使用 `kind`、`visible` 及两次不同的 `state`，state 应包含与本效果相关的 transform、帧索引或帧摘要等实际测量。批准的静态替代需 `substitution:{"approved":true,"evidence":["user-decision.md"]}`，对应样本为 `src`、`visible`、`loaded`。

```text
node <skill-dir>/scripts/check-media.mjs <task>/media-contract.json --stage capture
node <skill-dir>/scripts/check-media.mjs <task>/media-contract.json --stage predeploy
node <skill-dir>/scripts/check-media.mjs <task>/media-contract.json --stage delivery
```

version 2 的运行报告通过 `mediaContract` 引用此文件，`check-run.mjs` 会自动纳入同阶段检查；version 1 只为既有报告回读保留。旧报告通过不代表新增媒体检查已执行。脚本只检查本地合同、配置和采样的一致性，不联网、不认证截图相似度、不替代真实播放测试；禁止为了通过检查编造采样值。

## 修改与升级

局部修复优先补充缺失动态源，不重建商品、不更改价格/图库/共享页头页脚。先备份并保留人工设置，检查共享模板影响和并发修改，写入后回读，再检查真实渲染。新版规则、可执行检查、安装包和分发仓库一起更新；其他电脑不会自动更新已安装的 Skill，需要重新安装新版。
