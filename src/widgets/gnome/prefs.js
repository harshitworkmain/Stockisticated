import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import Soup from 'gi://Soup';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { get, readSecret, writeSecret } from './client.js';
import { detailName, findMarkets, instrumentKey, searchCoins, segmentText } from './core/index.js';

const escape = (text) => GLib.markup_escape_text(text, -1);

function button(icon, tooltip, onClick) {
  const widget = new Gtk.Button({
    icon_name: icon, tooltip_text: tooltip, valign: Gtk.Align.CENTER, css_classes: ['flat'],
  });
  widget.connect('clicked', onClick);
  return widget;
}

export default class Preferences extends ExtensionPreferences {
  async fillPreferencesWindow(window) {
    const settings = this.getSettings();
    const session = new Soup.Session({ timeout: 15, user_agent: 'Stockisticated/0.3' });
    window.connect('close-request', () => session.abort());

    const read = () => JSON.parse(settings.get_string('watchlist'));
    const write = (list) => settings.set_string('watchlist', JSON.stringify(list));

    const listPage = new Adw.PreferencesPage({ title: 'Watchlist', icon_name: 'view-list-symbolic' });
    window.add(listPage);
    const watching = new Adw.PreferencesGroup({
      title: 'Watchlist', description: 'The top bar starts with the first one.',
    });
    listPage.add(watching);
    const finding = new Adw.PreferencesGroup({ title: 'Add' });
    const entry = new Adw.EntryRow({ title: 'Company, fund, coin or index' });
    finding.add(entry);
    listPage.add(finding);

    let rows = [];
    const drawList = () => {
      rows.forEach((row) => watching.remove(row));
      const list = read();
      rows = list.map((instrument, i) => {
        const row = new Adw.ActionRow({ title: escape(instrument.symbol), subtitle: escape(detailName(instrument)) });
        if (i) {
          row.add_suffix(button('go-top-symbolic', 'Show in the top bar', () =>
            write([instrument, ...list.filter((other) => other !== instrument)])));
        }
        row.add_suffix(button('user-trash-symbolic', 'Remove', () => write(list.filter((other) => other !== instrument))));
        watching.add(row);
        return row;
      });
    };
    settings.connect('changed::watchlist', drawList);
    drawList();

    let results = [];
    let timer = 0;
    const search = async () => {
      const text = entry.text.trim();
      let found = [];
      let problem = null;
      if (text) {
        const url = `${settings.get_string('server')}/v1/instruments?q=${encodeURIComponent(text)}`;
        const markets = findMarkets(text).slice(0, 4);
        const [listed, coins] = await Promise.all([
          get(session, url).then((reply) => reply.body ?? [], () => null),
          searchCoins(text, (address, headers) => get(session, address, headers)),
        ]);
        if (!listed) problem = "Can't reach the Stockisticated server";
        const known = markets.map((i) => i.ids.coinpaprika);
        found = [...markets, ...(listed ?? []).slice(0, 8), ...coins.filter((i) => !known.includes(i.ids.coinpaprika)).slice(0, 3)];
      }
      if (text !== entry.text.trim()) return;
      results.forEach((row) => finding.remove(row));
      results = found.map((instrument) => {
        const row = new Adw.ActionRow({
          title: escape(instrument.symbol),
          subtitle: escape(`${detailName(instrument)}, ${segmentText[instrument.segment]}`),
        });
        row.add_suffix(button('list-add-symbolic', 'Add', () => {
          const list = read();
          if (!list.some((other) => instrumentKey(other) === instrumentKey(instrument))) write([...list, instrument]);
          entry.text = '';
        }));
        return row;
      });
      if (problem) results.push(new Adw.ActionRow({ title: problem }));
      results.forEach((row) => finding.add(row));
    };
    entry.connect('changed', () => {
      if (timer) GLib.source_remove(timer);
      timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
        timer = 0;
        search();
        return GLib.SOURCE_REMOVE;
      });
    });

    const barPage = new Adw.PreferencesPage({ title: 'Top bar', icon_name: 'preferences-desktop-display-symbolic' });
    window.add(barPage);
    const bar = new Adw.PreferencesGroup();
    barPage.add(bar);
    const places = ['left', 'center', 'right'];
    const place = new Adw.ComboRow({
      title: 'Position', model: Gtk.StringList.new(['Left', 'Center', 'Right']), selected: places.indexOf(settings.get_string('panel-position')),
    });
    place.connect('notify::selected', () => settings.set_string('panel-position', places[place.selected]));
    bar.add(place);
    const number = (key, title, subtitle, lower, upper) => {
      const row = new Adw.SpinRow({
        title, subtitle, adjustment: new Gtk.Adjustment({ lower, upper, step_increment: 1, value: settings.get_uint(key) }),
      });
      row.connect('notify::value', () => settings.set_uint(key, row.value));
      bar.add(row);
    };
    number('panel-count', 'Prices at once', 'From the top of your watchlist', 1, 5);
    number('panel-seconds', 'Move to the next after', 'Seconds, or 0 to stay', 0, 60);
    const price = new Adw.SwitchRow({ title: 'Show the price', subtitle: 'Next to the change' });
    settings.bind('panel-price', price, 'active', Gio.SettingsBindFlags.DEFAULT);
    bar.add(price);

    const sourcePage = new Adw.PreferencesPage({ title: 'Sources', icon_name: 'network-server-symbolic' });
    window.add(sourcePage);
    const keys = new Adw.PreferencesGroup({
      title: 'Price sources',
      description: 'Everything works without a key. Upstox makes long lists of Indian prices faster, and Alpaca adds US shares. Keys are saved in your keyring and sent only to that source.',
    });
    sourcePage.add(keys);
    const sync = new Adw.PreferencesGroup({
      title: 'Sync', description: 'Use the code from the Stockisticated app to share one list. A change on any device reaches the others.',
    });
    sourcePage.add(sync);

    const secretRow = async (group, name, title) => {
      const row = new Adw.PasswordEntryRow({ title, show_apply_button: true });
      group.add(row);
      row.text = (await readSecret(name)) ?? '';
      row.connect('apply', async () => {
        try {
          await writeSecret(name, row.text.trim());
          settings.set_uint('secrets-changed', settings.get_uint('secrets-changed') + 1);
        } catch {
          window.add_toast(new Adw.Toast({ title: "Couldn't save to the keyring" }));
        }
      });
    };
    secretRow(keys, 'upstox', 'Upstox Analytics Token');
    secretRow(keys, 'alpaca_id', 'Alpaca Key ID');
    secretRow(keys, 'alpaca_secret', 'Alpaca Secret key');
    secretRow(keys, 'coingecko', 'CoinGecko Demo key');
    secretRow(sync, 'sync', 'Sync code');
    const server = new Adw.EntryRow({ title: 'Server address', show_apply_button: true, text: settings.get_string('server') });
    server.connect('apply', () => settings.set_string('server', server.text.trim().replace(/\/+$/, '')));
    sync.add(server);
  }
}
