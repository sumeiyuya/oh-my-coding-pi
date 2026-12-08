---
name: ordination-nmds
description: 群落排序与差异检验：NMDS/PCoA、PERMANOVA、betadisper、envfit，附应力值与置换次数。用户说“NMDS”“PCoA”“PERMANOVA”“群落差异”时使用。
---

# 群落排序与差异检验

## 1. 准备

- 丰度表：行 = 样本，列 = 物种/OTU/ASV；先做 `decostand(method = "hellinger")` 或 `wisconsin`。
- 距离：`vegdist(method = "bray")`；组成数据可用 Aitchison（需 clr 变换）。
- **先看每组样本量**：< 3 的组不要单独做检验，只能描述。

## 2. 排序

- `metaMDS(distance, k = 2, trymax = 100)`；报告 **stress**：< 0.2 可接受，< 0.1 好。
- 不稳定（多次运行 stress 差 > 0.02）就写出来，不要只报最好那次。

## 3. 检验

- `adonis2(distance ~ group, permutations = 999)`：报告 **R² 与 p**，不要只给 p。
- 方差异质：`betadisper` + `permutest`；PERMANOVA 显著但 betadisper 也显著时，结论要收着写。
- 环境因子：`envfit`（999 次置换）或 `ordisurf`；只报显著且方向可解释的。

## 4. 出图

- 点按项目色系分组（盐度等分组用 env 系），加 95% 置信椭圆并注明是 `kind="sd"` 还是 `"se"`。
- 图注写清：距离度量、变换、stress、置换次数。

## 不要

- 不要用 PERMANOVA 的 p 值说“群落差异显著”而不给 R²；
- 不要在样本量不足时强行算椭圆。
