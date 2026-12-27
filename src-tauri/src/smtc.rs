//! Windows 系统媒体传输控件（SMTC）适配层。
//!
//! 目标：把"当前在播什么、播到什么位置"同步给 Windows 的系统媒体 UI
//! （音量弹窗、锁屏、任务栏缩略图播放条），并把系统媒体键
//! （播放 / 暂停 / 上一首 / 下一首 / 停止）转发给前端，由前端用与界面按钮
//! 完全相同的一套逻辑来驱动播放器。
//!
//! 为什么不用 `MediaPlayer` 直接播放：StefMusic 的音频由 rodio + symphonia
//! 自己推流，`MediaPlayer` 只是"借"一个 SMTC 会话的载体（这是非 UWP 桌面应用
//! 拿到 SMTC 的正规做法，`SystemMediaTransportControls::GetForCurrentView()`
//! 在桌面进程里取不到）。
//!
//! 借壳带来一个必须处理的前提：系统的媒体按钮**能不能点**，默认由 `MediaPlayer`
//! 的 `MediaPlaybackCommandManager` 按"还有没有可播内容"自动决定。本应用从不给
//! `MediaPlayer` 装载音频，系统会因此把上一首 / 下一首 / 播放 / 暂停按钮判为
//! 不可用（置灰），而置灰的按钮点了不会产生任何回调——表现就是"点了没反应"。
//! 所以这里做两件事：关掉 CommandManager（让按钮回调走 `ButtonPressed`），
//! 并把四个命令的启用策略强制设为"始终启用"；同时把 CommandManager 自己的
//! 四个事件也接上，作为"关不掉"时的兜底通路。
//!
//! 与 audio.rs 相同的取舍：WinRT 对象不满足 Send，统一放在专用线程里创建与使用，
//! 外部只通过通道下发命令。非 Windows 平台编译为空实现，不影响其它平台构建。

use std::sync::mpsc::{self, Sender};

/// 喂给系统媒体 UI 的曲目信息。
#[derive(Clone, Debug, Default)]
pub struct TrackMeta {
    pub title: String,
    pub artist: String,
    pub album: String,
    /// 本地封面文件路径（StefMusic 提取到 cover-cache 的 .img）。
    /// 为空则本次不更新缩略图。
    pub cover: Option<String>,
}

enum Cmd {
    Meta(TrackMeta),
    Playing(bool),
    Timeline { pos: f64, dur: f64 },
    Quit,
}

/// 对外句柄：可克隆地投递指令到 SMTC 线程，自身不做任何 WinRT 调用。
pub struct Smtc {
    tx: Option<Sender<Cmd>>,
}

impl Smtc {
    pub fn new(app: tauri::AppHandle) -> Self {
        let (tx, rx) = mpsc::channel::<Cmd>();

        #[cfg(target_os = "windows")]
        {
            let app = app.clone();
            std::thread::Builder::new()
                .name("stef-smtc".into())
                .spawn(move || win::run(app, rx))
                .ok();
        }
        #[cfg(not(target_os = "windows"))]
        {
            // 非 Windows 不建线程，直接丢掉接收端，命令全部变成空操作。
            drop(rx);
            let _ = app;
        }

        Self { tx: Some(tx) }
    }

    fn send(&self, cmd: Cmd) {
        if let Some(tx) = self.tx.as_ref() {
            let _ = tx.send(cmd);
        }
    }

    pub fn set_meta(&self, meta: TrackMeta) {
        self.send(Cmd::Meta(meta));
    }

    pub fn set_playing(&self, playing: bool) {
        self.send(Cmd::Playing(playing));
    }

    pub fn set_timeline(&self, pos: f64, dur: f64) {
        self.send(Cmd::Timeline { pos, dur });
    }
}

impl Drop for Smtc {
    fn drop(&mut self) {
        if let Some(tx) = self.tx.take() {
            let _ = tx.send(Cmd::Quit);
        }
    }
}

/* ------------------------------ Windows 实现 ------------------------------ */

#[cfg(target_os = "windows")]
mod win {
    use std::sync::mpsc::Receiver;
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use super::{Cmd, TrackMeta};
    use tauri::Emitter;
    use windows::core::HSTRING;
    use windows::Foundation::{TimeSpan, TypedEventHandler};
    use windows::Media::Playback::{
        MediaCommandEnablingRule, MediaPlaybackCommandManager,
        MediaPlaybackCommandManagerNextReceivedEventArgs,
        MediaPlaybackCommandManagerPauseReceivedEventArgs,
        MediaPlaybackCommandManagerPlayReceivedEventArgs,
        MediaPlaybackCommandManagerPreviousReceivedEventArgs, MediaPlayer,
    };
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton,
        SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsTimelineProperties,
    };
    use windows::Storage::Streams::{
        DataWriter, InMemoryRandomAccessStream, RandomAccessStreamReference,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    /// SMTC 的时间轴以 100ns 为单位：1 秒 = 10,000,000。
    const HNS_PER_SEC: f64 = 10_000_000.0;

    fn to_hns(sec: f64) -> i64 {
        if !sec.is_finite() || sec <= 0.0 {
            return 0;
        }
        (sec * HNS_PER_SEC).round() as i64
    }

    /// 诊断日志。Windows 下 GUI 程序没有控制台，出问题时把这个文件发回来即可定位。
    /// 位置：`%LOCALAPPDATA%\StefMusic\smtc.log`，取不到该环境变量时退回临时目录。
    fn log(msg: &str) {
        const MAX_BYTES: u64 = 1 << 20;
        let dir = match std::env::var("LOCALAPPDATA") {
            Ok(p) if !p.is_empty() => std::path::PathBuf::from(p).join("StefMusic"),
            _ => std::env::temp_dir().join("StefMusic"),
        };
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("smtc.log");
        if let Ok(meta) = std::fs::metadata(&path) {
            if meta.len() > MAX_BYTES {
                let _ = std::fs::remove_file(&path);
            }
        }
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
        {
            let _ = writeln!(f, "[{secs}] {msg}");
        }
    }

    /// 同一次按键在部分系统上会同时从两条通路到达；250ms 内的同名按键只放行一次，
    /// 避免上一首 / 下一首被当成连点执行两次。
    static LAST_EVENT: Mutex<Option<(&'static str, Instant)>> = Mutex::new(None);

    /// 把一条控制指令发给前端。两条通路都走这里，顺带做去重与日志。
    fn dispatch(app: &tauri::AppHandle, name: &'static str) {
        {
            let mut last = match LAST_EVENT.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            let now = Instant::now();
            if let Some((prev, at)) = last.as_ref() {
                if *prev == name && now.duration_since(*at) < Duration::from_millis(250) {
                    return;
                }
            }
            *last = Some((name, now));
        }
        log(&format!("dispatch: {name}"));
        let _ = app.emit("smtc-control", name);
    }

    fn log_subscribed(what: &str, result: windows::core::Result<i64>) {
        match result {
            Ok(_) => log(&format!("subscribed: {what}")),
            Err(e) => log(&format!("subscribe {what} failed: {e}")),
        }
    }

    pub fn run(app: tauri::AppHandle, rx: Receiver<Cmd>) {
        // WinRT 调用要求线程先初始化 apartment；新线程默认未初始化。
        // 用 MTA 而非 STA：事件回调由系统在 MTA 线程池投递，不需要自己跑消息泵。
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED).ok();
        }

        let player = match MediaPlayer::new() {
            Ok(p) => p,
            Err(e) => {
                log(&format!("MediaPlayer::new failed: {e}"));
                return;
            }
        };

        // 关键一步。不通过 MediaPlayer 播放时，系统默认按"MediaPlayer 没有可播内容"
        // 把媒体按钮置灰，且命令由 CommandManager 接管（此状态下 ButtonPressed 不触发）。
        // 所以既关掉 CommandManager，又把四个命令的启用策略强制设为 Always：
        // 前者让回调回到 ButtonPressed，后者保证按钮无论如何都不会被系统灰掉。
        let cm = match player.CommandManager() {
            Ok(cm) => Some(cm),
            Err(e) => {
                log(&format!("CommandManager unavailable: {e}"));
                None
            }
        };
        if let Some(cm) = cm.as_ref() {
            match cm.SetIsEnabled(false) {
                Ok(()) => log("CommandManager disabled"),
                Err(e) => log(&format!("CommandManager disable failed: {e}")),
            }
            for (tag, behavior) in [
                ("play", cm.PlayBehavior()),
                ("pause", cm.PauseBehavior()),
                ("next", cm.NextBehavior()),
                ("prev", cm.PreviousBehavior()),
            ] {
                match behavior {
                    Ok(behavior) => match behavior.SetEnablingRule(MediaCommandEnablingRule::Always)
                    {
                        Ok(()) => log(&format!("enabling rule = always: {tag}")),
                        Err(e) => log(&format!("set enabling rule failed ({tag}): {e}")),
                    },
                    Err(e) => log(&format!("behavior unavailable ({tag}): {e}")),
                }
            }
        }

        let smtc = match player.SystemMediaTransportControls() {
            Ok(s) => s,
            Err(e) => {
                log(&format!("SystemMediaTransportControls unavailable: {e}"));
                return;
            }
        };

        let _ = smtc.SetIsEnabled(true);
        let _ = smtc.SetIsPlayEnabled(true);
        let _ = smtc.SetIsPauseEnabled(true);
        let _ = smtc.SetIsNextEnabled(true);
        let _ = smtc.SetIsPreviousEnabled(true);
        let _ = smtc.SetIsStopEnabled(true);
        log("smtc ready");

        // 通路一：SMTC 的 ButtonPressed（CommandManager 被关掉时按钮回调走这条）。
        // 注意：windows crate 的事件回调把 sender / args 都包成 Option，
        // 系统没给参数时是 None，必须先解包再读 Button()。
        let on_button = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new({
            let app = app.clone();
            move |_sender, args| {
                let Some(args) = args.as_ref() else {
                    return Ok(());
                };
                let name = match args.Button() {
                    Ok(SystemMediaTransportControlsButton::Play) => "play",
                    Ok(SystemMediaTransportControlsButton::Pause) => "pause",
                    Ok(SystemMediaTransportControlsButton::Next) => "next",
                    Ok(SystemMediaTransportControlsButton::Previous) => "prev",
                    Ok(SystemMediaTransportControlsButton::Stop) => "stop",
                    _ => return Ok(()),
                };
                log(&format!("ButtonPressed: {name}"));
                dispatch(&app, name);
                Ok(())
            }
        });
        log_subscribed("smtc.ButtonPressed", smtc.ButtonPressed(&on_button));

        // 通路二：CommandManager 的四个事件（CommandManager 没被关掉时走这条）。
        // 两条通路互斥，正常只会触发其中一条；去重逻辑兜住极端情况下的重复投递。
        let on_play = TypedEventHandler::<
            MediaPlaybackCommandManager,
            MediaPlaybackCommandManagerPlayReceivedEventArgs,
        >::new({
            let app = app.clone();
            move |_sender, _args| {
                dispatch(&app, "play");
                Ok(())
            }
        });
        let on_pause = TypedEventHandler::<
            MediaPlaybackCommandManager,
            MediaPlaybackCommandManagerPauseReceivedEventArgs,
        >::new({
            let app = app.clone();
            move |_sender, _args| {
                dispatch(&app, "pause");
                Ok(())
            }
        });
        let on_next = TypedEventHandler::<
            MediaPlaybackCommandManager,
            MediaPlaybackCommandManagerNextReceivedEventArgs,
        >::new({
            let app = app.clone();
            move |_sender, _args| {
                dispatch(&app, "next");
                Ok(())
            }
        });
        let on_prev = TypedEventHandler::<
            MediaPlaybackCommandManager,
            MediaPlaybackCommandManagerPreviousReceivedEventArgs,
        >::new({
            let app = app.clone();
            move |_sender, _args| {
                dispatch(&app, "prev");
                Ok(())
            }
        });
        if let Some(cm) = cm.as_ref() {
            log_subscribed("cm.PlayReceived", cm.PlayReceived(&on_play));
            log_subscribed("cm.PauseReceived", cm.PauseReceived(&on_pause));
            log_subscribed("cm.NextReceived", cm.NextReceived(&on_next));
            log_subscribed("cm.PreviousReceived", cm.PreviousReceived(&on_prev));
        }

        // 保持这些对象存活到线程结束：SMTC 会话与事件订阅都挂在它们身上。
        let _keep_alive = (player, cm, on_button, on_play, on_pause, on_next, on_prev);

        while let Ok(cmd) = rx.recv() {
            match cmd {
                Cmd::Meta(meta) => {
                    let _ = apply_meta(&smtc, meta);
                }
                Cmd::Playing(playing) => {
                    let status = if playing {
                        MediaPlaybackStatus::Playing
                    } else {
                        MediaPlaybackStatus::Paused
                    };
                    let _ = smtc.SetPlaybackStatus(status);
                }
                Cmd::Timeline { pos, dur } => {
                    let _ = apply_timeline(&smtc, pos, dur);
                }
                Cmd::Quit => break,
            }
        }
    }

    /// 把封面字节写进内存随机访问流，供 SMTC 引用。
    ///
    /// cover-cache 里的文件是无扩展名的 `.img`（实际是 JPEG/PNG 字节），
    /// 走 StorageFile 缩略图那条路系统可能按扩展名识别不了格式；
    /// 直接喂字节最稳，解码器按文件头判断类型。
    fn thumbnail_from_bytes(
        bytes: &[u8],
    ) -> windows::core::Result<RandomAccessStreamReference> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0)?)?;
        writer.WriteBytes(bytes)?;
        writer.StoreAsync()?.get()?;
        writer.FlushAsync()?.get()?;
        let _ = writer.DetachStream();
        RandomAccessStreamReference::CreateFromStream(&stream)
    }

    /// 更新标题 / 艺术家 / 专辑 / 封面，并刷新系统 UI。
    fn apply_meta(
        smtc: &SystemMediaTransportControls,
        meta: TrackMeta,
    ) -> windows::core::Result<()> {
        let updater = smtc.DisplayUpdater()?;
        updater.SetType(MediaPlaybackType::Music)?;

        let props = updater.MusicProperties()?;
        props.SetTitle(&HSTRING::from(meta.title.as_str()))?;
        props.SetArtist(&HSTRING::from(meta.artist.as_str()))?;
        props.SetAlbumTitle(&HSTRING::from(meta.album.as_str()))?;

        // 封面：读取本地图片字节，写进内存流交给系统 UI。
        if let Some(path) = meta.cover.as_deref().filter(|p| !p.is_empty()) {
            if let Ok(bytes) = std::fs::read(path) {
                if !bytes.is_empty() {
                    if let Ok(r) = thumbnail_from_bytes(&bytes) {
                        let _ = updater.SetThumbnail(&r);
                    }
                }
            }
        }

        updater.Update()?;

        // 更新完再确保开关打开：否则系统 UI 有时不刷新。
        if !smtc.IsEnabled().unwrap_or(false) {
            let _ = smtc.SetIsEnabled(true);
        }
        Ok(())
    }

    /// 同步播放进度，让系统 UI 的进度条跟得上。
    fn apply_timeline(
        smtc: &SystemMediaTransportControls,
        pos: f64,
        dur: f64,
    ) -> windows::core::Result<()> {
        let tl = SystemMediaTransportControlsTimelineProperties::new()?;
        let end = TimeSpan {
            Duration: to_hns(dur),
        };
        tl.SetStartTime(TimeSpan { Duration: 0 })?;
        tl.SetPosition(TimeSpan {
            Duration: to_hns(pos),
        })?;
        tl.SetEndTime(end)?;
        tl.SetMinSeekTime(TimeSpan { Duration: 0 })?;
        tl.SetMaxSeekTime(end)?;
        // windows crate 0.59 中对应 WinRT 的 UpdateTimelineProperties；
        // TimelineProperties 在这里只作为只读属性暴露，没有 SetTimelineProperties。
        smtc.UpdateTimelineProperties(&tl)?;
        Ok(())
    }
}
