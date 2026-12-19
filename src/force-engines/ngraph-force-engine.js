import graph from 'ngraph.graph';
import forcelayout from 'ngraph.forcelayout';

import ForceEngine from './base-force-engine';

export default class NgraphForceEngine extends ForceEngine {
  physicsConfig = {
    timeStep: 20,
    gravity: -1.2,
    theta: 0.8,
    springLength: 30,
    springCoefficient: 0.0008,
    dragCoefficient: 0.02
  };

  #layout;
  #graph;

  get data() { return super.data; }
  set data(data) {
    this.stop();
    super.data = data;

    this.#graph = graph();
    this.nodes.forEach(node => { this.#graph.addNode(node[this.nodeId]); });
    this.links.forEach(link => { this.#graph.addLink(link.source, link.target); });
    this.#layout = forcelayout(this.#graph, { dimensions: this.numDimensions, ...this.physicsConfig });

    for (let i = 0; i < this.warmupTicks; i++) {
      this.#layout.step(); // Initial ticks before starting to render
    }

    this.resetCountdown();
    this.run();
  }

  tick() {
    if (!this.running) return;
    if (
      ++this.cntTicks > this.cooldownTicks ||
      (new Date()) - this.startTickTime > this.cooldownTime
    ) {
      this.stop(); // Stop ticking graph
      this.onStop();
    } else {
      this.#layout.step(); // Tick it
      this.onTick();
    }
  }

  getNodePosition(node) { return this.#layout.getNodePosition(node[this.nodeId]) }
  getLinkPosition(link) {
    const l = this.#layout.getLinkPosition(this.#graph.getLink(link.source, link.target).id);
    return [l.from, l.to];
  }
}
