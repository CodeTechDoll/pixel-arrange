// Four tones, each used four times. Within each dark/light family the warm
// and cool colors have equal weighted brightness, letting later features decide.
const subdivisionSource = [0,3,1,2, 3,1,2,0, 2,0,3,1, 1,2,0,3]
  .map(type => ['#285694', '#a83d19', '#72c4ef', '#f2ab74'][type]);
const subdivisionTarget = [2,1,3,0, 0,3,1,2, 1,2,0,3, 3,0,2,1]
  .map(type => ['#22639f', '#a24a24', '#64bad9', '#e4a15e'][type]);
const trackedSource = 5; // F, in row-major order A–P.
const subdivisionSteps = [];

// Record the real splits along F's branch. The matcher visits the sibling
// branches too and returns all sixteen destinations for the last scene.
const subdivisionDestinations = matchPixels(
  rgbaGrid(subdivisionSource), rgbaGrid(subdivisionTarget), 4, ({ feature, lower, upper }) => {
    for (const [branch, group] of [['lower', lower], ['upper', upper]]) {
      if (group.source.includes(trackedSource)) subdivisionSteps.push({ feature, branch, group });
    }
  },
);
const trackedDestination = subdivisionDestinations[trackedSource];
const splitDescriptions = {
  brightness: { title: 'Split by brightness', lower: 'darker', upper: 'lighter' },
  warmth: { title: 'Split by warmth', lower: 'cooler', upper: 'warmer' },
  'green contrast': { title: 'Split by green contrast', lower: 'lower', upper: 'higher' },
  'horizontal position': { title: 'Split by column', lower: 'left', upper: 'right' },
  'vertical position': { title: 'Split by row', lower: 'upper', upper: 'lower' },
};

// The fork shows both children. Its outlined child is the one containing F.
function drawSubdivisionFork(step) {
  const childCount = step.group.source.length;
  label(String(childCount * 2), 320, 140, 28, ink, 'center', 700);
  stroke(320, 159, 320, 174, muted);
  const descriptions = splitDescriptions[step.feature];
  for (const branch of ['lower', 'upper']) {
    const x = branch === 'lower' ? 278 : 362;
    const chosen = branch === step.branch;
    const color = chosen ? accent : muted;
    stroke(320, 174, x, 174, color);
    stroke(x, 174, x, 192, color);
    ctx.strokeStyle = color;
    ctx.lineWidth = chosen ? 3 : 1;
    ctx.strokeRect(x - 19, 193, 38, 34);
    label(String(childCount), x, 211, 23, color, 'center', chosen ? 700 : 500);
    label(descriptions[branch], x, 246, 19, color);
  }
}

function drawSubdivision({ stage, progress }) {
  const finalStage = subdivisionSteps.length + 1;
  const finished = stage === finalStage;
  const step = subdivisionSteps[stage - 1];
  const previous = subdivisionSteps[stage - 2];
  const title = finished ? 'Place all sixteen pairs' : step ? splitDescriptions[step.feature].title : 'Follow tile F';
  header(title, step ? 'Split ' + stage + ' / ' + subdivisionSteps.length : finished ? 'Result' : 'Start');
  label('Source tiles', 140, 92, 23);
  label(finished ? 'Result' : 'Target cells', 500, 92, 23);
  if (step) drawSubdivisionFork(step);
  else {
    label(finished ? 'F → ' + (trackedDestination + 1) : '16', 320, 182, 32, accent, 'center', 700);
    label(finished ? 'one pair' : 'per grid', 320, 220, 21, muted);
  }

  for (const side of ['source', 'target']) {
    const sourceSide = side === 'source';
    const left = sourceSide ? 52 : 412;
    for (let id = 0; id < 16; id++) {
      const [x, y] = boardCell(left, id);
      const activeBefore = !previous || previous.group[side].includes(id);
      const activeNow = !step || step.group[side].includes(id);
      const emphasis = lerp(activeBefore ? 1 : .18, activeNow ? 1 : .18, eased(progress));
      const resultCell = finished && !sourceSide;
      const sourceId = resultCell ? subdivisionDestinations.indexOf(id) : id;
      const color = sourceSide || resultCell ? subdivisionSource[sourceId] : subdivisionTarget[id];
      const mark = sourceSide || resultCell ? String.fromCharCode(65 + sourceId) : String(id + 1);
      ctx.globalAlpha = emphasis;
      tile(x, y, 36, color, mark, 22);
      ctx.globalAlpha = 1;
      if (sourceSide ? id === trackedSource : id === trackedDestination && stage >= subdivisionSteps.length) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = accent;
        ctx.strokeRect(x - 21, y - 21, 42, 42);
      }
    }
  }
  if (finished) {
    caption('The other branches produce the other pairs.', 'The outline follows F to target cell ' + (trackedDestination + 1) + '.');
  } else if (!step) {
    caption('Which target cell will get tile F?', 'Watch the highlighted group shrink on both grids.');
  } else if (step.group.target.length === 1) {
    caption('One source tile and one target cell remain.', 'Pair F with cell ' + (trackedDestination + 1) + '.');
  } else {
    const sideLabel = splitDescriptions[step.feature][step.branch];
    caption('F stays in the ' + sideLabel + ' half.', step.group.source.length + ' source tiles now match ' +
      step.group.target.length + ' possible target cells.');
  }
}
