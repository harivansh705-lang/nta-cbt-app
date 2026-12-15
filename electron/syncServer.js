const http = require('http');
const os = require('os');

const PORT = 47821;

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips.length ? ips : ['127.0.0.1'];
}

function startLanSyncServer(getPinFn, onMergeRequestFn) {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Pin');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const sendJson = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };

    if (req.url === '/api/ping' && req.method === 'GET') {
      return sendJson(200, { ok: true, device: os.hostname(), app: 'NTA CBT Portal AIR 1' });
    }

    if (req.url === '/api/sync' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
        if (body.length > 50 * 1024 * 1024) { // 50MB safety cap
          req.destroy();
        }
      });
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const expectedPin = String(getPinFn() || '');
          const providedPin = String(parsed.pin || req.headers['x-sync-pin'] || '');
          if (expectedPin && providedPin !== expectedPin) {
            return sendJson(403, { ok: false, error: 'Invalid Sync PIN. Check the PIN shown on your laptop.' });
          }
          const merged = await onMergeRequestFn(parsed.data || {});
          return sendJson(200, { ok: true, data: merged, syncedAt: new Date().toISOString() });
        } catch (err) {
          return sendJson(500, { ok: false, error: err.message || 'Sync error' });
        }
      });
      return;
    }

    sendJson(404, { ok: false, error: 'Not found' });
  });

  server.listen(PORT, '0.0.0.0');
  return {
    server,
    port: PORT,
    getInfo: () => {
      const ips = getLocalIPs();
      return {
        port: PORT,
        ips,
        primaryUrl: `http://${ips[0]}:${PORT}`,
        pin: getPinFn()
      };
    }
  };
}

module.exports = { startLanSyncServer };
