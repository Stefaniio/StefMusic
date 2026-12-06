//! 搓碟源：可变速率（含反向）读取 PCM，模拟唱针来回刮擦。
//!
//! 在内存里保留约 6 秒的已解码样本作为“历史缓冲”，
//! 通过可变步进（速度）读取，速度可为负（倒放）、为 0（停住）。
//! 正面播放时持续从内层 Source 补充样本。

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rodio::Source;

const HISTORY_SECS: f64 = 6.0;

pub struct ScratchSource<S> {
    inner: S,
    channels: usize,
    sample_rate: u32,
    speed: Arc<Mutex<f32>>,
    buf: VecDeque<f32>, // 交错样本
    frames: usize,      // buf 中的帧数
    fpos: f64,          // 当前帧位置（可为小数）
    ch: usize,          // 当前声道
    eof: bool,
    max_frames: usize,
}

impl<S: Source<Item = f32>> ScratchSource<S> {
    pub fn new(inner: S, speed: Arc<Mutex<f32>>) -> Self {
        let channels = inner.channels().max(1) as usize;
        let sample_rate = inner.sample_rate();
        let max_frames = (HISTORY_SECS * sample_rate as f64) as usize;
        let mut s = Self {
            inner,
            channels,
            sample_rate,
            speed,
            buf: VecDeque::with_capacity(max_frames * channels),
            frames: 0,
            fpos: 0.0,
            ch: 0,
            eof: false,
            max_frames,
        };
        // 预读 1 秒，保证一上来就能反向刮
        s.pull(sample_rate as usize);
        s.fpos = (s.frames.saturating_sub(2)) as f64;
        s
    }

    fn pull(&mut self, frames: usize) {
        for _ in 0..frames {
            if self.eof {
                break;
            }
            let mut ok = true;
            for _ in 0..self.channels {
                match self.inner.next() {
                    Some(v) => self.buf.push_back(v),
                    None => {
                        self.eof = true;
                        ok = false;
                        break;
                    }
                }
            }
            if !ok {
                break;
            }
            self.frames += 1;
        }
        // 超长时从队首丢弃，保持 fpos 指向正确位置
        while self.frames > self.max_frames {
            for _ in 0..self.channels {
                self.buf.pop_front();
            }
            self.frames -= 1;
            self.fpos -= 1.0;
        }
    }

    fn sample(&self, frame: usize, ch: usize) -> f32 {
        let idx = frame * self.channels + ch;
        self.buf.get(idx).copied().unwrap_or(0.0)
    }
}

impl<S: Source<Item = f32>> Iterator for ScratchSource<S> {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        let speed = self
            .speed
            .lock()
            .map(|v| *v)
            .unwrap_or(1.0)
            .clamp(-4.0, 4.0);

        // 停在原地：输出静音，不移动位置
        if speed.abs() < 0.01 {
            return Some(0.0);
        }

        let i0 = self.fpos.floor();
        let frac = (self.fpos - i0) as f32;
        let f0 = i0.max(0.0) as usize;
        let f1 = (f0 + 1).min(self.frames.saturating_sub(1));
        let a = self.sample(f0, self.ch);
        let b = self.sample(f1, self.ch);
        let out = a + (b - a) * frac;

        self.ch += 1;
        if self.ch >= self.channels {
            self.ch = 0;
            self.fpos += speed as f64;
        }

        // 正向快到底：补样本
        if self.fpos > (self.frames.saturating_sub(3)) as f64 {
            self.pull(384);
        }
        // 反向越过队首：尽量补（无法真正倒带，回落到 0）
        if self.fpos < 0.0 {
            self.fpos = 0.0;
        }

        Some(out)
    }
}

impl<S: Source<Item = f32>> Source for ScratchSource<S> {
    fn current_frame_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> u16 {
        self.channels as u16
    }
    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }
    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), rodio::source::SeekError> {
        // 跳转交给内层，并清空历史，避免残留
        let r = self.inner.try_seek(pos);
        if r.is_ok() {
            self.buf.clear();
            self.frames = 0;
            self.fpos = 0.0;
            self.ch = 0;
            self.eof = false;
            self.pull(2048);
            self.fpos = (self.frames.saturating_sub(2)) as f64;
        }
        r
    }
}
