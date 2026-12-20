# lol-stats 皮肤包制作指南（支持 AI 一键生成）

`lol-stats` 内置声明式皮肤包引擎（`src/skins/skinEngine.ts`），所有自定义皮肤包均以单个 `.json` 文件存放在本机目录：

`%LOCALAPPDATA%\lol-stats\skins\<skin-id>.json`

你可以在软件左侧栏点击 **「皮肤」** → **「复制 AI 做皮肤提示词」**，发给任意 AI 描述你的风格需求，然后把 AI 返回的 JSON 直接粘贴到 **「导入皮肤 JSON」**，点击保存即可永久生效。

## JSON Schema 说明

```json
{
  "id": "cyber-hextech",
  "name": "海克斯蓝金",
  "author": "YourName",
  "version": "1.0.0",
  "description": "深蓝海克斯能量与鎏金边框质感",
  "mode": "dark",
  "previewColors": ["#08111f", "#101e33", "#38bdf8", "#f5c451"],
  "tokens": {
    "bg": "#08111f",
    "sidebar": "#060d18",
    "surface": "#101e33",
    "surfaceMuted": "#152742",
    "surfaceHover": "#1c3356",
    "border": "rgba(125, 211, 252, 0.16)",
    "borderStrong": "rgba(245, 196, 81, 0.45)",
    "text": "#f0f7ff",
    "textSecondary": "#bed6ee",
    "textMuted": "#7fa1c3",
    "accent": "#38bdf8",
    "accentHover": "#7dd3fc",
    "accentFg": "#06111f",
    "prismA": "#38bdf8",
    "prismB": "#f5c451",
    "prismC": "#6366f1",
    "prismD": "#22d3ee",
    "radius": "12px",
    "blurPx": 18
  },
  "effects": {
    "prismRim": true,
    "clickRipple": true,
    "ambientAura": true,
    "cardSheen": true
  },
  "customCss": ""
}
```

## 可选特效字段 (`effects`)
- `prismRim`：悬停卡片与顶部色条显示四色棱镜流光边缘
- `clickRipple`：鼠标左键点击水波纹反馈
- `ambientAura`：角落柔光氛围与跟随光标的柔和微光
- `cardSheen`：卡片顶部晶面高光反射线

## 搭配 Steam Wallpaper Engine 壁纸
开启任意 Steam 动态/静态壁纸后，皮肤引擎会自动把 `surface` / `sidebar` / `surfaceMuted` 转为带 `backdrop-filter: blur(...)` 的半透明毛玻璃层，并由你在「皮肤」页滑块实时微调透明度、模糊度与护眼遮罩。
