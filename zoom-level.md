# Zoom Level 정리

이 프로젝트에는 두 종류의 zoom 관련 값이 있다.

*   View preset zoom: `globe.pointOfView({ altitude })`의 `altitude`
*   사용자 scroll/pinch zoom 한계: `globe.controls()`의 `minDistance`, `maxDistance`

두 값은 단위가 다르다. 버튼이나 검색 이동은 `altitude`를 쓰고, 사용자가 직접 zoom in/out할 때의 한계는 OrbitControls의 camera distance를 쓴다.

## View Preset 버튼

정의 위치: `js/main.js`의 `CAMERA.targets`

| 버튼 | target key | lat | lng | altitude |
| --- | --- | --- | --- | --- |
| South Korea | `CAMERA.targets.southKorea` | `36.5` | `127.8` | `1.0` |
| USA | `CAMERA.targets.usa` | `39.5` | `-98.35` | `1.0` |
| Europe | `CAMERA.targets.europe` | `50.5` | `10.0` | `1.0` |

관련 코드:

```
const CAMERA = {
  targets: {
    southKorea: { lat: 36.5, lng: 127.8, altitude: 1.0 },
    usa       : { lat: 39.5, lng: -98.35, altitude: 1.0 },
    europe    : { lat: 50.5, lng: 10.0, altitude: 1.0 },
  },
};
```

버튼 클릭 시 `moveToView()`가 해당 target의 `altitude`를 그대로 넘긴다.

```
function moveToView(globe, target) {
  globe.pointOfView({
    lat: target.lat,
    lng: target.lng,
    altitude: target.altitude,
  }, CAMERA.animationMs);
}
```

애니메이션 시간은 `CAMERA.animationMs = 1000`이다.

## Altitude 단위

`globe.pointOfView({ altitude })`의 `altitude`는 km, m, px 같은 물리 단위가 아니다. 지구 반지름을 기준으로 한 상대 거리값으로 보면 된다.

대략적으로 `altitude: 1.0`은 카메라가 지구 표면에서 지구 반지름 1개만큼 떨어진 거리감이다. 값이 작을수록 zoom-in이고, 값이 클수록 zoom-out이다.

현재 preset과 검색 값의 거리감은 다음 순서다.

| altitude | 사용처 | 거리감 |
| --- | --- | --- |
| `1.0` | 도시 검색, South Korea 버튼, USA 버튼, Europe 버튼 | 가장 가까운 preset |
| `1.25` | 미국 주 검색 | 가까움 |
| `1.65` | 국가 검색 | 중간 |
| `2.5` | 초기 화면 | 가장 넓은 preset |

주의할 점은 `altitude`와 `ctrl.minDistance`/`ctrl.maxDistance`가 같은 단위가 아니라는 것이다. `altitude`는 globe.gl의 camera preset용 정규화된 상대 zoom 값이고, `ctrl.minDistance`와 `ctrl.maxDistance`는 Three.js OrbitControls의 실제 camera distance다.

## 초기 화면 Zoom

정의 위치: `js/main.js`의 `CAMERA.initialView`

| 상태 | lat | lng | altitude |
| --- | --- | --- | --- |
| 앱 최초 진입 | `20` | `10` | `2.5` |

관련 코드:

```
initialView: { lat: 20, lng: 10, altitude: 2.5 },

.pointOfView(CAMERA.initialView);
```

## 검색 이동 Zoom

정의 위치: `js/main.js`의 `CAMERA.searchAltitude`

| 검색 대상 | altitude |
| --- | --- |
| 고정 지역명 South Korea / USA / Europe | `CAMERA.targets` 값 사용 |
| 국가 | `CAMERA.searchAltitude.country = 1.65` |
| 미국 주 | `CAMERA.searchAltitude.usState = 1.25` |
| 세계 도시 | `CAMERA.searchAltitude.city = 1.0` |
| 미국 도시 | `CAMERA.searchAltitude.city = 1.0` |

## 사용자 Zoom In / Zoom Out 한계

정의 위치: `js/main.js`의 Controls 설정

| 한계 | 변수/코드 | 현재 값 | 의미 |
| --- | --- | --- | --- |
| 최대 zoom in | `ctrl.minDistance` | `globeRadius + CAMERA.minSurfaceClearance` | 카메라가 지구 표면에 가장 가까워질 수 있는 거리 |
| 최대 zoom out | `ctrl.maxDistance` | `CAMERA.maxDistance = 700` | 카메라가 지구에서 가장 멀어질 수 있는 거리 |
| 표면 여유 거리 | `CAMERA.minSurfaceClearance` | `20` | 최대 zoom in 시 지구 반지름에 더하는 여유 거리 |
| 지구 반지름 | `globeRadius` | `globe.getGlobeRadius()` 또는 fallback `100` | globe.gl 내부 지구 반지름 |

관련 코드:

```
const CAMERA = {
  minSurfaceClearance: 20,
  maxDistance: 700,
};

const globeRadius = typeof globe.getGlobeRadius === 'function' ? globe.getGlobeRadius() : 100;
ctrl.minDistance = globeRadius + CAMERA.minSurfaceClearance;
ctrl.maxDistance = CAMERA.maxDistance;
```

현재 fallback 기준으로 계산하면:

*   최대 zoom in 거리: `100 + 20 = 120`
*   최대 zoom out 거리: `700`

실행 환경에서 `globe.getGlobeRadius()`가 다른 값을 반환하면 최대 zoom in 거리는 `반환값 + 20`이 된다.

## Zoom 관련 변수 목록

| 변수/상수 | 파일 | 역할 |
| --- | --- | --- |
| `CAMERA` | `js/main.js` | 카메라 preset, 검색 altitude, zoom 한계값을 묶은 설정 객체 |
| `CAMERA.targets` | `js/main.js` | South Korea, USA, Europe 버튼의 lat/lng/altitude 정의 |
| `CAMERA.initialView` | `js/main.js` | 앱 최초 진입 시 lat/lng/altitude 정의 |
| `CAMERA.searchAltitude` | `js/main.js` | 검색 대상별 altitude 정의 |
| `CAMERA.animationMs` | `js/main.js` | `pointOfView()` 이동 애니메이션 시간 |
| `CAMERA.minSurfaceClearance` | `js/main.js` | 최대 zoom in 거리 계산용 표면 여유값 |
| `CAMERA.maxDistance` | `js/main.js` | 사용자 zoom out 한계값 |
| `globeRadius` | `js/main.js` | `globe.getGlobeRadius()` 결과 또는 fallback `100` |
| `ctrl.minDistance` | `js/main.js` | 사용자 zoom in 한계 |
| `ctrl.maxDistance` | `js/main.js` | 사용자 zoom out 한계 |