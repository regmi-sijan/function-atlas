# Function atlas

[![CI status on main](https://github.com/regmi-sijan/function-atlas/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/regmi-sijan/function-atlas/actions/workflows/ci.yml?query=branch%3Amain)

Opens a folder of code, explains every function in plain English, shows how the functions connect as a 3D map you can move through, and plays the order they run in as a video.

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

## The three parts

**Explain** lists every function with its purpose, inputs, a step-by-step breakdown tied to line numbers, and what it uses or is used by. The app says whether the purpose came from the author's own comment or was worked out from the function's name.

**3D map** has two arrangements:

- **Workflow**: each file is a floor, each function is a block, and work flows left to right. "Walk from here" follows the calls one at a time.
  "Find a route to…" shows how two functions connect.
- **Related**: one function sits in the centre and the ones most tied to it gather around. Two functions are close if one uses the other, if the same functions use both, or if both use the same functions. The idea comes from Connected Papers.

**Starts** and **Ends** are two separate buttons under the Workflow map. Starts marks in orange the code that runs first, because nothing else calls it. Ends marks in red what finishes the work, and in pale red every place where a chain of calls stops. If several things start or finish, all of them are marked.

Drag to turn the map any way, including underneath and upside down. Right-drag moves it, scroll zooms, and L stands it upright again. Choose a glass, solid or frame look. You can also click a block or a name to go there, or double-click for the full explanation. Back and Forward retrace your steps, the small overview shows where you are, and the ? button lists the keys.

**Video** plays the running order on the same map. Arrows are drawn one at a time and stay, so by the end every arrow on the map is there. A counter shows how many are drawn. The block that is running is yellow, the ones waiting for it are purple, and the ones that have run are blue. If there are several starting points they begin together and run side by side, and the ending marks every place the work finished. Shell commands that end in `&` and calls inside `Promise.all` or `asyncio.gather` run side by side too. Pick one start, or all of them, then play, pause, step, or click a block to jump to the moment it runs.

There are three speeds. Slow gives each arrow about 6 seconds and shows the line of code behind it, for studying. Normal is for following along, and Fast is for an overview. Changing the speed keeps your place.

Drag the map to set your own angle, which is kept while it plays and for next time. Or pick one: the best for this code, from the front, from above, low down, along the work, a slow turn, or a full circle. The camera can follow the work, keep the whole map in view, or stay where you put it. "Save video" makes a 1080p MP4 from that same view, at the speed you chose, in the browser (Chrome or Edge). You can pick the size and leave out the colour key. Nothing is uploaded.

The order comes from reading the calls from top to bottom. Work that is only set up for later, such as a button click, a timer or a thread, comes after the main run under "Runs later".

## AI (optional)

Everything above works without AI. To ask an AI about the code, use the account you already have. There is no API key and no extra cost.

### ChatGPT, inside the app

This needs a paid ChatGPT plan (Go, Plus, Pro or Business) and [Node.js](https://nodejs.org) 18 or newer. It also needs this whole folder, not only the HTML file: on GitHub press **Code**, then **Download ZIP**, or clone the repository.

1. Double-click **Start Function atlas.command** in this folder. If macOS stops it, open Terminal in this folder and run `bash "Start Function atlas.command"`. On Windows or Linux, run `node helper.mjs`. A small window opens and the app appears in your browser. Keep the small window open while you use the app.
2. Press **AI**, then **Continue with ChatGPT**, and log in on OpenAI's page.
3. Press **Ask AI** on a function, a step of the video or the whole project. The chat opens beside the map and remembers what was said, so you can ask follow-up questions. It moves along when you choose another function.

"Keep with…" saves an answer next to the function, and "Save all explanations as a file" includes it. "Save chat" saves the conversation. To log out, press **Account** in the chat, then **Log out**.

What to know about it:

- It uses OpenAI's own [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source). Questions use the allowance in your plan. See or limit it under [Usage](https://chatgpt.com/settings/usage) in ChatGPT.
- With a question, the code of that function goes to OpenAI, with a line about its neighbours. For the whole project, only names, short descriptions and connections go. Nothing is sent until you ask.
- `helper.mjs` holds the login. It is kept in `.function-atlas` in your home folder, readable only by you. It never goes into this folder, into Git or into the page. The helper can only be reached from this computer.
- These chats do not appear in your ChatGPT history, and the app cannot read the chats you have there.

### Claude and Gemini, beside the app

Press **AI** and choose "Log in and use". Your own chat then opens in a window beside the app, with the question copied, and filled in where that is possible. If the box is empty, paste it, then send. "Add to the same chat" copies the next question for the conversation you already have open, and "Keep the answer here" saves an answer next to the function. The app cannot tell whether you are logged in there, and cannot read those chats. ChatGPT works this way too when you open the HTML file by itself.

If you have an API key, you can use it under "Use an API key instead". Answers then appear inside the app, and the company bills you for them. The key is kept in memory until you close the page.

## Limits

- The running order is worked out from the code, not recorded. Loops play once and conditions are marked, not decided.
- It reads code without running it, so it can miss calls that are only decided while the program runs. Matches made by name alone are marked "Likely match".
- Minified files and folders such as `node_modules` and `build` are skipped.
- It takes on a limited amount at once. If a limit is crossed, a yellow strip says what is missing and what to do, and "Details" lists the files. The limits are all in `src/limits.js`.

  | Limit | |
  |---|---|
  | One file | 1.5 MB |
  | Code files from a folder | 2,500 |
  | Code files from GitHub | 400 |
  | Functions on the map when it opens | 420, and "Show everything" goes past it |
  | Arrows in one video | 1,200, and above 600 it opens with one starting point |
  | Steps in a walk | 300 |
  | Sent to an AI | 24,000 characters of a function, or 260 functions of a project |
  | A chat sent along with a new question | 100,000 characters, then the oldest part is left out |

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
| `src/order.js` | what runs first, next and last |
| `src/limits.js` | how much it takes on at once |
| `src/film.js`, `mp4.js` | the video, and saving it as a file |
| `src/ai.js`, `src/chatgpt.js` | the optional AI: what is asked, and how |
| `helper.mjs` | logs in to ChatGPT and passes questions on |
| `src/app.js`, `index.html` | the page |

`examples/` holds the built-in examples: CaloHistViewer, a Geant4 calorimeter simulation, and a small mixed-language demo written for this app.
