"""Local forwarding contract. All upstream URLs are intercepted in memory."""
import sys, threading, unittest, http.client, pathlib, json
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import server

class Proxy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0),server.Handler)
        server.PORT=cls.http.server_port
        threading.Thread(target=cls.http.serve_forever,daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()

    def request(self,path,body=None,origin=None,key=True):
        c=http.client.HTTPConnection('127.0.0.1',server.PORT,timeout=3)
        headers={'Origin':origin or f'http://127.0.0.1:{server.PORT}'}
        if key:
            headers.update({'X-Monid-Key':'mock-m','X-Popost-Key':'mock-p'})
        c.request('GET' if body is None else 'POST',path,json.dumps(body) if body else None,headers)
        r=c.getresponse()
        r.read()
        c.close()
        return r.status

    def test_public_files(self):
        for path in ['/', '/sample.json']:
            self.assertEqual(self.request(path,key=False),200)
        for path in ['/covers/', '/.git/config', '/server.py', '/agent/workbench/data.js', '/.env']:
            self.assertEqual(self.request(path,key=False),404)

    @patch.object(server.upstream,'open')
    def test_guard(self,m):
        for path in ['/api/balance','/popost/me']:
            self.assertEqual(self.request(path,key=False),400)
            self.assertEqual(self.request(path,origin='https://example.org'),403)
        self.assertEqual(self.request('/api/file?u=https://example.net/file'),403)
        self.assertEqual(self.request('/popost/links/parse',{'url':'bad'}),400)
        self.assertEqual(self.request('/api/start',{'invalid':True}),400)
        self.assertEqual(self.request('/popost/links/parse',{'url':'https://douyin.com.example.org/abc'}),400)
        self.assertEqual(self.request('/api/start',{'provider':'sft','endpoint':'/free/youtube/search'}),400)
        short = '/api/v1/douyin/app/v3/fetch_one_video_by_share_url'
        for value in ['https://v.douyin.com.example.org/anything/', 'https://v.douyin.com/abc/?name=1']:
            self.assertEqual(self.request('/api/start', {'provider':'douyin','endpoint':short,
                'maxCost':0.001,'input':{'queryParams':{'share_url':value}}}),400)
        self.assertEqual(self.request('/api/inspect',{'provider':'douyin','endpoint':'wrong'}),400)
        m.assert_not_called()

    @patch.object(server.upstream,'open')
    def test_routes(self,m):
        f=m.return_value.__enter__.return_value
        f.status=200
        f.read.return_value=b'{}'
        for path, target, body in [
            ('/api/balance','/v1/wallet/balance',None),
            ('/api/start','/v1/run',{'provider':'douyin','endpoint':'/api/v1/douyin/search/fetch_general_search_v2','input':{'body':{'query':'test'}}}),
            ('/api/inspect','/v1/inspect',{'provider':'douyin','endpoint':'/api/v1/douyin/app/v3/fetch_one_video'}),
            ('/api/start','/v1/run',{'provider':'douyin','endpoint':'/api/v1/douyin/app/v3/fetch_one_video','maxCost':0.001,'input':{'queryParams':{'aweme_id':'7717951345222880512'}}}),
            ('/api/start','/v1/run',{'provider':'douyin','endpoint':'/api/v1/douyin/app/v3/fetch_one_video_by_share_url','maxCost':0.001,'input':{'queryParams':{'share_url':'https://v.douyin.com/Ex_1-2/'}}}),
            ('/api/runs/abc123','/v1/runs/abc123',None),
            ('/popost/me','/me',None),
            ('/popost/links/parse','/links/parse',{'url':'https://www.douyin.com/video/123'}),
            ('/popost/links/parse?id=abc123','/links/parse?id=abc123',None),
            ('/popost/inspirations/abc123/video','/inspirations/abc123/video',None)]:
            self.assertEqual(self.request(path,body),200)
            req=m.call_args[0][0]
            pop=path.startswith('/popost')
            self.assertEqual(req.full_url,(server.POPOST if pop else server.API)+target)
            self.assertEqual(req.get_header('Authorization'),'Bearer mock-p' if pop else 'Bearer mock-m')
            if path in ('/api/start','/api/inspect'): body['provider']='tikhub'
            if body:self.assertEqual(json.loads(req.data),body)

if __name__=='__main__':
    unittest.main()
