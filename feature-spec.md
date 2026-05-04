# Globe.gl 세계 지구본 웹앱 — Feature Spec

## 1. 프로젝트 개요

| 항목 | 내용 |
|------|------|
| **프로젝트명** | PJ_Globe |
| **경로** | `/Users/charlie/Codes/PJ_Globe/` |
| **핵심 라이브러리** | globe.gl (WebGL 기반 3D 지구본) |
| **TTS** | Web Speech API (브라우저 내장, AWS 불필요) |
| **백엔드** | 없음 — 순수 정적 HTML/CSS/JS |
| **참고 프로젝트** | `Py_Map` (데이터 구조, 도시 데이터 재활용) |

---

## 2. 기술 스택

```
Frontend Only (Static Web App)
├── globe.gl           — WebGL 3D 지구본 렌더링
├── three.js           — globe.gl 내부 의존성 (자동 포함)
├── Web Speech API     — 브라우저 내장 TTS (SpeechSynthesis)
├── Service Worker     — 정적 리소스/지도 데이터 로컬 캐시
├── Cache Storage      — 첫 로딩 이후 인터넷 재다운로드 최소화
├── Vanilla JS (ES6+)  — 프레임워크 없음, 의존성 최소화
└── CSS3               — UI 패널, 툴팁, 반응형 레이아웃
```

---

## 3. 디렉토리 구조

```
PJ_Globe/
├── index.html                  ← 진입점, 전체 UI 레이아웃
├── service-worker.js           ← 앱 셸/데이터/라이브러리 프리캐시
├── cache-manifest.json         ← 캐시 대상 파일 목록 + 버전
├── feature-spec.md             ← 이 파일
├── css/
│   └── style.css               ← 글로벌 스타일, 패널, 툴팁
├── js/
│   ├── main.js                 ← 앱 초기화, globe 인스턴스 생성
│   ├── layers.js               ← 각 레이어(국가/주/도시) 등록
│   ├── tts.js                  ← Web Speech API 래퍼
│   ├── tooltip.js              ← 마우스 위치 툴팁 UI
│   └── data-loader.js          ← fetch + 데이터 전처리
├── vendor/
│   └── globe.gl.min.js          ← CDN 대신 로컬 고정 버전 사용 (three.js 포함 번들)
└── data/
    ├── countries.geojson       ← 세계 국가 경계 (Natural Earth 110m)
    ├── us-states.geojson       ← 미국 50개 주 경계
    ├── world-cities.json       ← 세계 수도 + 주요도시 (커스텀 빌드)
    └── us-states-data.json     ← Py_Map에서 추출 (주도, 주요도시 좌표)
```

---

## 4. 데이터 소스 & 준비

### 4-1. 세계 국가 경계 (`countries.geojson`)
- **소스**: Natural Earth 110m Admin-0 Countries
- **사용 필드**: `ADMIN` (국가명), `ISO_A2`, `ISO_A3`

### 4-2. 미국 주 경계 (`us-states.geojson`)
- **소스**: US Census TIGER/Line 또는 Natural Earth Admin-1
- **사용 필드**: `name` (주 이름)

### 4-3. 세계 도시 데이터 (`world-cities.json`)
- **소스**: 수동 큐레이션 (수도 + 인구 100만 이상 주요도시)
- **출력 구조**:
```json
[
  {
    "name": "Tokyo",
    "country": "Japan",
    "type": "Capital",
    "lat": 35.6897,
    "lon": 139.6922,
    "population": 37732000
  }
]
```

### 4-4. 미국 주 데이터 (`us-states-data.json`)
- **소스**: `Py_Map/US_States_Data.json` — 기존 데이터 직접 재활용
- **추출 필드**: `capital`, `capital_coords`, `major_cities[]`, `state_center`, `abbreviation`

### 4-5. 로컬 데이터 번들 정책
- **목표**: 첫 브라우저 실행 시 외부 인터넷 의존을 최소화하고, 두 번째 실행부터는 즉시 로딩에 가깝게 진입
- **범위**: 앱 실행에 필요한 지도 데이터, 도시 데이터, globe.gl 번들 라이브러리, CSS/JS 파일
- **방식**:
  - CDN URL 사용 금지 또는 fallback 용도로만 유지
  - 필요한 인터넷 데이터는 사전에 다운로드해 `data/`와 `vendor/`에 저장
  - `cache-manifest.json`에 파일 경로, 예상 크기, 버전을 기록
  - 최초 접속 시 Service Worker가 앱 셸과 데이터 파일을 Cache Storage에 프리캐시
  - 이후 실행은 `cache-first` 전략으로 로컬 캐시를 우선 사용

---

## 5. globe.gl 레이어 구성

```
Globe Instance
├── Layer 1: Globe Texture (지구 표면)
├── Layer 2: Country Polygons       ← hover → 영역 fill + 툴팁 / click → TTS (국가명)
├── Layer 3: US State Polygons      ← hover → state 영역 fill + 툴팁 / click → TTS (주명)
├── Layer 4: World Capitals         ← hover → 툴팁 / click → TTS ("X in Y")
├── Layer 5: Major World Cities     ← hover → 툴팁 / click → TTS ("X in Y")
├── Layer 6: US State Capitals/Cities ← hover → 툴팁 / click → TTS ("X in State")
└── Layer 7: City Labels            ← 비활성화 (상시 라벨 표시 없음)
```

---

## 6. TTS 발화 텍스트 템플릿

> **트리거: 마우스 클릭 (이전: hover)**
> hover는 툴팁 표시 전용. 음성은 클릭 시에만 발화.

| 대상 | 클릭 시 발화 텍스트 |
|------|------------|
| 국가 클릭 | `"Japan"` |
| 수도 클릭 | `"Tokyo in Japan"` |
| 주요도시 클릭 | `"Osaka in Japan"` |
| 미국 주 클릭 | `"California"` |
| 미국 주도 클릭 | `"Sacramento in California"` |
| 미국 주요도시 클릭 | `"Los Angeles in California"` |

---

## 7. UI 레이아웃

```
┌─────────────────────────────────────────────────────────┐
│  🌐 World Globe                                         │  ← 헤더
│  [Country Borders ✓] [US States ✓] [Capitals ✓]        │
│  [Major Cities ✓] [🔊 TTS ✓] [South Korea] [USA] [Europe] │
│  [ Search place…                         ] [Search]    │  ← 이동/검색 UI
├─────────────────────────────────────────────────────────┤
│                                                         │
│                  [  3D Globe  ]                         │  ← 메인 뷰
│                 /   WebGL     \                         │
│                                                         │
│  ┌─────────────────────┐                               │
│  │ 📍 Japan            │  ← 마우스 위치 툴팁           │
│  │ Tokyo (Capital)     │                               │
│  └─────────────────────┘                               │
├─────────────────────────────────────────────────────────┤
│  Drag to rotate | Scroll to zoom | Click to hear        │  ← 하단 힌트
└─────────────────────────────────────────────────────────┘
```

---

## 8. 구현 단계 (Phases)

- [x] Phase 1: 프로젝트 셋업 (디렉토리, index.html, globe.gl CDN)
- [x] Phase 2: 데이터 준비 (GeoJSON 다운로드, 도시 데이터 변환)
- [x] Phase 3: 국가 레이어 (경계 폴리곤, hover fill/툴팁, click TTS)
- [x] Phase 4: 미국 주 레이어 (경계 폴리곤, hover fill/툴팁, click TTS)
- [x] Phase 5: 도시 마커 레이어 (수도/주요도시/주도)
- [x] Phase 6: TTS & UI 폴리싱 (레이어 토글, 툴팁, 반응형)
- [x] Phase 7: 로딩 UI (프로그레스바 + 단계별 메시지)
- [x] Phase 8: UX 개선 (TTS 클릭 전환, 자동회전 제거, 노란색 버그 수정)
- [x] Phase 9: 첫 브라우저 실행 시간 단축 (로컬 번들 + Service Worker 캐시)

---

## 7-1. 로딩 화면 상세 스펙 (Phase 7)

### 로딩 화면 레이아웃
```
┌──────────────────────────────────┐
│                                  │
│         🌐  (pulsing animation)  │
│      World Globe                 │
│                                  │
│  Downloading world map data…     │  ← 단계별 메시지
│  ████████████████░░░░  78%       │  ← 프로그레스 바
│                              78% │  ← 퍼센트 수치
│                                  │
└──────────────────────────────────┘
```

### 로딩 단계 & 진행률 구간

| 단계 | 메시지 | 진행률 |
|------|--------|--------|
| 초기화 | `Initializing globe engine…` | 0% |
| countries.geojson (14MB) 다운로드 | `Downloading world map data (14 MB)…` | 0 → 83% |
| us-states.geojson (89KB) | `Downloading US state borders…` | 83 → 84% |
| world-cities.json (25KB) | `Downloading city data…` | 84 → 84.1% |
| us-states-data.json (10KB) | `Downloading US city data…` | 84.1 → 85% |
| 폴리곤 레이어 생성 | `Building country borders…` | 87% |
| 도시 마커 생성 | `Placing city markers…` | 93% |
| 도시 툴팁 준비 | `Preparing city tooltips…` | 98% |
| 완료 | (400ms pause → 오버레이 숨김) | 100% |

### 구현 방식

- **`data-loader.js`**: `fetch` + `ReadableStream` (`.body.getReader()`)으로 청크 단위 실제 바이트 수신량 추적
- **파일 크기 가중치**: `countries.geojson` 14MB가 전체의 99%, 나머지 3개 파일은 1% 미만
- **진행률 공식**: `(총 수신 바이트 / 전체 예상 바이트) × 85%` → 데이터 다운로드 구간 0~85%
- **레이어 구성** 진행률: 87% → 93% → 98% → 100% (하드코딩)
- **완료 딜레이**: 100% 도달 후 400ms 유지 후 오버레이 fade-out

### CSS 애니메이션

| 요소 | 효과 |
|------|------|
| `🌐` 아이콘 | `globe-pulse` — scale 1.0 ↔ 1.08, 2초 주기 |
| 프로그레스 바 채우기 | `width` CSS transition 0.35s ease-out |
| 바 위 shimmer | `shimmer` — 흰색 하이라이트 좌→우 sweep, 1.4초 |
| 바 색상 | `linear-gradient(#2266cc → #44aaff → #66ddff)` + glow |

---

## 8-1. UX 개선 상세 스펙 (Phase 8)

### 변경 1 — TTS 트리거: hover → click

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 폴리곤(국가/주) | `onPolygonHover` → TTS | `onPolygonHover` → 툴팁만 / `onPolygonClick` → TTS |
| 도시 마커 | `onPointHover` → TTS | `onPointHover` → 툴팁만 / `onPointClick` → TTS |
| 이유 | 마우스 이동만 해도 음성이 나와 불편 | 의도한 클릭에만 음성 발화 |

- **수정 파일**: `js/layers.js`
- `tts.speak()` 호출을 `onPolygonHover` / `onPointHover` 에서 제거하고 `onPolygonClick` / `onPointClick` 콜백으로 이동
- 툴팁(`tooltip.show()`)은 여전히 hover에서 유지
- TTS 발화는 `setTimeout`으로 지연시키지 않는다. 브라우저가 사용자 제스처 밖의 `speechSynthesis.speak()`를 차단할 수 있으므로 click 콜백에서 즉시 발화한다.
- 중복 클릭 방지는 발화 지연 방식이 아니라 `lastText + timestamp` 기반 300ms 반복 차단으로 처리한다.
- `globe.gl` click 콜백이 내부적으로 지연 실행될 수 있으므로 첫 `pointerdown` / `keydown`에서 Web Speech API를 무음 utterance로 unlock한다.

### 변경 2 — 자동 회전 비활성화

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 초기 상태 | `ctrl.autoRotate = true` | `ctrl.autoRotate = false` |
| 드래그 후 | 8초 후 자동 재개 타이머 | 타이머 없음, 항상 정지 |
| Reset 버튼 | `ctrl.autoRotate = true` 재활성화 | 뷰만 원점 복귀, 회전 없음 |

- **수정 파일**: `js/main.js`
- `autoRotateTimer` 및 `pointerup` 이벤트 리스너 제거

### 변경 3 — 지구 전체 노란색 버그 수정

| 항목 | 원인 | 수정 |
|------|------|------|
| `polygonSideColor` | `rgba(0,80,180,0.06)` — 블루 tint 누적 | → `rgba(0,0,0,0)` 완전 투명 |
| 국가 경계선 | 별도 `pathsData` 굵은 국경 레이어가 polygon stroke와 겹쳐 두 줄처럼 보임 | → `COUNTRY_BORDER_PATHS_ENABLED = false`로 굵은 path 레이어 비활성화, polygon stroke만 표시 |
| US 주 기본 fill | `rgba(255,200,80,0.18)` × 52개 누적 → 노란 cast | → `rgba(0,0,0,0)` 완전 투명 |
| US 주 hover fill | `rgba(255,210,80,0.55)` | 유지 (hover 시에만 노란색) |
| US 주 경계선 | `rgba(255,220,80,0.9)` | 유지 (선만 노란색) |

- **수정 파일**: `js/layers.js`
- US 주 표현 방식: **면 채우기 없음 + 경계선(stroke)만** 노란색으로 표시
- 굵은 국가 경계 path 레이어는 polygon stroke와 중복되어 두 줄처럼 보이므로 `COUNTRY_BORDER_PATHS_ENABLED = false` 상태로 둔다.
- 기존 국가 polygon stroke는 유지하고, 미국 주 경계선은 기존 노란색 stroke를 그대로 사용한다.
- WebGL transparent polygon 블렌딩 누적 현상 근본 해결

### 변경 4 — GeoJSON 기반 국가/주 영역 인식

| 항목 | 원인 | 수정 |
|------|------|------|
| 미국 밖에서 `Virginia` tooltip 표시 | `globe.gl` 내부 폴리곤 hover hit-test가 일부 `MultiPolygon`을 실제 영역 밖에서도 후보로 반환 | globe.gl hover 결과를 신뢰하지 않고, 현재 마우스가 가리키는 실제 지구 좌표를 GeoJSON 내부 판정으로 재계산 |
| 미국 본토 위에서 국가 `United States`와 주 경계가 겹침 | 국가 폴리곤과 state 폴리곤이 같은 위치에 중첩 | `countries.geojson`에서 `US` 국가 폴리곤을 제외하고, 미국은 `us-states.geojson`의 state 단위만 hit-test/hover 대상으로 사용 |
| 작은 국가/섬 또는 주 경계 오판정 | 큰 국가 polygon이 작은 polygon보다 먼저 잡히거나, 비정상 ring이 포함됨 | US state 우선, 면적이 작은 feature 우선 정렬 + bbox/grid 후보 탐색 + degenerate ring 제거 |
| 지구본 전체가 노랗게 보임 | 잘못 hover된 US state가 `hover fill` 색상으로 선택 상태가 됨 | 검증 실패 시 `hovered = null`, tooltip 숨김, fill highlight 비활성화 |
| 의도치 않은 국가/주 이름 TTS | 잘못 hit-test된 polygon에 click 이벤트가 들어올 수 있음 | click TTS도 동일한 GeoJSON point-in-polygon 검사를 통과한 경우에만 실행 |

- **수정 파일**: `js/layers.js`, `js/main.js`
- `setupPolygonLayer()`는 `onPolygonHover(f)` 결과를 source of truth로 쓰지 않고, renderer DOM의 `pointermove` / `click` 이벤트에서 직접 hit-test한다.
- `getMouseGlobeCoordsFromCamera(globe)`가 카메라 ray와 globe sphere의 교차점을 계산해 `{ lat, lng }`를 얻고, 실패 시 `globe.toGlobeCoords(mouseX, mouseY)`로 fallback한다.
- `createFeatureHitTester(features)`가 모든 국가/미국 주 feature를 `Polygon` / `MultiPolygon` ring 단위로 전처리한다.
- 각 ring은 longitude unwrap, bbox, 중심 경도, 면적을 캐시하고, 면적이 0에 가까운 ring은 무시한다.
- 5도 단위 grid index(`HIT_TEST_CELL_SIZE = 5`)로 후보 feature를 좁힌 뒤 point-in-polygon 검사를 수행한다.
- 후보 정렬은 **US state 우선 → 작은 면적 우선**이다. 따라서 미국 영역은 국가가 아니라 state 단위로 hover/click된다.
- 캐시된 이전 `layers.js`가 남지 않도록 `cache-manifest.json`, `service-worker.js`, `js/data-loader.js`의 cache version을 함께 증가
- Service Worker 업데이트 후 기존 탭이 이전 JS를 계속 쓰지 않도록 `controllerchange` 시 1회 자동 reload

### 변경 5 — 국가/미국 주 hover fill 복구

| 대상 | 기본 fill | hover fill | 렌더링 altitude |
|------|-----------|------------|-----------------|
| 국가 | `rgba(100,160,220,0.12)` | `rgba(100,190,255,0.35)` | `0.006` |
| 미국 주 | `rgba(0,0,0,0)` | `rgba(255,210,80,0.55)` | `0.006` |

- **수정 파일**: `js/layers.js`
- `hovered` feature가 바뀔 때마다 `globe.polygonCapColor(capColor)`를 다시 호출해 globe.gl polygon cap material을 갱신한다.
- 국가 hover는 국가 전체 영역을 파란색 계열로 채우고, 미국은 `United States` 국가 영역이 아니라 개별 state 영역만 노란색으로 채운다.
- 커스텀 hit-test가 `null`을 반환하면 hover fill도 즉시 해제되어, 잘못된 영역 판정이 색상 highlight로 번지지 않는다.

### 변경 6 — hover fill 일부 누락 및 경계선 오차 방지

| 항목 | 원인 | 수정 |
|------|------|------|
| hover된 나라/주 내부 일부가 색칠되지 않음 | polygon cap mesh가 성기거나 지구 표면과 너무 가까움 | `polygonCapCurvatureResolution = 1`, 공통 altitude `0.006`으로 표면보다 살짝 위에서 렌더링 |
| 직선 경계처럼 보이는 미색칠 영역 | globe.gl 기본 cap 곡률 해상도(`5`)가 큰 polygon에서 너무 성김 | `polygonCapCurvatureResolution = 1`로 낮춰 cap mesh를 더 촘촘하게 생성 |
| hover fill과 경계선이 화면 가장자리에서 어긋남 | hover fill을 경계선보다 높은 altitude에 올리면 원근 투영 parallax가 생김 | hover 여부와 관계없이 국가/주 fill과 경계선을 모두 같은 altitude `0.006`에서 렌더링 |
| hover 전환 중 색칠 잔상/부분 누락 | transition 중간 프레임에서 depth 정렬이 흔들림 | `polygonsTransitionDuration(0)`으로 hover fill 변경을 즉시 반영 |

- **수정 파일**: `js/layers.js`
- `polygonCapColor` accessor를 안정적인 단일 함수로 유지하고, `hovered` 상태 변경 시 같은 accessor를 다시 주입해 색상만 재계산한다.
- `polygonAltitude`를 hover 상태와 분리해 고정값으로 유지한다. 화면 중심보다 주변부에서 오차가 커지는 현상은 고도 차이의 원근 투영 효과이므로, altitude 차이를 없애는 방식으로 해결한다.

### 변경 7 — 렌더링 전 GeoJSON runtime sanitize

| 항목 | 원인 | 수정 |
|------|------|------|
| Virginia hover 시 전 지구본이 반투명 노란색으로 덮임 | `us-states.geojson`의 Virginia `MultiPolygon`에 면적 0짜리 degenerate polygon이 포함되어 globe.gl cap triangulation이 비정상 mesh를 만들 수 있음 | `globe.polygonsData()`에 넘기기 전 zero-area polygon/ring 제거 |
| Maryland/Virginia 공유 경계 데이터 아티팩트 | Maryland에도 같은 collinear zero-area polygon이 포함됨 | 특정 주 이름 분기가 아니라 모든 Polygon/MultiPolygon에 공통 sanitize 적용 |
| hit-test와 렌더링 데이터 불일치 | hit-test index는 zero-area ring을 무시하지만 렌더러는 원본 GeoJSON을 그대로 받음 | `sanitizePolygonFeatures()` 결과를 렌더링과 hit-test 양쪽에서 함께 사용 |

- **수정 파일**: `js/layers.js`, `js/main.js`
- `sanitizePolygonFeatures()`는 feature geometry를 검사해 outer ring 면적이 `1e-9` 미만인 polygon을 제거한다.
- `Polygon`은 outer ring이 유효할 때만 유지하고, hole ring 중 면적 0에 가까운 것은 제거한다.
- `MultiPolygon`은 유효한 polygon member만 유지한다. 모든 member가 제거되면 해당 feature도 제거한다.
- geometry가 바뀐 feature만 shallow clone하고, 정상 feature는 기존 object를 유지해 hover의 `f === hovered` identity 비교가 안정적으로 동작하게 한다.
- `main.js`는 국가/미국 주 배열을 처음부터 sanitize한 뒤 `setupPolygonLayer()`와 토글에 전달한다.
- `setupPolygonLayer().setFeatures()`도 방어적으로 다시 sanitize해, 향후 unsanitized 데이터가 들어와도 렌더러에 degenerate polygon이 전달되지 않게 한다.
- 현재 데이터 기준 sanitize 결과: Maryland `2 → 1` polygons, Virginia `3 → 2` polygons.

### 변경 8 — zoom-in 범위 조정

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| OrbitControls 최소 거리 | `ctrl.minDistance = 95` | `ctrl.minDistance = globe.getGlobeRadius() + 20` |

- **수정 파일**: `js/main.js`
- globe.gl의 기본 globe radius가 약 `100`이므로, 절대 거리 `20`은 카메라가 지구 표면 안쪽으로 들어갈 수 있다.
- zoom-in 제한은 표면으로부터 약 `20` 단위 밖에 카메라를 두는 방식으로 해석한다. 실제 OrbitControls 최소 거리는 약 `120`이다.
- `maxDistance = 700`은 유지해 기존 zoom-out 범위는 바꾸지 않는다.

### 변경 9 — Capitals & Major Cities 레이어 재활성화

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 도시 레이어 상태 | `CITY_LAYERS_ENABLED = false` | `CITY_LAYERS_ENABLED = true` |
| 도시 데이터 로딩 | `world-cities.json`, `us-states-data.json` 주석 처리 | 두 JSON 모두 로딩 및 캐시 대상 포함 |
| 수도/주도 색상 | 기존 빨강/노랑 혼합 | 빨간색 `#ff3344` |
| 주요도시 색상 | 기존 초록/하늘색 혼합 | 파란색 `#1e90ff` |
| 수도/주도 점 크기 | `0.048` / `0.044` | `0.024` |
| 주요도시 점 크기 | `0.034` / `0.032` | `0.026` |
| 도시 점 altitude | `0.012` | `0.032` |
| 화면 표시 점 | WebGL point cap만 사용 | 같은 고도에 CSS2D 원형 점 추가 (`6px`/`7px`) |
| 상시 라벨 표시 | 수도/주도 라벨 생성 | 라벨 레이어 비활성화, hover 툴팁만 표시 |
| hover 우선순위 | 국가/주 polygon이 도시 점 hover를 덮을 수 있음 | 도시 점 screen-space hit-test를 polygon보다 먼저 검사 |
| 도시 클릭 TTS | `"X, capital of Y"` / `"X, major city in Y"` | `"X in Y"` |

- **수정 파일**: `js/main.js`, `js/layers.js`, `css/style.css`, `js/data-loader.js`, `service-worker.js`, `cache-manifest.json`
- `Capitals & Cities` 토글은 다시 표시하고, `Labels` 토글은 숨긴다.
- 세계 도시는 `world-cities.json`에서 로딩하되 United States 항목은 기존처럼 제외하고, 미국 도시는 `us-states-data.json`의 state 기반 데이터를 사용한다.
- 도시 클릭 시 세계 도시는 `도시이름 in 나라`, 미국 도시는 `도시이름 in 주 이름` 형식으로 발화한다.
- 도시 점은 polygon보다 높은 altitude에 배치해 지구본 위에서 잘 보이게 한다.
- polygon hover/click 처리 전에 `getPointAtPointer()`가 도시 점 screen-space hit-test를 먼저 수행한다. 도시 점 위에서는 국가/주 영역으로 인식하지 않는다.
- 도시의 실제 표시 점은 `htmlElementsData()`로 같은 lat/lng/altitude에 올려, hit-test 중심과 화면의 점 중심이 일치하게 한다.
- CSS2D 점은 depth buffer를 쓰지 않으므로 `isPointFacingCamera()`로 지구 앞면/가장자리 점만 표시한다.
- 도시 hover 툴팁과 click TTS도 globe.gl의 작은 WebGL point raycast가 아니라 `getPointAtPointer()` 결과를 사용한다.
- 라벨은 미리 표시하지 않고, 국가/주 영역 또는 도시 점 위에 마우스를 올렸을 때 해당 툴팁만 표시한다.

### 변경 10 — View preset과 지명 검색 이동

| 항목 | 동작 |
|------|------|
| Reset View | South Korea 중심으로 이동 |
| USA 버튼 | 미국 중심으로 이동 |
| Europe 버튼 | 유럽 중심으로 이동 |
| 검색창 | 국가, 미국 주, 세계 도시, 미국 도시, 고정 지역명 후보를 pull-down으로 제공 |
| Search 버튼 | 선택/입력된 지명을 화면 중심으로 카메라 이동 |

- **수정 파일**: `index.html`, `css/style.css`, `js/main.js`, `js/data-loader.js`, `service-worker.js`, `cache-manifest.json`
- 고정 view target은 South Korea, USA, Europe을 `VIEW_TARGETS`에 정의한다.
- 검색 인덱스는 로딩된 `countries.geojson`, `us-states.geojson`, `world-cities.json`, `us-states-data.json`에서 생성한다.
- 국가/미국 주 검색 위치는 GeoJSON feature의 가장 큰 outer ring bounding center를 사용한다. 도시 검색 위치는 도시 데이터의 lat/lon을 그대로 사용한다.
- 검색은 exact match, prefix match, contains match 순서로 해석한다.
- 헤더 버튼 영역은 flex-wrap으로 배치하고, 검색창은 버튼 줄 아래 별도 row에 둔다. 화면 폭이 좁으면 버튼들이 자연스럽게 두 줄 이상으로 접힌다.

---

## 8-2. 첫 브라우저 실행 시간 단축 상세 스펙 (Phase 9)

### 목표

- 첫 실행에서 외부 인터넷 다운로드 시간을 줄이고, CDN/네트워크 상태에 따른 로딩 지연을 제거
- 최초 1회 로딩 후에는 지도 데이터와 라이브러리를 로컬 캐시에서 읽어 재실행 속도 개선
- 오프라인 또는 느린 네트워크에서도 기본 지구본 화면이 동작하도록 구성

### 최적화 전략

| 전략 | 내용 | 기대 효과 |
|------|------|-----------|
| 외부 라이브러리 로컬화 | `globe.gl` 번들을 `vendor/`에 저장하고 `index.html`에서 로컬 파일 참조 | CDN DNS/TLS/다운로드 지연 제거 |
| 지도 데이터 로컬 번들 | `countries.geojson`, `us-states.geojson`, 도시 JSON을 `data/`에 포함 | 실행 중 인터넷 fetch 제거 |
| Service Worker 프리캐시 | `install` 단계에서 HTML/CSS/JS/vendor/data 파일을 Cache Storage에 저장 | 두 번째 실행부터 로컬 캐시 우선 로딩 |
| 캐시 우선 로딩 | 정적 파일은 `cache-first`, HTML은 `network-first` 또는 `stale-while-revalidate` | 빠른 재방문 + 업데이트 반영 균형 |
| 데이터 압축 | `.geojson`은 `.geojson.gz` 또는 `.json.gz`로 압축 제공 가능 | 최초 다운로드 크기 감소 |
| 단계적 데이터 로딩 | 초기 화면은 저해상도 국가 경계로 먼저 렌더링, 상세 데이터는 백그라운드 로딩 | 첫 화면 표시 시간 단축 |
| 캐시 버전 관리 | `CACHE_VERSION = 'pj-globe-v1'`처럼 버전 키를 명시 | 데이터 갱신 시 오래된 캐시 제거 |

### 권장 로딩 순서

1. `index.html`, `css/style.css`, 핵심 JS만 먼저 로드
2. `vendor/globe.gl.min.js` 로컬 파일 로드
3. 저용량 기본 데이터(`world-cities.json`, `us-states-data.json`) 로드
4. 지구본 인스턴스 생성 및 빈 globe/텍스처 표시
5. `countries.geojson`처럼 큰 파일은 캐시 확인 후 백그라운드 로드
6. 데이터 준비 완료 시 국가/주 경계 레이어를 점진적으로 추가

### Service Worker 캐시 정책

| 리소스 | 전략 | 비고 |
|--------|------|------|
| `/index.html` | `network-first` | 새 배포 반영 우선 |
| `/css/*.css` | `stale-while-revalidate` | 즉시 표시 후 백그라운드 갱신 |
| `/js/*.js` | `stale-while-revalidate` | 앱 로직 갱신 가능 |
| `/vendor/*.js` | `cache-first` | 버전 고정 파일 |
| `/data/*.json`, `/data/*.geojson` | `cache-first` | 큰 데이터 재다운로드 방지 |

### 구현 파일

- **`service-worker.js`**
  - `install`: `cache-manifest.json` 기준으로 핵심 파일 프리캐시
  - `activate`: 이전 캐시 버전 삭제
  - `fetch`: 리소스 유형별 캐시 전략 적용
- **`cache-manifest.json`**
  - 캐시 버전, 파일 목록, 예상 크기 기록
  - 데이터 파일 변경 시 버전 증가
- **`js/data-loader.js`**
  - `caches.match()`로 로컬 캐시 확인 후 `fetch`
  - 캐시 hit/miss 상태를 로딩 메시지에 표시
- **`index.html`**
  - `navigator.serviceWorker.register('/service-worker.js')` 등록
  - CDN script를 로컬 `vendor/` script로 교체

### 로딩 메시지 추가

| 상황 | 메시지 |
|------|--------|
| 캐시 초기화 | `Preparing local map cache…` |
| 로컬 캐시 사용 | `Loading map data from local cache…` |
| 최초 프리캐시 | `Saving map data for faster next launch…` |
| 캐시 업데이트 | `Updating local map cache…` |
| 오프라인 실행 | `Offline mode: using saved map data…` |

### 주의사항

- “인터넷 데이터를 모두 다운로드”는 앱 실행에 필요한 파일로 범위를 제한한다. 전체 외부 웹 데이터를 저장하는 방식은 용량, 저작권, 갱신 문제 때문에 사용하지 않는다.
- 지도 원본 데이터 라이선스를 확인하고 `data/README.md`에 출처와 버전을 기록한다.
- `file://`로 직접 열면 Service Worker가 동작하지 않으므로 로컬 서버(`python -m http.server`, Live Server 등)로 실행한다.
- Service Worker는 HTTPS 또는 `localhost`에서만 정상 동작한다.
- 캐시된 대용량 GeoJSON이 오래 남을 수 있으므로 캐시 버전 변경 시 이전 캐시를 반드시 삭제한다.

---

## 9. 주의사항

| 이슈 | 해결책 |
|------|--------|
| Web Speech API 음성 로딩 딜레이 | `onvoiceschanged` 이벤트 대기 후 초기화 |
| US States + 국가 폴리곤 겹침 | Z-order: US States를 Countries 위에 렌더링 |
| 낮은 zoom에서 레이블 과밀 | zoom level threshold로 조건부 표시 |
| TTS debounce | `setTimeout` 지연 금지. 즉시 발화 + 300ms 반복 클릭 차단 |
| Web Speech API 사용자 제스처 차단 | 첫 `pointerdown` / `keydown`에서 TTS unlock 후 click 콜백에서 즉시 `speechSynthesis.speak()` 호출 |
| CORS (로컬 파일) | `python -m http.server` 또는 Live Server로 서빙 |
| 폴리곤 노란색 누적 | `polygonSideColor` 투명화 + US 주 fill 제거로 해결 |
| 미국 밖에서 특정 US state tooltip 표시 | `globe.toGlobeCoords()` + GeoJSON point-in-polygon 검증으로 실제 state 내부 hover만 허용 |
| 첫 실행 네트워크 지연 | 외부 라이브러리/지도 데이터를 로컬 번들화하고 Service Worker 캐시 사용 |
| 캐시 데이터 stale 문제 | `cache-manifest.json` 버전 증가 시 이전 Cache Storage 삭제 |

---

## 10. Py_Map과의 비교

| 항목 | Py_Map | PJ_Globe |
|------|--------|----------|
| 지도 유형 | 2D Choropleth | 3D 지구본 |
| 프레임워크 | Python Dash | 순수 JS (globe.gl) |
| TTS | AWS Polly (유료) | Web Speech API (무료) |
| 범위 | US + Europe | 전세계 |
| 미국 주 | ✓ (색상 + GDP) | ✓ (경계 + 주도) |
| 인터랙션 | Click → 오디오 | Click → 오디오 / Hover → 툴팁 |
| 서버 필요 | Python 서버 필요 | 정적 파일 서버 |
| 데이터 재활용 | — | US_States_Data.json 재활용 |
