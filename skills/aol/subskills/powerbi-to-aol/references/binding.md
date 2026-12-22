# 数据绑定与验证规则

- 绑定文件只收录经实际查询验证（`verified`）的元素；未验证或权限待确认（`held`）的元素留在 `blueprint.json`。
- 原生 SQL 原样内联为 `queries` 资源并声明全部输出列；ClickHouse 的 `replace()` 自动改写为 `replaceAll()`。
- 源模型含行列权限（RLS）时，受影响元素置为 `held`，需用户确认数据源账号权限等价后通过 `--confirm-permissions` 启用。
- 绝不调用 `/apply` 或任何实例/索引上传接口。
