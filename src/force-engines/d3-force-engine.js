import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceRadial
} from 'd3-force-3d';

import getDagDepths from '../utils/dagDepths';
import ForceEngine from './base-force-engine';

const DAG_LEVEL_NODE_RATIO = 2;

export default class D3ForceEngine extends ForceEngine {
  constructor() {
    super();
    this.simulation = forceSimulation()
      .force('link', forceLink())
      .force('charge', forceManyBody())
      .force('center', forceCenter())
      .force('dagRadial', null)
      .stop();
  }

  set numDimensions(nDim) {
    super.numDimensions = nDim;
    this.simulation.numDimensions(nDim);
    const chargeForce = this.simulation.force('charge');
    // Increase repulsion on 3D mode for improved spatial separation
    if (chargeForce) { chargeForce.strength(nDim > 2 ? -60 : -30) }
  }

  get data() { return super.data; }
  set data(data) {
    this.stop();
    super.data = data;

    this.#computeDag();

    this.reheat();

    for (let i = 0; i < this.warmupTicks && !this.#isAlphaBelowMin(); i++) {
      this.simulation.tick(); // Initial ticks before starting to render
    }

    this.resetCountdown();
    this.run();
  }

  get nodes() { return super.nodes; }
  set nodes(nodes) {
    super.nodes = nodes;
    this.simulation.nodes(nodes);
  }

  get links() { return super.links; }
  set links(links) {
    super.links = links;
    this.simulation.force('link')?.links(links); // add links (if link force is still active)
  }

  get nodeId() { return super.nodeId; }
  set nodeId(nodeId) {
    super.nodeId = nodeId;
    this.simulation.force('link')?.id(d => d[nodeId]);
  }

  alphaMin = 0;
  get alphaDecay() { return this.simulation.alphaDecay(); }
  set alphaDecay(alphaDecay) { this.simulation.alphaDecay(alphaDecay); }
  get alphaTarget() { return this.simulation.alphaTarget(); }
  set alphaTarget(alphaTarget) { this.simulation.alphaTarget(alphaTarget); }
  get velocityDecay() { return this.simulation.velocityDecay(); }
  set velocityDecay(velocityDecay) { this.simulation.velocityDecay(velocityDecay); }

  force(name, force) {
    return force === undefined
      ? this.simulation.force(name)
      : this.simulation.force(name, force);
  }

  tick() {
    if (!this.running) return;
    if (
      ++this.cntTicks > this.cooldownTicks
      || (new Date()) - this.startTickTime > this.cooldownTime
      || this.#isAlphaBelowMin()
    ) {
      this.stop(); // Stop ticking graph
      this.onStop();
    } else {
      this.simulation.tick(); // Tick it
      this.onTick();
    }
  }

  reheat() {
    this.simulation.alpha(1);
  }

  getNodePosition(node) { return node; }
  getLinkPosition(link) { return [link.source, link.target] }

  #isAlphaBelowMin() {
    return this.alphaMin > 0 && this.simulation.alpha() < this.alphaMin;
  }

  dagNodeFilter = () => true;
  onDagError;
  dagLevelDistance;

  #dagMode; // td, bu, lr, rl, zin, zout, radialin, radialout
  get dagMode() { return this.#dagMode; }
  set dagMode(dagMode) {
    // Reset relevant f* when swapping dag modes
    if (['lr', 'rl', 'td', 'bu', 'zin', 'zout'].includes(this.#dagMode)) {
      const resetProp = ['lr', 'rl'].includes(this.#dagMode) ? 'fx' : ['td', 'bu'].includes(this.#dagMode) ? 'fy' : 'fz';
      this.nodes.filter(this.dagNodeFilter).forEach(node => delete node[resetProp]);
    }

    !dagMode && (this.nodes || []).forEach(n => n.fx = n.fy = n.fz = undefined); // unfix nodes when disabling dag mode

    this.#dagMode = dagMode;
  }

  #computeDag() {
    // setup dag force constraints
    const nodeDepths = this.dagMode && getDagDepths(
      this.data,
      node => node[this.nodeId],
      {
        nodeFilter: this.dagNodeFilter,
        onLoopError: this.onDagError || undefined
      }
    );
    const maxDepth = Math.max(...Object.values(nodeDepths || []));
    const dagLevelDistance = this.dagLevelDistance || (
      this.nodes.length / (maxDepth || 1) * DAG_LEVEL_NODE_RATIO
      * (['radialin', 'radialout'].indexOf(this.dagMode) !== -1 ? 0.7 : 1)
    );

    // Fix nodes to x,y,z for dag mode
    if (['lr', 'rl', 'td', 'bu', 'zin', 'zout'].includes(this.dagMode)) {
      const invert = ['rl', 'td', 'zout'].includes(this.dagMode);
      const fixFn = node => (nodeDepths[node[this.nodeId]] - maxDepth / 2) * dagLevelDistance * (invert ? -1 : 1);

      const resetProp = ['lr', 'rl'].includes(this.dagMode) ? 'fx' : ['td', 'bu'].includes(this.dagMode) ? 'fy' : 'fz';
      this.nodes.filter(this.dagNodeFilter).forEach(node => node[resetProp] = fixFn(node));
    }

    // Use radial force for radial dags
    this.simulation.force('dagRadial',
      ['radialin', 'radialout'].indexOf(this.dagMode) !== -1
        ? forceRadial(node => {
          const nodeDepth = nodeDepths[node[this.nodeId]] || -1;
          return (this.dagMode === 'radialin' ? maxDepth - nodeDepth : nodeDepth) * dagLevelDistance;
        })
          .strength(node => this.dagNodeFilter(node) ? 1 : 0)
        : null
    );
  }
}
