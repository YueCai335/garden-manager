# 可选登录：实施计划

- 日期：2026-12-24（America/Toronto）
- 状态：用户 2026-12-24 审核通过，Q1–Q3 按建议做。L1–L4 已在分支 `optional-sign-in` 完成。L0（后台设置）和 L5（发布）还没做。决定记录在 [ADR-0091](decisions/0091-add-optional-sign-in-with-owned-workspaces.md)。
- 本文读者：用户，以及负责实现的工程师或 Agent。

## 1. 目标

- 不登录：和现在一样，打开就能用。
- 登录：同一个花园在电脑和手机上都能打开，别人打不开。

## 2. 已决定的三件事

| 编号 | 问题 | 决定 | 原因 |
| --- | --- | --- | --- |
| Q1 | 用什么登录？ | 只用 Google | 不用设密码，也不用发邮件。Supabase 自带的邮件只能发给项目成员，每小时 2 封 |
| Q2 | 账号里已有花园，又在别的浏览器试用了新花园，怎么办？ | 打开账号里的。试用的留在那个浏览器，退出登录后还能看到 | 不合并，就不会弄乱或覆盖数据 |
| Q3 | 第一版要不要"删除账号"？ | 要 | 网站会存下陌生人的邮箱，应该让他们能删掉 |

## 3. 用户会看到什么

| 情况 | 画面 |
| --- | --- |
| 没登录 | 顶部多一个 `Sign in` 按钮。保存状态写成 `Saved in this browser` |
| 点 `Sign in` | 小窗口：`Continue with Google` 或 `Not now` |
| 第一次登录，浏览器里有花园 | 问要不要把这些花园存进账号，或者从空的开始 |
| 第一次登录，浏览器里没有花园 | 直接进入空的花园列表 |
| 账号里已有花园 | 打开账号里的花园。如果这个浏览器还有试用的花园，提示它们还在 |
| 已登录 | 顶部显示圆形头像字母。点开有邮箱、`Sign out`、`Delete account` |
| 登录过期 | 改动留在页面上，提示重新登录，登录后继续保存 |
| 登录取消或失败 | 回到原来的页面，花园不受影响 |

手机上，`Sign in` 和头像放在顶部第二行的右边，和保存状态同一行，不用先打开 Menu。

## 4. 怎么确认"你是谁"

1. 你在 Google 登录。Google 告诉 Supabase 你是谁。
2. Supabase 给浏览器一张"通行证"，一小时后过期，会自动换新。技术名词是 access token。
3. 浏览器每次读写花园，都带上这张通行证。
4. 后端检查通行证是不是真的、有没有过期，再看这个花园是不是你的。
5. 不是你的，就回答"找不到"。这样别人也不知道这个花园存在。

## 5. 改哪些地方

### 5.1 后端

| 内容 | 做法 |
| --- | --- |
| 数据库 | `workspaces` 加 `owner_id`，可以为空，不能重复。迁移同时给所有应用表打开 row level security |
| 检查通行证 | 新文件 `backend/app/auth.py`。用 Supabase 的公钥验证签名，检查 `iss`、`aud`、`exp`，算法固定为 ES256。公钥缓存不超过 10 分钟 |
| 检查花园归属 | 一个共用的依赖，用在所有读写已存花园的接口上，包括 `import`、保存、轮作建议、植物健康、本地 AI |
| `GET /me/workspace` | 返回这个账号的花园；没有就 404 |
| `POST /workspaces/{id}/claim` | 把没有主人的花园存进账号。重复点击结果相同；账号已有花园时返回 409 |
| `DELETE /me` | 删除花园和 Supabase 账号。中途失败可以重试 |
| 跨域设置 | 允许 `Authorization` 请求头和 `DELETE` |

公开 AI 笔记读取的是固定的示例花园，不读用户的花园，所以规则和额度不变。

### 5.2 前端

| 内容 | 做法 |
| --- | --- |
| 登录状态 | 新的 `AuthProvider`。没有配置 Supabase 时隐藏登录按钮 |
| 请求 | `src/lib/gardenWorkspaceApi.ts` 统一加通行证 |
| 打开哪个花园 | `useWorkspaceSync.ts`：已登录读账号的花园，没登录读浏览器的花园。切换前先等保存完成 |
| 退出登录 | 清掉账号花园在浏览器里的编号和副本。没保存完时先提醒 |
| 隐私说明 | 一个简短页面：存什么、为什么存、怎么删 |

## 6. 上线前必须先做的安全检查

Supabase 有一个自动接口（Data API），可以直接读写数据库的表，不经过我们的后端。登录功能会把一把公开钥匙放进网页。如果这个接口开着，表又没有保护，拿到钥匙的人就能读到所有花园。

我们不使用这个接口，所以先把它关掉。**线上项目现在是开还是关，我还没有查。** 仓库的迁移里没有打开过 row level security。

关掉后，用公开钥匙请求一次 `workspaces` 表，确认读不到，再上线登录。

## 7. 分几步做

| 步骤 | 内容 | 做完的标准 |
| --- | --- | --- |
| L0 | 关闭 Data API，建立 Google 登录 | 公开钥匙读不到任何表 |
| L1 | 后端：主人、通行证检查、三个新接口 | 两个账号互相读不到，也改不了 |
| L2 | 前端：登录、存进账号、退出、过期 | 换一个浏览器登录，看到同一个花园 |
| L3 | 删除账号、隐私说明 | 删除后数据库和 Supabase 里都没有这个人 |
| L4 | 完整检查、README、面试故事 | 所有测试通过，三种屏幕宽度都看过 |
| L5 | 发布，你同意后才做 | 在演示网站上用电脑和手机各走一遍 |

发布顺序：先更新后端和数据库，再更新网页。

### 需要你亲自做的事（L0）

每一步要点哪里，写在[发布说明](portfolio-demo-deployment.md#open-the-optional-sign-in)里：

- 在 Supabase 关闭 Data API，确认签名方式是 ES256，打开 Google 登录。
- 在 Google Cloud 建立登录项目，把密钥填进 Supabase。
- 把 Supabase 的 secret key 填进 Render。它只用来删除账号，不能放进网页或 GitHub。

## 8. 测试

- **后端：** ADR-0091 表格里的每一种情况。再加上：通行证过期、被改过、来自别的项目、算法不对；用 `import` 碰别人的花园；两个请求同时抢一个花园；重复点击"存进账号"。
- **前端：** 第 3 节的每一种画面；登录过期时改动不丢；退出后浏览器里没有账号的花园。
- **端到端：** 用测试专用的钥匙签发通行证，不连接真正的 Google。两个浏览器登录同一个账号，看到同一个花园；第三个浏览器用另一个账号，打不开。
- **不登录：** 现有测试全部照常通过。

## 9. 费用和限制

- 费用是 0。免费版每月最多 50,000 个登录用户。
- 免费版的 Supabase 太久没有活动会暂停。现有的定时唤醒会继续防止这件事。
- Google 登录页会显示一串 `supabase.co` 地址，不显示我们的网站名。换成自己的域名需要付费。
- 后端休眠时，登录后第一次打开花园可能要等约一分钟，和现在一样。
- 你电脑本地的花园不会自动出现在线上账号里。

## 10. 第一版不做

- 多人一起管理一个花园。
- 合并两份花园。
- 邮箱密码登录、GitHub 登录。
- 用户头像和个人资料。
- 自动清理没人用的试用花园。

## 11. 资料来源

2026-12-24 查看：

- [Supabase：每月登录用户数](https://supabase.com/docs/guides/platform/manage-your-usage/monthly-active-users)
- [Supabase：邮件限制](https://supabase.com/docs/guides/auth/auth-smtp)
- [Supabase：公钥和签名](https://supabase.com/docs/guides/auth/signing-keys)
- [Supabase：保护 Data API](https://supabase.com/docs/guides/api/securing-your-api)
- [Supabase：Google 登录](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Supabase：自定义域名](https://supabase.com/docs/guides/platform/custom-domains)
- [Supabase：删除用户](https://supabase.com/docs/guides/auth/managing-user-data)
- [Google：登录项目的发布状态](https://support.google.com/cloud/answer/15549945?hl=en)
