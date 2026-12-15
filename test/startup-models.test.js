const assert = require('node:assert/strict');
const { errorMonitor } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const entry = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

test('startup checks local Ollama models and warns only for a confirmed empty list', { timeout: 5000 }, async (t) => {
  for (const [status, body, expectedWarning, fault] of [
    [200, '{"models":[]}', true],
    [200, '{"models":[{"name":"llama3.2"}]}', false],
    [200, 'not json', false],
    [503, '{"models":[]}', false],
    [null, '', false, 'connection refused'],
    [null, '', false, 'request timeout'],
    [200, '{"models":', false, 'response cut off'],
  ]) {
    await t.test(fault ?? `${status} ${body}`, { timeout: 4000 }, async (scenario) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yourai-startup-'));
      const requests = [];
      const warnings = [];
      const pending = [];
      const failures = [];
      let openResponse;
      const server = http.createServer((req, res) => {
        requests.push([req.method, req.url]);
        if (fault === 'request timeout') return;
        if (fault === 'response cut off') {
          openResponse = res;
          res.writeHead(status, { 'Content-Length': body.length + 3 });
          res.write(body);
          return;
        }
        res.writeHead(status);
        res.end(body);
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const port = server.address().port;
      const closeServer = () => new Promise(resolve => server.close(resolve));
      try {
        if (fault === 'connection refused') await closeServer();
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
                assert.equal(options.timeout, 2000);
                const request = http.get({
                  ...options, hostname: '127.0.0.1', port, agent: false,
                  timeout: fault === 'request timeout' ? 100 : options.timeout,
                }, response => {
                  onResponse(response);
                  if (fault === 'response cut off') {
                    response.once('data', () => openResponse.destroy());
                    response.once('aborted', () => failures.push('response aborted'));
                  }
                });
                scenario.signal.addEventListener('abort', () => request.destroy(), { once: true });
                request.once(errorMonitor, error => failures.push(error.code));
                request.once('timeout', () => failures.push('timeout'));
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
        assert.deepEqual(requests, fault === 'connection refused' ? [] : [['GET', '/api/tags']]);
        if (fault === 'connection refused') assert.ok(failures.includes('ECONNREFUSED'));
        if (fault === 'request timeout') assert.ok(failures.includes('timeout'));
        if (fault === 'response cut off') assert.ok(failures.includes('response aborted'));
        if (expectedWarning) {
          assert.equal(warnings.length, 1);
          assert.match(warnings[0], /ollama pull/);
        } else {
          assert.deepEqual(warnings, []);
        }
      } finally {
        if (server.listening) await closeServer();
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});
