import Kapsule from 'kapsule';

import D3ForceEngine from './force-engines/d3-force-engine.js';
import NgraphForceEngine from './force-engines/ngraph-force-engine.js';

import linkKapsule from './utils/kapsule-link.js';
import GraphRender from './graph-render';

// Expose config from graph-render
const bindRender = linkKapsule('graphRender', GraphRender);
const linkedRenderProps = Object.assign(...[
  'nodeRelSize',
  'nodeVal',
  'nodeResolution',
  'nodeColor',
  'nodeAutoColorBy',
  'nodeOpacity',
  'nodeVisibility',
  'nodeThreeObject',
  'nodeThreeObjectExtend',
  'nodePositionUpdate',
  'linkVisibility',
  'linkColor',
  'linkAutoColorBy',
  'linkOpacity',
  'linkWidth',
  'linkResolution',
  'linkCurvature',
  'linkCurveRotation',
  'linkMaterial',
  'linkThreeObject',
  'linkThreeObjectExtend',
  'linkPositionUpdate',
  'linkDirectionalArrowLength',
  'linkDirectionalArrowColor',
  'linkDirectionalArrowRelPos',
  'linkDirectionalArrowResolution',
  'linkDirectionalParticles',
  'linkDirectionalParticleSpeed',
  'linkDirectionalParticleOffset',
  'linkDirectionalParticleWidth',
  'linkDirectionalParticleColor',
  'linkDirectionalParticleResolution',
  'linkDirectionalParticleThreeObject',
  'optimizeNodeRendering',
  'optimizeLinkRendering'
].map(p => ({ [p]: bindRender.linkProp(p)})));
const linkedRenderMethods = Object.assign(...[
  'refresh',
  'emitParticle',
  'getIntersectionData',
  'getGraphBbox'
].map(p => ({ [p]: bindRender.linkMethod(p)})));

export default Kapsule({
  props: {
    jsonUrl: {
      onChange: function(jsonUrl, state) {
        if (jsonUrl && !state.fetchingJson) {
          // Load data asynchronously
          state.fetchingJson = true;
          state.onLoading();

          fetch(jsonUrl).then(r => {
            if (!r.ok) throw new Error(`Failed to load ${jsonUrl}: ${r.status} ${r.statusText}`);
            return r.json();
          }).then(json => {
            state.onFinishLoading(json);
            this.graphData(json);
          }).catch(err => console.error(err))
            .finally(() => state.fetchingJson = false);
        }
      },
      triggerUpdate: false
    },
    graphData: {
      default: { nodes: [], links: [] },
      onChange(graphData, state) {
        state.rendering = false;
        state.engine.stop();  // Pause simulation immediately

        if (state.linkSource !== 'source' || state.linkTarget !== 'target')
          state.graphData.links.forEach(link => {
            link.source = link[state.linkSource];
            link.target = link[state.linkTarget];
          });
        state.graphRender.graphData(state.graphData);
      }
    },
    nodeId: { default: 'id', onChange(nodeId, state) { state.allEngines.forEach(e => e.nodeId = nodeId) }},
    linkSource: { default: 'source' },
    linkTarget: { default: 'target' },
    numDimensions: { default: 3, onChange(n, state) { state.allEngines.forEach(e => e.numDimensions = n) }},
    dagMode: { onChange(mode, state) { state.d3Engine.dagMode = mode }},
    dagLevelDistance: { onChange(dist, state) { state.d3Engine.dagLevelDistance = dist }},
    dagNodeFilter: { default: node => true, onChange(fn, state) { state.d3Engine.dagNodeFilter = fn }},
    onDagError: { triggerUpdate: false, onChange(fn, state) { state.d3Engine.onDagError = fn } },
    forceEngine: { default: 'd3' }, // d3 or ngraph
    d3AlphaMin: { default: 0, onChange(alphaMin, state) { state.d3Engine.alphaMin = alphaMin }},
    d3AlphaDecay: { default: 0.0228, triggerUpdate: false, onChange(alphaDecay, state) { state.d3Engine.alphaDecay = alphaDecay }},
    d3AlphaTarget: { default: 0, triggerUpdate: false, onChange(alphaTarget, state) { state.d3Engine.alphaTarget = alphaTarget }},
    d3VelocityDecay: { default: 0.4, triggerUpdate: false, onChange(velocityDecay, state) { state.d3Engine.velocityDecay = velocityDecay }},
    ngraphPhysics: { default: {
      // defaults from https://github.com/anvaka/ngraph.physics.simulator/blob/master/index.js
      timeStep: 20,
      gravity: -1.2,
      theta: 0.8,
      springLength: 30,
      springCoefficient: 0.0008,
      dragCoefficient: 0.02
    }, onChange(cfg, state) { state.ngraphEngine.physicsConfig = cfg }},
    warmupTicks: { default: 0, triggerUpdate: false, onChange(ticks, state) { state.allEngines.forEach(e => e.warmupTicks = ticks) }}, // how many times to tick the force engine at init before starting to render
    cooldownTicks: { default: Infinity, triggerUpdate: false, onChange(ticks, state) { state.allEngines.forEach(e => e.cooldownTicks = ticks) }},
    cooldownTime: { default: 15000, triggerUpdate: false, onChange(ms, state) { state.allEngines.forEach(e => e.cooldownTime = ms) }}, // ms
    onLoading: { default: () => {}, triggerUpdate: false },
    onFinishLoading: { default: () => {}, triggerUpdate: false },
    onUpdate: { default: () => {}, triggerUpdate: false },
    onFinishUpdate: { default: () => {}, triggerUpdate: false },
    onEngineTick: { default: () => {}, triggerUpdate: false, onChange(fn, state) { state.allEngines.forEach(e => e.onTick = fn) } },
    onEngineStop: { default: () => {}, triggerUpdate: false, onChange(fn, state) { state.allEngines.forEach(e => e.onStop = fn) } },
    ...linkedRenderProps
  },

  methods: {
    // Expose d3 forces for external manipulation
    d3Force: function(state, forceName, forceFn) {
      const retVal = state.d3Engine.force(forceName, forceFn);
      return forceFn === undefined ? retVal : this;
    },
    d3ReheatSimulation: function(state) {
      state.d3Engine.reheat();
      this.resetCountdown();
      return this;
    },
    // reset cooldown state
    resetCountdown: function(state) {
      state.engine.resetCountdown();
      state.engine.run();
      return this;
    },
    tickFrame: function(state) {
      const engineRunning = state.engine.running;
      engineRunning && state.engine.tick();

      state.rendering && state.graphRender
        .getNodePosition(n => state.engine.getNodePosition(n))
        .getLinkPosition(l => state.engine.getLinkPosition(l))
        .tickFrame(engineRunning);

      return this;
    },
    ...linkedRenderMethods
  },

  stateInit: () => {
    const d3Engine = new D3ForceEngine();
    const ngraphEngine = new NgraphForceEngine();
    return {
      d3Engine,
      ngraphEngine,
      engine: d3Engine,
      allEngines: [d3Engine, ngraphEngine],
      graphRender: GraphRender()
    }
  },

  init(threeObj, state) {
    state.graphRender(threeObj);
  },

  update(state, changedProps) {
    const hasAnyPropChanged = propList => propList.some(p => changedProps.hasOwnProperty(p));

    (typeof state.onUpdate === 'function') && state.onUpdate();

    if (hasAnyPropChanged(['linkSource', 'linkTarget']) && (state.linkSource !== 'source' || state.linkTarget !== 'target')) {
        // parse links
      state.graphData.links.forEach(link => {
        link.source = link[state.linkSource];
        link.target = link[state.linkTarget];
      });
      state.graphRender.graphData(state.graphData);
    }

    // simulation engine
    if (hasAnyPropChanged([
      'graphData',
      'linkSource',
      'linkTarget',
      'nodeId',
      'numDimensions',
      'forceEngine',
      'dagMode',
      'dagNodeFilter',
      'dagLevelDistance'
    ])) {
      state.rendering = false;
      state.engine.stop(); // Pause simulation

      // Feed data to force-directed layout
      state.engine = state.forceEngine !== 'ngraph' ? state.d3Engine : state.ngraphEngine;

      state.engine.data = state.graphData;

      state.engine.run(); // resume simulation
      state.rendering = true;
    }

    state.onFinishUpdate();
  }
});
