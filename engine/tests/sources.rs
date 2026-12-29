use std::{io::Write, time::Duration};

use flate2::{Compression, write::GzEncoder};
use serde_json::json;
use stockisticated_engine::{
    Currency, Error, PriceSource, Segment, SourceId, catalogue,
    sources::{AngelOne, CoinGecko, MetalCharts, Upstox, http_client},
};
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{body_json, header, method, path, query_param},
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
            Some("NFO:36708")
        ]
    );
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
    assert_eq!((btc.price, btc.currency), (4400000.0, Currency::Inr));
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
        MetalCharts::with_base(http_client(), &server.uri())
            .fetch(&["XAU"])
            .await
    };
    let quotes = gold(GOLD.into()).await.unwrap();
    assert_eq!(quotes["XAU"].price, 3547.48306);
    assert_eq!(
        quotes["XAU"].as_of,
        Some("2026-12-29T18:44:48.4Z".parse().unwrap())
    );
    let grams = gold(GOLD.replace("toz", "g")).await;
    assert!(matches!(grams, Err(Error::Failed(_))));
}
