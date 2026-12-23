# Seeds 育苗日历：实施计划

- 日期：2026-12-23（America/Toronto）
- 状态：用户 2026-12-23 审核通过。S0–S4 已在分支 `seeds-page` 完成，照片和 README 截图已放好，线上发布和演示检查还没做。决定记录在 [ADR-0090](decisions/0090-add-a-seeds-module-with-a-local-sowing-calendar.md)。
- 本文读者：负责实现的工程师或 Agent。请先读完本文，再打开第 2 节的设计稿对照。
- 外观以设计稿为准，行为以本文为准。仍有疑问就问用户。

## 1. 目标

用户打开 Seeds，一眼看到三件事：

1. 现在可以育什么。
2. 什么已经错过了。
3. 什么还没到时间。

用户只会看到自己要种的菜，并能加提醒、记下哪天育了苗。

## 2. 设计稿

[design/seeds-page/seeds.html](../design/seeds-page/seeds.html) 可以点。底部的黑色滑块只用来模拟日期，不属于设计。

| 地址参数 | 作用 |
| --- | --- |
| `?day=78` | 从 1 月 1 日起的第几天，78 是 3 月 20 日 |
| `?view=pick` | 选菜的画面 |
| `?city=Winnipeg` | 换城市 |

设计稿里的蔬菜图是占位图（`@lobehub/fluent-emoji-3d`，MIT）。正式页面换成真实照片。

## 3. 已确认的决定

| 编号 | 决定 | 来源 |
| --- | --- | --- |
| D1 | Seeds 是单独的模块，不放进 Next Season | 用户 2026-12-23 |
| D2 | 常年显示在顶部导航 | 用户 2026-12-23 |
| D3 | 每种菜一行，一段育苗时间，一条贯穿所有行的"今天"线 | 用户 2026-12-23 看过第五版后确认 |
| D4 | 不用黄绿格子，不显示"晚了但还来得及" | 用户觉得格子不直观；后者没有可靠来源 |

第 4 节的日期规则、第 5 节的数据存法、第 7 节的范围由用户 2026-12-23 审核通过。

## 4. 日期怎么算

**育苗时间 = 移到室外的日子 − 需要在室内长的周数**

| 类别 | 蔬菜（室内周数） | 移到室外的日子 |
| --- | --- | --- |
| 耐寒 | Onion、Leek（10–12），Broccoli、Cabbage（6–7），Lettuce（5–6） | 过去 30 年里，九成年份的霜冻已经结束的那天 |
| 怕冷 | Eggplant、Pepper（8–10），Tomato（6–8），Cucumber、Zucchini（2–3） | 夜间最低气温平均升到 10°C 的那天 |

### 4.1 来源

| 数据 | 来源 |
| --- | --- |
| 室内周数、耐寒或怕冷 | [Rutgers NJAES FS787](https://njaes.rutgers.edu/fs787/) 表 3。Zucchini 用表里的 Squash |
| 10°C | [University of Minnesota Extension](https://extension.umn.edu/garden-and-home/yard-and-garden/gardening-in-minnesota/growing-eggplant)：茄子要等夜间最低气温高于 50°F（10°C）再移到室外。[Ask Extension](https://ask.extension.org/kb/faq.php?id=749928) 对番茄、辣椒和多数怕冷的幼苗给出同样的建议 |
| 每日最低气温 | [ECCC climate-daily](https://api.weather.gc.ca/collections/climate-daily)，1997–2026。按[使用许可](https://eccc-msc.github.io/open-data/en/licence/)注明 `Data Source: Environment and Climate Change Canada` |

### 4.2 每个城市的两个日子

| 城市 | 可用年数 | 霜冻结束（九成年份） | 夜间平均到 10°C | 气象站 ID |
| --- | --- | --- | --- | --- |
| Montréal | 28 | 5 月 9 日 | 5 月 23 日 | 7025250, 7025251 |
| Québec City | 29 | 5 月 25 日 | 6 月 12 日 | 7016294, 701S001 |
| Ottawa | 28 | 5 月 17 日 | 5 月 29 日 | 6106000, 6106001 |
| Waterloo | 29 | 5 月 21 日 | 6 月 6 日 | 6149387, 6149388, 6149389, 6144239 |
| Toronto | 29 | 5 月 3 日 | 5 月 24 日 | 6158733, 6158731 |
| Winnipeg | 19 | 6 月 3 日 | 6 月 10 日 | 5023222, 5023227 |
| Vancouver | 29 | 4 月 15 日 | 5 月 24 日 | 1108447, 1108395 |

算法：

1. 同一城市的几个站拼成一条记录。某天有多个值时，用表里排在后面的站，Waterloo 的 6144239 和 6149389 只用来补空缺。
2. 霜冻：每年 3 月 1 日到 6 月 30 日，至少有 110 天数据的年份才算。取最后一次最低气温 ≤ 0°C 的日子，再取第 90 百分位（线性插值）。
3. 夜间气温：把 30 年里同一天的最低气温平均，再做 15 天居中平滑。取第一个连续 7 天都 ≥ 10°C 的起点。

### 4.3 和当地日历对比

正数表示我们算得比当地日历晚几天，负数表示早几天。"重合"表示两段时间有重叠。

| 蔬菜 | Montréal | Québec City | Ottawa | Toronto | Winnipeg | Vancouver |
| --- | --- | --- | --- | --- | --- | --- |
| Onion | −1 | 重合 | 重合 | 重合 | 重合 | 重合 |
| Leek | −1 | +3 | 重合 | 重合 | 重合 | 无来源 |
| Broccoli | −4 | 重合 | 重合 | −1 | 重合 | 重合 |
| Cabbage | −4 | 重合 | 无来源 | 无来源 | 无来源 | 重合 |
| Lettuce | −7 | +3 | +4 | 重合 | **+13** | 重合 |
| Eggplant | 重合 | 重合 | 重合 | 重合 | 重合 | −3 |
| Pepper | 重合 | 重合 | +2 | +7 | +6 | 重合 |
| Tomato | 重合 | **+11** | +2 | +6 | +6 | 重合 |
| Cucumber | −2 | **+25** | **+9** | **+13** | **+13** | 重合 |
| Zucchini | 重合 | **+15** | **+9** | **+13** | 无来源 | 重合 |

55 组里有 46 组相差不超过 7 天。Waterloo 没有找到可对比的日历。

对比用的日历：

- Montréal：[Espace pour la vie](https://espacepourlavie.ca/calendrier-de-semis-de-legumes)。"début / mi / fin" 按每月 1–10、11–20、21–月底换算。
- Québec City：[Craque-Bitume，Nature Québec 发布](https://naturequebec.org/wp-content/uploads/2020/06/Calendrier-de-semis-compile.pdf)。文件里没有写明适用城市；[Craque-Bitume](https://www.craquebitume.org/) 的网站写明它服务 Québec 市，所以用来对比 Québec City。
- Vancouver：[West Coast Seeds 2023 South Coastal BC](https://cdn.shopify.com/s/files/1/0011/2341/8172/files/2023_South_Coastal_BC_Vegetable_Planting_Guide.pdf)。日期从图上读出，误差约几天。
- Ottawa、Toronto、Winnipeg：[Old Farmer's Almanac](https://www.almanac.com/gardening/planting-calendar)。它也是按霜冻日期算出来的，不是当地机构写的，所以证据较弱。

**已知的弱点：** 黄瓜和西葫芦在较冷的城市偏晚。当地日历让它们在室内多长一两周。偏晚的风险较小：苗不会在室内长得太大。

## 5. 数据

| 内容 | 存法 |
| --- | --- |
| 城市、提前或推迟几周、选了哪些菜 | 工作区新增可选字段 `seedSettings: { cityId, shiftWeeks, crops }`。后端 `workspaces` 表加一个可空的 JSON 列和一次迁移 |
| 提醒 | Care 任务，新类型 `sowing`，`targetScope: "all-gardens"`，`plantName` 是菜名，`dueDate` 是育苗时间的第一天 |
| 育苗记录 | Care 记录，类型 `sowing`，`date` 是育苗那天，`plantName` 是菜名，`plantCount` 是种子数。两项都可选；没有菜名的记录不会对应到 Seeds 里的某一行 |
| 城市日期和周数 | 仓库里的静态数据文件，由脚本生成。App 运行时不请求天气接口 |

`seedSettings` 是可选字段，所以工作区版本保持 10，旧数据不用迁移。

### 行为规则

1. **看哪一年：** 今天在 6 月 30 日或之前，显示今年春天；7 月 1 日起显示明年春天。
2. **一条育苗记录属于哪一年：** 用同一条规则，按记录的日期判断。
3. **状态：** 这一年有育苗记录就是 Sown；否则按今天在育苗时间之前、之中、之后判断。第一天和最后一天都算在"之中"。
4. **I sowed it：** 有未完成的提醒就完成它，没有就新增一条记录，日期都是今天。一种菜一年育多次时，这一行显示最早的日期，其余在 Care 历史里看。
5. **Remind me：** 再点一次取消提醒。已经有未完成提醒时不重复创建。
6. **在 Care 里完成或删除提醒：** Seeds 跟着变，因为两边读的是同一条数据。
   **撤销：** 本次打开页面时点的 I sowed it 可以撤销；更早的记录在 Care 历史里改，和 Care 的规则一样。
7. **认菜名：** 用固定的别名表，按整个名字匹配，包括中文名。认不出就不算。
8. **换城市或推迟几周：** 日期立刻变。由 Seeds 创建、还没到期、用户没有改过日期的提醒，日期一起改。

## 6. 页面

间距和颜色照设计稿。页面宽度和 App 其他页面一样，与顶部导航对齐。补充规则：

- **第一次打开：** 先选城市和蔬菜。已勾选的是花园里正在种的和明年计划里的菜。两者都没有时不预选。
- **深绿色块：** 标题写现在能育的菜，最多写两种，三种以上写 `Sow these 3 now`。没有时写 `Nothing to sow today` 和下一种菜。
- **时间轴：** 从最早那种菜的月份开始，到最晚那种菜的月份结束。今天不在范围内时不画线。
- **顺序：** 按开始日期排，不因状态改变位置。
- **过去的育苗：** 页面底部一个链接，去 Care 历史并筛选 Sowing。
- **读屏和键盘：** 每一行用文字写出状态和日期，图形不是唯一信息。按钮的名字包含菜名。
- **窄屏：** 390px 下时间轴换到菜名下面，不能横向滚动。
- **加载、保存失败、空状态：** 沿用工作区现有的加载提示和 `SyncStatus`。没有选菜时，提示去选菜。

## 7. 范围

第一版做：7 个城市、10 种菜、选菜、日历、提醒、育苗记录、来源说明。

第一版不做：

- AI 助手，以及 AI Note 识别育苗。
- 邮件或手机推送。提醒只在 App 里。
- 直接播种、移栽和收获的日历。
- 用户自己加菜，按品种区分日期。
- 自动定位和实时天气预报。
- 官网上的展示板块。

## 8. 步骤

每一步单独可以测试，完成后再做下一步。

| 步骤 | 内容 | 做完的标准 |
| --- | --- | --- |
| S0 | 审核通过后，更新 ADR-0090 状态、ADR-0087、ADR-0073 和 `project-strategy.md` 的范围 | 几份文档说法一致 |
| S1 | 数据脚本、静态数据文件、日期和状态的计算函数 | 单元测试覆盖 7 个城市、10 种菜、第一天和最后一天、跨年；第 4.3 节的对比写成测试 |
| S2 | `sowing` 类型和 `seedSettings`，前端、后端、迁移 | 类型测试、API 测试、迁移升级和降级测试通过；旧工作区能打开 |
| S3 | Seeds 页面、选菜、导航 | 在 1440、768、390 宽度和设计稿对照；键盘能完成所有操作 |
| S4 | 提醒和记录，与 Care 互通 | 端到端测试：加提醒 → 在 Care 完成 → Seeds 显示 Sown → 撤销 |
| S5 | README、截图、面试故事、线上演示检查 | 演示里能走完整个流程；README 写明限制 |

`sowing` 要改的地方：`careTypes.ts`、`careLabels.ts`、`careRecords.ts`、`gardenWorkspace.ts`（字段表）、`CareMarks.tsx`（图标）、`CareForms.tsx`、`tokens.css`（一浅一深两个颜色）、`WorkspaceHome.module.css`、`NoteFlow.module.css`、`aiNoteScene.ts`、后端 `schemas.py` 和 `care_note_batch.py`，以及各自的测试。AI Note 直接用了后端的类型列表，所以要先把它的 5 种类型单独固定下来，并用测试证明它的输出规则没有变。

## 9. 风险

| 风险 | 做法 |
| --- | --- |
| 先发布前端时，旧后端会拒绝 `sowing` 记录 | 先部署后端和迁移，再部署前端 |
| 机场气象站和自家院子不一样 | "My garden is" 可以提前或推迟两周 |
| 用户把日期当成预报 | 页面写明：根据过去 30 年的天气，不是预报 |
| 导航多一项，窄屏放不下 | 更新现有的页头宽度测试，不够就提前切换成菜单 |

## 10. 蔬菜照片

用户 2026-12-23 选定 10 张，来源和许可记在 [CREDITS.md](../design/source-photos/CREDITS.md)。裁好的图片在 `public/seeds/`。
