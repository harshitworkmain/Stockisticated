use std::{io::Write, time::Duration};

use flate2::{Compression, write::GzEncoder};
use serde_json::json;
use stockisticated_engine::{
    Currency, Error, Freshness, Market, PriceSource, Quote, Segment, SourceId, catalogue,
    sources::{
        Alpaca, AngelOne, CoinGecko, CoinPaprika, MetalCharts, Published, Upstox, UpstoxOpen,
        http_client,
    },
};
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{body_json, header, method, path, path_regex, query_param},
};

const UPSTOX: &str = include_str!("samples/upstox_quotes.json");
const GOLD: &str = include_str!("samples/metalcharts_gold.json");
const COINS: &str = include_str!("samples/coingecko_prices.json");
const ANGEL_ONE: &str = include_str!("samples/angel_one_quotes.json");

async fn upstox(response: ResponseTemplate) -> Result<usize, Error> {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(response)
        .mount(&server)
        .await;
    let source = Upstox::with_base(http_client(), "token".into(), &server.uri());
    source.fetch(&["NSE_EQ|X"]).await.map(|q| q.len())
}

async fn angel_one(server: &MockServer) -> AngelOne {
    Mock::given(path("/rest/auth/angelbroking/user/v1/loginByPassword"))
        .and(header("X-PrivateKey", "key"))
        .and(body_json(
            json!({"clientcode": "C1", "password": "1234", "totp": "654321"}),
        ))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "status": true, "message": "SUCCESS", "errorcode": "",
            "data": {"jwtToken": "Bearer jwt", "refreshToken": "r", "feedToken": "f"}
        })))
        .mount(server)
        .await;
    AngelOne::login(
        http_client(),
        &server.uri(),
        "key".into(),
        "C1",
        &"1234".into(),
        "654321",
    )
    .await
    .unwrap()
}

async fn angel_one_error(response: ResponseTemplate) -> Error {
    let server = MockServer::start().await;
    let source = angel_one(&server).await;
    Mock::given(path("/rest/secure/angelbroking/market/v1/quote/"))
        .respond_with(response)
        .mount(&server)
        .await;
    source.fetch(&["NSE:3045"]).await.unwrap_err()
}

#[tokio::test]
async fn upstox_quotes() {
    let server = MockServer::start().await;
    Mock::given(path("/v3/market-quote/quotes"))
        .and(query_param(
            "instrument_key",
            "NSE_EQ|INE062A01020,NSE_INDEX|Nifty 50",
        ))
        .and(header("Authorization", "Bearer token"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(UPSTOX, "application/json"))
        .mount(&server)
        .await;
    let quotes = Upstox::with_base(http_client(), "token".into(), &server.uri())
        .fetch(&["NSE_EQ|INE062A01020", "NSE_INDEX|Nifty 50"])
        .await
        .unwrap();

    let sbin = &quotes["NSE_EQ|INE062A01020"];
    assert_eq!(sbin.price, 810.5);
    assert_eq!(sbin.change(), Some(10.5));
    assert_eq!(sbin.change_percent(), Some(1.3125));
    assert_eq!(sbin.as_of.unwrap().as_millisecond(), 1798522200000);

    let nifty = &quotes["NSE_INDEX|Nifty 50"];
    assert_eq!(nifty.price, 26010.2);
    assert_eq!(
        (nifty.as_of, nifty.open, nifty.change()),
        (None, None, None)
    );
}

#[tokio::test]
async fn upstox_indices_are_measured_from_their_daily_prices() {
    let server = MockServer::start().await;
    let quote = json!({"data": {"x": {"instrument_token": "NSE_INDEX|Nifty 50", "last_price": 102.0,
                                      "last_trade_time": "1798711200000"}}});
    Mock::given(path("/v3/market-quote/quotes"))
        .respond_with(ResponseTemplate::new(200).set_body_json(quote))
        .mount(&server)
        .await;
    let days = json!({"data": {"candles": [["2026-12-31T00:00:00+05:30", 1, 1, 1, 102.0, 0, 0],
                                           ["2026-12-30T00:00:00+05:30", 1, 1, 1, 100.0, 0, 0]]}});
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_json(days))
        .mount(&server)
        .await;
    let source = Upstox::with_base(http_client(), "token".into(), &server.uri());
    let quotes = source.fetch(&["NSE_INDEX|Nifty 50"]).await.unwrap();
    assert_eq!(quotes["NSE_INDEX|Nifty 50"].base, Some(100.0));
}

#[tokio::test]
async fn upstox_errors() {
    assert_eq!(
        upstox(ResponseTemplate::new(401)).await,
        Err(Error::LoginNeeded)
    );
    assert_eq!(
        upstox(ResponseTemplate::new(403)).await,
        Err(Error::NoPermission)
    );
    assert_eq!(
        upstox(ResponseTemplate::new(429).insert_header("Retry-After", "7")).await,
        Err(Error::RateLimited {
            retry_in: Duration::from_secs(7)
        })
    );
    assert!(matches!(
        upstox(ResponseTemplate::new(500)).await,
        Err(Error::Failed(_))
    ));
    assert!(matches!(
        upstox(ResponseTemplate::new(200).set_body_string("<html>")).await,
        Err(Error::Failed(_))
    ));
    let nowhere = Upstox::with_base(http_client(), "token".into(), "http://127.0.0.1:1");
    assert_eq!(
        nowhere.fetch(&["NSE_EQ|X"]).await.unwrap_err(),
        Error::Unreachable
    );
}

#[tokio::test]
async fn angel_one_quotes() {
    let server = MockServer::start().await;
    let source = angel_one(&server).await;
    Mock::given(path("/rest/secure/angelbroking/market/v1/quote/"))
        .and(header("Authorization", "Bearer jwt"))
        .and(body_json(json!({
            "mode": "FULL",
            "exchangeTokens": {"NSE": ["3045"], "BSE": ["99919000"]}
        })))
        .respond_with(ResponseTemplate::new(200).set_body_raw(ANGEL_ONE, "application/json"))
        .mount(&server)
        .await;
    let quotes = source.fetch(&["NSE:3045", "BSE:99919000"]).await.unwrap();

    assert_eq!(quotes.len(), 1);
    let sbin = &quotes["NSE:3045"];
    assert_eq!((sbin.price, sbin.base), (568.2, Some(567.4)));
    assert_eq!(sbin.as_of, Some("2023-06-21T05:16:10Z".parse().unwrap()));
}

#[tokio::test]
async fn angel_one_errors() {
    let expired =
        json!({"success": false, "message": "Invalid Token", "errorCode": "AG8001", "data": ""});
    assert_eq!(
        angel_one_error(ResponseTemplate::new(200).set_body_json(expired)).await,
        Error::LoginNeeded
    );
    let busy = "Access denied because of exceeding access rate";
    assert!(matches!(
        angel_one_error(ResponseTemplate::new(403).set_body_string(busy)).await,
        Error::RateLimited { .. }
    ));
    assert_eq!(
        angel_one_error(ResponseTemplate::new(403).set_body_string("no")).await,
        Error::NoPermission
    );
    let other =
        json!({"status": false, "message": "Something", "errorcode": "AB1004", "data": null});
    assert_eq!(
        angel_one_error(ResponseTemplate::new(200).set_body_json(other)).await,
        Error::Failed("Something (AB1004)".into())
    );
}

#[test]
fn catalogue_links_both_brokers() {
    let rows = json!([
        {"segment": "NSE_EQ", "name": "STATE BANK OF INDIA", "isin": "INE062A01020",
         "instrument_key": "NSE_EQ|INE062A01020", "exchange_token": "3045", "trading_symbol": "SBIN"},
        {"segment": "NSE_INDEX", "name": "Nifty 50",
         "instrument_key": "NSE_INDEX|Nifty 50", "exchange_token": "26000", "trading_symbol": "NIFTY"},
        {"segment": "BSE_INDEX", "name": "AUTO",
         "instrument_key": "BSE_INDEX|AUTO", "exchange_token": "13", "trading_symbol": "AUTO"},
        {"segment": "NSE_FO", "name": "VODAFONE IDEA LIMITED",
         "instrument_key": "NSE_FO|36708", "exchange_token": "36708", "trading_symbol": "IDEA 22 CE 25 JAN 24"},
        {"segment": "NSE_EQ", "name": "GOI LOAN 8.83% 2041", "isin": "IN0020110063", "instrument_type": "GS",
         "instrument_key": "NSE_EQ|IN0020110063", "exchange_token": "1", "trading_symbol": "883GS2041"},
        {"segment": "MCX_FO", "name": "COPPER", "instrument_type": "FUT", "expiry": 1801247399000_i64,
         "instrument_key": "MCX_FO|1", "exchange_token": "1", "trading_symbol": "COPPER FUT 29 JAN 27"},
        {"segment": "NCD_FO", "instrument_key": "NCD_FO|1", "exchange_token": "1", "trading_symbol": "USDINR"}
    ]);
    let mut gz = GzEncoder::new(Vec::new(), Compression::fast());
    gz.write_all(rows.to_string().as_bytes()).unwrap();
    let list = catalogue::parse(&gz.finish().unwrap()).unwrap();

    let angel: Vec<_> = list.iter().map(|i| i.id(SourceId::AngelOne)).collect();
    assert_eq!(
        angel,
        [
            Some("NSE:3045"),
            Some("NSE:99926000"),
            None,
            Some("NFO:36708"),
            Some("NSE:1"),
            None
        ]
    );
    assert_eq!(
        (list[4].segment, list[5].segment),
        (Segment::Bond, Segment::Commodity)
    );
    assert_eq!(list[5].expiry, Some("2027-01-29".parse().unwrap()));
    assert_eq!(list[0].segment, Segment::NseEquity);
    assert_eq!(list[0].id(SourceId::Upstox), Some("NSE_EQ|INE062A01020"));
    assert!(catalogue::parse(b"nonsense").is_err());
}

#[tokio::test]
async fn coingecko_prices() {
    let server = MockServer::start().await;
    Mock::given(path("/api/v3/simple/price"))
        .and(header("x-cg-demo-api-key", "key"))
        .and(query_param("ids", "bitcoin,quiet"))
        .and(query_param("vs_currencies", "inr"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(COINS, "application/json"))
        .mount(&server)
        .await;
    let coins = CoinGecko::with_base(http_client(), "key".into(), Currency::Inr, &server.uri())
        .fetch(&["bitcoin", "quiet"])
        .await
        .unwrap();
    assert_eq!(coins.len(), 1);
    let btc = &coins["bitcoin"];
    assert_eq!((btc.price, btc.currency), (4400000.0, Some(Currency::Inr)));
    assert!((btc.base.unwrap() - 4000000.0).abs() < 0.01);
    assert_eq!(btc.as_of.unwrap().as_second(), 1798569900);
}

#[tokio::test]
async fn metalcharts_gold() {
    let gold = |body: String| async move {
        let server = MockServer::start().await;
        Mock::given(path("/v1/gold"))
            .respond_with(ResponseTemplate::new(200).set_body_raw(body, "application/json"))
            .mount(&server)
            .await;
        let rates = json!([{"date": "2026-12-30", "rate": 3500.0}]);
        Mock::given(path("/v2/rates"))
            .respond_with(ResponseTemplate::new(200).set_body_json(rates))
            .mount(&server)
            .await;
        MetalCharts::with_base(http_client(), &server.uri())
            .fetch(&["XAU"])
            .await
    };
    let quotes = gold(GOLD.into()).await.unwrap();
    assert_eq!(quotes["XAU"].price, 3547.48306);
    assert_eq!(quotes["XAU"].base, Some(3500.0));
    assert_eq!(
        quotes["XAU"].as_of,
        Some("2026-12-29T18:44:48.4Z".parse().unwrap())
    );
    let grams = gold(GOLD.replace("toz", "g")).await;
    assert!(matches!(grams, Err(Error::Failed(_))));
}

#[tokio::test]
async fn upstox_prices_without_a_login() {
    let server = MockServer::start().await;
    let candles =
        |rows| ResponseTemplate::new(200).set_body_json(json!({"data": {"candles": rows}}));
    Mock::given(path_regex(
        r"^/v3/historical-candle/intraday/MCX_FO(%7C|\|)1/minutes/1$",
    ))
    .respond_with(candles(json!([
        ["2026-12-31T11:01:00+05:30", 12.0, 12.0, 12.0, 12.0, 0, 0],
        ["2026-12-31T11:00:00+05:30", 11.0, 12.0, 11.0, 12.0, 7, 0],
        ["2026-12-31T09:00:00+05:30", 10.5, 11.0, 10.0, 11.0, 3, 0]
    ])))
    .mount(&server)
    .await;
    Mock::given(path_regex(
        r"^/v3/historical-candle/MCX_FO(%7C|\|)1/days/1/",
    ))
    .respond_with(candles(json!([
        ["2026-12-30T00:00:00+05:30", 2.0, 4.0, 1.0, 10.0, 10, 0],
        ["2026-12-29T00:00:00+05:30", 2.0, 2.0, 2.0, 2.0, 5, 0]
    ])))
    .mount(&server)
    .await;
    Mock::given(path_regex("expired"))
        .respond_with(ResponseTemplate::new(400))
        .mount(&server)
        .await;
    let quotes = UpstoxOpen::with_base(http_client(), &server.uri())
        .fetch(&["MCX_FO|1", "MCX_FO|expired"])
        .await
        .unwrap();
    assert_eq!(quotes.len(), 1);
    let copper = &quotes["MCX_FO|1"];
    assert_eq!((copper.price, copper.base), (12.0, Some(10.0)));
    assert_eq!(
        (copper.open, copper.high, copper.low, copper.volume),
        (Some(10.5), Some(12.0), Some(10.0), Some(10))
    );
    assert_eq!(copper.as_of, Some("2026-12-31T05:31:00Z".parse().unwrap()));
}

#[tokio::test]
async fn coinpaprika_prices() {
    let server = MockServer::start().await;
    Mock::given(path("/v1/tickers/btc-bitcoin"))
        .and(query_param("quotes", "INR"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "id": "btc-bitcoin", "last_updated": "2026-12-31T17:51:05Z",
            "quotes": {"INR": {"price": 101.0, "percent_change_24h": 1.0}}
        })))
        .mount(&server)
        .await;
    let coins = CoinPaprika::with_base(http_client(), Currency::Inr, &server.uri())
        .fetch(&["btc-bitcoin"])
        .await
        .unwrap();
    let btc = &coins["btc-bitcoin"];
    assert!((btc.base.unwrap() - 100.0).abs() < 1e-9);
    assert_eq!(btc.as_of, Some("2026-12-31T17:51:05Z".parse().unwrap()));
}

#[test]
fn fund_list_leaves_out_closed_schemes() {
    let body = br#"[{"schemeCode": 1, "schemeName": "Old Fund-Growth", "isinGrowth": null, "isinDivReinvestment": null},
        {"schemeCode": 2, "schemeName": "A Fund - Direct Plan - Growth", "isinGrowth": "INF1", "isinDivReinvestment": null}]"#;
    let list = catalogue::parse_funds(body).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(
        (list[0].symbol.as_str(), list[0].id(SourceId::MfApi)),
        ("A Fund", Some("2"))
    );
}

async fn published(id: SourceId, code: &str, body: ResponseTemplate) -> Quote {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(body)
        .mount(&server)
        .await;
    let source = Published::with_base(http_client(), id, &server.uri());
    source.fetch(&[code]).await.unwrap().remove(code).unwrap()
}

#[tokio::test]
async fn values_published_once_a_day() {
    let ok = || ResponseTemplate::new(200);
    let day = |q: &Quote| q.as_of.unwrap().to_string()[..10].to_owned();

    let rates = json!([{"date": "2026-12-30", "base": "EUR", "quote": "INR", "rate": 109.0},
                       {"date": "2026-12-31", "base": "EUR", "quote": "INR", "rate": 110.0}]);
    let euro = published(SourceId::Frankfurter, "EUR", ok().set_body_json(rates)).await;
    assert_eq!(
        (euro.price, euro.base, euro.daily),
        (110.0, Some(109.0), true)
    );
    assert_eq!(euro.currency, Some(Currency::Inr));
    let rates = json!([{"date": "2026-12-31", "rate": 70.0}, {"date": "2027-01-01", "rate": 71.0},
                       {"date": "2027-01-02", "rate": 71.0}]);
    let silver = published(SourceId::Frankfurter, "XAG", ok().set_body_json(rates)).await;
    assert_eq!(
        (silver.price, silver.base, silver.currency),
        (71.0, Some(70.0), Some(Currency::Usd))
    );
    assert_eq!(
        silver.freshness(Market::Metals, silver.fetched_at),
        Freshness::Latest
    );

    let values = json!({"data": [{"date": "30-12-2026", "nav": "95.5"}, {"date": "29-12-2026", "nav": "95.0"}]});
    let fund = published(SourceId::MfApi, "1", ok().set_body_json(values)).await;
    assert_eq!(
        (fund.price, fund.base, day(&fund)),
        (95.5, Some(95.0), "2026-12-30".into())
    );

    let now = jiff::Timestamp::now()
        .to_zoned_datetime(jiff::tz::TimeZone::UTC)
        .date();
    let today = now.strftime("%m/%d/%Y").to_string();
    let table = format!(
        "Date,\"3 Mo\",\"10 Yr\"\n{today},4.46,5.06\n01/01/{},4.4,5.07\n",
        now.year() - 1
    );
    let us = published(SourceId::Treasury, "US10Y", ok().set_body_string(table)).await;
    assert_eq!((us.price, us.currency), (5.06, None));

    let table = "KEY,FREQ\nk,B,U2,EUR,4F,G,S,SR_10Y,2026-12-29,3.3\nk,B,U2,EUR,4F,G,S,SR_10Y,2026-12-30,3.4\n";
    let euro = published(SourceId::Ecb, "EU10Y", ok().set_body_string(table)).await;
    assert_eq!((euro.price, euro.base), (3.4, Some(3.3)));
}

#[test]
fn us_list_keeps_shares_and_funds() {
    let nasdaq = b"Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares\n\
        AAPL|Apple Inc. - Common Stock|Q|N|N|40|N|N\n\
        AACIW|Armada Acquisition Corp. III - Warrant|G|N|N|100|N|N\n\
        AACOU|Abony Acquisition Corp. I - Units|G|N|N|100|N|N\n\
        ZXZZT|NASDAQ TEST STOCK|G|Y|N|100|N|N\n\
        File Creation Time: 1231202618:01|||||||";
    let other = b"ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol\n\
        BRK.B|Berkshire Hathaway Inc. New Common Stock|N|BRK.B|N|100|N|BRK.B\n\
        ABR$D|Arbor Realty Trust 6.375% Series D|N|ABRpD|N|100|N|ABR-D\n\
        PFF|iShares Preferred and Income Securities ETF|P|PFF|Y|100|N|PFF";
    let names = |body: &[u8]| -> Vec<_> {
        let list = catalogue::parse_us(body).unwrap();
        list.into_iter().map(|i| (i.symbol, i.name)).collect()
    };
    let row = |symbol: &str, name: &str| (symbol.to_owned(), name.to_owned());
    assert_eq!(names(nasdaq), [row("AAPL", "Apple Inc.")]);
    assert_eq!(
        names(other),
        [
            row("BRK.B", "Berkshire Hathaway Inc. New"),
            row("PFF", "iShares Preferred and Income Securities ETF")
        ]
    );
    assert!(catalogue::parse_us(b"<html>").is_err());
}

#[tokio::test]
async fn alpaca_reads_and_refuses() {
    let server = MockServer::start().await;
    let today = jiff::Timestamp::now();
    let days: Vec<_> = (1..12)
        .rev()
        .map(|back| {
            let t = today - jiff::SignedDuration::from_hours(24 * back);
            json!({"t": format!("{}T05:00:00Z", &t.to_string()[..10]), "o": 1, "h": 3, "l": 1, "c": 2, "v": 9, "n": 1, "vw": 2})
        })
        .collect();
    Mock::given(path("/v2/stocks/bars"))
        .and(header("APCA-API-KEY-ID", "id"))
        .and(header("APCA-API-SECRET-KEY", "secret"))
        .and(query_param("feed", "sip"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({"bars": {"AAPL": days}, "next_page_token": null})),
        )
        .mount(&server)
        .await;
    Mock::given(path("/v2/stocks/trades/latest"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"trades": {}})))
        .mount(&server)
        .await;
    let quotes = Alpaca::with_base(http_client(), "id:secret".into(), &server.uri())
        .fetch(&["AAPL", "GONE"])
        .await
        .unwrap();
    assert_eq!(quotes.len(), 1);
    assert_eq!(
        (quotes["AAPL"].price, quotes["AAPL"].currency),
        (2.0, Some(Currency::Usd))
    );

    let refusing = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(403))
        .mount(&refusing)
        .await;
    let refused = Alpaca::with_base(http_client(), "id:secret".into(), &refusing.uri())
        .fetch(&["AAPL"])
        .await;
    assert_eq!(refused.unwrap_err(), Error::LoginNeeded);
}
