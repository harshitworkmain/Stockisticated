const make = (segment, symbol, name, ids, currency) => ({ segment, symbol, name, isin: null, ids, ...(currency && { currency }) });
const index = (symbol, name, id) => make('world_index', symbol, name, { upstox: `GLOBAL_INDEX|${id}` });
const money = (code, name) => make('currency', code, `${name} in rupees`, { frankfurter: code });
const coin = (symbol, name, coingecko, coinpaprika) => make('crypto', symbol, name, { coingecko, coinpaprika });
const us = (symbol, name) => make('yield', symbol, name, { treasury: symbol });
const euro = (symbol, name) => make('yield', symbol, name, { ecb: symbol });

const sector = (symbol, name, id) => make('nse_index', symbol, name, { upstox: `NSE_INDEX|${id}` });

export const GOLD = make('metal', 'XAU', 'Gold', { metalcharts: 'XAU' });

/** Instruments that have the same id every day, so they need no lookup. */
export const markets = [
  {
    name: 'India',
    instruments: [
      make('nse_index', 'NIFTY', 'Nifty 50', { upstox: 'NSE_INDEX|Nifty 50', angel_one: 'NSE:99926000' }),
      make('bse_index', 'SENSEX', 'Sensex', { upstox: 'BSE_INDEX|SENSEX', angel_one: 'BSE:99919000' }),
      make('nse_index', 'BANKNIFTY', 'Nifty Bank', { upstox: 'NSE_INDEX|Nifty Bank', angel_one: 'NSE:99926009' }),
      index('GIFT NIFTY', 'Nifty futures in GIFT City', 'SGX NIFTY'),
    ],
  },
  {
    name: 'Indian sectors',
    instruments: [
      sector('NIFTY AUTO', 'Cars and vehicles', 'Nifty Auto'),
      sector('NIFTY PVT BANK', 'Private banks', 'Nifty Pvt Bank'),
      sector('NIFTY PSU BANK', 'Government-owned banks', 'Nifty PSU Bank'),
      sector('NIFTY IT', 'Software and IT services', 'Nifty IT'),
      sector('NIFTY PHARMA', 'Medicines', 'Nifty Pharma'),
      sector('NIFTY FMCG', 'Food and household goods', 'Nifty FMCG'),
      sector('NIFTY CONSR DURBL', 'Appliances and jewellery', 'NIFTY CONSR DURBL'),
      sector('NIFTY METAL', 'Metals and mining', 'Nifty Metal'),
      sector('NIFTY ENERGY', 'Oil, gas and power', 'Nifty Energy'),
      sector('NIFTY CHEMICALS', 'Chemicals', 'Nifty Chemicals'),
      sector('NIFTY REALTY', 'Property', 'Nifty Realty'),
      sector('NIFTY MEDIA', 'Media', 'Nifty Media'),
    ],
  },
  {
    name: 'Indian company sizes',
    instruments: [
      sector('NIFTY MIDCAP 100', 'Middle-sized companies', 'NIFTY MIDCAP 100'),
      sector('NIFTY SMLCAP 100', 'Smaller companies', 'NIFTY SMLCAP 100'),
      sector('INDIA VIX', 'Swings expected in the Nifty 50', 'India VIX'),
    ],
  },
  {
    name: 'World',
    instruments: [
      index('S&P 500', 'United States, 500 large companies', '^GSPC'),
      index('US TECH 100', 'United States, technology companies', 'IXIX'),
      index('DOW', 'Dow Jones, United States', '^DJI'),
      index('DOW FUTURES', 'United States, before the market opens', 'DOW FUTURES'),
      index('FTSE 100', 'United Kingdom', '^FTSE'),
      index('DAX', 'Germany', '^GDAXI'),
      index('CAC 40', 'France', '^FCHI'),
      index('NIKKEI 225', 'Japan', '^N225'),
      index('HANG SENG', 'Hong Kong', '^HSI'),
    ],
  },
  {
    name: 'Commodities',
    instruments: [
      GOLD,
      make('metal', 'XAG', 'Silver', { frankfurter: 'XAG' }),
      make('world_commodity', 'BRENT', 'Brent crude oil', { upstox: 'GLOBAL_INDICATOR|BZUSD' }),
      make('world_commodity', 'WTI', 'US crude oil', { upstox: 'GLOBAL_INDICATOR|CLUSD' }),
    ],
  },
  {
    name: 'Currencies',
    instruments: [
      make('currency', 'USD', 'US dollar in rupees', { upstox: 'GLOBAL_INDICATOR|USDINR' }),
      money('EUR', 'Euro'), money('GBP', 'British pound'), money('AED', 'UAE dirham'), money('JPY', 'Japanese yen'),
      money('SGD', 'Singapore dollar'), money('SAR', 'Saudi riyal'), money('AUD', 'Australian dollar'),
      money('CAD', 'Canadian dollar'), money('CHF', 'Swiss franc'), money('CNY', 'Chinese yuan'),
    ],
  },
  {
    name: 'Crypto',
    instruments: [
      coin('BTC', 'Bitcoin', 'bitcoin', 'btc-bitcoin'),
      coin('ETH', 'Ethereum', 'ethereum', 'eth-ethereum'),
      coin('SOL', 'Solana', 'solana', 'sol-solana'),
      coin('XRP', 'XRP', 'ripple', 'xrp-xrp'),
      coin('BNB', 'BNB', 'binancecoin', 'bnb-binance-coin'),
    ],
  },
  {
    name: 'Government bond yields',
    instruments: [
      us('US3M', 'United States, 3 months'), us('US2Y', 'United States, 2 years'), us('US5Y', 'United States, 5 years'),
      us('US10Y', 'United States, 10 years'), us('US30Y', 'United States, 30 years'),
      euro('EU2Y', 'Euro area top-rated, 2 years'), euro('EU5Y', 'Euro area top-rated, 5 years'),
      euro('EU10Y', 'Euro area top-rated, 10 years'), euro('EU30Y', 'Euro area top-rated, 30 years'),
    ],
  },
];

/** What the search box can be narrowed to. */
export const kinds = {
  stocks: ['nse_equity', 'bse_equity', 'us_equity', 'nse_index', 'bse_index', 'world_index'],
  funds: ['fund'],
  crypto: ['crypto'],
  commodities: ['commodity', 'metal', 'world_commodity'],
  fno: ['nse_derivative', 'bse_derivative'],
  bonds: ['bond', 'yield'],
  currencies: ['currency'],
};

export function findMarkets(query, kind = null) {
  const text = query.trim().toUpperCase();
  if (!text) return [];
  const all = [].concat(...markets.map((group) => group.instruments));
  return all.filter(({ segment, symbol, name }) =>
    (!kind || kinds[kind].includes(segment)) && (symbol.startsWith(text) || name.toUpperCase().includes(text)));
}
