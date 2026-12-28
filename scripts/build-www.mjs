// Copy the web app into www/ for the native iPhone build (Capacitor serves it from inside the app).
import fs from 'fs';
import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons', 'img', 'fonts', 'models']) {
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
}
// The service worker is for the website only; the app already has its files on the phone.
console.log('www/ ready');
