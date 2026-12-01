"""도로 CCTV(국가교통정보센터 ITS 오픈API, 고속도로·국도). 키는 서버 환경변수 ITS_API_KEY에만 둔다(화면·브라우저·응답으로 나가지 않음).
요청: 좌표 범위(minx,maxx,miny,maxy) + 도로 구분(ex=고속도로, its=국도) → 정규화한 목록 [{name,url,lat,lon,format,time,road}]."""
import json, time, urllib.parse, urllib.request

URL = 'https://openapi.its.go.kr:9443/cctvInfo'
_CACHE = {}
TTL = 60
MAX_ITEMS = 200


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


def parse(text):
    """응답(JSON)에서 CCTV 목록을 꺼낸다. 필드 이름이 조금 달라도(대소문자·표기) 읽도록 느슨하게 처리."""
    try:
        d = json.loads(text)
    except ValueError:
        raise ValueError('응답 형식을 읽을 수 없음')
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
                    'format': str(_pick(low, 'cctvformat', 'format') or '')[:20], 'time': str(_pick(low, 'filecreatetime', 'time') or '')[:30]})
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


def cctv_list(key, bbox, road='ex', ctype='1', http_get=_http_get, now=time.time):
    """bbox=(minx,maxx,miny,maxy). 항상 {ok, items[, note]} 반환(키 없음·오류여도 예외 없음, 키는 메시지에 넣지 않음)."""
    if not key:
        return {'ok': False, 'items': [], 'note': 'CCTV 키 없음(ITS_API_KEY)'}
    road = 'its' if road == 'its' else 'ex'
    ctype = ctype if ctype in ('1', '2', '3', '4') else '1'
    ck = (road, ctype) + tuple(round(v, 2) for v in bbox)
    hit = _CACHE.get(ck)
    if hit and now() - hit[0] < TTL:
        return hit[1]
    q = urllib.parse.urlencode({'apiKey': key, 'type': road, 'cctvType': ctype, 'minX': bbox[0], 'maxX': bbox[1], 'minY': bbox[2], 'maxY': bbox[3], 'getType': 'json'})
    try:
        text = http_get(f'{URL}?{q}')
        items = parse(text)
        res = {'ok': True, 'items': items[:MAX_ITEMS]}
        if not items:
            res['note'] = shape(text)
        if len(items) > MAX_ITEMS:
            res['note'] = f'{len(items)}곳 중 {MAX_ITEMS}곳만 표시 — 지도를 확대하세요'
    except Exception as e:                       # 키가 들어 있는 주소는 메시지에 넣지 않는다
        res = {'ok': False, 'items': [], 'note': 'CCTV 조회 실패: ' + type(e).__name__}
    _CACHE[ck] = (now(), res)
    if len(_CACHE) > 300:
        _CACHE.clear()
    return res
