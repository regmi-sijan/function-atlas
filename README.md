# Function atlas

[![CI status on main](https://github.com/regmi-sijan/function-atlas/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/regmi-sijan/function-atlas/actions/workflows/ci.yml?query=branch%3Amain)

Opens a folder of code, explains every function in plain English, and shows how the functions connect as a 3D map you can move through.

Open `dist/function-atlas.html` in your browser (tested in Chrome's engine). There is nothing to install. Your code is read inside the browser. It is not uploaded, and it is never run.

## Download the latest build

1. Sign in to GitHub with an account that has access to this repository.
2. Open the [successful CI runs on main](https://github.com/regmi-sijan/function-atlas/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess) and select the newest run.
3. Under **Artifacts** on the run summary, select **function-atlas.html** to download it.
4. Open the downloaded HTML file in Chrome or another Chromium-based browser.

## What it reads

| Language | What you see |
|---|---|
| Python, Jupyter notebooks | functions, methods, callbacks, the main script |
| C, C++, ROOT macros | functions, classes, constructors, overloads |
| Java | methods, constructors, anonymous classes |
| JavaScript, TypeScript | functions, classes, modules, event handlers |
| Shell | functions, and the programs a script starts |
| MATLAB | functions, scripts, classes |
| HTML, CSS | each page and stylesheet, what a page loads, what its buttons run |

It also links across languages, such as a shell script that runs a Python file or a ROOT macro.

## The two parts

**Explain** lists every function with its purpose, inputs, a step-by-step breakdown tied to line numbers, and what it uses or is used by. The app says whether the purpose came from the author's own comment or was worked out from the function's name.

**3D map** has two arrangements:

- **Workflow**: each file is a floor, each function is a block, and work flows left to right. "Walk from here" follows the calls one at a time.
  "Find a route to…" shows how two functions connect.
- **Related**: one function sits in the centre and the ones most tied to it gather around. Two functions are close if one uses the other, if the same functions use both, or if both use the same functions. The idea comes from Connected Papers.

Drag to turn the map any way, including underneath and upside down. Right-drag moves it, scroll zooms, and L stands it upright again. Choose a glass, solid or frame look. You can also click a block or a name to go there, or double-click for the full explanation. Back and Forward retrace your steps, the small overview shows where you are, and the ? button lists the keys.

## AI (optional)

Everything above works without AI. For a deeper explanation, either press "Copy as a question" and paste it into Claude or ChatGPT, or add an API key under "AI". The key is kept in memory until you close the page and is sent only to the company you choose.

## Limits

- It reads code without running it, so it can miss calls that are only decided while the program runs. Matches made by name alone are marked "Likely match".
- Files over 1.5 MB, minified files and folders such as `node_modules` and `build` are skipped.
- C++ macros that generate code are not expanded. `csh` and `tcsh` scripts are not read.

## Change it

    npm install
    npm test
    npm run build

| File | Job |
|---|---|
| `src/parse.js`, `jsjava.js`, `shellmatlab.js`, `web.js` | read each language and find the calls |
| `src/lower.js` | turn code into one simple list of steps |
| `src/explain.js`, `knowledge.js` | turn steps into English. Add phrases for more library calls in `knowledge.js` |
| `src/scene.js`, `related.js`, `controls.js`, `looks.js` | the 3D map |
| `src/ai.js` | the optional AI |
| `src/app.js`, `index.html` | the page |

`examples/` holds the built-in examples: CaloHistViewer, a Geant4 calorimeter simulation, and a small mixed-language demo written for this app.
