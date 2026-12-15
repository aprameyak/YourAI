const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const entry = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

test('startup checks local Ollama models and warns only for a confirmed empty list', async (t) => {
  for (const [status, body, expectedWarning] of [
    [200, '{"models":[]}', true],
    [200, '{"models":[{"name":"llama3.2"}]}', false],
    [200, 'not json', false],
    [503, '{"models":[]}', false],
  ]) {
    await t.test(`${status} ${body}`, async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yourai-startup-'));
      const requests = [];
      const warnings = [];
      const pending = [];
      const server = http.createServer((req, res) => {
        requests.push([req.method, req.url]);
        res.writeHead(status);
        res.end(body);
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      try {
        const electron = {
          app: { getPath: () => directory, on() {}, whenReady: () => Promise.resolve() },
          BrowserWindow: class { loadFile() {} },
          ipcMain: { handle() {} },
        };
        vm.runInNewContext(entry, {
          require(name) {
            if (name === 'electron') return electron;
            if (name !== 'http') return require(name);
            return {
              get(options, onResponse) {
                assert.equal(options.hostname, 'localhost');
                assert.equal(options.port, 11434);
                const request = http.get({
                  ...options, hostname: '127.0.0.1', port: server.address().port,
                }, onResponse);
                pending.push(new Promise(resolve => request.once('close', resolve)));
                return request;
              },
            };
          },
          __dirname: path.join(__dirname, '..'),
          global: {},
          console: { warn: message => warnings.push(message) },
        }, { filename: 'index.js' });
        await Promise.resolve();
        await Promise.all(pending);
        assert.deepEqual(requests, [['GET', '/api/tags']]);
        if (expectedWarning) {
          assert.equal(warnings.length, 1);
          assert.match(warnings[0], /ollama pull/);
        } else {
          assert.deepEqual(warnings, []);
        }
      } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});
