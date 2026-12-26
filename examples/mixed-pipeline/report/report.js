const BINS = 60;
let rows = [];
let showBackground = true;

// Turn the CSV text into a list of { mass, source } entries.
function parseRows(text) {
  return text.trim().split('\n').slice(1).map(line => {
    const [mass, source] = line.split(',');
    return { mass: parseFloat(mass), source };
  });
}

// Count how many masses fall in each bin.
function countBins(list) {
  const bins = new Array(BINS).fill(0);
  for (const row of list) {
    const bin = Math.floor(row.mass / 0.6 * BINS);
    if (bin >= 0 && bin < BINS) bins[bin]++;
  }
  return bins;
}

function drawChart() {
  const canvas = document.getElementById('chart');
  const pen = canvas.getContext('2d');
  const bins = countBins(rows.filter(r => showBackground || r.source === 'signal'));
  const top = Math.max(...bins, 1);
  pen.clearRect(0, 0, canvas.width, canvas.height);
  bins.forEach((n, i) => pen.fillRect(i * canvas.width / BINS, canvas.height * (1 - n / top), 10, canvas.height * n / top));
}

function toggleBackground() {
  showBackground = !showBackground;
  drawChart();
}

async function loadReport() {
  const reply = await fetch('../output/masses.csv');
  rows = parseRows(await reply.text());
  document.getElementById('status').textContent = rows.length + ' photon pairs';
  drawChart();
}

window.addEventListener('load', loadReport);
