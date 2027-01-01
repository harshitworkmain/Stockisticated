use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering::SeqCst},
    },
    time::Duration,
};

use async_trait::async_trait;
use jiff::Timestamp;
use stockisticated_engine::{
    Currency, Error, Feed, Freshness, Instrument, Limiter, Market, PriceSource, Quote, Segment,
    SourceId,
};
use tokio::time::{Instant, advance};

const LIMITS: &[(usize, Duration)] = &[(100, Duration::from_secs(1))];

struct Fake {
    errors: Mutex<VecDeque<Option<Error>>>,
    calls: Arc<AtomicUsize>,
}

#[async_trait]
impl PriceSource for Fake {
    fn id(&self) -> SourceId {
        SourceId::Upstox
    }
    fn batch_size(&self) -> usize {
        2
    }
    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }
    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        self.calls.fetch_add(1, SeqCst);
        if let Some(Some(error)) = self.errors.lock().unwrap().pop_front() {
            return Err(error);
        }
        Ok(ids
            .iter()
            .filter(|id| **id != "missing")
            .map(|id| {
                (
                    id.to_string(),
                    quote("2026-12-29T05:30:00Z", "2026-12-29T05:30:00Z"),
                )
            })
            .collect())
    }
}

fn fake(errors: impl IntoIterator<Item = Option<Error>>) -> (Box<Fake>, Arc<AtomicUsize>) {
    let calls = Arc::new(AtomicUsize::new(0));
    let source = Fake {
        errors: Mutex::new(errors.into_iter().collect()),
        calls: calls.clone(),
    };
    (Box::new(source), calls)
}

fn instrument(id: &str) -> Instrument {
    Instrument {
        segment: Segment::NseEquity,
        symbol: id.into(),
        name: id.into(),
        isin: None,
        ids: BTreeMap::from([(SourceId::Upstox, id.into())]),
        expiry: None,
    }
}

fn at(text: &str) -> Timestamp {
    text.parse().unwrap()
}

fn quote(as_of: &str, fetched_at: &str) -> Quote {
    Quote {
        price: 1.0,
        currency: Some(Currency::Inr),
        base: None,
        open: None,
        high: None,
        low: None,
        volume: None,
        source: SourceId::Upstox,
        as_of: Some(at(as_of)),
        daily: false,
        fetched_at: at(fetched_at),
    }
}

fn limited(secs: u64) -> Error {
    Error::RateLimited {
        retry_in: Duration::from_secs(secs),
    }
}

#[tokio::test(start_paused = true)]
async fn each_instrument_gets_its_own_answer() {
    let (source, calls) = fake([]);
    let mut other = instrument("x");
    other.ids.clear();
    let list = [
        instrument("a"),
        other,
        instrument("missing"),
        instrument("b"),
    ];
    let readings = Feed::new(source).refresh(&list).await;
    let errors: Vec<_> = readings.iter().map(|r| r.error.clone()).collect();
    assert_eq!(
        errors,
        [None, Some(Error::NotCovered), Some(Error::NoData), None]
    );
    assert_eq!(calls.load(SeqCst), 2);
}

#[tokio::test(start_paused = true)]
async fn failure_keeps_the_last_quote_and_its_time() {
    let (source, _) = fake([None, Some(Error::Unreachable)]);
    let mut feed = Feed::new(source);
    let list = [instrument("a")];
    let first = feed.refresh(&list).await;
    let second = feed.refresh(&list).await;
    assert_eq!(second[0].quote, first[0].quote);
    assert_eq!(second[0].error, Some(Error::Unreachable));
}

#[tokio::test(start_paused = true)]
async fn backs_off_when_the_source_says_stop() {
    let (source, calls) = fake([Some(limited(0)), Some(limited(0)), Some(limited(60))]);
    let mut feed = Feed::new(source);
    let list = [instrument("a"), instrument("b"), instrument("c")];

    let readings = feed.refresh(&list).await;
    assert!(readings.iter().all(|r| r.error == Some(limited(2))));
    feed.refresh(&list).await;
    assert_eq!(calls.load(SeqCst), 1);

    advance(Duration::from_secs(2)).await;
    assert_eq!(feed.refresh(&list).await[0].error, Some(limited(4)));
    advance(Duration::from_secs(4)).await;
    assert_eq!(feed.refresh(&list).await[0].error, Some(limited(60)));
    advance(Duration::from_secs(60)).await;
    assert_eq!(feed.refresh(&list).await[0].error, None);
}

#[tokio::test(start_paused = true)]
async fn expired_login_is_not_retried_until_renewed() {
    let (source, calls) = fake([Some(Error::LoginNeeded)]);
    let mut feed = Feed::new(source);
    let list = [instrument("a")];
    feed.refresh(&list).await;
    assert_eq!(feed.refresh(&list).await[0].error, Some(Error::LoginNeeded));
    assert_eq!(calls.load(SeqCst), 1);
    feed.renew(fake([]).0);
    assert_eq!(feed.refresh(&list).await[0].error, None);
}

#[tokio::test(start_paused = true)]
async fn limiter_waits_briefly_then_refuses() {
    const WINDOWS: &[(usize, Duration)] =
        &[(1, Duration::from_secs(1)), (3, Duration::from_secs(60))];
    let mut limiter = Limiter::new(WINDOWS);
    let start = Instant::now();
    for _ in 0..3 {
        limiter.acquire().await.unwrap();
    }
    assert_eq!(start.elapsed(), Duration::from_secs(2));
    assert_eq!(limiter.acquire().await, Err(Duration::from_secs(58)));
}

#[test]
fn freshness_follows_the_market() {
    // 2026-12-29 is a Tuesday. NSE trades 03:45 to 10:00 UTC.
    let check = |as_of, fetched, now| quote(as_of, fetched).freshness(Market::India, at(now));
    let open = "2026-12-29T05:30:00Z";
    assert_eq!(check(open, open, "2026-12-29T05:31:00Z"), Freshness::Live);
    assert_eq!(check(open, open, "2026-12-29T05:33:00Z"), Freshness::Stale);
    assert_eq!(
        check(open, "2026-12-29T05:50:00Z", "2026-12-29T05:50:10Z"),
        Freshness::Stale
    );
    assert_eq!(check(open, open, "2026-12-29T12:00:00Z"), Freshness::Stale);

    let last = "2026-12-29T09:59:00Z";
    let after = "2026-12-29T10:05:00Z";
    assert_eq!(check(last, after, after), Freshness::Closed);
    assert_eq!(
        check(last, after, "2026-12-30T02:00:00Z"),
        Freshness::Closed
    );
    assert_eq!(check(last, after, "2026-12-30T04:00:00Z"), Freshness::Stale);

    // Republic Day 2027 is a Tuesday.
    let monday = "2027-01-25T09:59:00Z";
    let evening = "2027-01-25T11:00:00Z";
    assert_eq!(
        check(monday, evening, "2027-01-26T06:00:00Z"),
        Freshness::Closed
    );

    let mut silent = quote(open, open);
    silent.as_of = None;
    assert_eq!(
        silent.freshness(Market::India, at(open)),
        Freshness::Unknown
    );
}

#[test]
fn crypto_never_closes_and_metals_close_at_the_weekend() {
    let check = |market, source, as_of, now| {
        let mut q = quote(as_of, as_of);
        q.source = source;
        q.freshness(market, at(now))
    };
    let sunday = "2027-01-03T10:00:00Z";
    let coin = |now| check(Market::Crypto, SourceId::CoinGecko, sunday, now);
    assert_eq!(coin("2027-01-03T10:10:00Z"), Freshness::Live);
    assert_eq!(coin("2027-01-03T10:20:00Z"), Freshness::Stale);

    // Metals trade from Sunday 23:00 to Friday 22:00 UTC in winter.
    let gold = |as_of, now| check(Market::Metals, SourceId::MetalCharts, as_of, now);
    let friday = "2027-01-08T21:59:00Z";
    assert_eq!(gold(friday, "2027-01-08T21:59:30Z"), Freshness::Live);
    assert_eq!(gold(friday, "2027-01-09T12:00:00Z"), Freshness::Stale);
    let mut fetched_late = quote(friday, "2027-01-09T12:00:00Z");
    fetched_late.source = SourceId::MetalCharts;
    assert_eq!(
        fetched_late.freshness(Market::Metals, at("2027-01-10T12:00:00Z")),
        Freshness::Closed
    );
    let reopened = "2027-01-10T23:01:00Z";
    assert_eq!(gold(reopened, reopened), Freshness::Live);
}

#[test]
fn values_without_fixed_hours_are_live_or_the_latest() {
    let mut q = quote("2026-12-31T17:00:00Z", "2026-12-31T17:10:00Z");
    q.source = SourceId::UpstoxOpen;
    let check = |q: &Quote, now| q.freshness(Market::Published, at(now));
    assert_eq!(check(&q, "2026-12-31T17:11:00Z"), Freshness::Live);
    q.fetched_at = at("2026-12-31T20:00:00Z");
    assert_eq!(check(&q, "2026-12-31T20:01:00Z"), Freshness::Latest);
    assert_eq!(check(&q, "2026-12-31T20:05:00Z"), Freshness::Stale);
    q.daily = true;
    q.as_of = Some(at("2026-12-31T00:00:00Z"));
    assert_eq!(check(&q, "2026-12-31T00:05:00Z"), Freshness::Stale);
    q.fetched_at = at("2026-12-31T00:04:00Z");
    assert_eq!(check(&q, "2026-12-31T00:05:00Z"), Freshness::Latest);
}
