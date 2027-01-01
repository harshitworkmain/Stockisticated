import { backend } from './store';

export const themes = { auto: 'Same as the computer', light: 'Light', dark: 'Dark' };
export const motions = { lively: 'Lively', calm: 'Calm', off: 'None' };
export interface Look {
  theme: keyof typeof themes;
  motion: keyof typeof motions;
}

const COPY = 'look-copy';

function apply({ theme, motion }: Look) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.motion = motion;
  localStorage.setItem(COPY, JSON.stringify({ theme, motion }));
}

export const currentLook = (): Look => ({ theme: 'auto', motion: 'lively', ...JSON.parse(localStorage.getItem(COPY) ?? '{}') });

/** Uses this window's copy at once, so a page never starts in the wrong theme. */
export function startLook() {
  apply(currentLook());
  void backend.load<Look>('look').then((saved) => saved && apply(saved));
  backend.onSetting((key, value) => {
    if (key === 'look' && value) apply(value as Look);
  });
}

export function saveLook(look: Look) {
  apply(look);
  void backend.save('look', look);
}
