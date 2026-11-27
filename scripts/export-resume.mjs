import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preserveResumeText } from './resume-pdf-text.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
let executable;
for (const candidate of candidates) {
  try { await access(candidate); executable = candidate; break; } catch {}
}
if (!executable) throw new Error('Set CHROME_PATH to an installed Chromium browser.');
await access(path.join(root, 'dist/resume/index.html'));
const profile = await mkdtemp(path.join(tmpdir(), 'keyin-resume-print-'));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.css': 'text/css', '.webp': 'image/webp', '.ttf': 'font/ttf',
};
const dist = path.join(root, 'dist');
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const file = path.resolve(dist, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(dist + path.sep)) throw new Error('Invalid asset path');
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' }).end(data);
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = spawn(executable, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=0', '--remote-allow-origins=http://localhost',
  '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let socket;
try {
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch {}
    if (browser.exitCode !== null) throw new Error('Chromium exited before printing.');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!port) throw new Error('Chromium startup timed out.');
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const target = targets.find(entry => entry.type === 'page');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    clearTimeout(item.timer);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + ' timed out')); }, 30000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ': ' + result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('keyin_intro_seen_v1','1')" });
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/resume/' });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('.resume')")) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await evaluate(`(async () => {
    await Promise.all([
      document.fonts.load('400 10pt "Resume Sans"', document.querySelector('.resume').innerText),
      document.fonts.load('700 14pt "Resume Sans"', document.querySelector('.resume').innerText),
    ]);
    await document.fonts.ready;
    if (!document.fonts.check('400 10pt "Resume Sans"') || !document.fonts.check('700 14pt "Resume Sans"')) throw Error('Print fonts unavailable');
    await Promise.all([...document.querySelectorAll('.resume img')].map(image => image.decode()));
    for (const page of document.querySelectorAll('.resume-print-page')) {
      const last = page.querySelector('section:last-of-type').getBoundingClientRect();
      if (last.bottom > page.querySelector('.resume-folio').getBoundingClientRect().top) throw Error('Footer overlaps resume content');
    }
  })()`);
  const result = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true });
  const sourceText = await evaluate("document.querySelector('.resume').innerText");
  const pdf = preserveResumeText(Buffer.from(result.data, 'base64'), await readFile(path.join(root, 'public/resume/fonts/KeyinResumeSans-Regular.ttf')), sourceText);
  if (pdf.toString('latin1').includes('/Subtype /Type3')) throw new Error('Unsupported Type 3 font export');
  const count = [...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length;
  if (count !== 2) throw new Error('Expected two A4 pages, got ' + count);
  const output = path.resolve(process.argv[2] ?? path.join(root, 'public/resume/keyin-li-resume.pdf'));
  await writeFile(output, pdf);
  console.log('Exported two-page resume with verified local fonts: ' + output);
} finally {
  socket?.close();
  browser.kill();
  server.close();
}
