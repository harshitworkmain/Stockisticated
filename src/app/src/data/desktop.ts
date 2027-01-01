import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { findMarkets, kinds, type Instrument } from 'stockisticated-core';
import { withMarkets, type Backend, type Readings } from './backend';

export const desktop: Backend = {
  desktop: true,
  load: (key) => invoke('load', { key }),
  save: (key, value) => invoke('save', { key, value }),
  onSetting: (listener) => {
    void listen<[string, unknown]>('setting', ({ payload }) => listener(...payload));
  },
  onReadings: (listener) => {
    void invoke<Readings>('readings').then(listener);
    void listen<Readings>('readings', ({ payload }) => listener(payload));
  },
  search: async (query, kind) => {
    const markets = findMarkets(query, kind);
    const found = invoke<Instrument[]>('search', { query, segments: kind && kinds[kind] });
    return withMarkets(markets, found);
  },
  candles: (instrument) => invoke('candles', { instrument }),
  minutes: (instrument) => invoke('minutes', { instrument }),
  follow: (instruments) => void invoke('follow', { instruments }),
  connected: () => invoke('connected'),
  remembered: () => invoke('remembered'),
  connect: (login) => invoke('connect', { login }),
  disconnect: (source) => invoke('disconnect', { source }),
  openUrl: (url) => void openUrl(url),
  openWindow: (label) => void invoke('open_window', { label }),
  hideWindow: () => void invoke('hide_window'),
  autostart: (on) => invoke('autostart', { on }),
};
