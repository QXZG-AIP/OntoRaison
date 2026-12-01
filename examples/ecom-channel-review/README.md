# 电商渠道复盘模拟练习包（维护者说明）

学习者读 [`brief/brief.md`](brief/brief.md) 和 [`brief/scenarios.md`](brief/scenarios.md)。`scripts/` 和 `tests/` 里写着数据埋点的真因和干扰项，不要拿给学习者。仓库里不放本体、绑定或分析报告。

在装好技能的智能体对话里说【带我做案例】，再选【电商渠道复盘】。向导会准备数据、给出初算，等用户看完公司规则后重算并对照答案。[`guide.md`](guide.md) 是带参考答案的手动走查。

## 运行

用仓库的安装、启动脚本准备本地平台，然后在仓库根运行：

```bash
examples/ecom-channel-review/up.sh
```

Windows 用 `examples\ecom-channel-review\up.bat`。脚本用 Node 自带的 SQLite 生成 `data/datasources/examples/ecom-channel-review.sqlite`，然后登记并测试数据源 `ecom-channel-review`。重复运行会重新生成同一份练习数据。API 按需打开文件并以只读方式访问。

平台 API 端口取 `.dev.local.ports`，缺省 3088。文件目录取 API 的 `SQLITE_DATASOURCE_ROOT`，缺省为仓库下的 `data/datasources`。容器部署时，请确保文件位于 API 容器可见的目录内。

## 修改数据

数据由 `scripts/dataset.mjs` 以固定种子生成，`sql/seed.sql` 是生成结果，需要提交：

```bash
node examples/ecom-channel-review/scripts/gen_seed.mjs           # 重新生成
node examples/ecom-channel-review/scripts/gen_seed.mjs --check   # 只比对
npm run test:examples                                            # 在仓库根运行
```

`tests/dataset.test.mjs` 锁定了故事约束：只有一个渠道没完成目标；退款率最高的渠道反而达标；唯一的缺口来自一个品类在月中开始的缺货；用下单毛额算销售额会把这个缺口掩盖掉；表里现成的均价列不是结算客单价。改生成逻辑后测试不过，说明故事被改坏了。

## 埋点速查（不要给学习者）

| 埋点 | 位置 |
|---|---|
| 缺口渠道：直播 | `TARGET_FACTOR.live = 1.35`，其余渠道系数都小于 1 |
| 真因：美妆缺货 | `OUT_OF_STOCK_PRODUCTS = ['P101', 'P102', 'P103']`（整个美妆品类），`SKU_CUTOFF_DATE = '2026-10-16'` 之后直播不再产生美妆订单 |
| 干扰项：社区团购退款率最高 | `STATUS_MIX.community.refunded = 0.17`，但它达标 |
| 诱饵一：下单毛额 | `orders.gmv`，名字最像销售额，含未支付订单 |
| 诱饵二：现成均价列 | `orders.avg_item_price`，诱导对均价再取平均 |
| 口径：有效订单 | `isEffectiveOrder()`：非压测、非赠品，且状态为 paid / shipped / done |
| 口径：结算销售额 | `settleAmount()`：有效订单的实付金额扣除退款 |
| 陷阱：次月付款 | 月末两天约 `NEXT_MONTH_PAY_RATE` 的已支付订单 `paid_at` 落到次月，必须按付款时间归属月份 |
