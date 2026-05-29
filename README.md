# ClawEx · Phase 0 Landing

跨交易所 Delta-Neutral 套利驾驶舱 — 验证期落地页。

## 它是什么

这是 ClawEx 产品的 **Phase 0 验证落地页**。一行后端套利代码都没有，唯一目的是回答 3 个问题：

1. 有人真的痛吗？（邮箱注册 CR ≥ 15%）
2. 痛到愿意付钱吗？（预付 $99 CR ≥ 10%）
3. 我们触达得到目标用户吗？（14 天 ≥ 500 精准访问）

未达标 → kill 项目。达标 → 进入 Phase 1 MVP。

## 技术栈

- Express + better-sqlite3（单文件 server.js）
- 静态前端，无构建步骤
- Railway 部署，SQLite 文件挂在 persistent volume 上

## 本地开发

```bash
npm install
npm run dev
# open http://localhost:3000
```

## 部署到 Railway

```bash
# 1. 首次（已 link 跳过）
railway login
railway init                # 选 empty project，命名 clawex-landing
railway up                  # 上传代码并构建

# 2. 加 persistent volume，挂在 /data
railway volume add --mount-path /data

# 3. 设置环境变量
railway variables --set DATA_DIR=/data
railway variables --set STRIPE_PAYMENT_LINK=https://buy.stripe.com/xxx
railway variables --set ADMIN_TOKEN=$(openssl rand -hex 16)

# 4. 生成公网域名
railway domain
```

## 接口

| Path | Method | 说明 |
|---|---|---|
| `/` | GET | 落地页 |
| `/healthz` | GET | 健康检查（Railway 用） |
| `/api/signup` | POST | 邮箱收集，body: `{email, source, capital_usd?}` |
| `/admin/export.csv?token=xxx` | GET | 导出 signup CSV |

## Stripe 支付链接配置

1. Stripe Dashboard → Payment Links → Create
2. 商品名：ClawEx Pro 内测席位（首年 8 折）
3. 价格：$99 一次性
4. 复制链接，设置到 Railway 环境变量 `STRIPE_PAYMENT_LINK`

## 14 天 Kill 标准

| 指标 | 工具 | 目标 | Kill 阈值 |
|---|---|---|---|
| 独立访问 UV | Plausible / GA4 | ≥ 500 | < 200 → 渠道错 |
| 邮箱 signup | `/admin/export.csv` | ≥ 80 | < 20 → 文案错 |
| 预付 $99 | Stripe | ≥ 10 | < 3 → PMF 不成立 |
