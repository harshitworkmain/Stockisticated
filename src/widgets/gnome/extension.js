import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { get, readSecret, SECRETS, send } from './client.js';
import {
  changeOf, errorText, formatMove, formatPrice, freshness, freshnessText, instrumentKey, nextRead, pickSource, readQuotes, sources,
  syncList, whenText,
} from './core/index.js';

const TICK_SECONDS = 5;
const SYNC_MS = 60_000;

const tone = (change) => (change === null || Math.abs(change) < 0.005 ? '' : change < 0 ? 'stockisticated-down' : 'stockisticated-up');

// GNOME 48 renamed the box's own direction property; its layout manager has the same one in every version.
function column(props = {}) {
  const box = new St.BoxLayout(props);
  box.layout_manager.orientation = Clutter.Orientation.VERTICAL;
  return box;
}

export default class Stockisticated extends Extension {
  enable() {
    this._settings = this.getSettings();
    this._session = new Soup.Session({ timeout: 15, user_agent: 'Stockisticated/0.3' });
    this._cancellable = new Gio.Cancellable();
    this._readings = {};
    this._due = {};
    this._keys = {};
    this._syncDue = 0;

    this._turn = 0;
    this._addButton();
    this._settings.connectObject(
      'changed::watchlist', () => this._reload(),
      'changed::panel-count', () => this._drawPanel(),
      'changed::panel-price', () => this._drawPanel(),
      'changed::panel-seconds', () => this._startTurning(),
      'changed::panel-position', () => {
        this._addButton();
        this._draw();
      },
      'changed::secrets-changed', () => this._loadSecrets(),
      this,
    );
    this._reload();
    this._startTurning();
    this._loadSecrets();
    this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TICK_SECONDS, () => {
      this._tick();
      return GLib.SOURCE_CONTINUE;
    });
  }

  _addButton() {
    this._button?.destroy();
    this._button = new PanelMenu.Button(0.5, this.metadata.name);
    this._panel = new St.BoxLayout({ style_class: 'stockisticated-panel' });
    this._button.add_child(this._panel);
    this._list = new PopupMenu.PopupMenuSection();
    this._button.menu.addMenuItem(this._list);
    this._button.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    this._button.menu.addAction('Settings', () => this.openPreferences());
    this._button.menu.connectObject('open-state-changed', () => this._draw(), this);
    Main.panel.addToStatusArea(this.uuid, this._button, 0, this._settings.get_string('panel-position'));
  }

  disable() {
    GLib.Source.remove(this._timer);
    this._timer = null;
    if (this._turnTimer) GLib.Source.remove(this._turnTimer);
    this._turnTimer = null;
    this._cancellable.cancel();
    this._cancellable = null;
    this._session.abort();
    this._session = null;
    this._settings.disconnectObject(this);
    this._settings = null;
    this._button.destroy();
    this._button = null;
    this._panel = null;
    this._list = null;
    this._instruments = null;
    this._readings = null;
    this._keys = null;
  }

  async _loadSecrets() {
    const cancellable = this._cancellable;
    const values = await Promise.all(SECRETS.map((name) => readSecret(name, cancellable)));
    if (cancellable.is_cancelled()) return;
    const { alpaca_id: id, alpaca_secret: secret, ...keys } = Object.fromEntries(SECRETS.map((name, i) => [name, values[i]]));
    this._keys = { ...keys, alpaca: id && secret ? `${id}:${secret}` : null };
    this._readings = {};
    this._due = {};
    this._syncDue = 0;
    this._tick();
  }

  _reload() {
    try {
      this._instruments = JSON.parse(this._settings.get_string('watchlist'));
    } catch {
      this._instruments = [];
    }
    this._draw();
  }

  async _tick() {
    if (this._busy) return;
    this._busy = true;
    const cancellable = this._cancellable;
    const fetch = (url, headers, text) => get(this._session, url, headers, text, cancellable);
    try {
      await this._sync(cancellable);
      if (cancellable.is_cancelled()) return;
      const now = Date.now();
      const wanted = this._instruments.filter((instrument) => {
        const source = pickSource(instrument, this._keys);
        return !(instrumentKey(instrument) in this._readings) || (this._due[source] ?? 0) <= now;
      });
      const byKey = new Map(wanted.map((instrument) => [instrumentKey(instrument), instrument]));
      const onPart = (part) => {
        if (cancellable.is_cancelled()) return;
        for (const [key, { quote, error }] of Object.entries(part)) {
          const source = pickSource(byKey.get(key), this._keys);
          this._readings[key] = { quote: quote ?? this._readings[key]?.quote ?? null, error };
          if ((this._due[source] ?? 0) <= now) this._due[source] = nextRead(source, error, now);
        }
        this._draw();
      };
      await readQuotes(wanted, this._keys, fetch, { onPart });
    } finally {
      this._busy = false;
    }
  }

  async _sync(cancellable) {
    const list = this._settings.get_string('watchlist');
    const state = JSON.parse(this._settings.get_string('synced'));
    const changed = state && state.code === this._keys.sync && state.list !== list;
    if (!this._keys.sync || (Date.now() < this._syncDue && !changed)) return;
    this._syncDue = Date.now() + SYNC_MS;
    try {
      const next = await syncList(this._settings.get_string('server'), this._keys.sync, list, state, (method, url, headers, body) =>
        send(this._session, method, url, headers, body, false, cancellable));
      // A change made while waiting goes out with the next round.
      if (!next || cancellable.is_cancelled() || this._settings.get_string('watchlist') !== list) return;
      this._settings.set_string('synced', JSON.stringify(next.state));
      if (next.list !== list) this._settings.set_string('watchlist', next.list);
    } catch {
      // The last list stays until the server answers again.
    }
  }

  _describe(instrument) {
    const { quote = null, error = null } = this._readings[instrumentKey(instrument)] ?? {};
    if (!quote) return { quote, state: null, note: error ? errorText[error] : 'Loading' };
    const state = freshness(quote, instrument.segment, sources[quote.source].pollEvery);
    return { quote, state, note: `${freshnessText[state]}, ${whenText(quote)}` };
  }

  _drawPanel() {
    this._panel.destroy_all_children();
    const shown = Math.min(this._settings.get_uint('panel-count'), this._instruments.length);
    if (!shown) this._panel.add_child(new St.Label({ text: 'Stockisticated', y_align: Clutter.ActorAlign.CENTER }));
    for (let i = 0; i < shown; i++) {
      const instrument = this._instruments[(this._turn + i) % this._instruments.length];
      const { quote, state } = this._describe(instrument);
      const change = changeOf(quote, instrument.segment);
      const parts = [instrument.symbol];
      if (quote && this._settings.get_boolean('panel-price')) parts.push(formatPrice(quote.price, quote.currency, instrument.segment));
      if (change !== null) parts.push(formatMove(change, instrument.segment));
      this._panel.add_child(new St.Label({
        text: parts.join(' '), style_class: state === 'stale' ? 'stockisticated-stale' : tone(change), y_align: Clutter.ActorAlign.CENTER,
      }));
    }
  }

  _startTurning() {
    if (this._turnTimer) GLib.Source.remove(this._turnTimer);
    this._turnTimer = null;
    this._turn = 0;
    const seconds = this._settings.get_uint('panel-seconds');
    if (!seconds) return;
    this._turnTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
      const count = this._settings.get_uint('panel-count');
      if (this._instruments.length > count) {
        this._turn = (this._turn + count) % this._instruments.length;
        this._drawPanel();
      }
      return GLib.SOURCE_CONTINUE;
    });
  }

  _draw() {
    this._drawPanel();
    if (!this._button.menu.isOpen) return;

    this._list.removeAll();
    const credits = new Set();
    for (const instrument of this._instruments) {
      const { quote, state, note } = this._describe(instrument);
      const change = changeOf(quote, instrument.segment);
      const item = new PopupMenu.PopupBaseMenuItem({ activate: false, hover: false, can_focus: false });
      const left = column({ x_expand: true });
      left.add_child(new St.Label({ text: instrument.symbol, style_class: 'stockisticated-symbol' }));
      left.add_child(new St.Label({
        text: note, style_class: state === 'stale' ? 'stockisticated-note stockisticated-stale' : 'stockisticated-note',
      }));
      const right = column();
      right.add_child(new St.Label({ text: quote ? formatPrice(quote.price, quote.currency, instrument.segment) : '–', x_align: Clutter.ActorAlign.END }));
      right.add_child(new St.Label({
        text: change === null ? '' : formatMove(change, instrument.segment), style_class: tone(change), x_align: Clutter.ActorAlign.END,
      }));
      item.add_child(left);
      item.add_child(right);
      this._list.addMenuItem(item);
      const credit = quote && sources[quote.source].credit;
      if (credit) credits.add(credit);
    }
    for (const { text, url } of credits)
      this._list.addAction(text, () => Gio.AppInfo.launch_default_for_uri(url, global.create_app_launch_context(0, -1)));
  }
}
