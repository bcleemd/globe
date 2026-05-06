# 모바일/데스크탑 브라우저 구분 로직

이 프로젝트는 user-agent 문자열이 아니라 브라우저의 입력 장치 능력을 기준으로 모바일/데스크탑 모드를 구분한다. 핵심 구현은 `js/layers.js`의 `detectInputEnvironment()`에 있다.

## 판별 기준

```js
export function detectInputEnvironment() {
  const canHoverFine = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchPoints = Number(navigator.maxTouchPoints || 0);
  const mobile = !canHoverFine && (coarsePointer || touchPoints > 0);
  return {
    mode: mobile ? 'mobile' : 'desktop',
    canHoverFine,
    coarsePointer,
    touchPoints,
  };
}
```

| 값 | 의미 |
|----|------|
| `canHoverFine` | 마우스/트랙패드처럼 hover가 가능하고 정밀한 포인터인지 확인한다. |
| `coarsePointer` | 터치처럼 정밀도가 낮은 포인터인지 확인한다. |
| `touchPoints` | 브라우저가 보고하는 최대 터치 포인트 수다. |
| `mobile` | `canHoverFine`이 아니면서, coarse pointer이거나 touch point가 있으면 true다. |

정리하면:

- Desktop: `(hover: hover) and (pointer: fine)`이 true인 환경
- Mobile: fine hover가 없고, `(pointer: coarse)` 또는 `navigator.maxTouchPoints > 0`인 환경

## 앱 초기화 반영

`js/main.js`는 앱 시작 시 판별 결과를 body에 반영한다.

```js
const inputEnvironment = detectInputEnvironment();
document.body.classList.toggle('mobile-input', inputEnvironment.mode === 'mobile');
document.body.dataset.inputMode = inputEnvironment.mode;
```

모바일로 판정되면 footer 문구도 터치 조작 기준으로 바뀐다.

```js
footer.textContent = 'Drag to rotate · Pinch to zoom · Tap to select and hear';
```

CSS는 `body.mobile-input`과 `#tooltip.mobile-panel`을 통해 모바일용 footer/tooltip 스타일을 적용한다.

## 인터랙션 분기

`setupPolygonLayer()`는 내부에서 `detectInputEnvironment()`를 다시 호출하고, `mobileInput` 플래그로 이벤트 동작을 나눈다.

```js
const inputEnvironment = detectInputEnvironment();
const mobileInput = inputEnvironment.mode === 'mobile';
```

### Desktop 동작

- `pointermove`에서 hover hit-test를 수행한다.
- 국가/주 hover 시 임시 highlight와 floating tooltip을 보여준다.
- 도시 hover 시 마우스 좌표 옆에 floating tooltip을 보여준다.
- `pointerup` 이동거리가 `8px` 이하인 경우만 click으로 인정한다.
- 인정된 click 이후 `click` 이벤트에서 TTS를 실행한다.
- drag 중에는 hover frame을 취소하고 tooltip/highlight를 숨긴다.

### Mobile 동작

- `pointermove` hover 처리는 사용하지 않는다.
- `pointerdown`과 `pointerup` 사이의 이동거리와 시간을 검사해 tap만 선택으로 인정한다.
- tap 조건은 이동거리 `10px` 이하, 시간 `650ms` 이하다.
- 도시 점 tap은 polygon보다 우선 처리된다.
- 도시/국가/주 tap 시 화면 하단 중앙의 fixed tooltip panel을 보여주고, 같은 `pointerup` 흐름에서 TTS를 즉시 실행한다.
- 바다나 hit-test 실패 영역을 tap하면 선택 highlight와 tooltip panel을 해제한다.
- 모바일에서는 이후 발생하는 `click` 이벤트를 무시해 TTS가 중복 실행되지 않게 한다.

## 왜 user-agent를 쓰지 않는가

현재 구현은 브라우저 이름이나 OS 문자열보다 실제 입력 능력을 우선한다. 예를 들어 터치가 없는 데스크탑 브라우저는 desktop으로, hover/fine pointer가 없는 터치 기기는 mobile로 처리된다. 이 방식은 일반적인 모바일/데스크탑 구분보다 이 앱에 필요한 hover 가능 여부와 tap 조작 여부를 더 직접적으로 반영한다.

## 주의할 점

- 터치스크린이 달린 노트북처럼 `hover: hover`와 `pointer: fine`이 true인 동시에 touch point도 있는 장치는 desktop으로 판정된다.
- 모바일 판정은 화면 크기가 아니라 입력 방식 기준이다. 작은 창의 데스크탑 브라우저라도 fine hover가 가능하면 desktop이다.
- 반대로 큰 화면 태블릿이라도 fine hover가 없고 coarse pointer/touch point가 있으면 mobile이다.
- 런타임 중 입력 장치가 바뀌어도 현재 코드는 최초 초기화 시점 기준으로 body 상태와 레이어 동작을 설정한다.
