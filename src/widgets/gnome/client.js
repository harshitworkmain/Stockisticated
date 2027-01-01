import GLib from 'gi://GLib';
import Secret from 'gi://Secret';
import Soup from 'gi://Soup';

const SCHEMA = new Secret.Schema('org.gnome.shell.extensions.stockisticated', Secret.SchemaFlags.NONE, {
  name: Secret.SchemaAttributeType.STRING,
});

export const SECRETS = ['upstox', 'coingecko', 'alpaca_id', 'alpaca_secret', 'sync'];

export function readSecret(name, cancellable = null) {
  return new Promise((resolve) => {
    Secret.password_lookup(SCHEMA, { name }, cancellable, (_, result) => {
      try {
        resolve(Secret.password_lookup_finish(result));
      } catch {
        resolve(null);
      }
    });
  });
}

export function writeSecret(name, value) {
  return new Promise((resolve, reject) => {
    const done = (finish) => (_, result) => {
      try {
        resolve(finish(result));
      } catch (error) {
        reject(error);
      }
    };
    if (value) {
      Secret.password_store(
        SCHEMA, { name }, Secret.COLLECTION_DEFAULT, `Stockisticated: ${name}`, value, null,
        done(Secret.password_store_finish),
      );
    } else {
      Secret.password_clear(SCHEMA, { name }, null, done(Secret.password_clear_finish));
    }
  });
}

export const get = (session, url, headers = {}, text = false, cancellable = null) =>
  send(session, 'GET', url, headers, null, text, cancellable);

export function send(session, method, url, headers, content = null, text = false, cancellable = null) {
  return new Promise((resolve, reject) => {
    const message = Soup.Message.new(method, url);
    if (content) message.set_request_body_from_bytes('application/json', new GLib.Bytes(new TextEncoder().encode(content)));
    for (const [name, value] of Object.entries(headers)) message.request_headers.replace(name, value);
    session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancellable, (_, result) => {
      try {
        const body = new TextDecoder().decode(session.send_and_read_finish(result).get_data());
        const status = message.get_status();
        resolve({ status, body: status !== 200 && status !== 409 ? null : text ? body : JSON.parse(body) });
      } catch (error) {
        reject(error);
      }
    });
  });
}
