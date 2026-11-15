# PetPal 后端与数据库（Supabase）

## 一、这套东西在哪儿

| 东西 | 位置 |
|---|---|
| 建表 / RLS / 存储桶 SQL | `supabase/migrations/0001_init.sql` |
| Supabase 客户端 | `src/lib/supabase.ts` |
| 本地 ↔ 云端同步层 | `src/lib/sync.ts`、`src/lib/autoSync.ts` |
| 云端登录（Auth） | `src/utils/authRemote.ts`，`userStore` 里的 `loginUserAsync` / `registerUserAsync` |
| 环境变量模板 | `.env.example` |

## 二、四步让它真正跑起来

1. 打开 [supabase.com](https://supabase.com) → New project（区域选 Singapore / Tokyo，离国内近）。
2. 项目建好后 → 左侧 `SQL Editor` → 把 `supabase/migrations/0001_init.sql` 全选粘贴 → Run。
   执行完会得到 25 张表 + RLS 策略 + 一个公开图片桶 `petpal`。
3. 左侧 `Authentication` → `Providers` → `Email`：
   - 打开 Email provider；
   - **关掉 "Confirm email"**（否则注册后没有 session，写不进 users 表）。
4. `Project Settings` → `API` → 复制 `Project URL` 与 `anon public` key，
   写进项目根目录 `.env.local`（照 `.env.example` 的格式），重启 `npm run dev`。

启动后：
- 登录页 / 注册页走 Supabase Auth；
- 登录成功 → 本地资料 upsert 到 `users` 表；
- 平时写作（宠物、动态、商品、地址、购物车、订单、家庭成员、会话、救助、健康记录）
  仍是同步写 localStorage，**400ms 防抖后自动推一份到云端**，失败只打 warn，不影响页面；
- 想看全量迁移结果，浏览器控制台执行 `await window.petpalPushAll()`。

## 三、设计取舍（为什么这么写）

| 决策 | 原因 |
|---|---|
| 账号密码交给 Supabase Auth，`users` 只存资料 | 不把明文密码进业务表；`account` 拼成 `<account>@petpal.app` 当邮箱 |
| 本地 id 用 `client_key` 列对账，云端主键仍用 uuid | 前端 id 是 `p-1699…` 这类字符串，硬改 uuid 会牵动 20 多个模块 |
| 双写（localStorage 为缓存，云端为真源） | 现有 20 个数据层都是同步读，改成全异步会连锁改组件；旁路同步零侵入 |
| pets.metrics / orders.items / family.pets / chats.messages 存 jsonb 快照 | 页面一次渲染就要整块数据，省联表；规范化表同时保留做统计 |
| 图片先存 dataURL，可调用 `uploadImage()` 换 Storage 地址 | 毕设演示不依赖对象存储；真上线再切桶，函数已封装好 |
| RLS 全部基于 `auth.uid()` | 社区帖子 / 店铺 / 商品公开可读，其余私有，符合"跨账号可见"与"数据隔离" |

## 四、还没做的（如实写明）

1. **没有 Supabase 项目凭据**，所以云端链路没有真实联调过；上面 4 步做完才算验证。
2. `chats.messages` 的 jsonb 快照尚未写入（`messages` 表结构已建，发送私信建议走
   `rpc send_dm(...)`，函数已在 SQL 里备好），现有私聊仍以本地投递为准。
3. 提醒（reminders）表已建，但没接同步——它按宠物分文件，字段还在演进。
4. 图片/语音仍以 dataURL 存文本列，只适合演示；长期建议全部走 Storage。
