use std::{collections::VecDeque, time::Duration};

use tokio::time::{Instant, sleep};

const MAX_WAIT: Duration = Duration::from_secs(2);

pub struct Limiter {
    windows: &'static [(usize, Duration)],
    sent: VecDeque<Instant>,
}

impl Limiter {
    pub fn new(windows: &'static [(usize, Duration)]) -> Self {
        Self {
            windows,
            sent: VecDeque::new(),
        }
    }

    /// Waits for a free slot, or returns the wait if it is too long to sit through.
    pub async fn acquire(&mut self) -> Result<(), Duration> {
        let wait = self.wait();
        if wait > MAX_WAIT {
            return Err(wait);
        }
        sleep(wait).await;
        self.sent.push_back(Instant::now());
        let keep = self.windows.iter().map(|w| w.0).max().unwrap_or(0);
        while self.sent.len() > keep {
            self.sent.pop_front();
        }
        Ok(())
    }

    fn wait(&self) -> Duration {
        let now = Instant::now();
        self.windows
            .iter()
            .filter_map(|&(count, span)| {
                let oldest = *self.sent.get(self.sent.len().checked_sub(count)?)?;
                Some((oldest + span).saturating_duration_since(now))
            })
            .max()
            .unwrap_or_default()
    }
}
