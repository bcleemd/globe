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
    ├── countries-low.geojson   ← 초기 로딩용 단순화 국가 경계
    ├── us-states.geojson       ← 미국 50개 주 경계
    ├── world-cities.json       ← 세계 수도 + 주요도시 (커스텀 빌드)
    └── us-states-data.json     ← Py_Map에서 추출 (주도, 주요도시 좌표)
```

---

## 4. 데이터 소스 & 준비

### 4-1. 세계 국가 경계 (`countries.geojson`)
- **소스**: Natural Earth 110m Admin-0 Countries
- **사용 필드**: `name` (국가명), `ISO3166-1-Alpha-2`, `ISO3166-1-Alpha-3`
- **초기 LOD**: `countries-low.geojson`은 `countries.geojson`에서 파생한 단순화 버전이며 첫 렌더링에 사용한다.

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
├── Layer 2: Country Polygons       ← desktop hover → fill/tooltip, desktop click → TTS, mobile tap → selected fill/tooltip/TTS
├── Layer 3: US State Polygons      ← desktop hover → fill/tooltip, desktop click → TTS, mobile tap → selected fill/tooltip/TTS
├── Layer 4: World Capitals         ← desktop hover → tooltip, desktop click → TTS, mobile tap → tooltip/TTS
├── Layer 5: Major World Cities     ← desktop hover → tooltip, desktop click → TTS, mobile tap → tooltip/TTS
├── Layer 6: US State Capitals/Cities ← desktop hover → tooltip, desktop click → TTS, mobile tap → tooltip/TTS
└── Layer 7: City Labels            ← 비활성화 (상시 라벨 표시 없음)
```

---

## 6. TTS 발화 텍스트 템플릿

> **트리거: desktop click / mobile tap (이전: hover)**
> desktop hover는 툴팁/색칠 표시 전용. 모바일은 hover가 없으므로 tap으로 선택 highlight, 툴팁, 음성 발화를 함께 실행한다.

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
│  [ Search place…                                  ]    │  ← 이동/검색 UI (선택 즉시 검색)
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
- [x] Phase 10: 모바일 입력환경 자동 감지 + tap 기반 선택 highlight
- [x] Phase 11: Desktop drag/click 분리로 회전 중 TTS 오발화 방지
- [x] Phase 12: 성능 개선 Phase A (hover hit-test throttle + drag 중 hover 중지)
- [x] Phase 13: Drag 종료 후 2초 이내 관성 감속 완료
- [x] Phase 14: 저사양 모바일/데스크탑 부드러움 리팩토링
- [x] Phase 15: 2026-05-07 Chrome WebGL/초기 로딩 안정화 및 진단 문서화
- [x] Phase 16: 검색 결과 강조 및 시각적 피드백 제공 (나라 구역 노란색 색칠, 도시 점 크게 키우고 pulsing 애니메이션 추가, 고정 툴팁 표시) & v1.1 버전 표시
- [x] Phase 17: 2026-07-29 드롭다운 선택 즉시 검색(Search 버튼 제거) 및 첫 도시 검색 강조 누락 수정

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
| countries-low.geojson (1.45MB) 다운로드 | `Downloading fast world map data (1.4 MB)…` | 병렬 데이터 로드의 대부분 |
| us-states.geojson (89KB) | `Downloading US state borders…` | 병렬 데이터 로드 |
| world-cities.json (25KB) | `Downloading city data…` | 병렬 데이터 로드 |
| us-states-data.json (10KB) | `Downloading US city data…` | 병렬 데이터 로드 |
| 폴리곤 레이어 생성 | `Building country borders…` | 87% |
| 도시 마커 생성 | `Placing city markers…` | 93% |
| 도시 툴팁 준비 | `Preparing city tooltips…` | 98% |
| 완료 | (400ms pause → 오버레이 숨김) | 100% |
| 상세 국가 경계 background upgrade | `Downloading detailed world map data (14 MB)…` | high profile desktop의 idle 작업, 초기 loader에는 포함하지 않음 |

### 구현 방식

- **`data-loader.js`**: `fetch` + `ReadableStream` (`.body.getReader()`)으로 청크 단위 실제 바이트 수신량 추적
- **파일 크기 가중치**: 초기 loader는 `countries-low.geojson` 1.45MB와 작은 JSON/GeoJSON 파일만 포함한다.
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
| 검색 실행 | 후보 선택 즉시 또는 Enter 입력 시 해당 지명을 화면 중심으로 카메라 이동 (변경 19) |

- **수정 파일**: `index.html`, `css/style.css`, `js/main.js`, `js/data-loader.js`, `service-worker.js`, `cache-manifest.json`
- 고정 view target은 South Korea, USA, Europe을 `CAMERA.targets`에 정의한다.
- 검색 인덱스는 초기에는 `countries-low.geojson`, `us-states.geojson`, `world-cities.json`, `us-states-data.json`에서 생성하고, 상세 국가 데이터가 background upgrade되면 `countries.geojson` 기준으로 갱신한다.
- 국가/미국 주 검색 위치는 GeoJSON feature의 가장 큰 outer ring bounding center를 사용한다. 도시 검색 위치는 도시 데이터의 lat/lon을 그대로 사용한다.
- 검색은 exact match, prefix match, contains match 순서로 해석한다.
- 헤더 버튼 영역은 flex-wrap으로 배치하고, 검색창은 버튼 줄 아래 별도 row에 둔다. 화면 폭이 좁으면 버튼들이 자연스럽게 두 줄 이상으로 접힌다.

### 변경 11 — 모바일 입력환경 자동 감지와 tap 기반 선택 highlight

| 항목 | Desktop | Mobile / Touch |
|------|---------|----------------|
| 환경 감지 | `(hover: hover) and (pointer: fine)`이면 desktop | fine hover가 없고 coarse pointer 또는 touch point가 있으면 mobile |
| 국가/주 색칠 | hover 중인 국가/주만 임시 highlight | tap한 국가/주를 selected 상태로 유지 |
| 국가/주 툴팁 | 마우스 좌표 옆 floating tooltip | 화면 하단 fixed info panel |
| 국가/주 TTS | click 시 즉시 발화 | tap 선택 시 즉시 발화 |
| 도시 툴팁 | hover 시 마우스 좌표 옆 표시 | tap 시 화면 하단 fixed info panel |
| 도시 TTS | click 시 즉시 발화 | tap 시 즉시 발화 |
| 빈 지구본 영역 | hover가 벗어나면 highlight 해제 | 빈 영역 tap 시 selected highlight와 panel 해제 |
| 지구본 회전 | drag와 hover/click 공존 | drag/pinch와 tap을 분리해 오선택 방지 |
| 하단 힌트 | `Drag to rotate · Scroll to zoom · Click to hear` | `Drag to rotate · Pinch to zoom · Tap to select and hear` |

- **수정 파일**: `js/layers.js`, `js/main.js`, `js/tooltip.js`, `css/style.css`, `service-worker.js`, `cache-manifest.json`, `js/data-loader.js`
- `detectInputEnvironment()`가 브라우저 media query와 `navigator.maxTouchPoints`를 사용해 실행 환경을 자동 판별한다.
- 판별 결과는 `document.body.dataset.inputMode`와 `body.mobile-input`에 반영한다.
- Desktop 기준은 `hover: hover` + `pointer: fine`이다. 이 경우 기존 hover 기반 polygon fill, hover tooltip, click TTS를 유지한다.
- Mobile 기준은 fine hover가 없고 `pointer: coarse` 또는 `maxTouchPoints > 0`인 환경이다. 이 경우 pointermove hover 처리는 사용하지 않고, tap 확정 시에만 hit-test를 실행한다.
- Tap 판정은 `pointerdown`과 `pointerup` 사이의 이동 거리가 `10px` 이하이고 시간이 `650ms` 이하일 때만 통과한다.
- Tap 판정을 통과하지 못한 제스처는 지구본 회전/이동 조작으로 간주하고, 국가/주 선택이나 TTS를 실행하지 않는다.
- 모바일에서 국가/주를 tap하면 해당 feature가 `highlighted` 상태가 되고, desktop hover fill과 같은 색상 규칙을 사용해 선택 영역을 칠한다.
- 모바일에서 다른 국가/주를 tap하면 selected highlight가 새 feature로 이동한다.
- 모바일에서 바다 또는 hit-test 실패 영역을 tap하면 `highlighted = null`, tooltip panel 숨김, polygon fill highlight 해제가 실행된다.
- 모바일에서 도시 점을 tap하면 polygon보다 도시 hit-test가 우선되며, polygon highlight는 해제하고 도시 tooltip panel과 TTS만 실행한다.
- 모바일 tooltip은 손가락에 가리지 않도록 커서 위치가 아니라 화면 하단 fixed panel(`#tooltip.mobile-panel`)로 표시한다.
- TTS는 브라우저 사용자 제스처 정책을 피하기 위해 tap이 확정된 `pointerup` 콜백 안에서 즉시 `tts.speak()`를 호출한다.
- `click` 이벤트는 모바일에서 별도로 TTS를 다시 실행하지 않도록 무시한다. Desktop click 동작은 기존대로 유지한다.
- Service Worker 캐시가 이전 `layers.js`/`main.js`/`tooltip.js`를 계속 쓰지 않도록 cache version을 함께 증가한다.

### 변경 12 — Desktop drag와 click 분리

| 항목 | 문제 | 수정 |
|------|------|------|
| 지구본 회전 drag | 브라우저가 drag 종료 후 `click` 이벤트도 발생시켜 drag 시작/종료 위치의 국가/도시 TTS가 실행됨 | `pointerdown`/`pointerup` 좌표 차이를 검사해 작은 이동만 click으로 인정 |
| Desktop TTS | `click` 이벤트만으로 발화 여부를 판단 | 직전 `pointerup`이 click gesture로 판정된 경우에만 TTS 실행 |
| Drag gesture | 회전 조작이어도 click callback이 뒤따를 수 있음 | 이동거리 `8px` 초과 시 drag로 간주하고 다음 click TTS를 무시 |
| Mobile tap | 기존 tap/drag 분리 유지 | 이동거리 `10px` 이하 + 시간 `650ms` 이하일 때만 tap selection 처리 |

- **수정 파일**: `js/layers.js`, `service-worker.js`, `cache-manifest.json`, `js/data-loader.js`
- Desktop에서는 `pointerdown`과 `pointerup` 사이 이동거리가 `8px` 이하일 때만 `lastDesktopPointerUpWasClick = true`로 기록한다.
- Desktop `handleClick()`은 `lastDesktopPointerUpWasClick`이 true인 경우에만 도시/국가/주 TTS를 실행한다.
- Drag로 판정된 뒤 발생하는 synthetic click은 `lastDesktopPointerUpWasClick = false` 상태이므로 무시한다.
- Desktop click은 마우스를 오래 누른 뒤 놓아도 이동거리가 작으면 click으로 인정한다. 시간 제한은 모바일 tap에만 적용한다.
- Mobile에서는 기존대로 `click` 이벤트를 무시하고, tap으로 판정된 `pointerup` 안에서만 선택 highlight와 TTS를 처리한다.
- Service Worker 캐시가 이전 gesture 판정 로직을 계속 쓰지 않도록 cache version을 함께 증가한다.

### 변경 13 — 성능 개선 Phase A

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| Desktop hover hit-test | `pointermove` 이벤트마다 즉시 도시 hit-test + GeoJSON point-in-polygon 실행 | `requestAnimationFrame` 기준으로 프레임당 최대 1회만 실행 |
| 마우스 이벤트 처리 | 마우스 이동 빈도만큼 tooltip/highlight 계산 가능 | 이벤트는 좌표만 갱신하고, 실제 계산은 rAF callback에서 병합 처리 |
| 지구본 drag 중 hover | 회전 drag 중에도 hover hit-test가 실행될 수 있음 | drag 판정 후 hover frame 취소, hit-test 중지, tooltip/highlight 해제 |
| drag 후 hover 재개 | pointer 이벤트 흐름에 따라 즉시 재계산 가능 | `pointerup` 후 90ms 뒤 hover 재개 |
| tooltip DOM update | 같은 tooltip 내용도 `innerHTML` 재주입 가능 | 내용이 바뀔 때만 `innerHTML` 갱신, 위치만 이동 |
| 모바일 tap | 기존 tap 기반 selection | 유지. 모바일은 원래 pointermove hover를 쓰지 않음 |

- **수정 파일**: `js/layers.js`, `js/tooltip.js`, `service-worker.js`, `cache-manifest.json`, `js/data-loader.js`
- `handlePointerMove()`는 desktop에서 즉시 hit-test를 실행하지 않고 `scheduleHoverUpdate()`만 호출한다.
- `scheduleHoverUpdate()`는 `requestAnimationFrame`을 사용해 pending frame이 없을 때만 hover 계산을 예약한다.
- 실제 도시/국가/주 hit-test는 `runHoverUpdate()`에서 실행한다. 따라서 많은 `pointermove` 이벤트가 들어와도 한 animation frame 안에서는 한 번만 계산된다.
- `pointerdown` 이후 이동거리가 `8px`를 넘으면 globe drag로 판정한다.
- drag 상태가 되면 pending hover frame을 취소하고, polygon highlight와 tooltip을 즉시 숨긴다.
- drag 중에는 `getPointAtPointer()`와 `getFeatureAtPointer()`를 호출하지 않는다.
- drag가 끝난 뒤에는 `90ms` 지연 후 hover 계산을 다시 허용한다. 이 지연은 OrbitControls가 마지막 관성/damping frame을 처리하는 동안 hover 계산이 경쟁하지 않게 하기 위한 값이다.
- desktop click/TTS guard는 유지한다. drag로 판정된 gesture 뒤에 브라우저가 `click` 이벤트를 발생시켜도 `lastDesktopPointerUpWasClick = false`라서 TTS가 실행되지 않는다.
- `Tooltip`은 `lastHtml`과 `lastMode`를 기억해 같은 내용의 floating tooltip 또는 mobile panel에 대해 불필요한 DOM 재작성 없이 위치만 갱신한다.
- Service Worker 캐시가 이전 입력 처리 로직을 계속 쓰지 않도록 cache version을 함께 증가한다.

### 변경 14 — Drag 종료 후 관성 감속 시간 제한

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 기본 damping | `dampingFactor = 0.08` 고정 | 평상시 `0.08`, drag 종료 후 `0.22`로 임시 증가 |
| drag 후 감속 | OrbitControls damping에만 맡김 | drag 종료 후 최대 2초 안에 잔여 관성 차단 |
| 조작 시작 | 이전 settle timer가 남을 수 있음 | 새 drag 시작 시 timer 해제 후 기본 damping 복구 |
| 자동 회전 | 비활성화 유지 | 비활성화 유지 |

- **수정 파일**: `js/main.js`, `service-worker.js`, `cache-manifest.json`, `js/data-loader.js`
- `CONTROL_DAMPING_FACTOR = 0.08`은 평상시 조작감용 기본값이다.
- `CONTROL_DRAG_END_DAMPING_FACTOR = 0.22`는 사용자가 drag를 끝낸 직후 감속을 빠르게 하기 위한 임시값이다.
- `CONTROL_DRAG_SETTLE_MAX_MS = 2000`으로 drag 종료 후 최대 감속 시간을 2초로 제한한다.
- OrbitControls의 `start` 이벤트가 발생하면 기존 settle timer를 지우고 기본 damping으로 복구한다.
- OrbitControls의 `end` 이벤트가 발생하면 damping을 `0.22`로 높이고, 2초 뒤 `enableDamping = false` 상태로 `ctrl.update()`를 한 번 호출해 남은 관성을 끊은 뒤 기본 damping으로 복구한다.
- 이 처리는 자동 회전을 켜지 않으며, view preset 이동이나 검색 이동의 `pointOfView()` 동작과 별도로 OrbitControls drag 감속에만 적용된다.
- Service Worker 캐시가 이전 `main.js`를 계속 쓰지 않도록 cache version을 함께 증가한다.

### 변경 15 — 모바일 tooltip과 도시 legend 겹침 방지

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 모바일 tooltip 위치 | 화면 하단 전체 폭 fixed panel | 화면 중앙 하단의 좁은 panel |
| 모바일 tooltip 폭 | 좌우 margin만 둔 full-width에 가까운 폭 | `max-width: min(220px, calc(100vw - 32px))` |
| 도시 legend와 충돌 | 왼쪽 아래 legend와 tooltip 영역이 겹칠 수 있음 | tooltip을 legend 위쪽으로 올리고 중앙 정렬 |
| 긴 국가/도시명 | nowrap으로 패널 밖 overflow 가능 | 모바일 tooltip 내부에서 줄바꿈 허용 |

- **수정 파일**: `css/style.css`, `service-worker.js`, `cache-manifest.json`
- `#tooltip.mobile-panel`은 `left: 50%`, `transform: translateX(-50%)`, `width: max-content`로 중앙 기준 배치한다.
- 모바일 panel의 하단 위치는 `bottom: calc(104px + env(safe-area-inset-bottom))`로 설정해 왼쪽 아래 도시 legend를 가리지 않는다.
- `.tt-title`, `.tt-sub`는 모바일 panel 안에서만 `white-space: normal`, `overflow-wrap: anywhere`를 적용한다.
- Service Worker 캐시가 이전 `style.css`를 계속 쓰지 않도록 cache version을 `2026-05-06-mobile-tooltip-v24`로 증가한다.

### 변경 16 — 카메라/zoom 설정 객체화와 altitude 단위 문서화

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| View preset 설정 | `VIEW_TARGETS` 별도 상수 | `CAMERA.targets` |
| 이동 애니메이션 시간 | `VIEW_ANIMATION_MS` 별도 상수 | `CAMERA.animationMs` |
| 최대 zoom-in 여유값 | `MIN_ZOOM_SURFACE_CLEARANCE` 별도 상수 | `CAMERA.minSurfaceClearance` |
| 최대 zoom-out 거리 | `ctrl.maxDistance = 700` inline 값 | `CAMERA.maxDistance` |
| 검색 zoom altitude | `buildSearchIndex()` 내부 숫자 literal | `CAMERA.searchAltitude` |
| 초기 카메라 | `pointOfView({ lat, lng, altitude })` inline 값 | `CAMERA.initialView` |

- **수정 파일**: `js/main.js`, `zoom-level.md`, `service-worker.js`, `cache-manifest.json`
- 카메라 관련 설정은 `CAMERA` 객체에 모아 preset, 초기 view, 검색 altitude, 사용자 zoom 한계를 한 곳에서 관리한다.
- `globe.pointOfView({ altitude })`의 `altitude`는 km/m/px이 아니라 지구 반지름 기준의 상대 거리값이다.
- `altitude`는 값이 작을수록 zoom-in, 클수록 zoom-out이다.
- `altitude`와 OrbitControls의 `ctrl.minDistance`/`ctrl.maxDistance`는 같은 단위가 아니다. 전자는 globe.gl preset용 상대 zoom 값이고, 후자는 Three.js camera distance다.
- Service Worker 캐시가 이전 `main.js`를 계속 쓰지 않도록 cache version을 함께 증가한다.

### 변경 17 — 지역 preset 버튼 altitude 통일

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| South Korea 버튼 | `altitude: 1.35` | `altitude: 1.0` |
| USA 버튼 | `altitude: 2.05` | `altitude: 1.0` |
| Europe 버튼 | `altitude: 1.9` | `altitude: 1.0` |

- **수정 파일**: `js/main.js`, `zoom-level.md`, `service-worker.js`, `cache-manifest.json`
- `CAMERA.targets.southKorea`, `CAMERA.targets.usa`, `CAMERA.targets.europe`의 초기 preset altitude를 모두 `1.0`으로 통일한다.
- Service Worker 캐시가 이전 `main.js`를 계속 쓰지 않도록 cache version을 함께 증가한다.

### 변경 18 — 초기 로딩 LOD와 성능 프로필 최적화

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 초기 국가 데이터 | `countries.geojson` 14MB 전체 로드 후 렌더 | `countries-low.geojson` 1.45MB 로드 후 즉시 렌더 |
| 상세 국가 데이터 | 첫 로딩 경로에서 blocking | desktop high profile에서 idle 시간에 백그라운드 로드 후 교체 |
| 데이터 로딩 순서 | 핵심 데이터 파일 순차 로드 | 초기 필수 데이터 병렬 로드 |
| Service Worker precache | 14MB 상세 국가 데이터 포함 | 저해상도 국가 데이터만 precache, 상세 데이터는 요청 시 cache |
| 저사양/mobile 렌더링 | bump/background/atmosphere와 모든 도시 marker 사용 | low profile에서 bump/background 생략, atmosphere off, 수도/주도 marker 우선 |
| WebGL pixel ratio | 기기 DPR 기본값 사용 | profile별 상한 적용: high 2, medium 1.5, low 1 |

- **추가 파일**: `data/countries-low.geojson`
- **수정 파일**: `js/data-loader.js`, `js/main.js`, `js/layers.js`, `service-worker.js`, `cache-manifest.json`
- `countries-low.geojson`은 `countries.geojson`의 속성은 유지하고 좌표를 단순화한 초기 렌더용 국가 경계 데이터다.
- `loadAll()`은 low country, US states, world cities, US data를 병렬로 로드한다.
- `loadDetailedCountries()`는 상세 국가 데이터를 별도 API로 제공하며, high profile desktop에서만 `requestIdleCallback()` 이후 실행한다.
- 상세 국가 데이터가 준비되면 `polygonLayer.setFeatures()`로 국가 polygon만 교체하고, 검색 인덱스도 상세 국가 중심점 기준으로 갱신한다.
- 모바일 또는 낮은 성능 profile에서는 상세 국가 데이터 자동 업그레이드를 생략해 첫 실행 후에도 CPU/네트워크 부담을 줄인다.
- Service Worker cache version은 `2026-05-07-webgl-message-v36`이다.

### 변경 19 — 드롭다운 선택 즉시 검색과 첫 도시 검색 강조 누락 수정

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 검색 실행 | 값 입력 후 Search 버튼 클릭 필요 | datalist 후보를 고르면 즉시 검색 실행, Search 버튼 제거 |
| Enter 검색 | form 암묵적 submit에 의존 | `keydown` Enter 핸들러에서 직접 실행 |
| 첫/두 번째 도시 검색 강조 | 반짝이는 pulse ring과 화살표가 표시되지 않음 | 첫 검색부터 정상 표시 |
| 강조 클래스 적용 방식 | `htmlElementsData()` 재바인딩으로 마커 재생성 유도 | 이미 생성된 마커 DOM에 `searched` 클래스를 직접 토글 |
| 강조 대상이 없는 항목(Europe 등) | 직전 검색 강조가 그대로 남음 | 이전 강조를 해제 |

- **수정 파일**: `index.html`, `js/main.js`, `js/layers.js`, `service-worker.js`, `cache-manifest.json`
- 원인: globe.gl(three-globe)의 HTML elements layer는 데이터 join 시 **신규 항목에만** `htmlElement` accessor를 호출한다. 같은 도시 객체 배열을 다시 바인딩하면 기존 엘리먼트가 그대로 재사용되어 `createCityDotElement()`가 다시 실행되지 않고, 따라서 `searched` 클래스가 붙지 않았다. 나라를 검색하면 바인딩 데이터가 가상 마커 1개로 교체되어 도시 마커가 모두 제거되고, 그 다음 도시 검색에서 전체가 새로 생성되면서 강조가 살아나는 것처럼 보였다.
- 해결: `cityDotElements` (WeakMap, point → element) 레지스트리와 `applySearchDotHighlight()`로 기존 마커 DOM의 클래스를 직접 갱신한다. 바인딩 교체는 `setHtmlElementsMode(globe, 'all' | 'single' | 'none')`로 필요한 경우에만 수행한다.
- 도시 마커 토글 버튼은 `setCityMarkersVisible()`을 통해 바인딩 상태를 함께 갱신한다.
- datalist 선택은 브라우저별로 `input`(inputType 없음) 또는 `change`로 전달되므로 두 이벤트를 모두 처리하고, 후보 label과 정확히 일치할 때만 자동 실행한다. 400ms 내 같은 검색 중복 실행은 무시한다.
- 검색 실행 시 입력창을 `blur()`하여 드롭다운이 지구본을 가리지 않게 한다.
- Service Worker cache version은 `2026-07-29-search-autorun-v42`이다.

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

## 8-3. 저사양 모바일/데스크탑 부드러움 리팩토링 (Phase 14)

### 목표

- 저사양 모바일과 일반/저사양 데스크탑에서 초기 화면 표시와 drag/zoom 반응성을 우선한다.
- 첫 실행에서 불필요한 고해상도 텍스처와 상세 지도 데이터를 가져오지 않는다.
- 사용자가 지구본을 조작 중일 때 백그라운드 업그레이드가 끼어들어 프레임 드롭을 만들지 않도록 한다.

### 구현 내용

| 항목 | 변경 | 효과 |
|------|------|------|
| 시작 텍스처 | `assets/earth-blue-marble-low.jpg` 추가, 초기 `globeImageUrl()`은 1024x512 JPEG 사용 | 기존 4096x2048 텍스처 대비 초기 이미지 전송/업로드 비용 감소 |
| 고품질 텍스처 | high profile에서만 idle 이후 `earth-blue-marble.jpg`, `earth-topology.png`, `night-sky.png`로 업그레이드 | 모바일/저사양에서는 큰 텍스처와 bump/background 비용 제거 |
| 사용자 입력 idle 가드 | 최근 pointer/wheel/key/touch 입력 후 1.5초가 지나야 고품질 텍스처/상세 국가 데이터 업그레이드 실행 | 조작 중 네트워크/JSON parse/texture upload로 인한 끊김 방지 |
| drag 중 해상도 | OrbitControls drag 시작 시 renderer pixel ratio를 최대 1로 낮추고, 종료 후 450ms 뒤 렌더러 품질 값으로 복구. 모바일 기본 한도는 도시 점/선 가시성을 위해 2 사용 | 고DPI 모바일/노트북에서 정지 화면 가시성을 유지하고 회전 중 GPU fill-rate 부담 감소 |
| 도시 마커 LOD | `high` desktop과 mobile은 전체 도시 + CSS2D dot + point resolution 12, `medium` desktop과 Save-Data 계열은 수도/주도만 WebGL point로 표시 | 모바일 도시 가시성을 유지하면서 데스크탑 저사양의 DOM marker 비용 감소 |
| point layer 옵션 | `setupPointLayer()`에 `htmlMarkers`, `pointResolution` 옵션 추가 | profile별 마커 품질을 코드에서 명시적으로 제어 |
| 상세 국가 데이터 | `countries.geojson` idle 업그레이드는 high profile + saveData off + 충분한 memory/cores 조건에서만 실행 | 14MB GeoJSON 다운로드/parse가 일반 기기에서 갑자기 발생하지 않음 |
| 프리캐시 축소 | Service Worker precache에서 고해상도 earth/bump/night-sky를 제외하고 low 텍스처만 포함 | install/cache 작업량과 첫 재방문 준비 비용 감소 |
| preload | `index.html`에서 low earth texture와 `countries-low.geojson`을 preload | JS 실행 전 브라우저가 핵심 초기 리소스를 더 빨리 발견 |

### 성능 프로필 정책

| Profile | 조건 | 지도/텍스처 | 도시 마커 | 상세 국가 업그레이드 |
|---------|------|-------------|-----------|----------------------|
| `low` | 모바일 입력, Save-Data, 매우 낮은 자원 | low earth texture, atmosphere off, bump/background off | 모바일은 전체 도시 + CSS2D dot, 비모바일 Save-Data 계열은 수도/주도 WebGL point only | off |
| `medium` | 낮은 memory/cores 데스크탑 | low earth texture, atmosphere on, bump/background off | 수도/주도 WebGL point only | off |
| `high` | 충분한 desktop 자원 | low texture로 시작 후 idle 시 고품질 texture/bump/background | 전체 도시 + CSS2D dot | 조건부 idle 업그레이드 |

### 캐시/리소스 변경

- Service Worker cache version은 `2026-05-07-webgl-message-v36`이다.
- `cache-manifest.json`은 `assets/earth-blue-marble-low.jpg`를 precache하고, `assets/earth-blue-marble.jpg`, `assets/earth-topology.png`, `assets/night-sky.png`는 high profile에서 필요할 때 cache-first로 받는다.
- Precache 대상 크기는 고해상도 시각 리소스 제외로 약 3.6MB 수준으로 줄었다.
- `assets/earth-blue-marble-low.jpg`는 1024x512, 약 133KB의 초기 렌더용 텍스처다.
- globe.gl의 실제 renderer 생성이 실패하는 환경에서는 `Initializing… 0%`에 머물지 않고 3D renderer 시작 실패 메시지를 표시한다.
- WebGL 사전 검사 canvas와 `WEBGL_lose_context` 호출은 제거한다. 일부 브라우저/드라이버에서 사전 검사 자체가 실제 renderer 생성을 방해할 수 있기 때문이다.
- Chrome에서 renderer context가 일시적으로 준비되지 않는 경우를 위해 `Globe()` 생성은 다음 paint 이후 시작하고, 실패 시 250ms/1000ms 간격으로 최대 3회 재시도한다.
- WebGL 실패 메시지는 Chrome의 그래픽 가속 설정(`chrome://settings/system` → `Use graphics acceleration when available`)을 켜고 Chrome을 재시작하라는 안내로 구체화한다.
- 첫 실행에서 Cache Storage 조회가 700ms 안에 끝나지 않으면 네트워크 로딩으로 넘어가고, 캐시 저장은 초기 화면 표시를 막지 않는 백그라운드 작업으로 처리한다.
- 14MB 상세 국가 데이터 자동 업그레이드는 초기 안정성을 위해 기본 비활성화한다. 초기/일반 실행은 계속 `countries-low.geojson`을 사용한다.
- high profile의 고품질 텍스처 업그레이드는 첫 로딩 직후가 아니라 20초 idle timeout 이후로 늦춘다.

---

## 8-4. 2026-05-07 Chrome WebGL/초기 로딩 안정화 (Phase 15)

### 배경

- GitHub Pages 배포본에서 Safari는 정상 동작했지만 Chrome에서는 `3D renderer failed to start` 오류가 발생했다.
- `chrome://gpu` 확인 결과 Chrome의 GPU/WebGL 상태가 앱 문제가 아니라 브라우저 설정 문제로 확인되었다.
- 핵심 진단 문구는 다음과 같다.

```text
WebGL: Disabled
OpenGL: Disabled
Compositing: Software only. Hardware acceleration disabled
GPU process was unable to boot: GPU access is disabled in chrome://settings.
```

### 구현/문서 변경

| 항목 | 변경 | 목적 |
|------|------|------|
| Chrome WebGL 오류 안내 | WebGL 실패 메시지를 `chrome://settings/system`의 `Use graphics acceleration when available` 설정 안내로 변경 | 사용자가 실제 해결 경로를 바로 알 수 있게 함 |
| renderer 생성 재시도 | `Globe()` 생성은 다음 paint 이후 시작하고, 실패 시 250ms/1000ms 간격으로 최대 3회 재시도 | Chrome에서 renderer context가 일시적으로 준비되지 않는 경우 완화 |
| WebGL 사전 검사 제거 | 별도 테스트 canvas와 `WEBGL_lose_context` 호출 제거 | 사전 검사 자체가 실제 renderer 생성을 방해할 가능성 제거 |
| Cache Storage timeout | 캐시 조회가 700ms 안에 끝나지 않으면 네트워크 로딩으로 fallback | 첫 브라우저 실행에서 `Initializing… 0%` 또는 cache 준비 단계 체류 방지 |
| 캐시 저장 백그라운드화 | 네트워크 응답 cache put을 초기 데이터 parse/렌더링 완료 전에 기다리지 않음 | 첫 화면 표시 지연 감소 |
| 상세 국가 자동 업그레이드 | `countries.geojson` 14MB 자동 idle 업그레이드 기본 비활성화 | 초기/일반 실행 중 갑작스러운 다운로드/parse 비용 제거 |
| 고품질 텍스처 지연 | high profile 텍스처/bump/night-sky 업그레이드를 20초 idle timeout 이후로 지연 | 첫 진입 직후 GPU/네트워크 부담 감소 |
| 성능 판별 문서 | `performance-profile-detection.md` 추가 | `high/medium/low` 판별 기준과 프로필별 동작을 별도 문서로 정리 |

### 현재 Chrome WebGL 실패 메시지

```text
3D renderer failed to start.
Chrome WebGL is disabled. Open chrome://settings/system, enable "Use graphics acceleration when available", restart Chrome, then reload this page.
```

### Chrome 사용자의 해결 절차

1. Chrome 주소창에서 `chrome://settings/system`을 연다.
2. `Use graphics acceleration when available`을 켠다.
3. Chrome 앱을 완전히 종료한 뒤 다시 실행한다.
4. `chrome://gpu`에서 `WebGL`이 `Hardware accelerated` 또는 사용 가능 상태인지 확인한다.
5. GitHub Pages 앱을 다시 연다. 필요하면 `Cmd + Shift + R`로 강력 새로고침한다.

### 캐시 버전

- 최신 Service Worker/cache manifest version은 `2026-05-07-webgl-message-v36`이다.
- GitHub Pages 배포 후 Chrome에서 이전 오류 문구가 계속 보이면 이전 Service Worker가 남아 있는 상태일 수 있다.
- 이 경우 DevTools → Application → Service Workers에서 unregister 후 새로고침하거나, 강력 새로고침을 수행한다.

---

## 9. 주의사항

| 이슈 | 해결책 |
|------|--------|
| Web Speech API 음성 로딩 딜레이 | `onvoiceschanged` 이벤트 대기 후 초기화 |
| US States + 국가 폴리곤 겹침 | Z-order: US States를 Countries 위에 렌더링 |
| 낮은 zoom에서 레이블 과밀 | zoom level threshold로 조건부 표시 |
| TTS debounce | `setTimeout` 지연 금지. 즉시 발화 + 300ms 반복 클릭 차단 |
| Web Speech API 사용자 제스처 차단 | 첫 `pointerdown` / `keydown`에서 TTS unlock 후 click 콜백에서 즉시 `speechSynthesis.speak()` 호출 |
| 모바일 hover 부재 | 자동 입력환경 감지 후 tap 기반 selected highlight + 하단 tooltip panel 사용 |
| 모바일 drag/tap 충돌 | `pointerdown`/`pointerup` 이동거리 10px, 시간 650ms 이하일 때만 tap으로 처리 |
| Desktop drag/click 충돌 | `pointerdown`/`pointerup` 이동거리 8px 이하일 때만 click TTS 허용 |
| Desktop hover 비용 | `pointermove`에서는 좌표만 저장하고 rAF 기준 프레임당 최대 1회만 hit-test 실행 |
| Drag 중 hit-test 비용 | globe drag 판정 후 hover frame 취소, tooltip/highlight 해제, `pointerup` 후 90ms 뒤 hover 재개 |
| Drag 후 감속이 길게 지속 | OrbitControls `end` 이후 damping을 임시로 높이고 2초 뒤 잔여 관성 차단 |
| 모바일 tooltip이 도시 legend를 가림 | tooltip panel을 좁은 중앙 하단 panel로 표시하고 legend 위쪽에 배치 |
| CORS (로컬 파일) | `python -m http.server` 또는 Live Server로 서빙 |
| 폴리곤 노란색 누적 | `polygonSideColor` 투명화 + US 주 fill 제거로 해결 |
| 미국 밖에서 특정 US state tooltip 표시 | `globe.toGlobeCoords()` + GeoJSON point-in-polygon 검증으로 실제 state 내부 hover만 허용 |
| 첫 실행 네트워크 지연 | 외부 라이브러리/지도 데이터를 로컬 번들화하고 Service Worker 캐시 사용 |
| 캐시 데이터 stale 문제 | `cache-manifest.json` 버전 증가 시 이전 Cache Storage 삭제 |
| 고품질 리소스 업그레이드로 인한 끊김 | 최근 입력 후 1.5초 idle 상태에서만 텍스처/상세 국가 업그레이드 실행 |
| 저사양 도시 marker DOM 비용 | 비모바일 `medium/low` profile에서는 CSS2D dot을 끄고 WebGL point만 사용. 모바일은 도시 가시성을 위해 전체 도시 + CSS2D dot을 유지 |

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
