//! symphonia 解码源：支持任意位置 seek（rodio 自带的 FLAC 解码器不支持）
//!
//! 实现 rodio::Source，可直接 append 到 Sink，因此继续复用 rodio 的输出与音量。

use std::collections::VecDeque;
use std::fs::File;
use std::time::Duration;

use rodio::Source;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::Decoder;
use symphonia::core::formats::{FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

pub struct SymSource {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    track_id: u32,
    sample_rate: u32,
    channels: u16,
    total: Option<Duration>,
    queue: VecDeque<f32>,
    eof: bool,
}

impl SymSource {
    pub fn open(path: &str) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());

        let mut hint = Hint::new();
        if let Some(ext) = std::path::Path::new(path).extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }

        let probed = symphonia::default::get_probe()
            .format(&hint, mss, &Default::default(), &Default::default())
            .map_err(|e| e.to_string())?;
        let format = probed.format;

        let track = format.default_track().ok_or("no default track")?;
        let track_id = track.id;
        let params = track.codec_params.clone();
        let sample_rate = params.sample_rate.unwrap_or(44100);
        let channels = params.channels.map(|c| c.count() as u16).unwrap_or(2);
        let total = match (params.n_frames, params.sample_rate) {
            (Some(n), Some(sr)) if sr > 0 => Some(Duration::from_secs_f64(n as f64 / sr as f64)),
            _ => None,
        };

        let decoder = symphonia::default::get_codecs()
            .make(&params, &Default::default())
            .map_err(|e| e.to_string())?;

        Ok(Self {
            format,
            decoder,
            track_id,
            sample_rate,
            channels,
            total,
            queue: VecDeque::with_capacity(8192),
            eof: false,
        })
    }

    fn fill(&mut self) {
        while self.queue.len() < 4096 && !self.eof {
            let packet = match self.format.next_packet() {
                Ok(p) => p,
                Err(_) => {
                    self.eof = true;
                    return;
                }
            };
            if packet.track_id() != self.track_id {
                continue;
            }
            match self.decoder.decode(&packet) {
                Ok(decoded) => {
                    let spec = *decoded.spec();
                    let mut sb = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
                    sb.copy_interleaved_ref(decoded);
                    self.queue.extend(sb.samples().iter().copied());
                }
                Err(_) => continue,
            }
        }
    }
}

impl Iterator for SymSource {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if self.queue.is_empty() {
            self.fill();
        }
        self.queue.pop_front()
    }
}

impl Source for SymSource {
    fn current_frame_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> u16 {
        self.channels
    }
    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }
    fn total_duration(&self) -> Option<Duration> {
        self.total
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), rodio::source::SeekError> {
        let t = Time::from(pos.as_secs_f64());
        self.format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: t,
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|_| rodio::source::SeekError::NotSupported {
                underlying_source: "symphonia",
            })?;
        self.decoder.reset();
        self.queue.clear();
        self.eof = false;
        Ok(())
    }
}
