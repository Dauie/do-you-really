// Serves the fake store for manual gate tests. Run: npm run fixture
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const checkout = await readFile(new URL('checkout.html', import.meta.url));
createServer((req, res) => {
  const path = req.url?.split('?')[0];
  if (req.method !== 'GET' || (path !== '/' && path !== '/checkout.html')) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(checkout);
}).listen(8099, '127.0.0.1', () => {
  console.log('FakeMart fixture store: http://localhost:8099/');
});
