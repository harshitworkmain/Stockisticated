//! Sources that publish one value a day: currency rates, fund values and bond yields.

use std::{
    collections::HashMap,
    sync::LazyLock,
    time::{Duration, Instant},
};

use async_trait::async_trait;
use jiff::{
    Timestamp, ToSpan,
    civil::{Date, Weekday},
    tz::TimeZone,
};
use reqwest::Client;
use serde::Deserialize;
use tokio::sync::Mutex;

use super::{PriceSource, SourceId, check, each, start_of};
use crate::{Candle, Currency, Error, Quote};

const LIMITS: &[(usize, Duration)] = &[(5, Duration::from_secs(1)), (30, Duration::from_secs(60))];

const KEEP_TABLE: Duration = Duration::from_secs(3540);

type Tables = HashMap<(String, i16), (Instant, String)>;
/// Every yield is in the same table, and each yield's history asks for it too.
static TABLES: LazyLock<Mutex<Tables>> = LazyLock::new(Mutex::default);

pub struct Published {
    http: Client,
    base: String,
    id: SourceId,
}

impl Published {
    pub fn frankfurter(http: Client) -> Self {
        Self::with_base(http, SourceId::Frankfurter, "https://api.frankfurter.dev")
    }

    pub fn mfapi(http: Client) -> Self {
        Self::with_base(http, SourceId::MfApi, "https://api.mfapi.in")
    }

    pub fn treasury(http: Client) -> Self {
        Self::with_base(http, SourceId::Treasury, "https://home.treasury.gov")
    }

    pub fn ecb(http: Client) -> Self {
        Self::with_base(http, SourceId::Ecb, "https://data-api.ecb.europa.eu")
    }

    pub fn with_base(http: Client, id: SourceId, base: &str) -> Self {
        Self {
            http,
            base: base.to_owned(),
            id,
        }
    }

    /// Daily values of the last `days` days, oldest first.
    pub async fn days(&self, id: &str, days: i32) -> Result<Vec<Candle>, Error> {
        let to = today();
        let from = to.saturating_sub(days.days());
        match self.id {
            SourceId::Frankfurter => self.rates(id, from).await,
            SourceId::MfApi => self.fund(id, from, to).await,
            SourceId::Treasury => {
                let tables = self.treasury_tables(from, to).await?;
                Ok(treasury_yields(&tables, id, from))
            }
            SourceId::Ecb => {
                let table = self.ecb_table(&[id], days * 5 / 7 + 1).await?;
                Ok(ecb_yields(&table, id))
            }
            _ => Err(Error::NotCovered),
        }
    }

    async fn rates(&self, code: &str, from: Date) -> Result<Vec<Candle>, Error> {
        let response = self
            .http
            .get(format!("{}/v2/rates", self.base))
            .query(&[
                ("base", code),
                ("quotes", if is_metal(code) { "USD" } else { "INR" }),
                ("from", &from.to_string()),
            ])
            .send()
            .await?;
        let rates: Vec<Rate> = check(response)?.json().await?;
        Ok(rates
            .into_iter()
            // Weekend rows repeat Friday's, which would make a usual day look smaller than it is.
            .filter(|r| !matches!(r.date.weekday(), Weekday::Saturday | Weekday::Sunday))
            .map(|r| Candle::close(r.date, r.rate))
            .collect())
    }

    async fn fund(&self, code: &str, from: Date, to: Date) -> Result<Vec<Candle>, Error> {
        let response = self
            .http
            .get(format!("{}/mf/{code}", self.base))
            .query(&[("startDate", from.to_string()), ("endDate", to.to_string())])
            .send()
            .await?;
        let fund: Fund = check(response)?.json().await?;
        Ok(fund
            .data
            .into_iter()
            .rev()
            .filter_map(|day| {
                let date = Date::strptime("%d-%m-%Y", &day.date).ok()?;
                let value: f64 = day.nav.parse().ok()?;
                (value > 0.0).then(|| Candle::close(date, value))
            })
            .collect())
    }

    /// One table per calendar year, so early January needs last year's too.
    async fn treasury_tables(&self, from: Date, to: Date) -> Result<Vec<String>, Error> {
        let mut tables = Vec::new();
        for year in from.year()..=to.year() {
            let key = (self.base.clone(), year);
            let mut kept = TABLES.lock().await;
            if let Some((at, table)) = kept.get(&key)
                && at.elapsed() < KEEP_TABLE
            {
                tables.push(table.clone());
                continue;
            }
            let response = self
                .http
                .get(format!(
                    "{}/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{year}/all\
                     ?type=daily_treasury_yield_curve&field_tdr_date_value={year}&page&_format=csv",
                    self.base
                ))
                .send()
                .await?;
            let table = match check(response) {
                Ok(response) => response.text().await?,
                // A new year has no table until its first trading day.
                Err(Error::NoData) => String::new(),
                Err(e) => return Err(e),
            };
            kept.insert(key, (Instant::now(), table.clone()));
            tables.push(table);
        }
        Ok(tables)
    }

    async fn ecb_table(&self, ids: &[&str], count: i32) -> Result<String, Error> {
        let series: Vec<_> = ids.iter().map(|id| ecb_series(id)).collect();
        let response = self
            .http
            .get(format!(
                "{}/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.{}\
                 ?lastNObservations={count}&format=csvdata&detail=dataonly",
                self.base,
                series.join("+")
            ))
            .send()
            .await?;
        Ok(check(response)?.text().await?)
    }

    fn latest(&self, id: &str, days: &[Candle]) -> Option<Quote> {
        let last = days.last()?;
        let currency = match self.id {
            SourceId::Frankfurter if is_metal(id) => Some(Currency::Usd),
            SourceId::Frankfurter | SourceId::MfApi => Some(Currency::Inr),
            _ => None,
        };
        Some(Quote {
            base: days.len().checked_sub(2).map(|i| days[i].close),
            as_of: start_of(last.date),
            daily: true,
            ..Quote::new(last.close, currency, self.id)
        })
    }
}

#[async_trait]
impl PriceSource for Published {
    fn id(&self) -> SourceId {
        self.id
    }

    fn batch_size(&self) -> usize {
        10
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        let found = |days: &dyn Fn(&str) -> Vec<Candle>| {
            ids.iter()
                .filter_map(|id| Some(((*id).to_owned(), self.latest(id, &days(id))?)))
                .collect()
        };
        match self.id {
            SourceId::Treasury => {
                let to = today();
                let from = to.saturating_sub(21.days());
                let tables = self.treasury_tables(from, to).await?;
                Ok(found(&|id| treasury_yields(&tables, id, from)))
            }
            SourceId::Ecb => {
                let table = self.ecb_table(ids, 2).await?;
                Ok(found(&|id| ecb_yields(&table, id)))
            }
            _ => {
                each(ids, |id| async move {
                    Ok(self.latest(&id, &self.days(&id, 21).await?))
                })
                .await
            }
        }
    }
}

/// Metals are priced in dollars an ounce, currencies in rupees.
fn is_metal(code: &str) -> bool {
    matches!(code, "XAU" | "XAG")
}

fn today() -> Date {
    Timestamp::now().to_zoned_datetime(TimeZone::UTC).date()
}

fn treasury_yields(tables: &[String], id: &str, from: Date) -> Vec<Candle> {
    let column = match id {
        "US3M" => "3 Mo",
        "US2Y" => "2 Yr",
        "US5Y" => "5 Yr",
        "US10Y" => "10 Yr",
        "US30Y" => "30 Yr",
        _ => return Vec::new(),
    };
    let cells = |line: &str| -> Vec<String> {
        line.split(',')
            .map(|c| c.trim_matches('"').to_owned())
            .collect()
    };
    let mut days = Vec::new();
    for table in tables {
        let mut lines = table.lines();
        let Some(at) = lines
            .next()
            .and_then(|head| cells(head).iter().position(|c| c == column))
        else {
            continue;
        };
        let rows: Vec<_> = lines.map(cells).collect();
        days.extend(rows.iter().rev().filter_map(|row| {
            let date = Date::strptime("%m/%d/%Y", &row[0]).ok()?;
            (date >= from).then_some(Candle::close(date, row.get(at)?.parse().ok()?))
        }));
    }
    days
}

fn ecb_series(id: &str) -> String {
    format!("SR_{}", id.trim_start_matches("EU"))
}

fn ecb_yields(table: &str, id: &str) -> Vec<Candle> {
    let series = ecb_series(id);
    table
        .lines()
        .filter_map(|line| {
            let row: Vec<_> = line.split(',').collect();
            (row.get(7)? == &series).then(|| {
                Some(Candle::close(
                    row[8].parse().ok()?,
                    row.get(9)?.parse().ok()?,
                ))
            })?
        })
        .collect()
}

#[derive(Deserialize)]
struct Rate {
    date: Date,
    rate: f64,
}

#[derive(Deserialize)]
struct Fund {
    data: Vec<FundDay>,
}

#[derive(Deserialize)]
struct FundDay {
    date: String,
    nav: String,
}
