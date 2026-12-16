import {
  Group,
  Mesh,
  InstancedMesh,
  MeshLambertMaterial,
  Color,
  BufferGeometry,
  BufferAttribute,
  Matrix4,
  Vector3,
  SphereGeometry,
  CylinderGeometry,
  TubeGeometry,
  ConeGeometry,
  Line,
  LineSegments,
  LineBasicMaterial,
  QuadraticBezierCurve3,
  CubicBezierCurve3,
  Box3
} from 'three';

const three = window.THREE
  ? window.THREE // Prefer consumption from global THREE, if exists
  : {
    Group,
    Mesh,
    InstancedMesh,
    MeshLambertMaterial,
    Color,
    BufferGeometry,
    BufferAttribute,
    Matrix4,
    Vector3,
    SphereGeometry,
    CylinderGeometry,
    TubeGeometry,
    ConeGeometry,
    Line,
    LineSegments,
    LineBasicMaterial,
    QuadraticBezierCurve3,
    CubicBezierCurve3,
    Box3
  };

import {
  forceSimulation as d3ForceSimulation,
  forceLink as d3ForceLink,
  forceManyBody as d3ForceManyBody,
  forceCenter as d3ForceCenter,
  forceRadial as d3ForceRadial
} from 'd3-force-3d';

import graph from 'ngraph.graph';
import forcelayout from 'ngraph.forcelayout';
const ngraph = { graph, forcelayout };

import Kapsule from 'kapsule';
import accessorFn from 'accessor-fn';
import indexBy from 'index-array-by';

import { min as d3Min, max as d3Max } from 'd3-array';

import ThreeDigest from './utils/three-digest';
import { emptyObject } from './utils/three-gc';
import { autoColorObjects, colorStr2Hex, colorAlpha } from './utils/color-utils';
import getDagDepths from './utils/dagDepths';

//

const DAG_LEVEL_NODE_RATIO = 2;
const CURVE_NUM_SEGMENTS = 30;

// support multiple method names for backwards threejs compatibility
const setAttributeFn = new three.BufferGeometry().setAttribute ? 'setAttribute' : 'addAttribute';
const applyMatrix4Fn = new three.BufferGeometry().applyMatrix4 ? 'applyMatrix4' : 'applyMatrix';

export default Kapsule({
  props: {
    jsonUrl: {
      onChange: function(jsonUrl, state) {
        if (jsonUrl && !state.fetchingJson) {
          // Load data asynchronously
          state.fetchingJson = true;
          state.onLoading();

          fetch(jsonUrl).then(r => r.json()).then(json => {
            state.fetchingJson = false;
            state.onFinishLoading(json);
            this.graphData(json);
          });
        }
      },
      triggerUpdate: false
    },
    graphData: {
      default: {
        nodes: [],
        links: []
      },
      onChange(graphData, state) {
        state.engineRunning = false; // Pause simulation immediately
      }
    },
    numDimensions: {
      default: 3,
      onChange(numDim, state) {
        const chargeForce = state.d3ForceLayout.force('charge');
        // Increase repulsion on 3D mode for improved spatial separation
        if (chargeForce) { chargeForce.strength(numDim > 2 ? -60 : -30) }

        if (numDim < 3) { eraseDimension(state.graphData.nodes, 'z'); }
        if (numDim < 2) { eraseDimension(state.graphData.nodes, 'y'); }

        function eraseDimension(nodes, dim) {
          nodes.forEach(d => {
            delete d[dim];     // position
            delete d[`v${dim}`]; // velocity
          });
        }
      }
    },
    dagMode: { onChange(dagMode, state) { // td, bu, lr, rl, zin, zout, radialin, radialout
      !dagMode && state.forceEngine === 'd3' && (state.graphData.nodes || []).forEach(n => n.fx = n.fy = n.fz = undefined); // unfix nodes when disabling dag mode
    }},
    dagLevelDistance: {},
    dagNodeFilter: { default: node => true },
    onDagError: { triggerUpdate: false },
    nodeRelSize: { default: 4 }, // volume per val unit
    nodeId: { default: 'id' },
    nodeVal: { default: 'val' },
    nodeResolution: { default: 8 }, // how many slice segments in the sphere's circumference
    nodeColor: { default: 'color' },
    nodeAutoColorBy: {},
    nodeOpacity: { default: 0.75 },
    nodeVisibility: { default: true },
    nodeThreeObject: {},
    nodeThreeObjectExtend: { default: false },
    nodePositionUpdate: { triggerUpdate: false }, // custom function to call for updating the node's position. Signature: (threeObj, { x, y, z}, node). If the function returns a truthy value, the regular node position update will not run.
    linkSource: { default: 'source' },
    linkTarget: { default: 'target' },
    linkVisibility: { default: true },
    linkColor: { default: 'color' },
    linkAutoColorBy: {},
    linkOpacity: { default: 0.2 },
    linkWidth: {}, // Rounded to nearest decimal. For falsy values use dimensionless line with 1px regardless of distance.
    linkResolution: { default: 6 }, // how many radial segments in each line tube's geometry
    linkCurvature: { default: 0 }, // line curvature radius (0: straight, 1: semi-circle)
    linkCurveRotation: { default: 0, triggerUpdate: false }, // line curve rotation along the line axis (0: interection with XY plane, PI: upside down)
    linkMaterial: {},
    linkThreeObject: {},
    linkThreeObjectExtend: { default: false },
    linkPositionUpdate: { triggerUpdate: false }, // custom function to call for updating the link's position. Signature: (threeObj, { start: { x, y, z},  end: { x, y, z }}, link). If the function returns a truthy value, the regular link position update will not run.
    linkDirectionalArrowLength: { default: 0 },
    linkDirectionalArrowColor: {},
    linkDirectionalArrowRelPos: { default: 0.5, triggerUpdate: false }, // value between 0<>1 indicating the relative pos along the (exposed) line
    linkDirectionalArrowResolution: { default: 8 }, // how many slice segments in the arrow's conic circumference
    linkDirectionalParticles: { default: 0 }, // animate photons travelling in the link direction
    linkDirectionalParticleSpeed: { default: 0.01, triggerUpdate: false }, // in link length ratio per frame
    linkDirectionalParticleOffset: { default: 0, triggerUpdate: false }, // starting position offset along the link's length, like a pre-delay. Values between [0, 1]
    linkDirectionalParticleWidth: { default: 0.5 },
    linkDirectionalParticleColor: {},
    linkDirectionalParticleResolution: { default: 4 }, // how many slice segments in the particle sphere's circumference
    linkDirectionalParticleThreeObject: {},
    optimizeNodeRendering: { default: false },
    forceEngine: { default: 'd3' }, // d3 or ngraph
    optimizeLinkRendering: { default: false },
    d3AlphaMin: { default: 0 },
    d3AlphaDecay: { default: 0.0228, triggerUpdate: false, onChange(alphaDecay, state) { state.d3ForceLayout.alphaDecay(alphaDecay) }},
    d3AlphaTarget: { default: 0, triggerUpdate: false, onChange(alphaTarget, state) { state.d3ForceLayout.alphaTarget(alphaTarget) }},
    d3VelocityDecay: { default: 0.4, triggerUpdate: false, onChange(velocityDecay, state) { state.d3ForceLayout.velocityDecay(velocityDecay) } },
    ngraphPhysics: { default: {
      // defaults from https://github.com/anvaka/ngraph.physics.simulator/blob/master/index.js
      timeStep: 20,
      gravity: -1.2,
      theta: 0.8,
      springLength: 30,
      springCoefficient: 0.0008,
      dragCoefficient: 0.02
    }},
    warmupTicks: { default: 0, triggerUpdate: false }, // how many times to tick the force engine at init before starting to render
    cooldownTicks: { default: Infinity, triggerUpdate: false },
    cooldownTime: { default: 15000, triggerUpdate: false }, // ms
    onLoading: { default: () => {}, triggerUpdate: false },
    onFinishLoading: { default: () => {}, triggerUpdate: false },
    onUpdate: { default: () => {}, triggerUpdate: false },
    onFinishUpdate: { default: () => {}, triggerUpdate: false },
    onEngineTick: { default: () => {}, triggerUpdate: false },
    onEngineStop: { default: () => {}, triggerUpdate: false }
  },

  methods: {
    refresh: function(state) {
      state._flushObjects = true;
      state._rerender();
      return this;
    },
    // Expose d3 forces for external manipulation
    d3Force: function(state, forceName, forceFn) {
      if (forceFn === undefined) {
        return state.d3ForceLayout.force(forceName); // Force getter
      }
      state.d3ForceLayout.force(forceName, forceFn); // Force setter
      return this;
    },
    d3ReheatSimulation: function(state) {
      state.d3ForceLayout.alpha(1);
      this.resetCountdown();
      return this;
    },
    // reset cooldown state
    resetCountdown: function(state) {
      state.cntTicks = 0;
      state.startTickTime = new Date();
      state.engineRunning = true;
      return this;
    },
    tickFrame: function(state) {
      const isD3Sim = state.forceEngine !== 'ngraph';
      const getNodePos = isD3Sim ? node => node : node => state.layout.getNodePosition(node[state.nodeId]);
      const getLinkPos = isD3Sim
        ? link => [link.source, link.target]
        : link => {
          const l = state.layout.getLinkPosition(state.layout.graph.getLink(link.source, link.target).id);
          return [l.from, l.to];
        }

      if (state.engineRunning && state.layout) { layoutTick(); }
      updateArrows();
      updatePhotons();

      return this;

      //

      function layoutTick() {
        if (
          ++state.cntTicks > state.cooldownTicks ||
          (new Date()) - state.startTickTime > state.cooldownTime ||
          (isD3Sim && state.d3AlphaMin > 0 && state.d3ForceLayout.alpha() < state.d3AlphaMin)
        ) {
          state.engineRunning = false; // Stop ticking graph
          state.onEngineStop();
        } else {
          state.layout[isD3Sim ? 'tick' : 'step'](); // Tick it
          state.onEngineTick();
        }

        const nodeThreeObjectExtendAccessor = accessorFn(state.nodeThreeObjectExtend);

        // Update individual nodes position
        state.nodeDataMapper.entries().forEach(([node, obj]) => {
          if (!obj) return;
          const pos = getNodePos(node);
          const extendedObj = nodeThreeObjectExtendAccessor(node);
          if (!state.nodePositionUpdate
            || !state.nodePositionUpdate(extendedObj ? obj.children[0] : obj, { x: pos.x, y: pos.y, z: pos.z }, node) // pass child custom object if extending the default
            || extendedObj) {
            obj.position.x = pos.x;
            obj.position.y = pos.y || 0;
            obj.position.z = pos.z || 0;
          }
        });

        // Update meshed nodes position
        const mat4 = new three.Matrix4();
        state.instancedNodesDataMapper.entries().forEach(([nodesGroup, mesh]) => {
          nodesGroup.forEach((node, idx) => {
            const pos = getNodePos(node);
            mesh.setMatrixAt(idx, mesh.getMatrixAt(idx, mat4).setPosition(pos.x || 0, pos.y || 0, pos.z || 0));
          });
          mesh.instanceMatrix.needsUpdate = true;
        });

        // Update links position
        const linkWidthAccessor = accessorFn(state.linkWidth);
        const linkCurvatureAccessor = accessorFn(state.linkCurvature);
        const linkCurveRotationAccessor = accessorFn(state.linkCurveRotation);
        const linkThreeObjectExtendAccessor = accessorFn(state.linkThreeObjectExtend);

        state.linkDataMapper.entries().forEach(([link, lineObj]) => {
          if (!lineObj) return;

          const [start, end] = getLinkPos(link);
          if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return; // skip invalid link

          calcLinkCurve(link); // calculate link curve for all links, including custom replaced, so it can be used in directional functionality

          const extendedObj = linkThreeObjectExtendAccessor(link);
          if (state.linkPositionUpdate && state.linkPositionUpdate(
              extendedObj ? lineObj.children[1] : lineObj, // pass child custom object if extending the default
              { start: { x: start.x, y: start.y, z: start.z }, end: { x: end.x, y: end.y, z: end.z } },
              link)
          && !extendedObj) {
            // exit if successfully custom updated position of non-extended obj
            return;
          }

          const curveResolution = CURVE_NUM_SEGMENTS; // # line segments
          const curve = link.__curve;

          // select default line obj if it's an extended group
          const line = lineObj.children.length ? lineObj.children[0] : lineObj;

          if (line.type === 'Line') { // Update line geometry
            if (!curve) { // straight line
              let linePos = line.geometry.getAttribute('position');
              if (!linePos || !linePos.array || linePos.array.length !== 6) {
                line.geometry[setAttributeFn]('position', linePos = new three.BufferAttribute(new Float32Array(2 * 3), 3));
              }

              linePos.array[0] = start.x;
              linePos.array[1] = start.y || 0;
              linePos.array[2] = start.z || 0;
              linePos.array[3] = end.x;
              linePos.array[4] = end.y || 0;
              linePos.array[5] = end.z || 0;

              linePos.needsUpdate = true;

            } else { // bezier curve line
              const curvePnts = curve.getPoints(curveResolution);
              // resize buffer if needed
              if (line.geometry.getAttribute('position').array.length !== curvePnts.length * 3) {
                line.geometry[setAttributeFn]('position', new three.BufferAttribute(new Float32Array(curvePnts.length * 3), 3));
              }
              line.geometry.setFromPoints(curvePnts);
            }
            line.geometry.computeBoundingSphere();

          } else if (line.type === 'Mesh') { // Update cylinder geometry

            if (!curve) { // straight tube
              if (!line.geometry.type.match(/^Cylinder(Buffer)?Geometry$/)) {
                const linkWidth = Math.ceil(linkWidthAccessor(link) * 10) / 10;
                const r = linkWidth / 2;

                const geometry = createLinkCylinderGeometry(r, state.linkResolution);

                line.geometry.dispose();
                line.geometry = geometry;
              }

              const vStart = new three.Vector3(start.x, start.y || 0, start.z || 0);
              const vEnd = new three.Vector3(end.x, end.y || 0, end.z || 0);
              const distance = vStart.distanceTo(vEnd);

              line.position.x = vStart.x;
              line.position.y = vStart.y;
              line.position.z = vStart.z;

              line.scale.z = distance;

              line.parent.localToWorld(vEnd); // lookAt requires world coords
              line.lookAt(vEnd);
            } else { // curved tube
              if (!line.geometry.type.match(/^Tube(Buffer)?Geometry$/)) {
                // reset object positioning
                line.position.set(0, 0, 0);
                line.rotation.set(0, 0, 0);
                line.scale.set(1, 1, 1);
              }

              const linkWidth = Math.ceil(linkWidthAccessor(link) * 10) / 10;
              const r = linkWidth / 2;

              const geometry = new three.TubeGeometry(curve, curveResolution, r, state.linkResolution, false);

              line.geometry.dispose();
              line.geometry = geometry;
            }
          }
        });

        state.linkBundledSegmentsDataMapper.entries().forEach(([linksGroup, segmentsObj]) => {
          const positions = segmentsObj.geometry.getAttribute('position');
          let offset = 0;
          linksGroup.forEach(link => {
            const [start, end] = getLinkPos(link);
            if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return;

            calcLinkCurve(link);
            const numSegments = link.__curve ? CURVE_NUM_SEGMENTS : 1;
            const curvePoints = link.__curve?.getPoints(numSegments);
            for (let segment = 0; segment < numSegments; segment++) {
              const from = curvePoints ? curvePoints[segment] : start;
              const to = curvePoints ? curvePoints[segment + 1] : end;
              const vertexOffset = (offset + segment) * 6;
              positions.array[vertexOffset] = from.x;
              positions.array[vertexOffset + 1] = from.y || 0;
              positions.array[vertexOffset + 2] = from.z || 0;
              positions.array[vertexOffset + 3] = to.x;
              positions.array[vertexOffset + 4] = to.y || 0;
              positions.array[vertexOffset + 5] = to.z || 0;
            }
            offset += numSegments;
          });
          positions.needsUpdate = true;
        });

        state.instancedLinksDataMapper.entries().forEach(([linksGroup, mesh]) => {
          let offset = 0;
          linksGroup.forEach((link, idx) => {
            const [start, end] = getLinkPos(link);
            if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return;

            const r = mesh.__radii[idx];

            calcLinkCurve(link);
            const numSegments = link.__curve ? CURVE_NUM_SEGMENTS : 1;
            const curvePoints = link.__curve?.getPoints(numSegments);
            for (let segment = 0; segment < numSegments; segment++) {
              const from = curvePoints ? curvePoints[segment] : start;
              const to = curvePoints ? curvePoints[segment + 1] : end;
              setInstanceTransform(mesh, offset + segment, from, to, true, r);
            }
            offset += numSegments;
          });
          mesh.instanceMatrix.needsUpdate = true;
        });

        //

        function calcLinkCurve(link) {
          const [start, end] = getLinkPos(link);
          if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return; // skip invalid link

          const curvature = linkCurvatureAccessor(link);

          if (!curvature) {
            link.__curve = null; // Straight line

          } else { // bezier curve line (only for line types)
            const vStart = new three.Vector3(start.x, start.y || 0, start.z || 0);
            const vEnd= new three.Vector3(end.x, end.y || 0, end.z || 0);

            const l = vStart.distanceTo(vEnd); // line length

            let curve;
            const curveRotation = linkCurveRotationAccessor(link);

            if (l > 0) {
              const dx = end.x - start.x;
              const dy = end.y - start.y || 0;

              const vLine = new three.Vector3()
                .subVectors(vEnd, vStart);

              const cp = vLine.clone()
                .multiplyScalar(curvature)
                .cross((dx !== 0 || dy !== 0) ? new three.Vector3(0, 0, 1) : new three.Vector3(0, 1, 0)) // avoid cross-product of parallel vectors (prefer Z, fallback to Y)
                .applyAxisAngle(vLine.normalize(), curveRotation) // rotate along line axis according to linkCurveRotation
                .add((new three.Vector3()).addVectors(vStart, vEnd).divideScalar(2));

              curve = new three.QuadraticBezierCurve3(vStart, cp, vEnd);
            } else { // Same point, draw a loop
              const d = curvature * 70;
              const endAngle = -curveRotation; // Rotate clockwise (from Z angle perspective)
              const startAngle = endAngle + Math.PI / 2;

              curve = new three.CubicBezierCurve3(
                vStart,
                new three.Vector3(d * Math.cos(startAngle), d * Math.sin(startAngle), 0).add(vStart),
                new three.Vector3(d * Math.cos(endAngle), d * Math.sin(endAngle), 0).add(vStart),
                vEnd
              );
            }

            link.__curve = curve;
          }
        }
      }

      function updateArrows() {
        // update link arrow position
        const arrowRelPosAccessor = accessorFn(state.linkDirectionalArrowRelPos);
        const arrowLengthAccessor = accessorFn(state.linkDirectionalArrowLength);
        const nodeValAccessor = accessorFn(state.nodeVal);

        const getArrowPos = link => {
          const [start, end] = getLinkPos(link);
          if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return; // skip invalid link

          const startR = Math.cbrt(Math.max(0, nodeValAccessor(start) || 1)) * state.nodeRelSize;
          const endR = Math.cbrt(Math.max(0, nodeValAccessor(end) || 1)) * state.nodeRelSize;

          const arrowLength = arrowLengthAccessor(link);
          const arrowRelPos = arrowRelPosAccessor(link);

          const getPosAlongLine = link.__curve
            ? t => link.__curve.getPoint(t) // interpolate along bezier curve
            : t => {
              // straight line: interpolate linearly
              const iplt = (dim, start, end, t) => start[dim] + (end[dim] - start[dim]) * t || 0;
              return {
                x: iplt('x', start, end, t),
                y: iplt('y', start, end, t),
                z: iplt('z', start, end, t)
              }
            };

          const lineLen = link.__curve
            ? link.__curve.getLength()
            : Math.sqrt(['x', 'y', 'z'].map(dim => Math.pow((end[dim] || 0) - (start[dim] || 0), 2)).reduce((acc, v) => acc + v, 0));

          const posAlongLine = startR + arrowLength + (lineLen - startR - endR - arrowLength) * arrowRelPos;

          const arrowHead = getPosAlongLine(posAlongLine / lineLen);
          const arrowTail = getPosAlongLine((posAlongLine - arrowLength) / lineLen);

          return [arrowTail, arrowHead];
        };

        state.arrowDataMapper.entries().forEach(([link, arrowObj]) => {
          if (!arrowObj) return;
          const [tail, head] = getArrowPos(link);
          arrowObj.position.set(tail.x, tail.y || 0, tail.z || 0);
          const target = new three.Vector3(head.x, head.y || 0, head.z || 0);
          arrowObj.parent.localToWorld(target); // lookAt requires world coords
          arrowObj.lookAt(target);
        });

        state.instancedArrowsDataMapper.entries().forEach(([links, mesh]) => {
          links.forEach((link, instanceIndex) => {
            const [tail, head] = getArrowPos(link);
            setInstanceTransform(mesh, instanceIndex, tail, head);
          });
          mesh.instanceMatrix.needsUpdate = true;
        });
      }

      function updatePhotons() {
        // update link particle positions
        const particleSpeedAccessor = accessorFn(state.linkDirectionalParticleSpeed);
        const particleOffsetAccessor = accessorFn(state.linkDirectionalParticleOffset);
        const mat4 = new three.Matrix4();

        const getPhotonPos = (link, start, end, t)=> {
          if (link.__curve) return link.__curve.getPoint(t); // interpolate along bezier curve
          return { // straight line: interpolate linearly
            x: start.x + (end.x - start.x) * t || 0,
            y: start.y + (end.y - start.y) * t || 0,
            z: start.z + (end.z - start.z) * t || 0
          };
        }

        state.particlesDataMapper.entries().forEach(([link, obj]) => {
          const photonsObj = obj.children?.[0];
          if (!photonsObj) return;

          const [start, end] = getLinkPos(link);
          if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return; // skip invalid link

          const numPhotons = photonsObj.count;
          if (!photonsObj.hasOwnProperty('__progressRatio')) {
            photonsObj.__progressRatio = Math.abs(particleOffsetAccessor(link)) / numPhotons;
          } else {
            photonsObj.__progressRatio += particleSpeedAccessor(link);
          }
          photonsObj.__progressRatio = ((photonsObj.__progressRatio % 1) + 1) % 1;

          const upVec = new three.Vector3(0, 1, 0);
          [...new Array(numPhotons)].forEach((_, idx) => {
            const photonPosRatio = (photonsObj.__progressRatio + idx / numPhotons) % 1;
            const pos = getPhotonPos(link, start, end, photonPosRatio);
            const instanceMatrix = photonsObj.getMatrixAt(idx, mat4);
            if (photonsObj.geometry.type !== 'SphereGeometry') // Orient asymmetrical particles to target
              instanceMatrix.lookAt(pos, new three.Vector3().setFromMatrixPosition(instanceMatrix), upVec);
            photonsObj.setMatrixAt(idx, instanceMatrix.setPosition(pos.x || 0, pos.y || 0, pos.z || 0));
          });
          photonsObj.instanceMatrix.needsUpdate = true;
        });

        state.instancedParticlesDataMapper.entries().forEach(([particles, mesh]) => {
          particles.forEach((particle, idx) => {
            const { link } = particle;
            const [start, end] = getLinkPos(link);
            if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return;

            if(!particle.hasOwnProperty('progressRatio')) {
              particle.progressRatio = (particle.idx + Math.abs(particleOffsetAccessor(link))) / particle.count;
            } else {
              particle.progressRatio += particleSpeedAccessor(link);
            }
            particle.progressRatio = ((particle.progressRatio % 1) + 1) % 1;

            const pos = getPhotonPos(link, start, end, particle.progressRatio);
            mesh.setMatrixAt(idx, mesh.getMatrixAt(idx, mat4).setPosition(pos.x || 0, pos.y || 0, pos.z || 0));
          });
          mesh.instanceMatrix.needsUpdate = true;
        });

        // Emitted particles
        state.graphData.links.forEach(link => {
          const singleHopPhotons = link.__singleHopPhotonsObj?.children;
          if (!singleHopPhotons || !singleHopPhotons.length) return;

          const [start, end] = getLinkPos(link);
          if (!start || !end || !start.hasOwnProperty('x') || !end.hasOwnProperty('x')) return; // skip invalid link

          const particleSpeed = particleSpeedAccessor(link);
          (singleHopPhotons || []).forEach(photon => {
            if(!photon.hasOwnProperty('__progressRatio')) {
              photon.__progressRatio = particleSpeed < 0 ? 1 : 0
            } else {
              photon.__progressRatio += particleSpeed;
            }

            if (photon.__progressRatio >= 1 || photon.__progressRatio < 0) {
              // remove particle
              photon.parent.remove(photon);
              emptyObject(photon);
              return;
            }

            const pos = getPhotonPos(link, start, end, photon.__progressRatio);

            // Orient asymmetrical particles to target
            photon.geometry.type !== 'SphereGeometry' && photon.lookAt(pos.x, pos.y, pos.z);

            ['x', 'y', 'z'].forEach(dim => photon.position[dim] = pos[dim]);
          });
        });
      }
    },
    emitParticle: function(state, link) {
      if (link && state.graphData.links.includes(link)) {
        if (!link.__singleHopPhotonsObj) {
          const obj = new three.Group();
          obj.__linkThreeObjType = 'singleHopPhotons';
          link.__singleHopPhotonsObj = obj;

          state.graphScene.add(obj);
        }

        let particleObj = accessorFn(state.linkDirectionalParticleThreeObject)(link);
        if (particleObj && state.linkDirectionalParticleThreeObject === particleObj) {
          // clone object if it's a shared object among all links
          particleObj = particleObj.clone();
        }

        if (!particleObj) {
          const particleWidthAccessor = accessorFn(state.linkDirectionalParticleWidth);
          const photonR = Math.ceil(particleWidthAccessor(link) * 10) / 10 / 2;
          const numSegments = state.linkDirectionalParticleResolution;
          const particleGeometry = new three.SphereGeometry(photonR, numSegments, numSegments);

          const linkColorAccessor = accessorFn(state.linkColor);
          const particleColorAccessor = accessorFn(state.linkDirectionalParticleColor);
          const photonColor = particleColorAccessor(link) || linkColorAccessor(link) || '#f0f0f0';
          const materialColor = new three.Color(colorStr2Hex(photonColor));
          const opacity = state.linkOpacity * 3;
          const particleMaterial = new three.MeshLambertMaterial({
            color: materialColor,
            transparent: true,
            opacity
          });

          particleObj = new three.Mesh(particleGeometry, particleMaterial);
        }

        // add a single hop particle
        link.__singleHopPhotonsObj.add(particleObj);
      }

      return this;
    },
    getIntersectionData: function(state, intersection) {
      if (!intersection || !intersection.object) return null;

      let obj = intersection.object;
      while (obj) {
        const isManaged = obj.__graphObjType === 'node'
          || obj.__graphObjType === 'link'
          || !!obj.__linkThreeObjType;
        if (isManaged) {
          const data = obj.__data;
          if (Array.isArray(data)) {
            let idx = (obj.isLineSegments || obj.type === 'LineSegments') ? intersection.index : intersection.instanceId;
            (obj.hasOwnProperty('__dataIdxMap')) && (idx = obj.__dataIdxMap[idx]);

            return Number.isInteger(idx) && idx >= 0 && idx < data.length
              ? data[idx]
              : null;
          }
          return data || null;
        }
        obj = obj.parent;
      }

      return null;
    },
    getGraphBbox: function(state, nodeFilter = () => true) {
      if (!state.initialised) return null;

      // recursively collect all nested geometries bboxes
      const bboxes = (function getBboxes(obj) {
        const bboxes = [];

        if (obj.geometry) {
          obj.geometry.computeBoundingBox();
          const box = new three.Box3();
          box.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
          bboxes.push(box);
        }
        return bboxes.concat(...(obj.children || [])
          .filter(obj => !obj.hasOwnProperty('__graphObjType') ||
            (obj.__graphObjType === 'node' && (obj.isInstancedMesh
              ? obj.__data.some(nodeFilter)
              : nodeFilter(obj.__data))) // exclude filtered out nodes
          )
          .map(getBboxes));
      })(state.graphScene);

      if (!bboxes.length) return null;

      // extract global x,y,z min/max
      return Object.assign(...['x', 'y', 'z'].map(c => ({
        [c]: [
          d3Min(bboxes, bb => bb.min[c]),
          d3Max(bboxes, bb => bb.max[c])
        ]
      })));
    }
  },

  stateInit: () => ({
    d3ForceLayout: d3ForceSimulation()
      .force('link', d3ForceLink())
      .force('charge', d3ForceManyBody())
      .force('center', d3ForceCenter())
      .force('dagRadial', null)
      .stop(),
    engineRunning: false
  }),

  init(threeObj, state) {
    // Main three object to manipulate
    state.graphScene = threeObj;

    state.nodeDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__threeObj' });
    state.linkDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__lineObj' });
    state.arrowDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__arrowObj' });
    state.particlesDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__photonsObj' });

    state.instancedNodesDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__instancedNodeObj' })
      .onCreateObj(nodes => {
        const mesh = new three.InstancedMesh(
          new three.SphereGeometry(1, state.nodeResolution, state.nodeResolution),
          undefined,
          nodes.length
        );

        // Link instanced mesh to each datum
        nodes.forEach((d, idx) => {
          d.__bundledObj = mesh;
          d.__objInstanceId = idx;
        });

        mesh.__graphObjType = 'node'; // Add object type

        return mesh;
      })
      .onRemoveObj((mesh, nodes) => {
        nodes.forEach(d => {
          if (d.__bundledObj !== mesh) return;
          delete d.__bundledObj;
          delete d.__objInstanceId;
        });
      });

    state.linkBundledSegmentsDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__bundledLineSegmentsObj' })
      .onCreateObj(links => {
        const curvatureAccessor = accessorFn(state.linkCurvature);

        const dataIdxMap = [];
        let segCnt = 0;
        links.forEach((link, idx) => {
          const numSegments = curvatureAccessor(link) ? CURVE_NUM_SEGMENTS : 1;
          link.__objSegmentOffset = segCnt;
          link.__objSegmentCount = numSegments;
          segCnt += numSegments;
          dataIdxMap.push(...Array(numSegments).fill(idx));
        });

        const segmentsObj = new three.LineSegments();
        segmentsObj.renderOrder = 10; // Prevent visual glitches of dark lines on top of nodes by rendering them last
        segmentsObj.frustumCulled = false;

        const positions = new three.BufferAttribute(new Float32Array(segCnt * 2 * 3), 3);
        if (three.DynamicDrawUsage) positions.setUsage(three.DynamicDrawUsage);
        segmentsObj.geometry[setAttributeFn]('position', positions);

        segmentsObj.__dataIdxMap = dataIdxMap;

        // Link segments object to each datum
        links.forEach(d => d.__bundledObj = segmentsObj);

        segmentsObj.__graphObjType = 'link'; // Add object type

        return segmentsObj;
      })
      .onRemoveObj((segmentsObj, links) => {
        links.forEach(d => {
          if (d.__bundledObj !== segmentsObj) return;
          delete d.__bundledObj;
          delete d.__objSegmentOffset;
          delete d.__objSegmentCount;
        });
      });

    state.instancedLinksDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__instancedLinkObj' })
      .onCreateObj(links => {
        const curvatureAccessor = accessorFn(state.linkCurvature);

        const dataIdxMap = [];
        let segCnt = 0;
        links.forEach((link, idx) => {
          const numSegments = curvatureAccessor(link) ? CURVE_NUM_SEGMENTS : 1;
          link.__objSegmentOffset = segCnt;
          link.__objSegmentCount = numSegments;
          segCnt += numSegments;
          dataIdxMap.push(...Array(numSegments).fill(idx));
        });

        const hasCurves = segCnt > links.length;
        const geometry = createLinkCylinderGeometry(1, state.linkResolution, hasCurves);

        const mesh = new three.InstancedMesh(geometry, undefined, segCnt);
        mesh.renderOrder = 10; // Prevent visual glitches of dark lines on top of nodes by rendering them last
        mesh.frustumCulled = false;

        mesh.__dataIdxMap = dataIdxMap;

        // Link segments object to each datum
        links.forEach(d => d.__bundledObj = mesh);

        mesh.__graphObjType = 'link'; // Add object type

        return mesh;
      })
      .onRemoveObj((mesh, links) => {
        links.forEach(d => {
          if (d.__bundledObj !== mesh) return;
          delete d.__bundledObj;
          delete d.__objSegmentOffset;
          delete d.__objSegmentCount;
        });
      });

    state.instancedArrowsDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__instancedArrowObj' })
      .onCreateObj(links => {
        const mesh = new three.InstancedMesh(undefined, new three.MeshLambertMaterial(), links.length);
        mesh.__linkThreeObjType = 'arrow'; // Add object type
        return mesh;
      });

    state.instancedParticlesDataMapper = new ThreeDigest(threeObj, { objBindAttr: '__instancedParticlesObj' })
      .onCreateObj(particles => {
        const mesh = new three.InstancedMesh(
          new three.SphereGeometry(1, state.linkDirectionalParticleResolution, state.linkDirectionalParticleResolution),
          undefined,
          particles.length
        );
        mesh.__linkThreeObjType = 'photons';
        return mesh;
      });
  },

  update(state, changedProps) {
    const hasAnyPropChanged = propList => propList.some(p => changedProps.hasOwnProperty(p));

    state.engineRunning = false; // pause simulation
    (typeof state.onUpdate === "function") && state.onUpdate();

    if (state.nodeAutoColorBy !== null && hasAnyPropChanged(['nodeAutoColorBy', 'graphData', 'nodeColor'])) {
      // Auto add color to uncolored nodes
      autoColorObjects(state.graphData.nodes, accessorFn(state.nodeAutoColorBy), state.nodeColor);
    }
    if (state.linkAutoColorBy !== null && hasAnyPropChanged(['linkAutoColorBy', 'graphData', 'linkColor'])) {
      // Auto add color to uncolored links
      autoColorObjects(state.graphData.links, accessorFn(state.linkAutoColorBy), state.linkColor);
    }

    // Digest nodes WebGL objects
    if (state._flushObjects || hasAnyPropChanged([
      'graphData',
      'nodeThreeObject',
      'nodeThreeObjectExtend',
      'nodeVal',
      'nodeColor',
      'nodeVisibility',
      'nodeRelSize',
      'nodeResolution',
      'nodeOpacity',
      'optimizeNodeRendering'
    ])) {
      const customObjectAccessor = accessorFn(state.nodeThreeObject);
      const customObjectExtendAccessor = accessorFn(state.nodeThreeObjectExtend);
      const valAccessor = accessorFn(state.nodeVal);
      const radiusAccessor = d => Math.cbrt(valAccessor(d) || 1) * state.nodeRelSize;
      const _colorAccessor = accessorFn(state.nodeColor);
      const colorAccessor = node => _colorAccessor(node) || '#ffffaa';
      const visibilityAccessor = accessorFn(state.nodeVisibility);
      const optimizeNodeRenderingAccessor = accessorFn(state.optimizeNodeRendering);

      const nodeMaterialCache = {};
      const getNodeMaterial = color => {
        if (!nodeMaterialCache.hasOwnProperty(color)) {
          const materialColor = new three.Color(colorStr2Hex(color));
          const opacity = state.nodeOpacity * colorAlpha(color);
          nodeMaterialCache[color] = new three.MeshLambertMaterial({
            color: materialColor,
            transparent: opacity < 1,
            opacity
          });
        }
        return nodeMaterialCache[color];
      }

      const visibleNodes = state.graphData.nodes.filter(visibilityAccessor);
      const instancedNodes = visibleNodes.filter(node => optimizeNodeRenderingAccessor(node) && !customObjectAccessor(node));
      const instancedNodeSet = new Set(instancedNodes);
      const individualNodes = visibleNodes.filter(node => !instancedNodeSet.has(node));

      // Individual nodes
      if (state._flushObjects || hasAnyPropChanged([
        // recreate objects if any of these props have changed
        'nodeThreeObject',
        'nodeThreeObjectExtend'
      ])) state.nodeDataMapper.clear();

      const sphereGeometriesCache = {}; // indexed by radius
      state.nodeDataMapper
        .onCreateObj(node => {
          let customObj = customObjectAccessor(node);
          const extendObj = customObjectExtendAccessor(node);
          if (customObj && state.nodeThreeObject === customObj) {
            // clone object if it's a shared object among all nodes
            customObj = customObj.clone();
          }

          let obj;
          if (customObj && !extendObj) {
            obj = customObj;
          } else { // Add default object (sphere mesh)
            obj = new three.Mesh();
            obj.__graphDefaultObj = true;

            if (customObj && extendObj) {
              obj.add(customObj); // extend default with custom
            }
          }

          obj.__graphObjType = 'node'; // Add object type

          return obj;
        })
        .onUpdateObj((obj, node) => {
          if (obj.__graphDefaultObj) { // bypass internal updates for custom node objects
            const radius = radiusAccessor(node);
            const numSegments = state.nodeResolution;
            if (!obj.geometry.type.match(/^Sphere(Buffer)?Geometry$/)
              || obj.geometry.parameters.radius !== radius
              || obj.geometry.parameters.widthSegments !== numSegments
            ) {
              if (!sphereGeometriesCache.hasOwnProperty(radius)) {
                sphereGeometriesCache[radius] = new three.SphereGeometry(radius, numSegments, numSegments);
              }
              obj.geometry.dispose();
              obj.geometry = sphereGeometriesCache[radius];
            }

            obj.material?.dispose();
            obj.material = getNodeMaterial(colorAccessor(node));
          }
        })
        .digest(individualNodes);

      // Instanced mesh nodes
      const instancedNodesGroups = new Map(Object.entries(indexBy(instancedNodes, colorAccessor)).map(e => e.reverse()));
      preserveMapperAssignment(instancedNodesGroups, state.instancedNodesDataMapper);
      state.instancedNodesDataMapper
        .onUpdateObj((mesh, nodes) => {
          // Set scaling matrices
          const mat4 = new three.Matrix4();
          nodes.forEach((d, idx) => {
            const r = radiusAccessor(d);
            mesh.setMatrixAt(idx, mat4.makeScale(r, r, r));
          });

          // Assign material
          mesh.material?.dispose();
          mesh.material = getNodeMaterial(instancedNodesGroups.get(nodes));
        })
        .digest([...instancedNodesGroups.keys()]);
    }

    // Digest links WebGL objects
    if (state._flushObjects || hasAnyPropChanged([
      'graphData',
      'linkThreeObject',
      'linkThreeObjectExtend',
      'linkMaterial',
      'linkColor',
      'linkWidth',
      'linkVisibility',
      'linkResolution',
      'linkCurvature',
      'linkOpacity',
      'linkDirectionalArrowLength',
      'linkDirectionalArrowColor',
      'linkDirectionalArrowResolution',
      'linkDirectionalParticles',
      'linkDirectionalParticleWidth',
      'linkDirectionalParticleColor',
      'linkDirectionalParticleResolution',
      'linkDirectionalParticleThreeObject',
      'optimizeLinkRendering'
    ])) {
      const customObjectAccessor = accessorFn(state.linkThreeObject);
      const customObjectExtendAccessor = accessorFn(state.linkThreeObjectExtend);
      const customMaterialAccessor = accessorFn(state.linkMaterial);
      const visibilityAccessor = accessorFn(state.linkVisibility);
      const _colorAccessor = accessorFn(state.linkColor);
      const colorAccessor = d => _colorAccessor(d) || '#f0f0f0';
      const widthAccessor = accessorFn(state.linkWidth);
      const cylinderRadiusAccessor = d => Math.ceil(+widthAccessor(d) / 2 * 10) / 10;
      const optimizeLinkRenderingAccessor = accessorFn(state.optimizeLinkRendering);

      const lineMaterialCache = {};
      const lambertMaterialCache = {};
      const getLinkMaterial = (color, lineMaterial = true) => {
        const cache = lineMaterial ? lineMaterialCache : lambertMaterialCache;
        if (!cache.hasOwnProperty(color)) {
          const materialColor = new three.Color(colorStr2Hex(color));
          const opacity = state.linkOpacity * colorAlpha(color);
          const Material = lineMaterial ? three.LineBasicMaterial : three.MeshLambertMaterial;
          cache[color] = new Material({
            color: materialColor,
            transparent: opacity < 1,
            opacity,
            depthWrite: opacity >= 1 // Prevent transparency issues
          });
        }
        return cache[color];
      }

      const visibleLinks = state.graphData.links.filter(visibilityAccessor);
      const bundledLinks = visibleLinks.filter(link =>
        optimizeLinkRenderingAccessor(link)
        && !customObjectAccessor(link)
        && !customObjectExtendAccessor(link)
        && !customMaterialAccessor(link)
        && !state.linkPositionUpdate
      );
      const bundledSegmentLinks = bundledLinks.filter(link => !widthAccessor(link));
      const instancedLinks = bundledLinks.filter(link => widthAccessor(link));
      const bundledLinkSet = new Set(bundledLinks);
      const individualLinks = visibleLinks.filter(link => !bundledLinkSet.has(link));

      // lines digest cycle
      if (state._flushObjects || hasAnyPropChanged([
        // recreate objects if any of these props have changed
        'linkThreeObject',
        'linkThreeObjectExtend',
        'linkWidth'
      ])) state.linkDataMapper.clear();

      const cylinderGeometriesCache = {}; // indexed by link radius

      state.linkDataMapper
        .onRemoveObj(obj => {
          // remove trailing single photons
          const singlePhotonsObj = obj.__data && obj.__data.__singleHopPhotonsObj;
          if (singlePhotonsObj) {
            singlePhotonsObj.parent.remove(singlePhotonsObj);
            emptyObject(singlePhotonsObj);
            delete obj.__data.__singleHopPhotonsObj;
          }
        })
        .onCreateObj(link => {
          let customObj = customObjectAccessor(link);
          const extendObj = customObjectExtendAccessor(link);

          if (customObj && state.linkThreeObject === customObj) {
            // clone object if it's a shared object among all links
            customObj = customObj.clone();
          }

          let defaultObj;
          if (!customObj || extendObj) {
            // construct default line obj
            const useCylinder = !!widthAccessor(link);

            if (useCylinder) {
              defaultObj = new three.Mesh();
            } else { // Use plain line (constant width)
              const lineGeometry = new three.BufferGeometry();
              lineGeometry[setAttributeFn]('position', new three.BufferAttribute(new Float32Array(2 * 3), 3));

              defaultObj = new three.Line(lineGeometry);
            }
          }

          let obj;
          if (!customObj) {
            obj = defaultObj;
            obj.__graphDefaultObj = true;
          } else {
            if (!extendObj) {
              // use custom object
              obj = customObj;
            } else {
              // extend default with custom in a group
              obj = new three.Group();
              obj.__graphDefaultObj = true;

              obj.add(defaultObj);
              obj.add(customObj);
            }
          }

          obj.renderOrder = 10; // Prevent visual glitches of dark lines on top of nodes by rendering them last

          obj.__graphObjType = 'link'; // Add object type

          return obj;
        })
        .onUpdateObj((updObj, link) => {
          if (updObj.__graphDefaultObj) { // bypass internal updates for custom link objects
            // select default object if it's an extended group
            const obj = updObj.children.length ? updObj.children[0] : updObj;

            const linkR = cylinderRadiusAccessor(link);
            const useCylinder = !!linkR;

            if (useCylinder) {
              if (!obj.geometry.type.match(/^Cylinder(Buffer)?Geometry$/)
                || obj.geometry.parameters.radiusTop !== linkR
                || obj.geometry.parameters.radialSegments !== state.linkResolution
              ) {
                if (!cylinderGeometriesCache.hasOwnProperty(linkR)) {
                  cylinderGeometriesCache[linkR] = createLinkCylinderGeometry(linkR, state.linkResolution);
                }
                obj.geometry.dispose();
                obj.geometry = cylinderGeometriesCache[linkR];
              }
            }

            const customMaterial = customMaterialAccessor(link);
            if (customMaterial) {
              obj.material = customMaterial;
            } else {
              obj.material?.dispose();
              obj.material = getLinkMaterial(colorAccessor(link), !useCylinder);
            }
          }
        })
        .digest(individualLinks);

      // bundled segment links
      const bundledSegmentGroups = new Map(Object.entries(indexBy(bundledSegmentLinks, colorAccessor)).map(e => e.reverse()));
      preserveMapperAssignment(bundledSegmentGroups, state.linkBundledSegmentsDataMapper);
      state.linkBundledSegmentsDataMapper
        .onUpdateObj((segmentsObj, links) => {
          // Assign material
          segmentsObj.material?.dispose();
          segmentsObj.material = getLinkMaterial(bundledSegmentGroups.get(links), true);
        })
        .digest([...bundledSegmentGroups.keys()]);

      // instanced links
      const instancedLinksGroups = new Map(Object.entries(indexBy(instancedLinks, colorAccessor)).map(e => e.reverse()));
      preserveMapperAssignment(instancedLinksGroups, state.instancedLinksDataMapper);
      state.instancedLinksDataMapper
        .onUpdateObj((mesh, links) => {
          // Cache line widths
          mesh.__radii = links.map(cylinderRadiusAccessor);

          // Assign material
          mesh.material?.dispose();
          mesh.material = getLinkMaterial(instancedLinksGroups.get(links), false);
        })
        .digest([...instancedLinksGroups.keys()]);

      // Arrows digest cycle
      if (state.linkDirectionalArrowLength || changedProps.hasOwnProperty('linkDirectionalArrowLength')) {
        const arrowLengthAccessor = accessorFn(state.linkDirectionalArrowLength);
        const _arrowColorAccessor = accessorFn(state.linkDirectionalArrowColor);
        const arrowColorAccessor = d => _arrowColorAccessor(d) || colorAccessor(d) || '#f0f0f0';

        const visibleArrowLinks = visibleLinks.filter(arrowLengthAccessor);
        const instancedArrowLinks = visibleArrowLinks.filter(link => optimizeLinkRenderingAccessor(link));
        const instancedArrowSet = new Set(instancedArrowLinks);
        const individualArrowLinks = visibleArrowLinks.filter(link => !instancedArrowSet.has(link));

        const getArrowGeometry = arrowLength => {
          const coneGeometry = new three.ConeGeometry(arrowLength * 0.25, arrowLength, state.linkDirectionalArrowResolution);
          // Correct orientation
          coneGeometry.translate(0, arrowLength / 2, 0);
          coneGeometry.rotateX(Math.PI / 2);
          return coneGeometry;
        }

        const setMaterialColor = (material, color) => {
          material.color = new three.Color(colorStr2Hex(color));
          material.opacity = state.linkOpacity * 3 * colorAlpha(color);
          material.transparent = material.opacity < 1;
        };

        state.arrowDataMapper
          .onCreateObj(() => {
            const obj = new three.Mesh(undefined, new three.MeshLambertMaterial());
            obj.__linkThreeObjType = 'arrow'; // Add object type
            return obj;
          })
          .onUpdateObj((obj, link) => {
            const arrowLength = arrowLengthAccessor(link);
            if (!obj.geometry.type.match(/^Cone(Buffer)?Geometry$/)
              || obj.geometry.parameters.height !== arrowLength
              || obj.geometry.parameters.radialSegments !== state.linkDirectionalArrowResolution
            ) {
              obj.geometry.dispose();
              obj.geometry = getArrowGeometry(arrowLength);
            }

            setMaterialColor(obj.material, arrowColorAccessor(link));
          })
          .digest(individualArrowLinks);

        const instancedArrowsGroups = new Map(
          indexBy(instancedArrowLinks, [arrowColorAccessor, arrowLengthAccessor], true, true)
            .map(({ keys: [color, len], vals: links }) => [links, { color, len: +len }])
        );
        preserveMapperAssignment(instancedArrowsGroups, state.instancedArrowsDataMapper);
        state.instancedArrowsDataMapper
          .onUpdateObj((mesh, links) => {
            const { color, len } = instancedArrowsGroups.get(links);
            mesh.geometry?.dispose();
            mesh.geometry = getArrowGeometry(len);
            setMaterialColor(mesh.material, color);
          })
          .digest([...instancedArrowsGroups.keys()]);
      }

      // Photon particles digest cycle
      if (state.linkDirectionalParticles || changedProps.hasOwnProperty('linkDirectionalParticles')) {
        const particlesAccessor = accessorFn(state.linkDirectionalParticles);
        const particleWidthAccessor = accessorFn(state.linkDirectionalParticleWidth);
        const particleRadiusAccessor = d => Math.ceil(particleWidthAccessor(d) * 10) / 10 / 2;
        const _particleColorAccessor = accessorFn(state.linkDirectionalParticleColor);
        const particleColorAccessor = d => _particleColorAccessor(d) || colorAccessor(d) || '#f0f0f0';
        const particleObjectAccessor = accessorFn(state.linkDirectionalParticleThreeObject);

        const particleMaterialCache = {};
        const getParticleMaterial = color => {
          if (!particleMaterialCache.hasOwnProperty(color)) {
            const materialColor = new three.Color(colorStr2Hex(color));
            const opacity = state.linkOpacity * 3;
            particleMaterialCache[color] = new three.MeshLambertMaterial({
              color: materialColor,
              transparent: opacity < 1,
              opacity
            });
          }
          return particleMaterialCache[color];
        }

        const visibleParticleLinks = visibleLinks.filter(particlesAccessor);
        const instancedParticleLinks = visibleParticleLinks.filter(link => optimizeLinkRenderingAccessor(link) && !particleObjectAccessor(link));
        const instancedParticleLinkSet = new Set(instancedParticleLinks);
        const individualParticleLinks = visibleParticleLinks.filter(link => !instancedParticleLinkSet.has(link));

        const particleGeometriesCache = {}; // indexed by particle radius
        state.particlesDataMapper
          .onCreateObj(() => {
            const obj = new three.Group();
            obj.__linkThreeObjType = 'photons'; // Add object type
            return obj;
          })
          .onUpdateObj((obj, link) => {
            const curPhoton = !!obj.children.length && obj.children[0];
            const customObj = particleObjectAccessor(link);

            let particleGeometry, particleMaterial;
            if (customObj) {
              particleGeometry = customObj.geometry;
              particleMaterial = customObj.material;
            } else {
              const photonR = particleRadiusAccessor(link);
              const numSegments = state.linkDirectionalParticleResolution;

              if (curPhoton
                && curPhoton.geometry.parameters.radius === photonR
                && curPhoton.geometry.parameters.widthSegments === numSegments) {
                particleGeometry = curPhoton.geometry;
              } else {
                if (!particleGeometriesCache.hasOwnProperty(photonR)) {
                  particleGeometriesCache[photonR] = new three.SphereGeometry(photonR, numSegments, numSegments);
                }
                particleGeometry = particleGeometriesCache[photonR];
              }

              const photonColor = particleColorAccessor(link);
              particleMaterial = getParticleMaterial(photonColor);

              if (curPhoton
                && curPhoton.material.color.equals(particleMaterial.color)
                && curPhoton.material.opacity === particleMaterial.opacity
              ) {
                particleMaterial = curPhoton.material;
              }
            }

            if (curPhoton) {
              // Dispose of previous particles
              curPhoton.geometry !== particleGeometry && curPhoton.geometry.dispose();
              curPhoton.material !== particleMaterial && curPhoton.material.dispose();
            }

            const numPhotons = Math.round(Math.abs(particlesAccessor(link)));
            if (curPhoton?.count !== numPhotons) {
              curPhoton && emptyObject(obj);
              numPhotons && obj.add(new three.InstancedMesh(particleGeometry, particleMaterial, numPhotons));
            } else {
              curPhoton.geometry = particleGeometry;
              curPhoton.material = particleMaterial;
            }
          })
          .digest(individualParticleLinks);

        // instanced particles
        const instancedParticles = instancedParticleLinks.map(link => {
          const radius = particleRadiusAccessor(link);
          const color = particleColorAccessor(link);
          const count = Math.round(Math.abs(particlesAccessor(link)));
          return [...new Array(count)].map((_, idx) => ({ link, idx, count, radius, color }));
        }).flat();
        const particleGroups = new Map(Object.entries(indexBy(instancedParticles, 'color')).map(e => e.reverse()));
        preserveMapperAssignment(particleGroups, state.instancedParticlesDataMapper, (a, b) => a.every((da , i) => da.link === b[i].link && da.idx === b[i].idx));

        const mat4 = new three.Matrix4();
        state.instancedParticlesDataMapper
          .onUpdateObj((mesh, particles) => {
            // Set scaling matrices
            particles.forEach(({ radius }, idx) => mesh.setMatrixAt(idx, mat4.makeScale(radius, radius, radius)));
            // Set material
            mesh.material?.dispose();
            mesh.material = getParticleMaterial(particleGroups.get(particles));
          })
          .digest([...particleGroups.keys()]);
      }
    }

    state._flushObjects = false; // reset objects refresh flag

    // simulation engine
    if (hasAnyPropChanged([
      'graphData',
      'nodeId',
      'linkSource',
      'linkTarget',
      'numDimensions',
      'forceEngine',
      'dagMode',
      'dagNodeFilter',
      'dagLevelDistance'
    ])) {
      state.engineRunning = false; // Pause simulation

      // parse links
      state.graphData.links.forEach(link => {
        link.source = link[state.linkSource];
        link.target = link[state.linkTarget];
      });

      // Feed data to force-directed layout
      const isD3Sim = state.forceEngine !== 'ngraph';
      let layout;
      if (isD3Sim) {
        // D3-force
        (layout = state.d3ForceLayout)
          .stop()
          .alpha(1)// re-heat the simulation
          .numDimensions(state.numDimensions)
          .nodes(state.graphData.nodes);

        // add links (if link force is still active)
        const linkForce = state.d3ForceLayout.force('link');
        if (linkForce) {
          linkForce
            .id(d => d[state.nodeId])
            .links(state.graphData.links);
        }

        // setup dag force constraints
        const nodeDepths = state.dagMode && getDagDepths(
          state.graphData,
          node => node[state.nodeId],
          {
            nodeFilter: state.dagNodeFilter,
            onLoopError: state.onDagError || undefined
          }
        );
        const maxDepth = Math.max(...Object.values(nodeDepths || []));
        const dagLevelDistance = state.dagLevelDistance || (
          state.graphData.nodes.length / (maxDepth || 1) * DAG_LEVEL_NODE_RATIO
          * (['radialin', 'radialout'].indexOf(state.dagMode) !== -1 ? 0.7 : 1)
        );

        // Reset relevant f* when swapping dag modes
        if (['lr', 'rl', 'td', 'bu', 'zin', 'zout'].includes(changedProps.dagMode)) {
          const resetProp = ['lr', 'rl'].includes(changedProps.dagMode) ? 'fx' : ['td', 'bu'].includes(changedProps.dagMode) ? 'fy' : 'fz';
          state.graphData.nodes.filter(state.dagNodeFilter).forEach(node => delete node[resetProp]);
        }

        // Fix nodes to x,y,z for dag mode
        if (['lr', 'rl', 'td', 'bu', 'zin', 'zout'].includes(state.dagMode)) {
          const invert = ['rl', 'td', 'zout'].includes(state.dagMode);
          const fixFn = node => (nodeDepths[node[state.nodeId]] - maxDepth / 2) * dagLevelDistance * (invert ? -1 : 1);

          const resetProp = ['lr', 'rl'].includes(state.dagMode) ? 'fx' : ['td', 'bu'].includes(state.dagMode) ? 'fy' : 'fz';
          state.graphData.nodes.filter(state.dagNodeFilter).forEach(node => node[resetProp] = fixFn(node));
        }

        // Use radial force for radial dags
        state.d3ForceLayout.force('dagRadial',
          ['radialin', 'radialout'].indexOf(state.dagMode) !== -1
            ? d3ForceRadial(node => {
                const nodeDepth = nodeDepths[node[state.nodeId]] || -1;
                return (state.dagMode === 'radialin' ? maxDepth - nodeDepth : nodeDepth) * dagLevelDistance;
              })
              .strength(node => state.dagNodeFilter(node) ? 1 : 0)
            : null
        );
      } else {
        // ngraph
        const graph = ngraph.graph();
        state.graphData.nodes.forEach(node => { graph.addNode(node[state.nodeId]); });
        state.graphData.links.forEach(link => { graph.addLink(link.source, link.target); });
        layout = ngraph.forcelayout(graph, { dimensions: state.numDimensions, ...state.ngraphPhysics });
        layout.graph = graph; // Attach graph reference to layout
      }

      for (
        let i = 0;
        i < state.warmupTicks && !(isD3Sim && state.d3AlphaMin > 0 && state.d3ForceLayout.alpha() < state.d3AlphaMin);
        i++
      ) {
        layout[isD3Sim ? "tick" : "step"]();
      } // Initial ticks before starting to render

      state.layout = layout;
      this.resetCountdown();
    }

    state.engineRunning = true; // resume simulation

    state.onFinishUpdate();
  }
});

//

function setInstanceTransform(mesh, instanceIndex, start, end, stretch = false, r = 1) {
  const startPosition = new three.Vector3(start.x, start.y || 0, start.z || 0);
  const endPosition = new three.Vector3(end.x, end.y || 0, end.z || 0);
  const length = startPosition.distanceTo(endPosition);
  const target = endPosition.clone();
  mesh.parent.localToWorld(target);

  const transform = new three.Group();
  transform.parent = mesh.parent; // respect scene orientation in lookat
  transform.position.copy(startPosition);
  transform.lookAt(target);
  transform.scale.set(r, r, stretch ? length * 1.01 : 1);
  transform.updateMatrix();
  mesh.setMatrixAt(instanceIndex, transform.matrix);
}

function createLinkCylinderGeometry(radius, resolution, openEnded = false) {
  const geometry = new three.CylinderGeometry(radius, radius, 1, resolution, 1, openEnded);
  geometry[applyMatrix4Fn](new three.Matrix4().makeTranslation(0, 0.5, 0));
  geometry[applyMatrix4Fn](new three.Matrix4().makeRotationX(Math.PI / 2));
  return geometry;
}

function preserveMapperAssignment(dataMap, mapper, equals = (a, b, bSet) => a.every(d => bSet.has(d))) {
  [...dataMap.entries()].forEach(([data, val]) => { // preserve previous unchanged sets
    let dSet;
    mapper.entries().some(([prevData]) => {
      !dSet && (dSet = new Set(data));
      if (data.length === prevData.length && equals(prevData, data, dSet)) {
        dataMap.delete(data);
        dataMap.set(prevData, val);
        return true;
      }
    })
  });
}
