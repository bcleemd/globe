# GitHub 배포 후 `Failed to load map data` 해결 방법

원인은 거의 확실합니다. 로컬에는 있는데 GitHub에 안 올라간 필수 파일이 있습니다.

현재 Git 추적 상태를 보면 아래 2개가 `??` 상태였습니다.

```bash
assets/earth-blue-marble-low.jpg
data/countries-low.geojson
```

앱은 `js/data-loader.js`에서 `data/countries-low.geojson`을 초기 필수 데이터로 `fetch`합니다. GitHub Pages에 이 파일이 없으면 404가 나고, 그 결과 `js/main.js`의 `catch`로 들어가서 `Failed to load map data`가 뜹니다.

해결:

```bash
git add assets/earth-blue-marble-low.jpg data/countries-low.geojson
git commit -m "Add startup map assets"
git push
```

푸시 후 GitHub Pages가 다시 배포될 때까지 잠깐 기다린 뒤, 브라우저에서 강력 새로고침하거나 사이트 데이터를 지우고 다시 열어보세요.

직접 확인할 URL은 이런 형태입니다.

```text
https://<github-id>.github.io/<repo-name>/data/countries-low.geojson
https://<github-id>.github.io/<repo-name>/assets/earth-blue-marble-low.jpg
```

첫 번째가 404가 아니고 GeoJSON이 보이면 이 에러는 해결됩니다.
