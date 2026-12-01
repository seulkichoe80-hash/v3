import json, os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
from server import cctv

RESP = json.dumps({'response': {'coordtype': 1, 'data': [
    {'cctvtype': 1, 'cctvurl': 'http://cctv.example/a.m3u8', 'coordx': 127.1, 'coordy': 37.3, 'cctvformat': 'HLS', 'cctvname': '경부선 판교', 'filecreatetime': '20261201123045'},
    {'cctvurl': 'http://x', 'coordx': 0, 'coordy': 0, 'cctvname': '좌표 이상'},
    {'cctvname': 'URL 없음', 'coordx': 127, 'coordy': 37}]}})


class CctvTest(unittest.TestCase):
    def setUp(self): cctv._CACHE.clear()

    def test_parse_filters_bad_items(self):
        it = cctv.parse(RESP); self.assertEqual(len(it), 1)
        self.assertEqual((it[0]['name'], it[0]['lat'], it[0]['lon'], it[0]['format'], it[0]['time']), ('경부선 판교', 37.3, 127.1, 'HLS', '12/1 12:30'))
        self.assertEqual(cctv.parse(json.dumps({'response': {'data': {'cctvurl': 'u', 'coordx': 127, 'coordy': 37}}}))[0]['name'], 'CCTV')   # 단일 객체도 허용
        with self.assertRaises(ValueError): cctv.parse('<xml/>')

    def test_no_key_and_cache_and_no_key_leak(self):
        self.assertFalse(cctv.cctv_list('', (126, 127, 37, 38))['ok'])
        calls = []
        def ok(url, timeout=8): calls.append(url); return RESP
        r = cctv.cctv_list('SECRETKEY', (126, 127, 37, 38), 'ex', '4', http_get=ok); self.assertTrue(r['ok']); self.assertEqual(len(r['items']), 1)
        self.assertIn('apiKey=SECRETKEY', calls[0]); self.assertIn('type=ex', calls[0]); self.assertIn('cctvType=4', calls[0]); self.assertIn('minX=126', calls[0])
        cctv.cctv_list('SECRETKEY', (126.02, 126.9, 37.05, 37.9), 'ex', '4', http_get=ok); self.assertEqual(len(calls), 1)      # 격자로 맞춘 같은 범위는 캐시
        def boom(url, timeout=8): raise OSError('fail ' + url)
        r = cctv.cctv_list('SECRETKEY', (125, 126, 36, 37), 'its', '1', http_get=boom)
        self.assertFalse(r['ok']); self.assertNotIn('SECRETKEY', json.dumps(r, ensure_ascii=False))

    def test_unreadable_shape_reports_keys_only(self):
        r = cctv.cctv_list('K', (126, 127, 37, 38), http_get=lambda u, timeout=8: json.dumps({'response': {'data': [{'foo': 'secretvalue'}]}}))
        self.assertTrue(r['ok']); self.assertEqual(r['items'], []); self.assertIn('foo', r['note']); self.assertNotIn('secretvalue', r['note'])

    def test_default_type_is_https_hls_and_grid(self):
        calls = []
        cctv.cctv_list('K', (126.83, 127.19, 37.31, 37.52), http_get=lambda u, timeout=8: (calls.append(u), RESP)[1])
        self.assertIn('cctvType=4', calls[0]); self.assertIn('minX=126.75', calls[0]); self.assertIn('maxX=127.25', calls[0]); self.assertIn('minY=37.25', calls[0]); self.assertIn('maxY=37.75', calls[0])

    def test_error_codes_explained_not_cached(self):
        calls = []
        def lim(u, timeout=8): calls.append(1); return json.dumps({'response': {'resultCode': '4001', 'resultMsg': 'x'}})
        r = cctv.cctv_list('K', (126, 127, 37, 38), http_get=lim); self.assertFalse(r['ok']); self.assertIn('월간 호출 한도', r['note'])
        cctv.cctv_list('K', (126, 127, 37, 38), http_get=lim); self.assertEqual(len(calls), 2)       # 오류는 캐시하지 않음
        r = cctv.cctv_list('K', (127, 128, 36, 37), http_get=lambda u, timeout=8: json.dumps({'header': {'code': 4005}}))
        self.assertIn('인증키 오류', r['note'])

    def test_concurrent_same_request_sent_once(self):
        import threading, time as _t
        calls = []
        def slow(u, timeout=8): calls.append(1); _t.sleep(0.3); return RESP
        out = []
        ts = [threading.Thread(target=lambda: out.append(cctv.cctv_list('K', (126, 127, 37, 38), http_get=slow))) for _ in range(4)]
        [t.start() for t in ts]; [t.join() for t in ts]
        self.assertEqual(len(calls), 1); self.assertTrue(all(o['ok'] and len(o['items']) == 1 for o in out))


if __name__ == '__main__':
    unittest.main()
