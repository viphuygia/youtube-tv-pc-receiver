// Never queue PC commands or cache device details.
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname !== '/remote') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#07080d;color:white;font:17px system-ui;padding:2rem"><h2>TV PC</h2><p>Không kết nối được máy tính. Hãy kiểm tra Wi-Fi và mở TV PC.</p><a style="color:#ff99a5" href="/remote">Kết nối lại</a>',
    {headers: {'Content-Type':'text/html; charset=utf-8'}}
  )));
});
