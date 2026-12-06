//! 8 段图示均衡器：包在任意 rodio Source 外面，逐样本做 biquad 滤波。
//! 增益可在播放中实时修改（通过共享的 Arc<Mutex<[f32; 8]>>）。

use std::sync::{Arc, Mutex};

use rodio::Source;

pub const BANDS: [f32; 8] = [62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0];

#[derive(Clone, Copy, Default)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
}

impl Biquad {
    fn peaking(fs: f32, f0: f32, q: f32, db: f32) -> Self {
        let a = 10f32.powf(db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * f0 / fs;
        let alpha = w0.sin() / (2.0 * q);
        let cos = w0.cos();
        let a0 = 1.0 + alpha / a;
        Self {
            b0: (1.0 + alpha * a) / a0,
            b1: (-2.0 * cos) / a0,
            b2: (1.0 - alpha * a) / a0,
            a1: (-2.0 * cos) / a0,
            a2: (1.0 - alpha / a) / a0,
        }
    }

    fn lowshelf(fs: f32, f0: f32, db: f32) -> Self {
        let a = 10f32.powf(db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * f0 / fs;
        let cos = w0.cos();
        let sin = w0.sin();
        let alpha = sin / 2.0 * 2f32.sqrt();
        let sq = 2.0 * a.sqrt() * alpha;
        let a0 = (a + 1.0) + (a - 1.0) * cos + sq;
        Self {
            b0: (a * ((a + 1.0) - (a - 1.0) * cos + sq)) / a0,
            b1: (2.0 * a * ((a - 1.0) - (a + 1.0) * cos)) / a0,
            b2: (a * ((a + 1.0) - (a - 1.0) * cos - sq)) / a0,
            a1: (-2.0 * ((a - 1.0) + (a + 1.0) * cos)) / a0,
            a2: ((a + 1.0) + (a - 1.0) * cos - sq) / a0,
        }
    }

    fn highshelf(fs: f32, f0: f32, db: f32) -> Self {
        let a = 10f32.powf(db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * f0 / fs;
        let cos = w0.cos();
        let sin = w0.sin();
        let alpha = sin / 2.0 * 2f32.sqrt();
        let sq = 2.0 * a.sqrt() * alpha;
        let a0 = (a + 1.0) - (a - 1.0) * cos + sq;
        Self {
            b0: (a * ((a + 1.0) + (a - 1.0) * cos + sq)) / a0,
            b1: (-2.0 * a * ((a - 1.0) + (a + 1.0) * cos)) / a0,
            b2: (a * ((a + 1.0) + (a - 1.0) * cos - sq)) / a0,
            a1: (2.0 * ((a - 1.0) - (a + 1.0) * cos)) / a0,
            a2: ((a + 1.0) - (a - 1.0) * cos - sq) / a0,
        }
    }

    fn process(&self, x: f32, z: &mut [f32; 2]) -> f32 {
        let y = self.b0 * x + z[0];
        z[0] = self.b1 * x - self.a1 * y + z[1];
        z[1] = self.b2 * x - self.a2 * y;
        y
    }
}

pub struct EqSource<S> {
    inner: S,
    gains: Arc<Mutex<[f32; 8]>>,
    applied: [f32; 8],
    filters: Vec<[Biquad; 8]>, // 每声道一组
    state: Vec<[[f32; 2]; 8]>,
    channels: usize,
    ch: usize,
    prepared: bool,
    tick: u8,
    sample_rate: u32,
}

impl<S: Source<Item = f32>> EqSource<S> {
    pub fn new(inner: S, gains: Arc<Mutex<[f32; 8]>>) -> Self {
        let channels = inner.channels().max(1) as usize;
        let sample_rate = inner.sample_rate();
        Self {
            inner,
            gains,
            applied: [0.0; 8],
            filters: vec![[Biquad::default(); 8]; channels],
            state: vec![[[0.0; 2]; 8]; channels],
            channels,
            ch: 0,
            prepared: false,
            tick: 0,
            sample_rate,
        }
    }

    fn build(&mut self, g: [f32; 8]) {
        let fs = self.sample_rate as f32;
        for c in 0..self.channels {
            for i in 0..8 {
                let f0 = BANDS[i].min(fs * 0.45);
                self.filters[c][i] = if i == 0 {
                    Biquad::lowshelf(fs, f0, g[i])
                } else if i == 7 {
                    Biquad::highshelf(fs, f0, g[i])
                } else {
                    Biquad::peaking(fs, f0, 1.1, g[i])
                };
            }
        }
        self.applied = g;
    }

    fn refresh(&mut self) {
        let g = self.gains.lock().map(|v| *v).unwrap_or([0.0; 8]);
        if !self.prepared || g != self.applied {
            self.build(g);
            self.prepared = true;
        }
    }
}

impl<S: Source<Item = f32>> Iterator for EqSource<S> {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        let x = self.inner.next()?;
        if self.ch == 0 {
            self.tick = (self.tick + 1) & 63;
            if self.tick == 0 {
                self.refresh();
            }
        }
        let c = self.ch;
        let mut y = x;
        for i in 0..8 {
            let f = self.filters[c][i];
            y = f.process(y, &mut self.state[c][i]);
        }
        self.ch = (self.ch + 1) % self.channels;
        Some(y)
    }
}

impl<S: Source<Item = f32>> Source for EqSource<S> {
    fn current_frame_len(&self) -> Option<usize> {
        self.inner.current_frame_len()
    }
    fn channels(&self) -> u16 {
        self.inner.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.inner.sample_rate()
    }
    fn total_duration(&self) -> Option<std::time::Duration> {
        self.inner.total_duration()
    }
    fn try_seek(&mut self, pos: std::time::Duration) -> Result<(), rodio::source::SeekError> {
        let r = self.inner.try_seek(pos);
        if r.is_ok() {
            // 清空滤波器状态，避免跳转后的爆音
            for c in 0..self.channels {
                for i in 0..8 {
                    self.state[c][i] = [0.0; 2];
                }
            }
        }
        r
    }
}
