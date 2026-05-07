# PJ_Globe Speed Optimization Methods

이 문서는 현재 PJ_Globe 프로젝트에 실제 적용된 속도 최적화 방법을 정리한다. 핵심 방향은 첫 화면에서 필요한 리소스와 렌더링 작업을 줄이고, 무거운 작업은 캐시, idle, 성능 프로필로 분산하는 것이다.

## 1. 초기 로딩 리소스 축소

### 저해상도 시작 텍스처

초기 지구본은 `assets/earth-blue-marble-low.jpg`를 먼저 사용한다.

- 기존 고해상도 텍스처: `assets/earth-blue-marble.jpg`
- 초기 텍스처: `assets/earth-blue-marble-low.jpg`
- 목적: 첫 WebGL texture upload 비용과 전송량 감소
- 위치: `js/main.js`의 `TEXTURES.startup`, `globe.globeImageUrl(TEXTURES.startup)`

고해상도 지구 텍스처, bump map, night sky는 high profile에서만 idle 이후 업그레이드한다.

### 초기 국가 경계 LOD

첫 렌더링에서는 14MB 상세 국가 데이터 대신 `data/countries-low.geojson`을 사용한다.

- 상세 데이터: `data/countries.geojson` 약 14.6MB
- 초기 데이터: `data/countries-low.geojson` 약 1.45MB
- 목적: 첫 로딩 blocking 데이터 크기와 polygon mesh 생성 비용 감소
- 위치: `js/data-loader.js`의 `DATA_FILES.countriesLow`, `loadAll()`

현재 `loadAll()`은 초기 렌더링에 필요한 파일만 병렬로 로드한다.

- `data/countries-low.geojson`
- `data/us-states.geojson`
- `data/world-cities.json`
- `data/us-states-data.json`

## 2. Preload 적용

HTML에서 첫 화면에 필요한 핵심 리소스를 브라우저가 빨리 발견하도록 preload한다.

```html
<link rel="preload" href="assets/earth-blue-marble-low.jpg" as="image" crossorigin="anonymous" />
<link rel="preload" href="data/countries-low.geojson" as="fetch" crossorigin="anonymous" />
```

위치는 `index.html`이다.

## 3. 로컬 번들 사용

`globe.gl`은 CDN이 아니라 `vendor/globe.gl.min.js` 로컬 파일로 제공한다.

- 위치: `index.html`
- 장점: 외부 네트워크 지연, CDN 실패, DNS/TLS 비용 제거
- 주의: 파일 자체가 약 1.8MB라 JS parse/compile 비용은 여전히 존재한다.

## 4. 성능 프로필 분기

실행 환경을 `high`, `medium`, `low`로 나누어 렌더링 비용을 조절한다.

판정 기준은 `js/main.js`의 `detectPerformanceProfile()`에 있다.

- Save-Data 사용: `low`
- 모바일 입력 환경: `low`
- 낮은 memory 또는 낮은 core 수: `medium`
- 나머지 desktop: `high`

프로필별 기본 정책:

| 조건 | 텍스처/효과 | 도시 마커 | 기본 pixel ratio 한도 |
|---|---|---|---:|
| `high` desktop | low texture 시작, idle 후 고품질 texture/bump/background | 전체 도시 + CSS2D dot | 2 |
| `mobile` input | low texture, atmosphere off, bump/background off | 전체 도시 + CSS2D dot | 2 |
| `medium` desktop | low texture, atmosphere on, bump/background off | 수도/주도 중심 WebGL point | 1.5 |
| 비모바일 `low` / Save-Data | low texture, atmosphere off | 수도/주도 중심 WebGL point | 1 |

모바일은 성능 프로필은 `low`로 두지만, 도시 점과 선이 너무 흐려지는 문제를 피하기 위해 renderer 품질은 `high` 한도인 `2`를 쓴다.

## 5. Pixel Ratio 제한과 Drag 중 다운스케일

WebGL renderer pixel ratio를 기기 DPR 그대로 쓰지 않고 상한을 둔다.

- `high`: 최대 `2`
- `medium`: 최대 `1.5`
- `low`: 최대 `1`
- 모바일: 도시 가시성을 위해 renderer quality profile은 `high`

지구본을 드래그하는 동안에는 pixel ratio를 일시적으로 `1`로 낮춘다. 드래그가 끝난 뒤 450ms 후 원래 렌더러 품질로 복구한다.

위치:

- `js/main.js`의 `applyRendererPixelRatio()`
- `applyDragPixelRatio()`
- `schedulePixelRatioRestore()`
- `installDragSettleGuard()`

목적:

- 드래그 중 GPU fill-rate 부담 감소
- 고DPI 장치에서 회전 중 프레임 드롭 완화
- 정지 상태에서는 다시 선명도 복구

## 6. 도시 마커 LOD

도시 마커는 프로필과 입력 환경에 따라 표시 밀도와 렌더링 방식을 조절한다.

위치:

- `js/main.js`의 `getCityLayerConfig()`
- `js/layers.js`의 `setupPointLayer()`

현재 정책:

- high desktop: 수도 + 주요도시 전체, CSS2D dot 사용, point resolution 12
- mobile: 수도 + 주요도시 전체, CSS2D dot 사용, point resolution 12
- medium desktop: 수도/주도 중심, DOM dot 비활성, point resolution 7
- 비모바일 low 또는 Save-Data: 수도/주도 중심, DOM dot 비활성, point resolution 7

이 방식은 저사양 desktop에서는 DOM marker 동기화 비용을 줄이고, 모바일에서는 사용자가 도시를 확인할 수 있도록 가시성을 유지한다.

## 7. 고품질 리소스 Idle 업그레이드

고품질 텍스처 업그레이드는 첫 렌더링 경로에서 제외한다.

위치: `js/main.js`의 `scheduleHighQualityTextureUpgrade()`

조건:

- `performanceProfile === 'high'`
- 온라인 상태
- Save-Data off
- 최근 사용자 입력 후 최소 1.5초 idle
- `requestIdleCallback()` 또는 fallback timer 사용

업그레이드 대상:

- `assets/earth-blue-marble.jpg`
- `assets/earth-topology.png`
- `assets/night-sky.png`

효과:

- 첫 화면에서는 작은 texture만 사용
- 조작 중 큰 이미지 다운로드, decode, GPU upload가 끼어들지 않게 함

## 8. 상세 국가 데이터 업그레이드 구조

`loadDetailedCountries()`는 상세 국가 데이터를 나중에 로드할 수 있도록 분리되어 있다.

- 상세 파일: `data/countries.geojson`
- 위치: `js/data-loader.js`, `js/main.js`
- 의도: 초기에는 low 경계로 빠르게 렌더링하고, high desktop idle에서 상세 경계로 교체

현재는 `AUTO_DETAILED_COUNTRY_UPGRADE = false`라서 자동 업그레이드는 기본 비활성화 상태다. 즉 현재 일반 실행은 계속 `countries-low.geojson`을 사용한다.

## 9. 입력 처리와 Hit-Test 최적화

도시/국가 hover와 tap 처리는 렌더링 중 비용이 커질 수 있으므로 이벤트 처리를 줄였다.

적용 방식:

- pointermove마다 즉시 hit-test하지 않고 `requestAnimationFrame` 기준으로 제한
- drag 중에는 hover frame 취소
- drag 중에는 point hit-test와 polygon hit-test 실행 중지
- drag 중 tooltip과 highlight를 숨김
- drag 종료 후 짧은 지연 뒤 hover 재개
- 모바일은 pointermove hover를 쓰지 않고 tap 확정 시에만 hit-test

위치:

- `js/layers.js`의 polygon pointer handler
- `getPointAtPointer()`
- `getFeatureAtPointer()`
- drag/tap 판정 로직

효과:

- 회전 중 CPU 사용량 감소
- 모바일 tap과 drag 충돌 감소
- hover tooltip 업데이트로 인한 DOM 변경 최소화

## 10. Service Worker 캐시

재방문 속도를 위해 Service Worker와 Cache Storage를 사용한다.

현재 cache version:

```js
2026-05-06-mobile-city-markers-v34
```

위치:

- `service-worker.js`
- `cache-manifest.json`
- `js/data-loader.js`

캐시 전략:

| 리소스 | 전략 | 이유 |
|---|---|---|
| HTML navigation | network-first | 배포 업데이트 반영 |
| `vendor/`, `assets/`, `data/` | cache-first | 큰 정적 리소스 재다운로드 방지 |
| `css/`, `js/`, `cache-manifest.json` | stale-while-revalidate | 빠른 응답과 백그라운드 갱신 균형 |

프리캐시 대상은 첫 실행과 재방문에 필요한 핵심 리소스 중심이다.

- 앱 셸: HTML/CSS/JS
- 로컬 vendor: `vendor/globe.gl.min.js`
- low texture: `assets/earth-blue-marble-low.jpg`
- 초기 데이터: `countries-low`, `us-states`, `world-cities`, `us-states-data`

고해상도 지구 이미지, bump map, night sky, 상세 국가 GeoJSON은 초기 precache에서 제외한다.

## 11. Cache Manifest와 버전 관리

`cache-manifest.json`은 캐시할 파일 목록과 예상 크기를 기록한다.

캐시 버전을 올리면 `service-worker.js`의 activate 단계에서 이전 `pj-globe-*` 캐시를 삭제한다.

관련 동작:

- `self.skipWaiting()`으로 새 Service Worker를 빠르게 대기 해제
- `clients.claim()`으로 활성화 후 탭 제어
- `index.html`에서 `controllerchange` 시 1회 reload

목적:

- GitHub Pages 배포 후 오래된 JS, 데이터, texture가 남는 문제 완화
- 파일 구조 변경 시 캐시 stale 문제 방지

## 12. Data Loader 캐시 우선 로딩

`js/data-loader.js`는 Cache Storage를 먼저 확인한 뒤, 없거나 지연되면 네트워크로 fallback한다.

특징:

- Cache Storage read timeout: 700ms
- 네트워크 fetch는 `ReadableStream`으로 바이트 수신량 추적
- 응답 clone을 Cache Storage에 저장
- `cache-manifest.json` 버전으로 cache name 결정

목적:

- 캐시가 빠르면 즉시 사용
- 캐시 접근이 느리거나 실패해도 초기 로딩이 무한 대기하지 않음
- loader progress를 실제 파일 크기 비중에 맞춰 표시

## 13. 현재 최적화의 주요 Trade-Off

| 최적화 | 얻는 것 | 비용 또는 주의점 |
|---|---|---|
| low country GeoJSON | 첫 로딩 단축 | 국경 디테일 감소 |
| low startup texture | 빠른 texture upload | 초기 지구 표면 선명도 감소 |
| high texture idle upgrade | 초기 blocking 제거 | high desktop에서 나중에 texture 교체 발생 |
| pixel ratio 제한 | GPU 부하 감소 | 낮은 profile에서 선명도 감소 가능 |
| drag 중 pixel ratio 1 | 회전 중 부하 감소 | 드래그 중 일시적 흐림 |
| 도시 marker LOD | 저사양 DOM 비용 감소 | 비모바일 low/medium에서 주요도시 일부 미표시 |
| Service Worker cache | 재방문 속도 개선 | cache version 관리 필요 |

## 14. 아직 남은 개선 후보

현재 구조에서 추가로 검토할 수 있는 항목:

- `vendor/globe.gl.min.js` 로딩 지연 또는 코드 splitting
- 첫 지구본 표시 후 polygon layer를 단계적으로 붙이는 progressive render
- `countries-low.geojson` 추가 단순화 또는 zoom별 LOD 분리
- 상세 국가 데이터 업그레이드 시 실제 FPS 또는 idle budget 기반 중단 조건
- 사용자 설정 `Auto / Quality / Fast` 모드 저장
- GitHub Pages 배포 환경에서 cache busting 검증 자동화

