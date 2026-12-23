# 数据绑定与验证规则

- 绑定文件只收录经实际查询验证（`verified`）的概念和关系；其余连同原因写入 `out/binding_report.json`。
- 每个概念的查询只输出它的属性和关联列。仅用于关联的列命名为 `fk_<字段ID>`，出现在 `columns` 中但不进入 `mappings`。
- 验证内容：查询可执行；完整 `identity` 非空且唯一；关系的外键能匹配目标，未匹配行数（含空字符串）记为 `orphanRows`。
- `instantiate: false` 的概念只用于汇总，`identity` 不唯一时仍可绑定，报告中标记 `identityUnique: false`；它不能作为关系的目标，否则关联会放大行数。
- 生成的绑定必须与本体一起通过 `aol-validator` 校验，否则不写文件，退出码 `10`。
- 以下情况 `bind` 不自动生成，需按 `aol-data-binding` 手工编写查询：由多张表合并而成的概念、DAX 计算表和计算列、多对多关系。
- 源模型含行列权限（RLS）时，受限表以及经关系被它过滤的表都置为 `held`，需用户确认数据源账号权限等价后通过 `--confirm-permissions` 启用。
- ClickHouse 的 `replace()` 自动改写为 `replaceAll()`。
- 绝不调用 `/apply` 或任何实例/索引上传接口。
