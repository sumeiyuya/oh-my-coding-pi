---
name: mixed-model
description: 拟合混合效应模型并给完整诊断：随机效应结构、收敛、残差、方差分解。用户说“重复测量”“随机效应”“嵌套设计”“lmer/glmmTMB”时使用。
---

# 混合效应模型

## 1. 先定随机效应结构

- 重复测量 / 时间序列：`(1 + time | subject)`；样本量不足时退到 `(1 | subject)`。
- 嵌套（样方在站点内）：`(1 | site/plot)`。
- 写清为什么这么设，以及**没有**加哪个随机斜率（通常是收敛失败或数据不够）。

## 2. 固定效应

- 主效应 + 预先声明的交互；不要用逐步回归挑变量。
- 连续变量先中心化，再放进交互项，否则主效应没有解释意义。

## 3. 诊断（必须逐项报告）

- 收敛：`allFit()` 或 `check_singularity()`；奇异拟合要明说。
- 残差：`DHARMa::simulateResiduals()` 的 uniformity / dispersion 检验。
- 方差分解：`VarCorr()`；随机效应方差接近 0 说明结构过复杂。
- 效应量：固定效应的系数 + 95% CI（`confint(method = "boot")` 或 Wald）。

## 4. 落位

- 模型对象存 `results/models/`，带一行说明脚本与数据版本。
- 系数表写 `results/tables/mixed-<outcome>.csv`。

## 不要

- 不要用 `p < 0.05` 当唯一结论；
- 不要在收敛失败时悄悄换优化器不说明；
- 不要把 `(1|id)` 加了两遍当成两个随机效应。
