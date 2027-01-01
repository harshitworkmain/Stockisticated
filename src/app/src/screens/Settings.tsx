import { useEffect } from 'react';
import { backend, useStore } from '../data/store';
import { Title } from '../parts/Words';
import { Alerts } from '../settings/Alerts';
import { Looks } from '../settings/Looks';
import { SmallWindows } from '../settings/SmallWindows';
import { Sources } from '../settings/Sources';
import { Sync } from '../settings/Sync';

export function Settings() {
  const { refreshConnected } = useStore();
  // An Angel One session can end while the app is open.
  useEffect(() => void refreshConnected(), [refreshConnected]);

  return (
    <>
      <Title>Settings</Title>
      <Looks />
      <Sources />
      {backend.desktop && <Alerts />}
      <Sync />
      {backend.desktop && <SmallWindows />}
    </>
  );
}
