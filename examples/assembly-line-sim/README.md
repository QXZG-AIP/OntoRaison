# 装配车间模拟练习包（维护者说明）

学习者读 [`brief/brief.md`](brief/brief.md) 和 [`brief/scenarios.md`](brief/scenarios.md)。`scripts/` 和 `tests/` 里写着数据埋点的真因和干扰项，不要拿给学习者。仓库里不放本体、绑定或分析报告。

在装好技能的智能体对话里说【带我做案例】，再选【装配车间】，就可以体验初算、按车间规则重算和继续探索生产数据。

## 运行

用仓库的安装、启动脚本准备本地平台，然后在仓库根运行：

```bash
examples/assembly-line-sim/up.sh
```

Windows 用 `examples\assembly-line-sim\up.bat`。脚本用 Node 自带的 SQLite 生成 `data/datasources/examples/assembly-line-sim.sqlite`，然后登记并测试数据源 `assembly-line-sim`。重复运行会重新生成同一份练习数据。API 按需打开文件并以只读方式访问。

平台 API 端口取 `.dev.local.ports`，缺省 3088。文件目录取 API 的 `SQLITE_DATASOURCE_ROOT`，缺省为仓库下的 `data/datasources`。容器部署时，请确保文件位于 API 容器可见的目录内。

## 修改数据

数据由 `scripts/dataset.mjs` 以固定种子生成，`sql/seed.sql` 是生成结果，需要提交：

```bash
node examples/assembly-line-sim/scripts/gen_seed.mjs           # 重新生成
node examples/assembly-line-sim/scripts/gen_seed.mjs --check   # 只比对
npm run test:examples                                          # 在仓库根运行
```

`tests/dataset.test.mjs` 锁定了故事约束：只有一个班次没完成计划，且原因可以从数据追到；有一个干扰项。改生成逻辑后测试不过，说明故事被改坏了。
