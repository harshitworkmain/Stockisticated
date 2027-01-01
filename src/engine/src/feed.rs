use std::{collections::HashMap, time::Duration};

use tokio::time::Instant;

use crate::{Error, Instrument, Limiter, PriceSource, Quote};

const FIRST_PAUSE: Duration = Duration::from_secs(2);
const LONGEST_PAUSE: Duration = Duration::from_secs(300);

/// The last good quote stays available when a refresh fails, next to the reason.
#[derive(Debug, Clone, PartialEq)]
pub struct Reading {
    pub quote: Option<Quote>,
    pub error: Option<Error>,
}

pub struct Feed {
    source: Box<dyn PriceSource>,
    limiter: Limiter,
    last: HashMap<String, Quote>,
    logged_out: bool,
    failures: u32,
    paused_until: Option<Instant>,
}

impl Feed {
    pub fn new(source: Box<dyn PriceSource>) -> Self {
        Self {
            limiter: Limiter::new(source.limits()),
            source,
            last: HashMap::new(),
            logged_out: false,
            failures: 0,
            paused_until: None,
        }
    }

    /// Swaps in the same source after a new login. Limits and old quotes carry over.
    pub fn renew(&mut self, source: Box<dyn PriceSource>) {
        assert_eq!(self.source.id(), source.id());
        self.source = source;
        self.logged_out = false;
    }

    /// Returns one reading per instrument, in the order given.
    pub async fn refresh(&mut self, instruments: &[Instrument]) -> Vec<Reading> {
        let id = self.source.id();
        let keys: Vec<_> = instruments.iter().filter_map(|i| i.id(id)).collect();
        let mut errors = HashMap::new();
        let mut halted = None;

        for batch in keys.chunks(self.source.batch_size()) {
            let result = match halted.clone() {
                Some(e) => Err(e),
                None => self.fetch(batch).await,
            };
            match result {
                Ok(mut quotes) => {
                    for &key in batch {
                        match quotes.remove(key) {
                            Some(quote) => {
                                self.last.insert(key.to_owned(), quote);
                            }
                            None => {
                                errors.insert(key, Error::NoData);
                            }
                        }
                    }
                }
                Err(e) => {
                    errors.extend(batch.iter().map(|&key| (key, e.clone())));
                    // Missing data in one batch says nothing about the next.
                    halted = (e != Error::NoData).then_some(e);
                }
            }
        }

        instruments
            .iter()
            .map(|i| match i.id(id) {
                Some(key) => Reading {
                    quote: self.last.get(key).cloned(),
                    error: errors.get(key).cloned(),
                },
                None => Reading {
                    quote: None,
                    error: Some(Error::NotCovered),
                },
            })
            .collect()
    }

    async fn fetch(&mut self, keys: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        if self.logged_out {
            return Err(Error::LoginNeeded);
        }
        if let Some(until) = self.paused_until {
            let retry_in = until.saturating_duration_since(Instant::now());
            if !retry_in.is_zero() {
                return Err(Error::RateLimited { retry_in });
            }
        }
        self.limiter
            .acquire()
            .await
            .map_err(|retry_in| Error::RateLimited { retry_in })?;

        let result = self.source.fetch(keys).await;
        match &result {
            Ok(_) => {
                self.failures = 0;
                self.paused_until = None;
            }
            Err(Error::LoginNeeded) => self.logged_out = true,
            Err(Error::RateLimited { retry_in }) => {
                let pause = FIRST_PAUSE
                    .saturating_mul(2u32.saturating_pow(self.failures))
                    .min(LONGEST_PAUSE)
                    .max(*retry_in);
                self.failures += 1;
                self.paused_until = Some(Instant::now() + pause);
                return Err(Error::RateLimited { retry_in: pause });
            }
            Err(_) => {}
        }
        result
    }
}
