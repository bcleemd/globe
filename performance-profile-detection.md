# Performance Profile Detection

이 문서는 PJ_Globe가 실행 환경을 `high`, `medium`, `low` 성능 프로필로 분류하는 현재 기준을 설명한다.

## 핵심 요약

현재 판별은 실제 FPS 벤치마크가 아니라 브라우저가 제공하는 환경 정보를 이용한 휴리스틱이다.

판별 순서는 다음과 같다.

1. 브라우저의 `Save-Data` 옵션이 켜져 있으면 `low`
2. 모바일/터치 중심 입력 환경이면 `low`
3. 데스크탑이라도 메모리가 4GB 미만이거나 CPU 논리 코어가 4개 이하이면 `medium`
4. 위 조건에 걸리지 않으면 `high`

관련 구현 위치:

- 입력 환경 감지: `js/layers.js`의 `detectInputEnvironment()`
- 성능 프로필 감지: `js/main.js`의 `detectPerformanceProfile()`
- 프로필별 렌더 품질: `js/main.js`의 `PERFORMANCE_PIXEL_RATIO`, `getCityLayerConfig()`

## 입력 환경 판별

먼저 `detectInputEnvironment()`가 사용자의 입력 환경을 판별한다.

```js
const canHoverFine = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
const touchPoints = Number(navigator.maxTouchPoints || 0);
const mobile = !canHoverFine && (coarsePointer || touchPoints > 0);
```

판별 의미:

| 값 | 의미 |
|---|---|
| `canHoverFine` | 마우스처럼 hover가 가능하고 정밀한 포인터가 있는가 |
| `coarsePointer` | 손가락 터치처럼 거친 포인터인가 |
| `touchPoints` | 장치가 보고하는 최대 터치 포인트 수 |
| `mobile` | 정밀 hover가 없고, coarse pointer 또는 touch point가 있으면 true |

`mobile`이 true이면 성능 프로필은 바로 `low`가 된다.

## 성능 프로필 판별

현재 `detectPerformanceProfile()` 로직은 다음과 같다.

```js
function detectPerformanceProfile(inputEnvironment) {
  const memory = Number(navigator.deviceMemory || 0);
  const cores = Number(navigator.hardwareConcurrency || 0);
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (connection?.saveData) return 'low';
  if (inputEnvironment.mode === 'mobile') return 'low';
  if ((memory && memory < 4) || (cores && cores <= 4)) return 'medium';
  return 'high';
}
```

판별 기준:

| 조건 | 결과 |
|---|---|
| `navigator.connection.saveData === true` | `low` |
| 입력 모드가 `mobile` | `low` |
| `navigator.deviceMemory`가 존재하고 4GB 미만 | `medium` |
| `navigator.hardwareConcurrency`가 존재하고 4개 이하 | `medium` |
| 위 조건에 해당하지 않음 | `high` |

주의:

- 데스크탑 저사양은 현재 `low`가 아니라 `medium`으로 분류된다.
- `low`는 모바일/터치 장치 또는 Save-Data 사용자를 위한 가장 보수적인 프로필이다.
- `navigator.deviceMemory`는 모든 브라우저에서 제공되지 않는다. 값이 없으면 `0`으로 처리되고, 메모리 조건 판정에서 제외된다.
- `navigator.hardwareConcurrency`도 값이 없으면 코어 조건 판정에서 제외된다.
- 따라서 일부 브라우저에서 메모리/코어 정보가 모두 없고 데스크탑 입력으로 감지되면 `high`가 될 수 있다.

## 프로필별 실제 동작

### 공통 동작

모든 프로필은 초기 진입 시 고해상도 지구 텍스처 대신 `assets/earth-blue-marble-low.jpg`를 먼저 사용한다.

모든 프로필은 지구본 drag 시작 시 renderer pixel ratio를 최대 `1`로 낮추고, drag 종료 후 450ms 뒤 원래 렌더러 품질 값으로 복구한다.

### Pixel Ratio

```js
const PERFORMANCE_PIXEL_RATIO = {
  high: 2,
  medium: 1.5,
  low: 1,
};
```

실제 적용값은 `window.devicePixelRatio`와 위 한도 중 더 낮은 값이다.
모바일 입력 환경은 성능 프로필은 `low`로 유지하지만, 점/선 가시성을 위해 renderer pixel ratio 한도는 `high`와 동일하게 `2`를 사용한다.

| 조건 | 기본 pixel ratio 한도 | Drag 중 한도 |
|---|---:|---:|
| `high` desktop | 2 | 1 |
| `mobile` input | 2 | 1 |
| `medium` desktop | 1.5 | 1 |
| `low` non-mobile / Save-Data | 1 | 1 |

### 텍스처와 시각 효과

| Profile | 초기 지구 텍스처 | Atmosphere | Bump map | Night sky |
|---|---|---|---|---|
| `high` | low texture | on | idle 이후 on | idle 이후 on |
| `medium` | low texture | on | off | off |
| `low` | low texture | off | off | off |

고품질 텍스처 업그레이드는 다음 조건을 모두 만족할 때만 실행된다.

- `performanceProfile === 'high'`
- `navigator.onLine !== false`
- `Save-Data`가 꺼져 있음
- `requestIdleCallback()` 또는 fallback timer 이후 실행
- 최근 사용자 입력 후 최소 1.5초가 지남

## 도시 마커 LOD

`getCityLayerConfig()`는 성능 프로필과 입력 환경에 따라 도시 마커 밀도와 DOM marker 사용 여부를 결정한다.

```js
function getCityLayerConfig(profile, inputEnvironment) {
  const fullCityMarkers = profile === 'high' || inputEnvironment.mode === 'mobile';
  return {
    cityDetail: fullCityMarkers ? 'all' : 'capitals',
    htmlMarkers: fullCityMarkers,
    pointResolution: fullCityMarkers ? 12 : 7,
  };
}
```

| 조건 | 도시 데이터 | CSS2D DOM dot | WebGL point resolution |
|---|---|---|---:|
| `high` desktop | 수도 + 주요 도시 전체 | on | 12 |
| `mobile` input | 수도 + 주요 도시 전체 | on | 12 |
| `medium` desktop | 수도/주도만 | off | 7 |
| `low` non-mobile / Save-Data | 수도/주도만 | off | 7 |

모바일은 성능 프로필 자체는 `low`로 분류되지만, 도시 가시성을 위해 도시 마커는 이전 해상도와 동일하게 전체 도시 + CSS2D dot + WebGL point resolution 12를 사용한다.

## 상세 국가 데이터 업그레이드

초기 로딩은 모든 프로필에서 `data/countries-low.geojson`을 사용한다.

14MB 상세 국가 데이터인 `data/countries.geojson` 업그레이드는 다음 조건을 모두 만족할 때만 실행된다.

```js
if (performanceProfile !== 'high') return false;
if (navigator.onLine === false) return false;
if (connection?.saveData) return false;
if (memory && memory < 8) return false;
if (cores && cores < 6) return false;
return true;
```

정리하면:

| 조건 | 필요 여부 |
|---|---|
| Profile | `high` |
| Online | 필요 |
| Save-Data | 꺼져 있어야 함 |
| `deviceMemory` 값이 있으면 | 8GB 이상 |
| `hardwareConcurrency` 값이 있으면 | 6개 이상 |
| 사용자 입력 idle | 최근 입력 후 최소 1.5초 |

이 조건은 기본 `high` 판별보다 더 엄격하다. 이유는 상세 국가 데이터가 14MB이고 JSON parse 및 polygon mesh 재구성 비용이 크기 때문이다.

## 현재 프로필 확인 방법

브라우저 콘솔에서 다음을 실행하면 된다.

```js
document.body.dataset.performanceProfile
document.body.dataset.inputMode
```

예상 결과:

```js
"high"
"desktop"
```

환경 정보도 함께 확인할 수 있다.

```js
navigator.deviceMemory
navigator.hardwareConcurrency
navigator.connection?.saveData
window.matchMedia('(hover: hover) and (pointer: fine)').matches
window.matchMedia('(pointer: coarse)').matches
navigator.maxTouchPoints
```

## 한계와 개선 후보

현재 방식은 빠르고 단순하지만 실제 GPU 성능이나 현재 FPS를 직접 측정하지 않는다.

개선 후보:

- 초기 2초 동안 실제 frame time/FPS를 샘플링해 `high`를 `medium`으로 낮추는 자동 보정
- WebGL renderer/vendor 정보를 참고해 알려진 저성능 GPU를 보수적으로 분류
- 사용자가 직접 `Fast Mode`를 고정할 수 있는 UI 토글
- localStorage에 사용자가 선택한 성능 모드를 저장
- 상세 국가 데이터 업그레이드 전 메인 스레드 idle budget을 더 엄격히 확인
