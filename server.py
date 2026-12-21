"""抖音爆款采集复刻 · 本地服务（不想部署到 Cloudflare 时用）

Monid 和 popost 的接口不允许网页直接跨域调用，这个小服务在你自己电脑上帮网页转发请求，
接口和 worker.js 完全一样。不需要安装任何依赖：

    python3 server.py

然后浏览器打开 http://127.0.0.1:8786

Key 只在你的浏览器和这台电脑之间传递，再由这里转发给 api.monid.ai / popost.ai，不会写进日志或文件。
"""
import json
import math
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

API = 'https://api.monid.ai'
POPOST = 'https://popost.ai/api/open/v1'
UA = 'topic-radar/1.0'
HERE = os.path.dirname(os.path.abspath(__file__))
BIND_HOST = os.environ.get('BIND_HOST', '127.0.0.1')
PORT = int(os.environ.get('PORT', '8786'))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

upstream = urllib.request.build_opener(NoRedirect)


def forward(method, path, key, body=None, timeout=150):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        'Authorization': f'Bearer {key}', 'Content-Type': 'application/json',
        'User-Agent': UA})
    try:
        with upstream.open(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception:
        return 502, b'{"error":"Monid unavailable"}'


def forward_popost(method, path, key, body=None, timeout=60):
    headers = {'Authorization': f'Bearer {key}', 'Accept': 'application/json', 'User-Agent': UA}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(POPOST + path, data=data, method=method, headers=headers)
    try:
        with upstream.open(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception:
        return 502, json.dumps({'success': False, 'error': {'code': 'UPSTREAM', 'message': '连不上 popost'}}).encode()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=os.path.join(HERE, 'public'), **kw)

    def list_directory(self, path):
        self.send_error(404)

    def log_message(self, fmt, *args):  # 不打印请求，避免把参数写进终端
        pass

    def reply(self, code, raw):
        if not isinstance(raw, (bytes, bytearray)):
            raw = json.dumps(raw, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def guard(self, header='X-Monid-Key'):
        origin = self.headers.get('Origin') or ''
        if origin and origin not in (f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}'):
            self.reply(403, {'error': 'forbidden'})
            return None
        k = (self.headers.get(header) or '').strip()
        if not k or len(k) > 400:
            self.reply(400, {'success': False, 'error': {'code': 'NO_KEY', 'message': '缺少 Key'}})
            return None
        return k

    def popost_get(self, p):
        k = self.guard('X-Popost-Key')
        if not k:
            return
        sub = p.path[len('/popost'):]
        if sub == '/links/parse':
            tid = urllib.parse.parse_qs(p.query).get('id', [''])[0]
            if not re.fullmatch(r'[A-Za-z0-9_-]{6,64}', tid):
                return self.reply(400, {'error': 'bad id'})
            return self.reply(*forward_popost('GET', '/links/parse?id=' + urllib.parse.quote(tid), k))
        m = re.fullmatch(r'/inspirations/([A-Za-z0-9_-]{6,64})/video', sub)
        if m:
            return self.reply(*forward_popost('GET', f'/inspirations/{m.group(1)}/video', k))
        if sub == '/me':
            return self.reply(*forward_popost('GET', sub, k))
        return self.reply(404, {'error': 'not found'})

    def do_GET(self):
        p = urllib.parse.urlparse(self.path)
        if p.path.startswith('/popost/'):
            return self.popost_get(p)
        if not p.path.startswith('/api/'):
            return super().do_GET()
        k = self.guard()
        if not k:
            return
        m = re.fullmatch(r'/api/runs/([A-Za-z0-9_-]{6,64})', p.path)
        if m:
            return self.reply(*forward('GET', f'/v1/runs/{m.group(1)}', k))
        if p.path == '/api/balance':
            return self.reply(*forward('GET', '/v1/wallet/balance', k))
        if p.path == '/api/file':
            u = urllib.parse.parse_qs(p.query).get('u', [''])[0]
            pu = urllib.parse.urlparse(u)
            h = pu.hostname or ''
            if pu.scheme != 'https' or not (h == 'sfs.monid.ai' or (h.startswith('sfs.') and h.endswith('.monid.ai'))):
                return self.reply(403, {'error': 'forbidden'})
            try:
                with upstream.open(u, timeout=120) as r:
                    return self.reply(r.status, r.read())
            except Exception:
                return self.reply(502, {"error":"Download failed"})
        return self.reply(404, {'error': 'not found'})

    def do_POST(self):
        if self.path == '/popost/links/parse':
            k = self.guard('X-Popost-Key')
            if not k:
                return
            try:
                n = int(self.headers.get('Content-Length') or 0)
                u = str(json.loads(self.rfile.read(min(n, 20_000)) or b'{}').get('url', '')).strip()
            except Exception:
                return self.reply(400, {'error': 'bad request'})
            if not re.match(r'https?://(?:[a-z0-9-]+\.)*(?:douyin|iesdouyin)\.com(?:[/?#]|$)', u, re.I) or len(u) > 2000:
                return self.reply(400, {'success': False, 'error': {'code': 'INVALID_REQUEST', 'message': '链接格式不对'}})
            return self.reply(*forward_popost('POST', '/links/parse', k, {'url': u}))
        if self.path not in ('/api/start', '/api/inspect'):
            return self.reply(404, {'error': 'not found'})
        k = self.guard()
        if not k:
            return
        try:
            n = int(self.headers.get('Content-Length') or 0)
            b = json.loads(self.rfile.read(min(n, 200_000)) or b'{}')
            if b.get('provider') not in ('douyin', 'tikhub'):
                raise ValueError()
            endpoint = b['endpoint']
            body = {'provider': 'tikhub', 'endpoint': endpoint}
            detail = {
                '/api/v1/douyin/app/v3/fetch_one_video': ('aweme_id', r'[0-9]{15,20}'),
                '/api/v1/douyin/app/v3/fetch_one_video_by_share_url':
                    ('share_url', r'https://v[.]douyin[.]com/[a-zA-Z0-9_-]{2,100}/')
            }
            if endpoint in detail:
                if self.path == '/api/start':
                    param, pattern = detail[endpoint]
                    value = b['input']['queryParams'][param]
                    limit = b['maxCost']
                    if not re.fullmatch(pattern, value) or type(limit) not in (float, int) or not math.isfinite(limit) or limit < 0:
                        raise ValueError()
                    body.update(input={'queryParams': {param: value}}, maxCost=limit)
            elif self.path == '/api/start' and endpoint == '/api/v1/douyin/search/fetch_general_search_v2':
                if b.get('input'):
                    body['input'] = b['input']
            else:
                raise ValueError()
        except (ValueError, TypeError, AttributeError, KeyError, OverflowError):
            return self.reply(400, {'error': 'bad request'})
        route = '/v1/inspect' if self.path == '/api/inspect' else '/v1/run'
        return self.reply(*forward('POST', route, k, body))


if __name__ == '__main__':
    srv = ThreadingHTTPServer((BIND_HOST, PORT), Handler)
    print(f'抖音爆款采集复刻已启动：http://127.0.0.1:{PORT}  （Ctrl+C 退出）')
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
