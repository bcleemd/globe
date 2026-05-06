# PJ_Globe 성능 개선 계획

## 1. 목표

이 앱의 목표는 Google Earth 수준의 전체 기능을 복제하는 것이 아니라, 현재 globe.gl 기반 정적 앱에서 저사양 모바일과 일반 데스크탑에서도 지구본 회전/줌/선택이 끊김 없이 느껴지도록 만드는 것이다.

우선 목표는 다음과 같다.

| 항목 | 목표 |
|------|------|
| 초기 진입 | 첫 화면 표시까지 체감 대기시간 단축 |
| 회전/줌 | drag 중 프레임 드롭과 입력 지연 최소화 |
| hover/tap | 포인터 이동 중 hit-test 비용 절감 |
| 모바일 | 낮은 GPU/CPU에서도 기본 탐색 가능 |
| 기능 유지 | 국가/주 선택, 도시 marker, 검색, TTS는 유지하되 품질 단계 조절 |

핵심 원칙은 Google Maps/Google Earth류 서비스와 같다.

> 보이지 않는 것은 로드하지 않고, 보이지 않는 것은 렌더링하지 않고, 조작 중에는 꼭 필요한 것만 계산한다.

---

## 2. Google Maps/Earth와 현재 앱의 구조적 차이

Google Maps/Earth가 저사양 기기에서도 비교적 부드러운 이유는 단순히 데이터센터나 네트워크가 강해서가 아니라, 클라이언트 렌더링 파이프라인 자체가 “현재 화면에 필요한 최소 데이터”만 다루도록 설계되어 있기 때문이다.

| 항목 | Google Maps/Earth 계열 | 현재 PJ_Globe |
|------|-------------------------|---------------|
| 데이터 로딩 | viewport/zoom 기준 tile 스트리밍 | `countries.geojson` 전체 로딩 |
| 지도 표현 | vector tile + 내부 LOD | GeoJSON polygon 전체를 globe.gl polygon으로 전달 |
| 렌더링 범위 | 보이는 tile 중심 | 보이지 않는 뒷면/작은 polygon도 데이터셋에 포함 |
| 줌 단계 | zoom level별 geometry/detail 교체 | zoom과 무관하게 같은 polygon/marker 유지 |
| 공간 인덱싱 | quadtree/R-tree/tile index 기반 | custom grid hit-test는 있으나 렌더링 culling은 제한적 |
| 렌더러 | 전용 WebGL/vector engine | Three.js 위 범용 globe.gl |
| GPU 최적화 | shader/batching/tiling에 특화 | 라이브러리 기본 abstraction 비용 존재 |

따라서 개선 방향은 Google의 전용 엔진을 따라 만드는 것이 아니라, 이 앱 규모에 맞게 같은 원칙을 작게 적용하는 것이다.

---

## 3. 현재 병목 후보

### 3-1. 데이터 크기

현재 리소스 크기:

| 리소스 | 크기 | 영향 |
|--------|------|------|
| `data/countries.geojson` | 약 14MB | 다운로드, JSON parse, polygon mesh 생성 비용 큼 |
| `vendor/globe.gl.min.js` | 약 1.7MB | 최초 JS 로드 비용 |
| `assets/earth-blue-marble.jpg` | 약 1.4MB | texture 업로드 비용 |
| `assets/night-sky.png` | 약 884KB | background texture 비용 |
| `assets/earth-topology.png` | 약 372KB | bump map texture 비용 |
| `data/us-states.geojson` | 약 88KB | 영향 작음 |
| 도시 JSON | 약 40KB | 영향 작음 |

가장 큰 병목은 `countries.geojson`이다. 이 파일은 네트워크 캐시 이후에도 JSON parse와 polygon triangulation 비용이 남는다.

### 3-2. 렌더링 비용

현재 렌더링 구조:

- 국가 polygon cap + stroke
- 미국 주 polygon cap + stroke
- 도시 WebGL point
- 도시 CSS2D `htmlElementsData()` dot
- 지구 texture
- bump map
- night sky background
- atmosphere

저사양 기기에서는 polygon cap triangulation, 많은 polygon stroke, CSS2D marker 동기화, bump/background/atmosphere가 함께 부담이 될 수 있다.

### 3-3. 포인터 처리 비용

현재 `pointermove`에서 수행되는 작업:

- 도시 marker screen-space hit-test
- 카메라 ray와 globe sphere 교차 계산
- GeoJSON point-in-polygon hit-test
- tooltip update
- hover highlight material 갱신

grid index로 후보를 줄이고 있지만, desktop에서 마우스를 움직이는 동안 매 이벤트마다 실행된다. 모바일은 tap 기반으로 바뀌어 부담이 낮지만, desktop hover는 아직 고빈도 작업이다.

### 3-4. viewport culling 부재

현재 polygon/marker 데이터는 대부분 globe.gl에 한 번에 전달된다. 실제 화면에 보이는 것은 지구 앞면 일부뿐이지만, 데이터셋과 렌더링 layer는 전체 세계를 대상으로 유지된다.

특히 다음 항목이 비용을 만든다.

- 화면 뒤쪽 국가/주 polygon도 layer 데이터에 포함
- zoom-out 상태에서도 작은 섬/복잡한 경계가 같은 데이터로 유지
- zoom-out 상태에서도 도시 marker가 모두 활성화
- CSS2D 도시 dot은 카메라 이동 때마다 화면 위치 동기화

Google Maps식 접근은 “현재 카메라에서 보이는 tile과 zoom level만 활성화”하는 것이다. PJ_Globe에서는 완전한 tile engine 대신, 앞면 hemisphere/zoom/성능 프로필 기반으로 부분 적용한다.

---

## 4. 측정 우선 원칙

개선 전 반드시 다음을 기록한다.

| 측정 항목 | 방법 |
|-----------|------|
| First Contentful Paint | Chrome DevTools Performance |
| 데이터 로드 완료 시점 | loader 100% 도달 시간 |
| polygon layer 생성 시간 | `performance.mark()` / `performance.measure()` |
| drag 중 FPS | Chrome Performance 또는 FPS meter |
| pointermove handler 평균 시간 | handler 내부 timing |
| visible feature 수 | 현재 카메라 앞면/zoom 기준 활성 polygon/marker 개수 |
| frame당 layer update 횟수 | `polygonsData`, `pointsData`, `htmlElementsData` 호출 빈도 |
| 메모리 사용량 | Chrome Performance Memory |
| 모바일 체감 | Chrome remote debugging 또는 실제 기기 테스트 |

성능 개선은 “느낌”만으로 판단하지 않는다. 각 단계마다 before/after 수치를 남긴다.

---

## 5. Phase A — 빠른 체감 개선

### A-1. 입력 중 hover hit-test throttle

Desktop hover hit-test를 매 `pointermove`마다 실행하지 않고 `requestAnimationFrame` 기준으로 최대 1회만 실행한다.

예상 효과:

- 마우스 이동 중 CPU 사용량 감소
- tooltip/highlight 갱신 빈도 안정화
- drag 직전/직후 입력 지연 감소

구현 방향:

- `handlePointerMove()`에서는 좌표만 저장
- 실제 `getPointAtPointer()` / `getFeatureAtPointer()`는 `requestAnimationFrame` callback에서 실행
- 직전 처리 중이면 다음 이벤트는 병합

### A-2. drag 중 hover/hit-test 중지

사용자가 지구본을 돌리는 동안에는 hover selection을 계산하지 않는다.

구현 방향:

- `pointerdown` 후 이동거리가 click threshold를 넘으면 `isDraggingGlobe = true`
- drag 중에는 polygon/point hit-test, tooltip update, highlight update 중지
- `pointerup` 후 짧은 지연 뒤 hover 재개

예상 효과:

- 지구본 회전 중 CPU/GPU 경쟁 감소
- drag가 더 부드럽게 느껴짐

### A-3. hover material 갱신 최소화

현재 hover feature가 바뀔 때 `globe.polygonCapColor(capColor)`를 다시 주입한다. 이 방식은 필요한 경우에만 실행되어야 한다.

확인/개선:

- 동일 feature일 때 material 갱신이 일어나지 않는지 유지
- hover 해제/변경 시에만 cap color 재계산
- tooltip DOM 업데이트도 내용이 바뀔 때만 실행

---

## 6. Phase B — 모바일/저사양 품질 단계 추가

### B-1. 자동 성능 프로필

현재 입력환경 감지는 desktop/mobile만 구분한다. 여기에 성능 프로필을 추가한다.

예시:

| 프로필 | 조건 예시 | 동작 |
|--------|-----------|------|
| `high` | desktop + 충분한 GPU/메모리 | 모든 효과 활성화 |
| `medium` | 일반 노트북/태블릿 | atmosphere 유지, bump/background 선택적 |
| `low` | mobile 또는 저사양 감지 | 단순 texture, marker 축소, polygon 단순화 |

감지 후보:

- `navigator.deviceMemory`
- `navigator.hardwareConcurrency`
- `matchMedia('(pointer: coarse)')`
- WebGL renderer 정보
- 첫 2초간 실제 FPS 샘플링

### B-2. 모바일 기본 렌더링 경량화

모바일에서는 기본적으로 다음을 낮춘다.

| 항목 | 현재 | low profile 제안 |
|------|------|------------------|
| atmosphere | on | off 또는 낮은 altitude |
| bump map | on | off |
| night sky | on | 저해상도 또는 단색 background |
| 도시 CSS2D dot | on | zoom-in 또는 selected 주변에서만 on |
| major cities | on | 기본 off, capitals 우선 |
| polygon fill | 국가 기본 fill on | 기본 fill 더 낮게 또는 hover/selected만 |

우선순위는 회전 부드러움이다. 시각 효과는 프로필에 따라 줄인다.

### B-3. 사용자용 Performance 토글

자동 감지만으로 부족할 수 있으므로 UI에 경량 모드를 제공한다.

제안:

- `Performance` 버튼 추가
- `Auto / Quality / Fast` 세그먼트 또는 단일 `Fast Mode` toggle
- Fast Mode에서는 bump/background/atmosphere/major cities/CSS2D dots를 줄인다

---

## 7. Phase C — 지도 데이터 최적화

### C-1. 국가 GeoJSON 단순화

현재 `countries.geojson`은 14MB로 크다. Natural Earth 110m라도 속성/좌표가 많을 수 있으므로 앱 용도에 맞게 줄인다.

작업:

- 사용하지 않는 properties 제거
- 좌표 precision 축소
- polygon simplification 적용
- 작은 섬/면적 threshold 옵션 검토

목표:

- `countries.geojson` 14MB → 2~5MB 이하
- parse 시간과 polygon mesh 생성 시간 감소

주의:

- 국가 hover/click 정확도가 너무 떨어지면 안 된다.
- 미국은 국가 polygon을 제외하고 state polygon을 쓰므로 기존 정책 유지.
- 섬 국가가 사라지는 수준의 단순화는 피한다.

### C-2. LOD 데이터 2단계화

초기에는 저해상도 국가 경계만 로드하고, idle 상태에서 상세 경계를 로드한다.

구조:

| 파일 | 용도 |
|------|------|
| `countries-low.geojson` | 초기 화면/저사양/모바일 |
| `countries.geojson` | 고품질 desktop |

동작:

1. 앱 시작 시 low 데이터로 빠르게 globe 표시
2. 사용자가 idle 상태일 때 high 데이터 로드
3. high profile에서만 상세 데이터로 교체
4. low profile은 계속 low 데이터 사용

### C-3. vector-tile식 파일 분할

완전한 vector tile 서버를 도입하지 않더라도, 정적 파일 기반으로 tile-like split을 적용할 수 있다.

후보 구조:

| 방식 | 설명 | 장점 | 단점 |
|------|------|------|------|
| 대륙별 split | `countries-asia.geojson`, `countries-europe.geojson` 등 | 구현 쉬움 | 카메라 경계에서 과다 로딩 가능 |
| lat/lng grid split | 30도 또는 45도 격자 단위 GeoJSON | viewport culling과 결합 쉬움 | 전처리 필요 |
| quadtree tile split | zoom level별 `{z}/{x}/{y}.json` | Google Maps 방식에 가까움 | 구현 복잡도 높음 |

권장 시작점은 대륙별 또는 30도 grid split이다. 현재 앱은 국가 경계와 도시 학습이 목적이므로, 실제 지도 서비스처럼 매우 세밀한 tile pyramid까지는 우선 필요하지 않다.

정적 tile-like split 동작:

1. 앱 시작 시 low world boundary만 로드
2. 카메라 중심 lat/lng와 altitude로 관심 영역 계산
3. 해당 영역의 split 파일만 lazy load
4. 메모리 상한을 넘으면 오래 보지 않은 split unload

### C-4. vector tile 포맷 검토

장기적으로는 GeoJSON 대신 Mapbox Vector Tile(MVT) 또는 TopoJSON을 검토한다.

| 포맷 | 기대 효과 | 리스크 |
|------|-----------|--------|
| TopoJSON | 공유 경계 중복 제거로 파일 크기 감소 | globe.gl에 넣기 전 GeoJSON 변환 필요 |
| MVT | tile/LOD 구조와 잘 맞음 | decode pipeline과 globe projection 변환 필요 |
| FlatGeobuf | spatial index와 streaming에 유리 | 브라우저 decode 라이브러리 필요 |

단기 구현은 GeoJSON 단순화/분할이 더 현실적이다. MVT는 `countries-low.geojson`과 split 구조로 효과를 확인한 뒤 검토한다.

### C-5. 압축 리소스 제공

정적 서버에서 gzip/brotli를 제공할 수 있으면 `.geojson.gz` 또는 `.br`를 준비한다.

주의:

- 현재 `python -m http.server`는 precompressed 파일 협상이 자동으로 되지 않는다.
- 배포 환경이 정해진 뒤 서버 설정과 함께 처리하는 것이 좋다.
- 로컬 개발에서는 파일 자체를 줄이는 C-1이 더 직접적이다.

---

## 8. Phase D — viewport culling과 공간 인덱싱

### D-1. 카메라 앞면 hemisphere culling

지구본은 한 번에 절반만 보인다. 카메라 방향 기준으로 뒷면 feature는 marker/hit-test 대상에서 제외한다.

적용 대상:

- 도시 marker
- CSS2D dot
- hover/click hit-test 후보
- 가능하면 polygon rendering dataset

도시 marker는 이미 `isPointFacingCamera()`로 표시 여부를 조절하지만, 데이터 자체는 계속 `pointsData`/`htmlElementsData`에 남아 있다. 다음 단계에서는 visible subset만 layer에 전달하는 방식을 검토한다.

주의:

- 매 프레임 subset을 다시 만들면 오히려 느려질 수 있다.
- 카메라 이동 중에는 throttle하고, view가 충분히 바뀌었을 때만 갱신한다.
- polygon dataset 교체는 비용이 크므로 marker부터 적용한다.

### D-2. zoom level 기반 marker LOD

카메라 altitude를 zoom level로 해석해 표시할 marker 수를 조절한다.

| altitude 범위 | 표시 |
|----------------|------|
| 멀리 보기 | 수도/주도만 표시 |
| 중간 보기 | 주요 대도시 일부 표시 |
| 가까이 보기 | 모든 도시 marker 표시 |

이 방식은 Google Maps의 zoom level별 POI 밀도 조절과 같은 원리다.

### D-3. polygon LOD와 culling

polygon은 `polygonsData()` 교체 비용이 marker보다 크다. 따라서 다음 순서로 접근한다.

1. zoom-out에서는 `countries-low.geojson` 사용
2. zoom-in 또는 high profile에서만 상세 polygon 사용
3. 카메라 중심 주변 대륙/split만 상세 polygon으로 교체
4. 뒷면 hemisphere polygon culling은 실험 후 적용

주의:

- polygon dataset을 너무 자주 교체하면 triangulation 비용 때문에 프레임이 끊길 수 있다.
- view change마다 즉시 교체하지 말고 idle/debounce 시점에만 갱신한다.

### D-4. spatial index 강화

현재 hit-test는 5도 grid index를 사용한다. 이 구조는 단순하고 빠르지만, LOD/tile split과 결합하려면 index도 계층화하는 것이 좋다.

개선안:

- feature bbox index를 별도 유지
- zoom/profile별 index 분리
- split 파일별 local index 생성
- 도시 marker는 lat/lng grid 또는 k-d tree 후보로 screen projection 대상 축소

목표:

- pointermove에서 projection/point-in-polygon 대상 수를 최소화
- 현재 화면 주변 후보만 hit-test
- 데이터가 늘어나도 선형 루프에 가까워지지 않게 유지

---

## 9. Phase E — 도시 marker 최적화

현재 도시 점은 WebGL point와 CSS2D dot을 함께 사용한다. 화면에서 선명하게 보이는 장점이 있지만, CSS2D element는 카메라 이동 때마다 DOM 위치 동기화 비용이 있다.

개선안:

| 방안 | 장점 | 단점 |
|------|------|------|
| CSS2D dot 제거, WebGL point만 사용 | DOM 비용 감소 | 점이 덜 선명할 수 있음 |
| zoom-in 시에만 CSS2D dot 표시 | 평상시 회전 가벼움 | 구현 복잡도 증가 |
| capitals만 CSS2D dot 유지 | 정보성 유지 + DOM 감소 | major city 시인성 감소 |
| Canvas/Sprite marker 사용 | GPU 렌더링으로 통합 | globe.gl API 확인 필요 |

권장 순서:

1. Fast Mode에서 CSS2D dot off
2. 모바일에서는 capitals만 표시
3. 필요하면 sprite 기반 marker로 전환 검토

---

## 10. Phase F — 렌더링 설정 최적화

### F-1. pixel ratio 제한

고해상도 모바일은 device pixel ratio가 높아 WebGL 렌더링 비용이 급증한다.

제안:

- low profile: renderer pixel ratio 1.0
- medium profile: 1.5 이하
- high profile: 최대 2.0

globe.gl/three renderer 접근 방식:

- `globe.renderer().setPixelRatio(value)` 가능 여부 확인
- resize 시에도 pixel ratio 유지

### F-2. Canvas 사이즈와 동적 해상도

Google Earth류 앱은 상황에 따라 렌더링 품질을 조절한다. PJ_Globe에서도 drag 중에는 렌더링 해상도를 낮추고, idle 후 복구하는 방식을 실험한다.

제안:

- idle: profile별 pixel ratio 유지
- drag 중: pixel ratio를 1.0 또는 현재 값의 70%로 낮춤
- pointerup 후 300~600ms 뒤 원래 품질 복구

주의:

- pixel ratio 변경 자체가 비용을 만들 수 있으므로 실제 측정 후 적용한다.
- 시각적 깜빡임이 있으면 low profile에서만 고정 pixel ratio를 적용한다.

### F-3. OrbitControls damping 조정

`enableDamping = true`는 부드러움을 주지만 지속 렌더링 비용이 생긴다.

검토:

- low profile에서 `dampingFactor` 낮추기 또는 damping off
- drag 중 damping만 유지하고 idle 시 렌더 비용 확인

### F-4. texture 품질 단계

현재 texture는 시각적으로 좋지만, 저사양에서는 texture upload와 fragment 비용이 부담이 될 수 있다.

제안:

| 프로필 | texture |
|--------|---------|
| high | 현재 이미지 유지 |
| medium | bump off, background 유지 |
| low | bump off, background 단색 또는 저해상도 |

---

## 11. Phase G — 초기 로딩 구조 개선

현재는 모든 데이터 로드 후 layer를 구성한다. 체감 속도를 높이려면 빈 globe 또는 경량 globe를 먼저 보여준다.

개선 흐름:

1. HTML/CSS/JS 로드
2. globe texture만 먼저 표시
3. 도시 JSON/US states처럼 작은 데이터 먼저 로드
4. low countries 로드 후 국가 경계 표시
5. high countries는 idle 또는 high profile에서만 교체

기대 효과:

- 사용자는 더 빨리 지구본을 볼 수 있음
- 대형 GeoJSON parse 중에도 로딩 상태가 명확해짐

주의:

- layer가 나중에 붙으면서 UI가 튀지 않도록 loader 메시지와 상태 전환 설계 필요
- Service Worker precache가 너무 많은 파일을 install 단계에서 잡고 있으면 첫 실행이 느려질 수 있으므로 critical/non-critical cache 분리 검토

---

## 12. 구현 우선순위

### 1차: 코드 변경 작고 효과 큰 항목

- pointermove hit-test `requestAnimationFrame` throttle
- drag 중 hover/hit-test 중지
- desktop drag/click guard 유지 및 검증
- tooltip DOM 업데이트 최소화
- renderer pixel ratio 제한 실험

### 2차: 모바일 Fast Mode

- 성능 프로필 자동 감지
- 모바일에서 bump/background/atmosphere 품질 낮추기
- 모바일에서 major city 기본 off 또는 capitals 우선
- CSS2D dot 표시 조건부 적용

### 3차: viewport culling과 LOD

- 카메라 앞면 기준 marker visible subset 적용
- altitude 기반 marker LOD
- 도시 hit-test 후보를 visible subset으로 제한
- polygon dataset 교체는 idle/debounce 기반으로 실험

### 4차: 데이터 최적화

- `countries.geojson` properties 제거
- 좌표 precision 축소
- 단순화 버전 생성
- `countries-low.geojson` 도입
- 대륙별 또는 30도 grid split 검토

### 5차: 로딩 구조 개편

- low 데이터 먼저 렌더
- high 데이터 idle 로드
- Service Worker critical/non-critical cache 분리
- split 파일 lazy load와 unload 정책 추가

---

## 13. 성공 기준

| 환경 | 기준 |
|------|------|
| 일반 desktop | drag 중 끊김이 눈에 띄게 줄고 TTS 오발화 없음 |
| 저사양 desktop | Fast Mode에서 회전/줌이 안정적으로 반응 |
| 모바일 | tap 선택은 유지하면서 drag/pinch가 우선적으로 부드러움 |
| 재방문 | Service Worker cache 이후 데이터 로딩 체감 단축 |

정량 기준은 첫 측정 후 확정한다. 우선 임시 목표는 다음과 같다.

- desktop drag 중 pointer handler 평균 3ms 이하
- 모바일 drag 중 hit-test 실행 0회
- `countries.geojson` 최적화 후 파일 크기 5MB 이하
- zoom-out marker 렌더링 수를 capitals/state capitals 중심으로 제한
- drag 중 layer dataset 교체 0회
- 초기 globe 표시 2초 이내를 목표로 개선

---

## 14. 리스크

| 리스크 | 대응 |
|--------|------|
| GeoJSON 단순화로 hover 정확도 저하 | 단순화 강도를 단계별로 비교하고 섬/작은 국가 테스트 케이스 유지 |
| Fast Mode에서 시각 품질 저하 | Auto/Quality/Fast 선택지를 제공 |
| CSS2D dot 제거로 도시 시인성 저하 | capitals 우선 표시 또는 zoom-in 조건 표시 |
| viewport culling 갱신 비용이 더 큼 | marker부터 적용하고 camera change debounce 필수 |
| polygon dataset 잦은 교체로 프레임 끊김 | idle 시점에만 교체하고 zoom/profile 전환 기준을 넓게 둠 |
| tile-like split 구현 복잡도 증가 | 대륙별 또는 coarse grid부터 시작 |
| Service Worker cache stale | cache version 증가와 controllerchange reload 유지 |
| 모바일 기기별 WebGL 차이 | 실제 iOS Safari/Android Chrome에서 별도 확인 |

---

## 15. 적용하지 않을 것

당장은 다음은 피한다.

- Google Maps 수준의 완전한 vector tile engine 직접 구현
- every-frame polygon culling
- 매 카메라 이동마다 `polygonsData()` 전체 교체
- 복잡한 shader custom pipeline 선행 구현

먼저 현재 globe.gl 구조 안에서 throttle, LOD, marker culling, 데이터 단순화로 얻을 수 있는 성능 개선을 확인한다.

---

## 16. 다음 작업 제안

가장 먼저 구현할 항목은 `Phase A`이다. 데이터 구조를 바꾸지 않고도 drag 체감과 hover 비용을 줄일 수 있으며, 리스크가 가장 낮다.

---

## 17. 적용 현황 — 2026-05-06 startup-lod-v27

이번 최적화에서 적용한 항목:

| 계획 항목 | 적용 내용 |
|-----------|-----------|
| Phase A 입력 비용 절감 | 기존 rAF hover throttle, drag 중 hit-test 중지, tooltip DOM update 최소화 유지 |
| Phase B 성능 프로필 | `high` / `medium` / `low` profile 자동 판정 추가 |
| Phase B 모바일 경량화 | mobile은 low profile로 처리하고 bump/background 생략, atmosphere off, 수도/주도 marker 우선 표시 |
| Phase C 국가 GeoJSON 단순화 | `data/countries-low.geojson` 추가, 14MB 상세 국가 데이터 대신 1.45MB low 데이터로 초기 렌더 |
| Phase C LOD 2단계화 | 초기 low country 렌더 후 desktop high profile에서만 idle 시간에 상세 `countries.geojson` 로드 및 교체 |
| Phase E marker 최적화 | low profile에서 major city marker를 제외하고 capitals/state capitals 중심으로 렌더 |
| Phase F pixel ratio 제한 | WebGL renderer pixel ratio 상한 적용: high 2, medium 1.5, low 1 |
| Phase G 초기 로딩 구조 개선 | 초기 필수 데이터 병렬 로드, 상세 국가 데이터는 non-blocking background upgrade |
| Service Worker critical cache | precache에서 14MB `countries.geojson` 제외, `countries-low.geojson`만 초기 cache 대상 포함 |

초기 blocking 데이터 크기 변화:

| 항목 | 변경 전 | 변경 후 |
|------|---------|---------|
| 국가 경계 초기 로드 | `countries.geojson` 약 14.6MB | `countries-low.geojson` 약 1.45MB |
| 국가 경계 로드 방식 | 초기 로딩 blocking | low blocking + high idle background |
| 초기 데이터 요청 방식 | 순차 로드 | 병렬 로드 |

남은 장기 과제:

- 대륙별 또는 grid split 기반 상세 국가 lazy load
- detailed country upgrade 시 실제 FPS/idle budget 기반 중단 조건
- CSS2D marker를 sprite/canvas 기반으로 대체하는 실험
- 배포 서버에서 gzip/brotli precompressed GeoJSON 협상 적용

권장 첫 PR 범위:

1. `pointermove` hit-test를 `requestAnimationFrame`으로 throttle
2. drag 중 hover/hit-test 중지
3. drag 중 pixel ratio 제한 실험 여부 측정
4. handler timing 로그를 개발 모드에서만 임시 측정
5. desktop/mobile 각각 체감 테스트

그 다음 PR 범위:

1. performance profile `Auto / Quality / Fast` 도입
2. 모바일 Fast Mode에서 atmosphere/bump/background/CSS2D dot 경량화
3. altitude 기반 marker LOD 적용
4. visible marker subset을 camera change debounce로 갱신
