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
//! 在桌面进程里取不到）。所以创建后立刻关掉它自己的按键处理，避免和前端抢媒体键。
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

    use super::{Cmd, TrackMeta};
    use tauri::Emitter;
    use windows::core::HSTRING;
    use windows::Foundation::{TimeSpan, TypedEventHandler};
    use windows::Media::Playback::MediaPlayer;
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

    pub fn run(app: tauri::AppHandle, rx: Receiver<Cmd>) {
        // WinRT 调用要求线程先初始化 apartment；新线程默认未初始化。
        // 用 MTA 而非 STA：事件回调由系统在 MTA 线程池投递，不需要自己跑消息泵。
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED).ok();
        }

        let player = match MediaPlayer::new() {
            Ok(p) => p,
            Err(_) => return,
        };
        // 只借它拿 SMTC，关掉它自己的媒体键处理，否则会和前端逻辑重复响应。
        if let Ok(cm) = player.CommandManager() {
            let _ = cm.SetIsEnabled(false);
        }
        let smtc = match player.SystemMediaTransportControls() {
            Ok(s) => s,
            Err(_) => return,
        };

        let _ = smtc.SetIsEnabled(true);
        let _ = smtc.SetIsPlayEnabled(true);
        let _ = smtc.SetIsPauseEnabled(true);
        let _ = smtc.SetIsNextEnabled(true);
        let _ = smtc.SetIsPreviousEnabled(true);
        let _ = smtc.SetIsStopEnabled(true);

        // 系统媒体键 → 前端事件；前端收到后按自己的界面逻辑执行。
        // 注意：windows crate 的事件回调把 sender / args 都包成 Option，
        // 系统没给参数时是 None，必须先解包再读 Button()。
        let handler = TypedEventHandler::<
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
                let _ = app.emit("smtc-control", name);
                Ok(())
            }
        });
        let _ = smtc.ButtonPressed(&handler);

        // 保持 player 存活到线程结束：SMTC 会话挂在它身上。
        let _player = player;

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
