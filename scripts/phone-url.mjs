// Used by `npm run dev:phone`. Waits until the https dev server answers, then prints the address
// to open on a phone on the same Wi-Fi (so it isn't buried in the server logs).
import https from 'node:https';
import os from 'node:os';

const PORT = 5173;
const WIFI = /wi-?fi|wlan|wireless/i;
const WIRED = /ethernet|^en\d|^eth\d/i;
const VIRTUAL = /vethernet|virtual|vmware|vbox|virtualbox|wsl|docker|hyper-v|loopback|tailscale|zerotier/i;

const isPrivate = (ip) =>
  ip.startsWith('10.') || ip.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

function addresses() {
  const found = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || !isPrivate(a.address)) continue;
      // 192.168.56.x is VirtualBox's host-only network, even when the adapter is just called "Ethernet 2"
      found.push({ name, ip: a.address, virtual: VIRTUAL.test(name) || a.address.startsWith('192.168.56.') });
    }
  }
  const rank = (x) => (x.virtual ? 3 : WIFI.test(x.name) ? 0 : WIRED.test(x.name) ? 1 : 2);
  return found.sort((a, b) => rank(a) - rank(b));
}

const up = () =>
  new Promise((resolve) => {
    const req = https.get({ host: 'localhost', port: PORT, path: '/', rejectUnauthorized: false, timeout: 1500 }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });

let ready = false;
for (let i = 0; i < 120 && !ready; i++) {
  ready = await up();
  if (!ready) await new Promise((r) => setTimeout(r, 500));
}

const list = addresses();
const pink = (s) => `\x1b[95m${s}\x1b[0m`, bold = (s) => `\x1b[1m${s}\x1b[0m`, dim = (s) => `\x1b[2m${s}\x1b[0m`;
const lines = [''];
lines.push(pink('  ♡ together booth: open on your phone (same Wi-Fi)'));
if (!ready) lines.push(dim(`  (the app didn't answer on https://localhost:${PORT} yet; check the logs above)`));
if (!list.length) {
  lines.push('  No Wi-Fi/LAN address found. Is this computer connected to a network?');
} else {
  list.forEach((a, i) => {
    const url = `https://${a.ip}:${PORT}`;
    const note = a.virtual ? dim(`  ${a.name}, probably not this one`) : dim(`  ${a.name}`);
    lines.push(`  ${i === 0 ? '→' : ' '} ${i === 0 ? bold(url) : url}${note}`);
  });
}
lines.push(`    on this computer: https://localhost:${PORT}`);
lines.push(dim('  The phone will warn about the certificate: tap Advanced → Proceed. It is this computer\'s own'));
lines.push(dim('  test certificate. If Windows asks about Node.js, allow it on Private networks.'));
lines.push('');
console.log(lines.join('\n'));
