/* UI translation layer.
 * Song titles, artist names, album names and user-created cabinet names are
 * deliberately not translated; only interface chrome goes through this map. */

export const LANG_KEY = "stef.lang";

export function getInitialLang() {
  try {
    return localStorage.getItem(LANG_KEY) === "en" ? "en" : "zh";
  } catch {
    return "zh";
  }
}

export const EN = {
  // Search
  "全局搜索": "Global Search",
  "搜索所有柜子里的歌曲、歌手、专辑": "Search songs, artists and albums in all cabinets",
  "没有找到匹配的歌曲": "No matching songs",
  "柜子里还没有歌曲": "No songs in the cabinets yet",
  "↑ / ↓ 选择 · Enter 播放第一首 · Esc 退出": "↑ / ↓ Select · Enter Play first · Esc Close",
  "最近常听": "Recently played",
  "检索本专辑歌曲": "Search this album",

  // Playlist / cabinet
  "播放列表": "Playlist",
  "柜子": "Cabinet",
  "全部专辑": "All albums",
  "添加乐库": "Add library",
  "整理柜子": "Organize cabinet",
  "进入这个柜子": "Open this cabinet",
  "在底部新建柜子": "New cabinet at bottom",
  "重命名柜子": "Rename cabinet",
  "删除这个柜子": "Delete cabinet",
  "回到当前播放": "Back to current track",
  "编辑当前专辑": "Edit album",
  "播完此专辑，播放下一专辑": "Play next album after this one",
  "此专辑循环": "Loop this album",
  "列表循环：此专辑播完从头再来": "List repeat: restart this album after its last track",
  "循环方式：单曲循环": "Repeat mode: one track",
  "循环方式：列表循环": "Repeat mode: list",
  "播完此专辑，按播放范围播下一张": "Next album after this one, following the album advance scope",
  "播完此专辑停止": "Stop after this album",
  "我的喜欢": "Favorites",

  // Mine
  "统计": "Statistics",
  "设置": "Settings",
  "支持": "Support",
  "今日播放": "Today",
  "本周播放": "This week",
  "本月播放": "This month",
  "本年播放": "This year",
  "播放统计": "Playback",
  "播放次数排行": "Most played",
  "还没有播放记录": "No play history yet",

  // Settings
  "语言 / Language": "Language",
  "音乐库位置": "Music library",
  "添加文件夹": "Add folder",
  "皮肤": "Theme",
  "曜石黑": "Obsidian",
  "烤漆白": "Ivory",
  "胡桃木": "Walnut",
  "银灰": "Silver",
  "强调色": "Accent",
  "内存优化": "Memory saver",
  "GPU 加速": "GPU acceleration",
  "开启后动画更流畅，但内存/显存占用更高；关闭可降低占用。更改后需重启应用。集成显卡会共享系统内存，任务管理器中可能表现为更高内存。": "Enabled: smoother animation but higher RAM/VRAM use. Disabled: lower memory use, less smooth animation. Restart required. Integrated GPUs share system RAM, which may appear as higher process memory in Task Manager.",
  "擦擦音效": "Scratch sound",
  "搓碟音效": "Scratch sound",
  "未选择": "Not selected",
  "默认": "Default",
  "简化唱片封面": "Simplified record label",
  "播放淡入淡出": "Playback fade",
  "次界面专辑背景": "Album background",
  "显示柜子内专辑名称": "Show album names in cabinets",
  "在线歌词": "Online lyrics",
  "关闭": "Close",
  "无内置歌词时使用": "When no embedded lyrics",
  "全部使用": "Always",
  "歌词源": "Lyrics source",
  "自动（国内源优先）": "Auto (CN sources first)",
  "网易云音乐（vkeys）": "NetEase (vkeys)",
  "QQ音乐（vkeys）": "QQ Music (vkeys)",
  "在线歌词会缓存到本机，已下载的歌词断网也能显示。": "Online lyrics are cached locally and remain available offline.",
  "自定义歌词源": "Custom lyrics sources",
  "添加": "Add",
  "保存": "Save",
  "取消": "Cancel",
  "随机播放范围": "Shuffle scope",
  "当前专辑内": "This album",
  "当前柜板内": "This cabinet",
  "整个音乐库": "Entire library",
  "专辑播放范围": "Album advance",
  "同柜循环（不出本柜）": "Same cabinet only",
  "跨柜顺序播放": "Cabinet by cabinet",
  "全部专辑顺序": "Whole library",
  "「播完此专辑播下一张」按这里的范围续播：同柜循环只在本柜子里按顺序走，播完回到本柜第一张；跨柜顺序会一个柜子接着一个柜子，最后一柜播完回到第一柜。单曲循环 / 列表循环时不受影响。":
    "\"Play next album\" follows this scope: Same cabinet only walks the albums of the current cabinet and wraps back to its first album; Cabinet by cabinet moves to the next cabinet and wraps from the last one back to the first. Single-track and list repeat ignore it.",
  "窗口置顶": "Always on top",
  "开启": "On",
  "用户数据": "User data",
  "导出用户数据": "Export user data",
  "导出": "Export",
  "导入用户数据": "Import user data",
  "导入": "Import",
  "清空用户数据": "Clear user data",
  "清空": "Clear",
  "快捷键": "Shortcuts",
  "快捷键说明（点击展开）": "Shortcut guide (click to expand)",
  "已开启": "On",
  "已关闭": "Off",

  // Support
  "作者": "Authors",
  "赞赏支持": "Support the project",
  "请作者喝杯咖啡": "Buy the author a coffee",
  "自愿赞赏": "Voluntary tip",
  "如果 StefMusic 帮到了你，欢迎请作者喝杯咖啡。你的支持会让这个项目继续更新。": "If StefMusic helps you, you are welcome to buy the author a coffee. Your support keeps this project going.",
  "微信扫码赞赏 · 赞赏完全自愿，不构成购买、订阅或功能解锁，也不提供发票。": "Scan with WeChat. Tips are voluntary and do not constitute a purchase, subscription, feature unlock, or invoice.",
  "展开赞赏码": "Show reward QR",
  "收起赞赏码": "Hide reward QR",
  "链接": "Links",
  "GitHub 主页": "GitHub profile",
  "源码与版本更新": "Source & releases",
  "复制 GitHub 链接": "Copy GitHub link",
  "StefMusic 是本地优先的开源项目。感谢每一位使用、反馈和分享的人。": "StefMusic is a local-first open-source project. Thank you to everyone who uses, reports, and shares it.",
  "StefMusic · 拟物风格本地音乐播放器": "StefMusic · A skeuomorphic local music player",
  "歌词、曲库与界面偏好默认保存在本机；启用在线歌词时会把当前歌曲的歌名和歌手发送给所选歌词服务。": "Lyrics, library and UI preferences are stored locally by default. When online lyrics are enabled, the current title and artist are sent to the selected lyrics provider.",
  "AI 辅助开发 · deepseek-flash": "AI-assisted · deepseek-flash",
  "联合作者 · 开发者": "Co-author · Developer",

  // Window / main controls
  "播放列表 (Tab)": "Playlist (Tab)",
  "我的 (Z)": "Mine (Z)",
  "全局搜索 (Z)": "Global Search (Z)",
  "最小化": "Minimize",
  "上一首 (Q / PgUp)": "Previous (Q / PgUp)",
  "播放 / 暂停 (Space)": "Play / Pause (Space)",
  "下一首 (E / PgDn)": "Next (E / PgDn)",
  "喜欢 (B)": "Like (B)",
  "循环播放 (G)": "Repeat (G)",
  "单曲循环 / 列表循环之间切换（循环开关打开后生效）（G）": "Switch between one track and list repeat, active once the repeat switch is on (G)",
  "循环：单曲循环（G）": "Repeat: one track (G)",
  "循环：单曲循环（循环已关）（G）": "Repeat: one track (repeat off) (G)",
  "循环：列表循环（循环已关）（G）": "Repeat: list (repeat off) (G)",
  "循环：列表循环（G）": "Repeat: list (G)",
  "随机播放 (R)": "Shuffle (R)",
  "歌词 (F)": "Lyrics (F)",
  "均衡器 (4)": "Equalizer (4)",
  "回到当前播放 (C)": "Back to current (C)",
  "柜子 (X)": "Cabinet (X)",
  "编辑当前专辑 (V)": "Edit album (V)",
  "双击自动滚动歌名": "Double-click to scroll the title",

  // Dialogs / misc
  "确定": "Confirm",
  "退出我的 / 柜子 / 取消编辑": "Exit Mine / Cabinet / Cancel editing",
  "我的页面": "Mine",
  "正在播放": "Now playing",
  "未播放": "Not playing",
  "未知歌曲": "Unknown song",
  "未知歌手": "Unknown artist",
  "未知专辑": "Unknown album",
  "专辑": "Album",
  "歌手": "Artist",
};

const PATTERNS = [
  [/^最近常听 · (\d+) 首$/, (m) => `Recently played · ${m[1]} songs`],
  [/^(\d+) 首$/, (m) => `${m[1]} songs`],
  [/^(\d+) 次$/, (m) => `${m[1]} plays`],
  [/^(\d+) 张柜子 · (\d+) 张专辑$/, (m) => `${m[1]} cabinets · ${m[2]} albums`],
  [/^(\d+) 张专辑$/, (m) => `${m[1]} albums`],
  [/^柜板 (\d+)$/, (m) => `Cabinet ${m[1]}`],
];

export function translateString(value) {
  if (!value) return value;
  const lead = value.match(/^\s*/)?.[0] || "";
  const tail = value.match(/\s*$/)?.[0] || "";
  const core = value.trim();
  if (!core) return value;
  const exact = EN[core];
  if (exact) return `${lead}${exact}${tail}`;
  for (const [re, fn] of PATTERNS) {
    const m = core.match(re);
    if (m) return `${lead}${fn(m)}${tail}`;
  }
  return value;
}
