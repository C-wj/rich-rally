# 外部 3D 模型资产接入说明（Blender / AI 3D `.glb`）

本项目已内置 `GLTFLoader` + `DRACOLoader` + `AnimationMixer` 外部模型管线（见 `client/src/modelPipeline.js`）。
无需修改代码，只需将 `.glb` 模型放入当前目录 `client/public/models/`，并在 `manifest.json` 中填上对应文件名即可自动热替换程序化模型。

## 示例 `manifest.json`

```json
{
  "heroes": [
    { "file": "hero_0.glb", "height": 1.25, "rotationY": 0 },
    "hero_1.glb",
    "hero_2.glb",
    "hero_3.glb"
  ],
  "buildings": {
    "1": { "file": "cottage.glb", "height": 1.05 },
    "2": { "file": "villa.glb", "height": 1.45 },
    "3": { "file": "tower.glb", "height": 2.25 }
  },
  "landmarks": {
    "start": "start_arch.glb",
    "shop": "shop.glb",
    "bank": "bank.glb",
    "forge": "forge.glb",
    "jail": "jail.glb",
    "park": "treasure.glb"
  },
  "dice": null
}
```

## Blender 导出建议
1. 格式选择 **glTF 2.0 (`.glb`)**，勾选 **Compression（Draco）** 压缩体积（单模型建议控制在 300 KB ~ 1.5 MB）。
2. 朝向 `+Z` 为正面，`+Y` 向上；程序会自动居中并按 `height` 归一化高度、将底部贴齐棋盘。
3. 若角色模型带骨骼动画，命名包含 `idle` / `jump`（或 `hop`/`walk`）/ `win` 时会自动绑定播放。
