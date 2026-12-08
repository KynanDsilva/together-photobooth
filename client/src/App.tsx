import { useEffect } from 'react';
import { startCursors } from './cursors';
import { Booth } from './scenes/Booth';
import { Decorate } from './scenes/Decorate';
import { Done } from './scenes/Done';
import { FilterPick, Pick } from './scenes/Pick';
import { Home, LayoutPick, Lobby, Names, ThemePick } from './scenes/Setup';
import { joinRoom, leaveRoom } from './session';
import { useStore } from './store';
import { PartnerBanner, Toast, TopBar } from './ui/common';
import { Cursors } from './ui/Cursors';

export function App() {
  const code = useStore((s) => s.code);
  const room = useStore((s) => s.room);
  const status = useStore((s) => s.status);
  const closedCode = useStore((s) => s.closedCode);
  const error = useStore((s) => s.error);

  // Opening an invite link (?room=CODE) joins straight away.
  useEffect(() => {
    const c = new URLSearchParams(location.search).get('room');
    if (c && !useStore.getState().code) joinRoom(c);
  }, []);

  // Share my pointer with my partner while I'm in a booth.
  useEffect(() => (code ? startCursors() : undefined), [code]);

  // Keep the scene in view when the server moves both people on.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' }); // returns a Promise in newer browsers: don't return it
  }, [room?.scene]);

  let body: React.ReactNode;
  if (!code) body = <Home />;
  else if (error || (status === 'closed' && closedCode === 4001))
    body = <Problem title="This booth is full" text={error ?? 'Two people are already in it.'} />;
  else if (status === 'closed' && closedCode === 4002)
    body = <Problem title="Open in another tab" text="This booth seat was opened somewhere else. Use that tab, or reload to take it back here." reload />;
  else if (!room) body = <div className="full-center"><div className="spinner" /><div className="muted">Opening the booth…</div></div>;
  else
    body = {
      LOBBY: <Lobby />, NAMES: <Names />, LAYOUT: <LayoutPick />, THEME: <ThemePick />, BOOTH: <Booth />,
      PICK: <Pick />, FILTER: <FilterPick />, DECORATE: <Decorate />, DONE: <Done />,
    }[room.scene];

  return (
    <div className="app">
      <TopBar />
      {room && room.scene !== 'LOBBY' && <PartnerBanner />}
      <main key={room?.scene ?? 'none'}>{body}</main>
      <Toast />
      {room && <Cursors />}
    </div>
  );
}

function Problem({ title, text, reload }: { title: string; text: string; reload?: boolean }) {
  return (
    <div className="full-center">
      <div style={{ fontSize: 44 }}>🙈</div>
      <h2>{title}</h2>
      <p className="muted" style={{ maxWidth: 380 }}>{text}</p>
      <div className="row" style={{ justifyContent: 'center' }}>
        {reload && <button className="btn" onClick={() => location.reload()}>Reload</button>}
        <button className="btn ghost" onClick={leaveRoom}>Back to start</button>
      </div>
    </div>
  );
}
