# 牌面插画位

把本地模型（SDXL 走 `projects/mystic/tools/cards/` 那套管线）生成的图放这里，
前端会自动用上，找不到图就退回现在的渐变色卡面。

## 命名规则

- UNO：`uno-<kind>[-<color>].webp`，例如 `uno-skip-r.webp`、`uno-wd4.webp`、`uno-num-7.webp`
- 情书：`ll-<value>.webp`，例如 `ll-04.webp`
- 爆炸猫：`x-<type>.webp`，例如 `x-kitten.webp`、`x-c3.webp`

## 接进引擎

在对应卡牌对象上加 `img` 字段（文件名即可），例如：

```js
{ v: 4, name: '侍女', img: 'll-04.webp' }
```

前端会把 `/assets/cards/<img>` 作为背景图叠在原来的渐变上，文字仍然可读（有半透明白底）。

## 尺寸建议

- 卡面 3:4 竖版，512×683 或 768×1024，webp 质量 80
- 不要在图里画数字和符号——那些是前端叠上去的，图只负责底纹/插画
