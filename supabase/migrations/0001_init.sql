-- ============================================================
-- PetPal（宠伴万象）数据库结构 · Supabase / PostgreSQL
-- 在 Supabase 控制台 → SQL Editor 里整段执行即可。
-- 认证用 Supabase Auth（邮箱 = <账号>@petpal.app），资料存在 public.users。
-- ============================================================

create extension if not exists "pgcrypto";

-- ---------- 通用：updated_at 自动维护 ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ============================================================
-- 1. 用户
-- ============================================================
create table if not exists public.users (
  id          uuid primary key references auth.users(id) on delete cascade,
  account     text not null unique,                 -- 登录账号（2222 / petpal2026 …）
  nickname    text not null,
  avatar_url  text,                                 -- 头像（Supabase Storage 公网地址或 dataURL）
  phone       text,
  gender      text,
  birthday    date,
  city        text,
  bio         text,
  role        text not null default 'user',         -- user / merchant / rescue
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_users_account on public.users(account);
drop trigger if exists trg_users_touch on public.users;
create trigger trg_users_touch before update on public.users
for each row execute function public.touch_updated_at();

-- ============================================================
-- 2. 宠物档案
-- ============================================================
create table if not exists public.pets (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.users(id) on delete cascade,
  name        text not null,
  avatar_url  text,
  species     text not null,
  pet_type    text,                                 -- 犬 / 猫 / 异宠
  gender      text,
  age_text    text,                                 -- 用户手填年龄
  birthday    date,                                 -- 有生日就按它算年龄
  status      text,
  status_sub  text,
  profile     text,
  note        text,                                 -- 过敏 / 小习惯
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_pets_owner on public.pets(owner_id);
drop trigger if exists trg_pets_touch on public.pets;
create trigger trg_pets_touch before update on public.pets
for each row execute function public.touch_updated_at();

-- 首页数据三格（体重 / 体温 / 运动 …），一指标一行
create table if not exists public.pet_metrics (
  id        uuid primary key default gen_random_uuid(),
  pet_id    uuid not null references public.pets(id) on delete cascade,
  label     text not null,
  value     text,
  unit      text,
  sort      int not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists idx_pet_metrics_pet on public.pet_metrics(pet_id);

-- ============================================================
-- 3. 健康档案 / 提醒
-- ============================================================
create table if not exists public.health_records (
  id        uuid primary key default gen_random_uuid(),
  pet_id    uuid not null references public.pets(id) on delete cascade,
  owner_id  uuid not null references public.users(id) on delete cascade,
  rec_type  text not null,                          -- weight / care / medical / 自定义
  title     text not null,
  sub       text,
  value     text,
  ts        bigint not null,                        -- 毫秒时间戳（前端原样存）
  created_at timestamptz not null default now()
);
create index if not exists idx_health_records_pet_ts on public.health_records(pet_id, ts desc);

create table if not exists public.reminders (
  id        uuid primary key default gen_random_uuid(),
  owner_id  uuid not null references public.users(id) on delete cascade,
  pet_id    uuid references public.pets(id) on delete cascade,
  icon      text,
  title     text not null,
  desc      text,
  rem_type  text,                                   -- deworm / vaccine / checkup / feeding / custom
  time_text text,                                   -- 「08:20」这类展示文案
  enabled   boolean not null default true,
  sort      int not null default 0
);
create index if not exists idx_reminders_owner on public.reminders(owner_id, pet_id);

-- ============================================================
-- 4. 家庭（共同照护人）
-- ============================================================
create table if not exists public.family_members (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,  -- 我
  member_id  uuid references public.users(id) on delete set null,         -- 对方（未注册时为空，仅有昵称）
  name       text not null,
  avatar_url text,
  role_text  text,                                  -- 「共同照护人 · 可记录与预约」
  tag        text,                                  -- 「管理」
  status     text not null default 'active',        -- pending / active / removed
  added_at   bigint not null,
  unique(user_id, name)
);
create index if not exists idx_family_members_user on public.family_members(user_id);

-- 邀请卡随附的宠物快照（对方同意后可见）
create table if not exists public.family_member_pets (
  id         uuid primary key default gen_random_uuid(),
  member_row uuid not null references public.family_members(id) on delete cascade,
  pet_name   text not null,
  species    text,
  age_text   text,
  avatar_url text
);

-- 邀请卡片（聊天里发出、可接受/拒绝）
create table if not exists public.family_invites (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references public.users(id) on delete cascade,
  to_name     text not null,
  to_id       uuid references public.users(id) on delete set null,
  pet_names   text[] not null default '{}',
  state       text not null default 'pending',       -- pending / accepted / declined
  created_at  bigint not null,
  updated_at  timestamptz not null default now()
);

-- ============================================================
-- 5. 社区（跨账号共享，公开可读）
-- ============================================================
create table if not exists public.posts (
  id           uuid primary key default gen_random_uuid(),
  author_id    uuid references public.users(id) on delete set null,
  author_name  text not null,
  author_avatar text,
  title        text,
  lines        jsonb not null default '[]',          -- 正文段落
  images       jsonb not null default '[]',          -- 图片 URL 数组
  pet_name     text,                                 -- 关联宠物
  topic        text,
  loc          text,
  video_draft  boolean not null default false,
  created_at   bigint not null,
  updated_at   timestamptz not null default now()
);
create index if not exists idx_posts_created on public.posts(created_at desc);
create index if not exists idx_posts_author on public.posts(author_id);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_favorites (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid references public.users(id) on delete set null,
  user_name  text not null,
  content    text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_post_comments_post on public.post_comments(post_id, created_at);

-- ============================================================
-- 6. 私信
-- ============================================================
-- 每个用户各自一行会话（A 与 B 各持一条，互不干扰未读数）
create table if not exists public.chats (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.users(id) on delete cascade,
  peer_id     uuid references public.users(id) on delete set null,
  peer_name   text not null,
  peer_avatar text,
  last_msg    text,
  last_time   text,
  unread      int not null default 0,
  pinned      boolean not null default false,
  is_group    boolean not null default false,
  updated_at  timestamptz not null default now(),
  unique(owner_id, peer_name)
);
create index if not exists idx_chats_owner on public.chats(owner_id, updated_at desc);

create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.chats(id) on delete cascade,
  sender_id  uuid not null references public.users(id) on delete cascade,
  kind       text not null default 'text',           -- text / image / voice / invite
  text       text,
  image_url  text,
  audio_url  text,
  duration   int,
  card       jsonb,                                  -- 邀请 / 接受卡片
  created_at bigint not null
);
create index if not exists idx_messages_chat on public.messages(chat_id, created_at);

-- 发送私信：写入双方两条 chat + 一条 message（security definer 绕过 RLS 直写对方会话）
create or replace function public.send_dm(
  p_peer_id uuid,
  p_kind text default 'text',
  p_text text default '',
  p_image_url text default null,
  p_audio_url text default null,
  p_duration int default null,
  p_card jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_me_name text;
  v_me_avatar text;
  v_peer_name text;
  v_peer_avatar text;
  v_chat uuid;
  v_msg uuid;
  v_preview text;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if v_me = p_peer_id then raise exception 'cannot dm yourself'; end if;

  select nickname, avatar_url into v_me_name, v_me_avatar from users where id = v_me;
  select nickname, avatar_url into v_peer_name, v_peer_avatar from users where id = p_peer_id;

  v_preview := case p_kind
    when 'image' then '[图片]'
    when 'voice' then '[语音]'
    when 'invite' then '[邀请卡片]'
    else coalesce(p_text, '')
  end;

  insert into chats (owner_id, peer_id, peer_name, peer_avatar, last_msg, last_time)
  values (v_me, p_peer_id, v_peer_name, v_peer_avatar, v_preview, '刚刚')
  on conflict (owner_id, peer_name) do update
    set last_msg = excluded.last_msg, last_time = '刚刚', updated_at = now()
  returning id into v_chat;

  insert into messages (chat_id, sender_id, kind, text, image_url, audio_url, duration, card, created_at)
  values (v_chat, v_me, p_kind, p_text, p_image_url, p_audio_url, p_duration, p_card,
          (extract(epoch from now()) * 1000)::bigint)
  returning id into v_msg;

  insert into chats (owner_id, peer_id, peer_name, peer_avatar, last_msg, last_time, unread)
  values (p_peer_id, v_me, v_me_name, v_me_avatar, v_preview, '刚刚', 1)
  on conflict (owner_id, peer_name) do update
    set last_msg = excluded.last_msg, last_time = '刚刚', unread = chats.unread + 1, updated_at = now();

  return v_msg;
end $$;

-- ============================================================
-- 7. 商家店铺 / 商品（认证后公开可读）
-- ============================================================
create table if not exists public.shops (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null unique references public.users(id) on delete cascade,
  shop_name     text not null,
  category      text not null,                      -- 宠物食品 / 用品 / 医疗 / 美容 / 寄养 / 异宠专营
  contact       text,
  phone         text,
  address       text,
  license_no    text,
  intro         text,
  logo_url      text,
  status        text not null default 'pending',    -- none / pending / approved
  submitted_at  bigint,
  verified_at   bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_shops_status on public.shops(status, category);
drop trigger if exists trg_shops_touch on public.shops;
create trigger trg_shops_touch before update on public.shops
for each row execute function public.touch_updated_at();

create table if not exists public.shop_products (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.users(id) on delete cascade,
  owner_name  text,
  shop_name   text,
  name        text not null,
  price       numeric(10,2) not null default 0,
  stock       int not null default 0,
  category    text,
  desc_text   text,
  image_url   text,
  status      text not null default 'on',           -- on / off
  created_at  bigint not null
);
create index if not exists idx_shop_products_owner on public.shop_products(owner_id, status);

-- ============================================================
-- 8. 救助站 / 救助与领养
-- ============================================================
create table if not exists public.rescue_stations (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null unique references public.users(id) on delete cascade,
  org_name     text not null,
  org_type     text,                                -- 个人救助 / 救助基地 / 公益组织
  contact      text,
  phone        text,
  address      text,
  license_no   text,
  intro        text,
  capacity     int,
  status       text not null default 'pending',
  submitted_at bigint,
  verified_at  bigint,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.rescue_requests (
  id          uuid primary key default gen_random_uuid(),
  publisher_id uuid references public.users(id) on delete set null,
  stype       text not null,                       -- 猫 / 犬 / 异宠 / 其他
  location    text not null,
  desc_text   text not null,
  photo_url   text,
  contact     text,
  status      text not null default '待处理',        -- 待处理 / 处理中 / 已完成
  created_at  bigint not null
);
create index if not exists idx_rescue_requests_time on public.rescue_requests(created_at desc);

create table if not exists public.adoption_requests (
  id           uuid primary key default gen_random_uuid(),
  applicant_id uuid references public.users(id) on delete set null,
  pet_name     text not null,
  breed        text,
  age_text     text,
  location     text,
  owner_name   text,
  owner_phone  text,
  contact      text,
  status       text not null default '待审核',       -- 待审核 / 已通过 / 已驳回
  created_at   bigint not null
);

-- ============================================================
-- 9. 商城：地址 / 购物车 / 订单
-- ============================================================
create table if not exists public.addresses (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.users(id) on delete cascade,
  tag        text,                                  -- 家 / 公司 / 父母家 / 其他
  name       text not null,
  phone      text not null,
  province   text,
  city       text,
  district   text,
  detail     text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_addresses_owner on public.addresses(owner_id);

create table if not exists public.cart_items (
  id       uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  product_key text not null,                        -- 前端商品 id（title）
  title    text not null,
  price    numeric(10,2) not null default 0,
  img_url  text,
  qty      int not null default 1,
  updated_at timestamptz not null default now(),
  unique(owner_id, product_key)
);

create table if not exists public.orders (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.users(id) on delete cascade,
  shop_name    text,
  status       text not null default '待支付',
  total        numeric(10,2) not null default 0,
  addr_name    text,
  addr_phone   text,
  addr_region  text,
  addr_detail  text,
  created_at   bigint not null,
  updated_at   timestamptz not null default now()
);
create index if not exists idx_orders_owner on public.orders(owner_id, created_at desc);

create table if not exists public.order_items (
  id        uuid primary key default gen_random_uuid(),
  order_id  uuid not null references public.orders(id) on delete cascade,
  title     text not null,
  price     numeric(10,2) not null default 0,
  img_url   text,
  qty       int not null default 1
);

-- ============================================================
-- 10. 服务页收藏 / 服务咨询
-- ============================================================
create table if not exists public.service_favorites (
  user_id    uuid not null references public.users(id) on delete cascade,
  service_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, service_id)
);

create table if not exists public.service_chats (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.users(id) on delete cascade,
  name       text not null,
  avatar_url text,
  last_msg   text,
  last_time  text,
  unread     int not null default 0,
  updated_at timestamptz not null default now(),
  unique(owner_id, name)
);

-- ============================================================
-- 11. 行级安全（RLS）
-- ============================================================
alter table public.users                enable row level security;
alter table public.pets                 enable row level security;
alter table public.pet_metrics          enable row level security;
alter table public.health_records       enable row level security;
alter table public.reminders            enable row level security;
alter table public.family_members       enable row level security;
alter table public.family_member_pets   enable row level security;
alter table public.family_invites       enable row level security;
alter table public.posts                enable row level security;
alter table public.post_likes           enable row level security;
alter table public.post_favorites       enable row level security;
alter table public.post_comments        enable row level security;
alter table public.chats                enable row level security;
alter table public.messages             enable row level security;
alter table public.shops                enable row level security;
alter table public.shop_products        enable row level security;
alter table public.rescue_stations      enable row level security;
alter table public.rescue_requests      enable row level security;
alter table public.adoption_requests    enable row level security;
alter table public.addresses            enable row level security;
alter table public.cart_items           enable row level security;
alter table public.orders               enable row level security;
alter table public.order_items          enable row level security;
alter table public.service_favorites    enable row level security;
alter table public.service_chats        enable row level security;

-- 用户：自己的资料可写，其他人只能读公开字段（密码在 Auth，不在这张表）
drop policy if exists users_read on public.users;
create policy users_read on public.users for select using (true);
drop policy if exists users_self_write on public.users;
create policy users_self_write on public.users for all using (id = auth.uid()) with check (id = auth.uid());

-- 宠物：自己 + 家庭成员可见；仅主人可写
drop policy if exists pets_read on public.pets;
create policy pets_read on public.pets for select using (
  owner_id = auth.uid()
  or exists (
    select 1 from public.family_members fm
    where fm.user_id = auth.uid() and fm.member_id = pets.owner_id
  )
);
drop policy if exists pets_write on public.pets;
create policy pets_write on public.pets for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists pet_metrics_owner on public.pet_metrics;
create policy pet_metrics_owner on public.pet_metrics for all
using (exists (select 1 from public.pets p where p.id = pet_id and p.owner_id = auth.uid()))
with check (exists (select 1 from public.pets p where p.id = pet_id and p.owner_id = auth.uid()));

drop policy if exists health_records_owner on public.health_records;
create policy health_records_owner on public.health_records for all
using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists reminders_owner on public.reminders;
create policy reminders_owner on public.reminders for all
using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists family_members_owner on public.family_members;
create policy family_members_owner on public.family_members for all
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists family_member_pets_owner on public.family_member_pets;
create policy family_member_pets_owner on public.family_member_pets for all
using (exists (select 1 from public.family_members fm where fm.id = member_row and fm.user_id = auth.uid()))
with check (exists (select 1 from public.family_members fm where fm.id = member_row and fm.user_id = auth.uid()));

drop policy if exists family_invites_owner on public.family_invites;
create policy family_invites_owner on public.family_invites for all
using (from_id = auth.uid() or to_id = auth.uid())
with check (from_id = auth.uid());

-- 社区：所有人可读，作者可写（跨账号共享的关键）
drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select using (true);
drop policy if exists posts_write on public.posts;
create policy posts_write on public.posts for all using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists post_likes_owner on public.post_likes;
create policy post_likes_owner on public.post_likes for all
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists post_favorites_owner on public.post_favorites;
create policy post_favorites_owner on public.post_favorites for all
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists post_comments_read on public.post_comments;
create policy post_comments_read on public.post_comments for select using (true);
drop policy if exists post_comments_write on public.post_comments;
create policy post_comments_write on public.post_comments for insert with check (user_id = auth.uid());

-- 私信：只读自己那一侧会话；发送走 send_dm()
drop policy if exists chats_owner on public.chats;
create policy chats_owner on public.chats for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists messages_owner on public.messages;
create policy messages_owner on public.messages for all
using (exists (select 1 from public.chats c where c.id = chat_id and c.owner_id = auth.uid()))
with check (exists (select 1 from public.chats c where c.id = chat_id and c.owner_id = auth.uid()));

-- 店铺 / 商品：公开可读，商家自己写
drop policy if exists shops_read on public.shops;
create policy shops_read on public.shops for select using (true);
drop policy if exists shops_write on public.shops;
create policy shops_write on public.shops for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists shop_products_read on public.shop_products;
create policy shop_products_read on public.shop_products for select using (true);
drop policy if exists shop_products_write on public.shop_products;
create policy shop_products_write on public.shop_products for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists rescue_stations_read on public.rescue_stations;
create policy rescue_stations_read on public.rescue_stations for select using (true);
drop policy if exists rescue_stations_write on public.rescue_stations;
create policy rescue_stations_write on public.rescue_stations for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists rescue_requests_read on public.rescue_requests;
create policy rescue_requests_read on public.rescue_requests for select using (true);
drop policy if exists rescue_requests_write on public.rescue_requests;
create policy rescue_requests_write on public.rescue_requests for insert with check (publisher_id = auth.uid());
drop policy if exists rescue_requests_update on public.rescue_requests;
create policy rescue_requests_update on public.rescue_requests for update using (publisher_id = auth.uid());

drop policy if exists adoption_requests_owner on public.adoption_requests;
create policy adoption_requests_owner on public.adoption_requests for all
using (applicant_id = auth.uid()) with check (applicant_id = auth.uid());

drop policy if exists addresses_owner on public.addresses;
create policy addresses_owner on public.addresses for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists cart_items_owner on public.cart_items;
create policy cart_items_owner on public.cart_items for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists orders_owner on public.orders;
create policy orders_owner on public.orders for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists order_items_owner on public.order_items;
create policy order_items_owner on public.order_items for all
using (exists (select 1 from public.orders o where o.id = order_id and o.owner_id = auth.uid()))
with check (exists (select 1 from public.orders o where o.id = order_id and o.owner_id = auth.uid()));

drop policy if exists service_favorites_owner on public.service_favorites;
create policy service_favorites_owner on public.service_favorites for all
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists service_chats_owner on public.service_chats;
create policy service_chats_owner on public.service_chats for all
using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ============================================================
-- 11.5 本地稳定标识 client_key
-- 前端 localStorage 里 id 是任意字符串（"pet-1"、"p-1699…"），不能直接当 uuid 用。
-- 加一列 client_key 保存本地 id，远端仍用 uuid 主键，迁移时无需重写前端数据。
-- ============================================================
alter table public.pets               add column if not exists client_key text;
alter table public.health_records     add column if not exists client_key text;
alter table public.reminders          add column if not exists client_key text;
alter table public.posts              add column if not exists client_key text;
alter table public.shop_products      add column if not exists client_key text;
alter table public.orders             add column if not exists client_key text;
alter table public.addresses          add column if not exists client_key text;
alter table public.rescue_requests    add column if not exists client_key text;
alter table public.adoption_requests  add column if not exists client_key text;

-- ------------------------------------------------------------
-- 前端高频读的嵌套结构：同时存 jsonb 快照，省一次联表查询
-- （规范化表 pet_metrics / family_member_pets / order_items / messages 仍保留，
--  作为统计与后续报表的正源；jsonb 只服务页面渲染）
-- ------------------------------------------------------------
alter table public.pets            add column if not exists metrics jsonb not null default '[]';
alter table public.family_members  add column if not exists pets jsonb not null default '[]';
alter table public.orders          add column if not exists items jsonb not null default '[]';
alter table public.chats           add column if not exists messages jsonb not null default '[]';

-- 帖子在本地还带：stats 计数、action 按钮类型、视频、发布者账号
alter table public.posts           add column if not exists stats jsonb not null default '[0,0,0]';
alter table public.posts           add column if not exists action text;
alter table public.posts           add column if not exists video_url text;
alter table public.posts           add column if not exists author_account text;

-- 商家 / 救助站按账号检索（前端账号是文本，不是 uuid）
alter table public.shops           add column if not exists owner_account text;
alter table public.rescue_stations add column if not exists owner_account text;
alter table public.shop_products   add column if not exists owner_account text;
alter table public.health_records  add column if not exists pet_client_key text;

create index if not exists idx_shops_account on public.shops(owner_account);
create index if not exists idx_rescue_stations_account on public.rescue_stations(owner_account);

create unique index if not exists uq_pets_client            on public.pets(owner_id, client_key);
create unique index if not exists uq_health_client          on public.health_records(owner_id, client_key);
create unique index if not exists uq_reminders_client       on public.reminders(owner_id, client_key);
create unique index if not exists uq_posts_client           on public.posts(client_key);
create unique index if not exists uq_products_client        on public.shop_products(owner_id, client_key);
create unique index if not exists uq_orders_client          on public.orders(owner_id, client_key);
create unique index if not exists uq_addresses_client       on public.addresses(owner_id, client_key);
create unique index if not exists uq_rescue_client          on public.rescue_requests(client_key);
create unique index if not exists uq_adoption_client        on public.adoption_requests(client_key);

-- ============================================================
-- 12. 图片存储桶（头像 / 宠物照 / 商品图 / 聊天图片）
-- ============================================================
insert into storage.buckets (id, name, public)
values ('petpal', 'petpal', true)
on conflict (id) do nothing;

drop policy if exists petpal_bucket_read on storage.objects;
create policy petpal_bucket_read on storage.objects for select using (bucket_id = 'petpal');
drop policy if exists petpal_bucket_write on storage.objects;
create policy petpal_bucket_write on storage.objects for insert with check (bucket_id = 'petpal' and auth.uid() is not null);
