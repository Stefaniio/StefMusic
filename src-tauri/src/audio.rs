//! 原生音频引擎：symphonia 解码 + rodio/cpal 输出。
//!
//! 所有音频对象都活在独立线程里（OutputStream 不满足 Send），
//! 外部只通过通道下发命令、读取共享状态。

use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rodio::{OutputStream, OutputStreamHandle, Sink, Source};

#[derive(Clone, Default)]
pub struct Status {
    pub pos: f64,
    pub dur: f64,
    pub playing: bool,
    pub loaded: bool,
}

enum Cmd {
    Play(String),
    Pause,
    Resume,
    Stop,
    Seek(f64),
    Volume(f32),
    Quit,
}

pub struct AudioEngine {
    tx: Option<Sender<Cmd>>,
    state: Arc<Mutex<Status>>,
    gains: Arc<Mutex<[f32; 8]>>,
    speed: Arc<Mutex<f32>>,
}

impl AudioEngine {
    pub fn new() -> Self {
        let state = Arc::new(Mutex::new(Status::default()));
        let gains = Arc::new(Mutex::new([0.0_f32; 8]));
        let speed = Arc::new(Mutex::new(1.0_f32));
        let (tx, rx) = mpsc::channel::<Cmd>();

        let shared = state.clone();
        let gains_thread = gains.clone();
        let speed_thread = speed.clone();

        thread::Builder::new()
            .name("stef-audio".into())
            .spawn(move || {
                let mut out: Option<OutputStream> = None;
                let mut handle: Option<OutputStreamHandle> = None;
                let mut sink: Option<Sink> = None;
                let mut dur = 0.0_f64;
                let mut volume = 1.0_f32;

                loop {
                    while let Ok(cmd) = rx.try_recv() {
                        match cmd {
                            Cmd::Play(path) => {
                                if out.is_none() {
                                    match OutputStream::try_default() {
                                        Ok((s, h)) => {
                                            out = Some(s);
                                            handle = Some(h);
                                        }
                                        Err(e) => {
                                            eprintln!("[audio] 打开输出设备失败: {e}");
                                            continue;
                                        }
                                    }
                                }
                                if sink.is_none() {
                                    match Sink::try_new(handle.as_ref().unwrap()) {
                                        Ok(s) => sink = Some(s),
                                        Err(e) => {
                                            eprintln!("[audio] 创建 Sink 失败: {e}");
                                            continue;
                                        }
                                    }
                                }

                                // 切歌：停掉旧源，旧解码器随 Sink 队列释放。
                                let s = sink.as_ref().unwrap();
                                s.stop();

                                match crate::symsource::SymSource::open(&path) {
                                    Ok(src) => {
                                        dur = src
                                            .total_duration()
                                            .map(|d| d.as_secs_f64())
                                            .unwrap_or(0.0);
                                        let scratch = crate::scratch::ScratchSource::new(
                                            src,
                                            speed_thread.clone(),
                                        );
                                        let eq = crate::eqsource::EqSource::new(
                                            scratch,
                                            gains_thread.clone(),
                                        );
                                        s.append(eq);
                                        s.set_volume(volume);
                                        s.play();
                                        if let Ok(mut st) = shared.lock() {
                                            st.pos = 0.0;
                                            st.dur = dur;
                                            st.playing = true;
                                            st.loaded = true;
                                        }
                                    }
                                    Err(e) => {
                                        eprintln!("[audio] 解码失败: {e}");
                                        if let Ok(mut st) = shared.lock() {
                                            st.pos = 0.0;
                                            st.dur = 0.0;
                                            st.playing = false;
                                            st.loaded = false;
                                        }
                                    }
                                }
                            }
                            Cmd::Pause => {
                                if let Some(s) = sink.as_ref() {
                                    s.pause();
                                }
                                if let Ok(mut st) = shared.lock() {
                                    st.playing = false;
                                }
                            }
                            Cmd::Resume => {
                                if let Some(s) = sink.as_ref() {
                                    s.play();
                                }
                                if let Ok(mut st) = shared.lock() {
                                    st.playing = true;
                                }
                            }
                            Cmd::Stop => {
                                if let Some(s) = sink.as_ref() {
                                    s.stop();
                                }
                                dur = 0.0;
                                if let Ok(mut st) = shared.lock() {
                                    st.pos = 0.0;
                                    st.dur = 0.0;
                                    st.playing = false;
                                    st.loaded = false;
                                }
                            }
                            Cmd::Seek(t) => {
                                if let Some(s) = sink.as_ref() {
                                    let d = Duration::from_secs_f64(t.max(0.0));
                                    match s.try_seek(d) {
                                        Ok(_) => {
                                            if let Ok(mut st) = shared.lock() {
                                                st.pos = t.max(0.0);
                                            }
                                        }
                                        Err(e) => eprintln!("[audio] seek 失败: {e}"),
                                    }
                                }
                            }
                            Cmd::Volume(v) => {
                                volume = v.clamp(0.0, 1.0);
                                if let Some(s) = sink.as_ref() {
                                    s.set_volume(volume);
                                }
                            }
                            Cmd::Quit => return,
                        }
                    }

                    // 位置同步（120ms 一次，前端再按 10fps 取用，够用且不抢锁）
                    if let Some(s) = sink.as_ref() {
                        let pos = if dur > 0.0 {
                            s.get_pos().as_secs_f64().min(dur)
                        } else {
                            s.get_pos().as_secs_f64()
                        };
                        let empty = s.empty();
                        if let Ok(mut st) = shared.lock() {
                            st.pos = pos;
                            st.dur = dur;
                            if empty && st.playing {
                                st.playing = false;
                                if dur > 0.0 {
                                    st.pos = dur;
                                }
                            }
                        }
                    }

                    thread::sleep(Duration::from_millis(120));
                }
            })
            .ok();

        Self {
            tx: Some(tx),
            state,
            gains,
            speed,
        }
    }

    fn send(&self, cmd: Cmd) {
        if let Some(tx) = self.tx.as_ref() {
            let _ = tx.send(cmd);
        }
    }

    pub fn play(&self, path: &str) {
        self.send(Cmd::Play(path.to_string()));
    }
    pub fn pause(&self) {
        self.send(Cmd::Pause);
    }
    pub fn resume(&self) {
        self.send(Cmd::Resume);
    }
    pub fn stop(&self) {
        self.send(Cmd::Stop);
    }
    pub fn seek(&self, t: f64) {
        self.send(Cmd::Seek(t));
    }

    /// 搓碟速度走共享内存，音频线程逐样本读取，无需下发命令。
    pub fn set_speed(&self, v: f32) {
        if let Ok(mut cur) = self.speed.lock() {
            *cur = v;
        }
    }

    pub fn set_eq(&self, g: [f32; 8]) {
        if let Ok(mut cur) = self.gains.lock() {
            *cur = g;
        }
    }

    pub fn set_volume(&self, v: f32) {
        self.send(Cmd::Volume(v));
    }

    pub fn status(&self) -> Status {
        self.state.lock().map(|s| s.clone()).unwrap_or_default()
    }
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        if let Some(tx) = self.tx.take() {
            let _ = tx.send(Cmd::Quit);
        }
    }
}
