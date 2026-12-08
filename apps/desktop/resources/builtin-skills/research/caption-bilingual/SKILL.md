---
name: caption-bilingual
description: 写中英双语图注：一句话结论 + 变量/单位 + 统计口径（n、误差、检验、校正）。用户说“图注”“caption”时使用。
---

# 中英双语图注

## 结构（中英各一段，内容一一对应）

1. **一句话结论**：这张图说明了什么（不是“展示了…”，而是“X 随 Y 升高而下降”）。
2. **变量与单位**：每个轴、每个图例项是什么，单位写清。
3. **统计口径**：`n`、误差棒类型、检验方法、多重比较校正（本项目默认 FDR/BH）。
4. **缩写展开**：首次出现的缩写写全称。

## 示例

> 图 2 盐度升高抑制芦苇净光合速率并降低 CO₂ 吸收。误差棒为均值 ± 标准误（n = 6），
> 不同字母表示经 Tukey HSD 校正后差异显著（p < 0.05）；CK/LS/MS/HS 分别对应 0/10/20/30 ppt。
>
> Fig. 2 Increasing salinity reduced net photosynthetic rate and CO₂ uptake in *Phragmites australis*.
> Error bars denote mean ± SE (n = 6); different letters indicate significant differences after Tukey HSD
> correction (p < 0.05). CK/LS/MS/HS correspond to 0/10/20/30 ppt.

## 不要

- 不要写“如图所示”；
- 不要在英文里用中文标点；
- 不要把方法细节写进图注（方法放正文）；
- 不要漏掉 `n` 与误差棒定义——这是审稿人最先问的两件事。
