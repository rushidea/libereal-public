# 双池库存和厂家同步

## 数据迁移

对已有数据库应用 `20261212103000_add_dual_pool_inventory` 前，先检查商品级重复开户。

```sql
SELECT productId, COUNT(*) AS accounts
FROM InventoryAccount
WHERE variantId IS NULL
GROUP BY productId
HAVING COUNT(*) > 1;
```

存在重复时先核对余额、批次、预占及流水归属。迁移不会自动删除或合并这些账户，唯一索引会拒绝重复。SQLite 需要重建账户表才能替换旧的数量默认值。增量迁移先识别非负库存，再把原负库存的未履约预占转为代采。

未开户的商品从旧商品库存初始化。已有商品级余额由未独立开户的规格共用。独立规格开户时自有余额从零开始，防止同一份实物在不同规格重复销售。纯数字账户第一次入库会保留期初余额及预占。之后只能逐批调整现货。

## 同步文件

在项目根目录设置指向已迁移 SQLite 文件的 `DATABASE_PATH`。Cron 可以调用同一命令，去掉 `--dry-run` 才会写入。

```sh
node --import tsx scripts/sync-supplier-inventory.ts --file stock.csv --source example --dry-run
```

CSV 首行与 XLSX 第一个工作表的表头一致。JSON 使用相同键名的对象数组。货号按文本填写，以保留前导零。

```csv
brand,catalogNumber,supplierStatus,supplierQuantity,supplierLeadTime
Example,0001,limited,4,3天
Example,0002,in_stock,,5天
```

- 品牌、货号、货态必填。同一文件内不允许重复品牌和货号组合。每条记录匹配同品牌下全部同货号商品和规格，排除软删除商品。预览返回每个目标的商品和规格 ID。
- 货态支持 `in_stock`、`limited`、`out_of_stock`、`inquiry`。只有前两种可代采。数量为非负整数，空单元格或 JSON 的 `null` 表示不限量。未提供数量或货期列时保留原值。
- 厂家数量是供货快照，按单次订单在该账户的需求校验。预占记录待采购数量，不向外部厂家锁库。人工锁定的账户跳过，解锁需单条编辑。同步不会切换已有库存模式、变更上架状态或危险品标记。
- 单文件最多 5 MiB、10,000 行数据。先检查 `matchedCount`、`unmatchedCount`、`lockedSkippedCount` 和预览目标，执行后核对 `updatedCount`。执行写入逐账户审计与导入汇总。

## 后台接口

库存读取需要 `inventory.read`，修改需要 `inventory.write` 并按 `admin_sensitive` 执行安全验证。支持请求字段 `stepUpToken` 或请求头 `x-step-up-token`。列表使用 `page` 和 `pageSize`，默认每页 25 项，最多 100 项。

| 接口 | 用途 |
| --- | --- |
| GET /api/admin/inventory | 按 search 搜索或用 accountId 查详情。alert 取 all、expiring_soon、expired、low_stock、reserved、inbound。alertCounts 为搜索范围内的账户数 |
| POST /api/admin/inventory 或 /api/admin/inventory/batch | 按 productId、可选 variantId、batchNumber、quantity 入库。receiptType 取 purchase、return、surplus，只有采购冲减在途。可传 supplierRef、expiryDate、allowQuarantinedExpired |
| PATCH /api/admin/inventory | 调整未分批实际数 actualQuantity 或采购在途 inboundQuantity |
| PATCH /api/admin/inventory/batch | 按 batchId 调整。outbound、loss 的 quantity 为扣减量，stocktake 为目标量。quarantine 用布尔值 quarantined，expiry 用 expiryDate，null 可清除效期 |
| GET /api/admin/inventory/transactions | 可按 accountId、type、orderId 过滤 |
| GET /api/admin/inventory/supplier | 全商品与规格，支持 search、brand、category、supplierStatus、stockMode、locked |
| PATCH /api/admin/inventory/supplier | 按 productId 和可选 variantId 编辑 stockMode、supplierStatus、supplierQuantity、supplierLeadTime、supplierStatusLocked |
| POST /api/admin/inventory/supplier/sync | 提交 source、dryRun 和 records，或用 multipart 的 file 替代 records。预览请显式传 dryRun=true |
| GET /api/admin/orders/[id] | 活跃预占行提供 inventoryAccountId、supplierBackorderQty 和 suggestedBatchAllocations |
| POST /api/admin/orders/[id]/shipments | 每个 items 行可传 batchId 或 batchAllocations 数组，每项提供 batchId 和 quantity |

`own_only` 只用自有现货，`supplier_sync` 只用厂家，`hybrid` 先锁自有再补代采。下单和发货均排除隔离及已过期批次，优先临近到期的批次，无效期批次排最后。默认发货先使用有效预占，再核销厂家直发。代采货先入库时请明确指定实际发出批次。指定批次总量必须覆盖本次自有部分，不能超过本次发货量。发货行保存首个批号和全部实际批次的 JSON 快照。
