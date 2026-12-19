export default class ForceEngine {
  constructor() {}

  #nodes = [];
  get nodes() { return this.#nodes; };
  set nodes(nodes) { this.#nodes = nodes; }

  #links = [];
  get links() { return this.#links; };
  set links(links) { this.#links = links; }

  #nodeId = 'id';
  get nodeId() { return this.#nodeId; }
  set nodeId(nodeId) { this.#nodeId = nodeId; }

  cntTicks = 0;
  startTickTime = new Date();
  warmupTicks = 0;
  cooldownTicks = Infinity;
  cooldownTime = 15000;
  running = false;
  onTick = () => {};
  onStop = () => {};

  get data() { return { nodes: this.nodes, links: this.links }}
  set data({ nodes = [], links = [] }) { this.nodes = nodes; this.links = links; }

  #numDimensions = 3;
  get numDimensions() { return this.#numDimensions; }
  set numDimensions(nDim) {
    this.#numDimensions = nDim;

    if (nDim < 3) { eraseDimension(this.nodes, 'z'); }
    if (nDim < 2) { eraseDimension(this.nodes, 'y'); }

    function eraseDimension(nodes, dim) {
      nodes.forEach(d => {
        delete d[dim];     // position
        delete d[`v${dim}`]; // velocity
      });
    }
  }

  resetCountdown() {
    this.cntTicks = 0;
    this.startTickTime = new Date();
  }

  stop() { this.running = false; }
  run() { this.running = true; }

  getNodePosition(node) { return node; }
  getLinkPosition(link) { return link; }
}
