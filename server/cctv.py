"""도로 CCTV(국가교통정보센터 ITS 오픈API, 고속도로·국도). 키는 서버 환경변수 ITS_API_KEY에만 둔다(화면·브라우저·응답으로 나가지 않음).
요청: 좌표 범위(minx,maxx,miny,maxy) + 도로 구분(ex=고속도로, its=국도) → 정규화한 목록 [{name,url,lat,lon,format,time}].
명세(2026.08 CCTV API 제공 기술기준): cctvType 1·2·3=http 주소, 4·5=https 주소(1·4=HLS 실시간, 2·5=mp4, 3=썸네일). 영상 주소는 24시간만 유효하고
월간 호출 한도·동시 스트리밍 제한·'동일 API 중복 요청 불가'가 있어, 좌표를 격자로 맞춰 오래(10분) 캐시하고 같은 요청은 하나만 보낸다."""
import json, math, threading, time, urllib.parse, urllib.request

URL = 'https://openapi.its.go.kr:9443/cctvInfo'
_CACHE = {}
TTL = 600
GRID = 0.25                      # 지도 범위를 이 격자(도)로 넓혀 맞춰, 조금 움직여도 같은 캐시를 쓴다
_LOCK = threading.Lock()
_INFLIGHT = {}
ERR = {'4001': '월간 호출 한도 초과(ITS 인증키 상세정보에서 한도 증설)', '4002': '요청 값 오류', '4004': '요청 주소 오류', '4005': '인증키 오류(미승인·잘못된 키·중복 요청·CCTV 서비스 미신청)', '4009': 'ITS 시스템 오류 — 잠시 후 다시 시도'}
MAX_ITEMS = 200


class ApiError(Exception):
    pass


def _http_get(url, timeout=8):
    req = urllib.request.Request(url, headers={'User-Agent': 'heli-wx'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', 'replace')


def _num(v):
    try:
        f = float(v)
        return f if f == f and abs(f) != float('inf') else None
    except (TypeError, ValueError):
        return None


def _pick(d, *names):
    for n in names:
        if n in d and d[n] not in (None, ''):
            return d[n]
    return None


def _kst_time(s):
    s = str(s or '')
    return f'{int(s[4:6])}/{int(s[6:8])} {s[8:10]}:{s[10:12]}' if len(s) >= 12 and s[:12].isdigit() else s[:30]


def _error_code(d):
    """응답 어디든 4001~4009 코드가 있으면 그 코드를 돌려준다(응답 구조가 달라도 오류를 알아보기 위함)."""
    stack = [d]
    while stack:
        x = stack.pop()
        if isinstance(x, dict):
            for k, v in x.items():
                if str(k).lower() in ('resultcode', 'code', 'rescode', 'resultmsgcode', 'errorcode') and str(v) in ERR:
                    return str(v)
                if isinstance(v, (dict, list)):
                    stack.append(v)
        elif isinstance(x, list):
            stack.extend(x)
    return None


def parse(text):
    """응답(JSON)에서 CCTV 목록을 꺼낸다. 필드 이름이 조금 달라도(대소문자·표기) 읽도록 느슨하게 처리."""
    try:
        d = json.loads(text)
    except ValueError:
        raise ValueError('응답 형식을 읽을 수 없음')
    code = _error_code(d)
    if code:
        raise ApiError(code)
    resp = d.get('response', d) if isinstance(d, dict) else {}
    data = resp.get('data', [])
    if isinstance(data, dict):
        data = [data]
    out = []
    for it in data if isinstance(data, list) else []:
        if not isinstance(it, dict):
            continue
        low = {str(k).lower(): v for k, v in it.items()}
        lat, lon = _num(_pick(low, 'coordy', 'lat', 'latitude')), _num(_pick(low, 'coordx', 'lon', 'lng', 'longitude'))
        url = _pick(low, 'cctvurl', 'url')
        if lat is None or lon is None or not url or not (32 <= lat <= 39.5 and 123 <= lon <= 132.5):
            continue
        out.append({'name': str(_pick(low, 'cctvname', 'name') or 'CCTV')[:60], 'url': str(url), 'lat': lat, 'lon': lon,
                    'format': str(_pick(low, 'cctvformat', 'format') or '')[:20], 'time': _kst_time(_pick(low, 'filecreatetime', 'time'))})
    return out


def shape(text):
    """읽을 수 있는 항목이 없을 때 원인 확인용: 응답의 키 이름만(값은 제외) 알려 준다."""
    try:
        d = json.loads(text)
    except ValueError:
        return '(JSON 아님) ' + text[:80].replace(chr(10), ' ')
    resp = d.get('response', d) if isinstance(d, dict) else {}
    data = resp.get('data') if isinstance(resp, dict) else None
    first = (data[0] if isinstance(data, list) and data else data) if data else None
    return f"상위 키 {sorted(resp.keys())[:8] if isinstance(resp, dict) else type(resp).__name__} / 항목 키 {sorted(first.keys())[:12] if isinstance(first, dict) else '없음'}"


def _grid(bbox):
    lo = lambda v: math.floor(v / GRID) * GRID
    hi = lambda v: math.ceil(v / GRID) * GRID
    return (round(lo(bbox[0]), 3), round(hi(bbox[1]), 3), round(lo(bbox[2]), 3), round(hi(bbox[3]), 3))


def cctv_list(key, bbox, road='ex', ctype='4', http_get=_http_get, now=time.time):
    """bbox=(minx,maxx,miny,maxy). 항상 {ok, items[, note]} 반환(키 없음·오류여도 예외 없음, 키는 메시지에 넣지 않음).
    기본 cctvType=4(HLS·https)라 화면 안에서 재생할 수 있다."""
    if not key:
        return {'ok': False, 'items': [], 'note': 'CCTV 키 없음(ITS_API_KEY)'}
    road = 'its' if road == 'its' else 'ex'
    ctype = ctype if ctype in ('1', '2', '3', '4', '5') else '4'
    bb = _grid(bbox)
    ck = (road, ctype) + bb
    with _LOCK:
        hit = _CACHE.get(ck)
        if hit and now() - hit[0] < TTL:
            return hit[1]
        ev = _INFLIGHT.get(ck)
        mine = ev is None
        if mine:
            ev = _INFLIGHT[ck] = threading.Event()
    if not mine:                                   # 같은 요청이 진행 중이면 그 결과를 기다려 함께 쓴다(중복 요청 금지 규정)
        ev.wait(12)
        hit = _CACHE.get(ck)
        return hit[1] if hit else {'ok': False, 'items': [], 'note': '같은 조회가 진행 중 — 잠시 후 다시'}
    q = urllib.parse.urlencode({'apiKey': key, 'type': road, 'cctvType': ctype, 'minX': bb[0], 'maxX': bb[1], 'minY': bb[2], 'maxY': bb[3], 'getType': 'json'})
    cache = True
    try:
        text = http_get(f'{URL}?{q}')
        items = parse(text)
        res = {'ok': True, 'items': items[:MAX_ITEMS]}
        if len(items) > MAX_ITEMS:
            res['note'] = f'{len(items)}곳 중 {MAX_ITEMS}곳만 표시 — 지도를 확대하세요'
        if not items:
            res['note'] = shape(text)
    except ApiError as e:                         # 한도·키 오류 등은 이유를 그대로 알려 주고 오래 캐시하지 않는다
        res = {'ok': False, 'items': [], 'note': f'{e} — {ERR.get(str(e), "ITS 오류")}'}
        cache = False
    except Exception as e:                       # 키가 들어 있는 주소는 메시지에 넣지 않는다
        res = {'ok': False, 'items': [], 'note': 'CCTV 조회 실패: ' + type(e).__name__}
        cache = False
    with _LOCK:
        if cache:
            _CACHE[ck] = (now(), res)
            if len(_CACHE) > 300:
                _CACHE.clear(); _CACHE[ck] = (now(), res)
        _INFLIGHT.pop(ck, None)
    ev.set()
    return res
