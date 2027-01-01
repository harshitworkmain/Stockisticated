import { backend } from '../data/store';
import { KeysFile } from './KeysFile';
import { Source } from './Source';

export function Sources() {
  return (
    <section>
      <h3>Price sources</h3>
      <p className="lead">
        Everything here works without an account. Indian prices then arrive once a minute. Connect a source for faster ones, or for US shares.
        Your keys go only to that source, never to us.
        {!backend.desktop && ' This web version keeps them in this browser, so use it only on your own computer.'}
      </p>
      <KeysFile />
      <Source
        id="upstox" name="Upstox" gives="Indian prices twice a minute, for long lists"
        help="Create a free Analytics Token on Upstox’s Developer Apps page. It lasts a year and can’t place orders."
        link={['Open Upstox developer apps', 'https://account.upstox.com/developer/apps']}
        fields={[['key', 'Analytics Token']]}
      />
      {backend.desktop && (
        <Source
          id="angel_one" name="Angel One" gives="Indian prices twice a minute, from your broker account"
          help="Create a SmartAPI key, then sign in once. Angel One ends the session every night, so faster prices need your PIN and a new code each day. If you skip it, prices still arrive once a minute. We remember the key and client code on this computer, never the PIN."
          link={['Open SmartAPI', 'https://smartapi.angelone.in']}
          fields={[['api_key', 'API key'], ['client_code', 'Client code'], ['pin', 'PIN'], ['totp', 'Six-digit code from your authenticator app']]}
          hint="To get codes, turn on TOTP on the SmartAPI site and scan its QR code with an app such as Google Authenticator. The code changes every 30 seconds."
        />
      )}
      <Source
        id="alpaca" name="Alpaca" gives="US share prices once a minute"
        help="Create a free paper trading account at Alpaca, then generate its API keys. The secret is shown only once."
        link={['Open Alpaca', 'https://app.alpaca.markets']}
        fields={[['id', 'Key ID'], ['secret', 'Secret key']]}
        hint="Live prices are trades on one exchange, IEX. The day’s high, low and volume cover all US exchanges, 15 minutes later."
      />
      <Source
        id="coingecko" name="CoinGecko" gives="Crypto prices every five minutes instead of fifteen"
        help="Create a free Demo key on CoinGecko."
        link={['Open CoinGecko', 'https://www.coingecko.com/en/developers/dashboard']}
        fields={[['key', 'Demo key']]}
      />
    </section>
  );
}
