// How much the app takes on at once. They are all here so they are easy to change. Whenever one is crossed, the page says so.
export const LIMITS = {
  file: 1.5e6,    // bytes in one file
  files: 2500,    // code files from a folder
  remote: 400,    // code files from GitHub
  map: 420,       // functions on the map when a project opens. "Show everything" goes past it
  film: 600,      // arrows in a project whose video opens with everything
  arrows: 1200,   // arrows in one video
  walk: 300,      // steps in a walk
  lines: 1500,    // lines of code shown for one function
  askCode: 24000, // characters of one function sent to an AI
  talk: 100000,   // characters of a chat sent along with a new question
  link: 6000,     // characters of a question that travel in a chat's address
  askList: 260,   // functions listed when an AI is asked about the whole project
};
