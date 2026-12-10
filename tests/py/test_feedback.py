import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
from server.store import MemoryStore, FileStore
from server.web import handle_api

CFG = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'config.json'), encoding='utf-8'))


def call(store, method, path, body=None):
    h = {'Origin': 'http://localhost:1', 'Host': 'localhost:1'}
    st, hd, b = handle_api(method, path, h, json.dumps(body).encode() if body is not None else b'', client=None, config=CFG, kakao_js_key='', notam_store=store)
    return st, b


class FeedbackTest(unittest.TestCase):
    def test_flow(self):
        s = MemoryStore()
        st, b = call(s, 'POST', '/api/feedback', {'kind': '자료가 틀렸어요', 'text': '김포 시정이 달라요', 'ver': 'abc1234', 'overall': 'GREEN'})
        self.assertEqual(st, 200); fid = json.loads(b)['id']; self.assertTrue(fid.startswith('F'))
        self.assertEqual(json.loads(call(s, 'GET', f'/api/feedback?id={fid}')[1])['status'], '접수')
        self.assertEqual(call(s, 'PUT', f'/api/feedback/{fid}', {'status': '처리완료', 'reply': '확인했습니다'})[0], 200)
        r = json.loads(call(s, 'GET', f'/api/feedback?id={fid}')[1]); self.assertEqual((r['status'], r['reply']), ('처리완료', '확인했습니다'))
        st, b = call(s, 'GET', '/api/feedback?format=csv'); self.assertEqual(st, 200); self.assertIn('김포 시정이 달라요', b.decode('utf-8')); self.assertIn(fid, b.decode('utf-8'))

    def test_validation_and_limits(self):
        s = MemoryStore()
        self.assertEqual(call(s, 'POST', '/api/feedback', {'kind': '없는 구분', 'text': 'x'})[0], 400)
        self.assertEqual(call(s, 'POST', '/api/feedback', {'kind': '기타', 'text': ''})[0], 200)          # 사유는 선택(UJ 5-3-b)
        r = s.fb_list()[0]; self.assertEqual(r['text'], '')
        long = 'ㄱ' * 600; call(s, 'POST', '/api/feedback', {'kind': '기타', 'text': long}); self.assertEqual(len(s.fb_list()[-1]['text']), 300)
        self.assertEqual(call(s, 'GET', '/api/feedback?id=nope')[0], 404)
        self.assertEqual(call(s, 'PUT', '/api/feedback/nope', {'status': '접수'})[0], 400)
        fid = s.fb_list()[0]['id']; self.assertEqual(call(s, 'PUT', f'/api/feedback/{fid}', {'status': '엉뚱'})[0], 400)

    def test_csv_formula_guard_and_no_store(self):
        s = MemoryStore(); call(s, 'POST', '/api/feedback', {'kind': '기타', 'text': '=SUM(A1)'})
        self.assertIn("'=SUM(A1)", call(s, 'GET', '/api/feedback?format=csv')[1].decode('utf-8'))
        self.assertEqual(call(None, 'POST', '/api/feedback', {'kind': '기타', 'text': 'x'})[0], 503)

    def test_file_store(self):
        s = FileStore(os.path.join(tempfile.mkdtemp(), 'n.json')); rec = s.fb_add({'kind': '기타', 'text': 'a'}); self.assertEqual(s.fb_get(rec['id'])['text'], 'a')


if __name__ == '__main__':
    unittest.main()
