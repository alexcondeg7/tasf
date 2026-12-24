# German's version of the TAsF site

This folder is a copy of the main TAsF site (the root of this repository), served at
https://alexcondeg7.github.io/tasf/german/ (planner: /tasf/german/app/).

- Changes here only affect German's copy; the main site at /tasf/ is not touched.
- The copy has its own styles, scripts, images and vendor libraries, and all links stay inside /german/.
- Forecast data is shared: `app/index.html` loads `../../forecast.js` and fetches `../../forecast.json`,
  i.e. the root files that the daily forecast job updates. There is deliberately no copy of
  forecast.js / forecast.json in this folder, so both versions always show the same daily data.
- `german-version.css` and the "German's version" label mark the copy.
