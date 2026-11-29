import * as d3 from 'd3';
import { GraphData, GraphLink, GraphNode } from './import';

const fallbackWidth = 1000;
const fallbackHeight = 1000;

const typeColor: Record<string, string> = {
    P: '#2f5d9f', // Prof
    T: '#3d6b4f', // TA
    M: '#8a5a2b', // Peer Mentors
    S: '#6b3d6b', // Students
    C: '#7ee7fc', // CPC Execs
};

const typeLabel: Record<string, string> = {
    P: 'Prof',
    T: 'TA',
    M: 'Peer Mentors',
    S: 'Students',
    C: 'CPC Execs',
};

export type GraphSimulation = d3.Simulation<GraphNode, GraphLink>;

// Builds a force-directed graph from imported node/link data and draws it
// into the given element (or #graph, which main.tsx mounts on the page).
export function createGraph(
    data: GraphData,
    container: HTMLElement | string = '#graph',
): GraphSimulation {
    const element = resolveContainer(container);
    const width = element.clientWidth || fallbackWidth;
    const height = element.clientHeight || fallbackHeight;
    const root = d3.select(element);

    root.selectAll('*').remove();

    const svg = root
        .append('svg')
        .attr('width', width)
        .attr('height', height)
        .attr('viewBox', `0 0 ${width} ${height}`)
        .style('cursor', 'grab');

    // Stays put so empty space is always hittable for pan, even after zoom.
    svg.append('rect')
        .attr('width', width)
        .attr('height', height)
        .attr('fill', 'transparent')
        .attr('pointer-events', 'all');

    const zoomLayer = svg.append('g');

    const zoom = d3
        .zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.25, 8])
        .on('start', (event) => {
            if (event.sourceEvent instanceof MouseEvent && event.sourceEvent.type === 'mousedown') {
                svg.style('cursor', 'grabbing');
            }
        })
        .on('end', () => {
            svg.style('cursor', 'grab');
        })
        .on('zoom', (event) => {
            zoomLayer.attr('transform', event.transform.toString());
        });

    svg.call(zoom);

    const controls = root.append('div').attr('class', 'zoom-controls');

    controls
        .append('button')
        .attr('type', 'button')
        .attr('aria-label', 'Zoom in')
        .text('+')
        .on('click', () => {
            svg.transition().duration(200).call(zoom.scaleBy, 1.4);
        });

    controls
        .append('button')
        .attr('type', 'button')
        .attr('aria-label', 'Zoom out')
        .text('−')
        .on('click', () => {
            svg.transition().duration(200).call(zoom.scaleBy, 1 / 1.4);
        });

    controls
        .append('button')
        .attr('type', 'button')
        .attr('aria-label', 'Reset zoom')
        .text('Reset')
        .on('click', () => {
            svg.transition().duration(250).call(zoom.transform, d3.zoomIdentity);
        });

    const legend = root.append('div').attr('class', 'graph-legend').attr('aria-label', 'Node types');

    for (const [type, color] of Object.entries(typeColor)) {
        const row = legend.append('div').attr('class', 'graph-legend-row');
        row.append('span')
            .attr('class', 'graph-legend-swatch')
            .style('background', color);
        row.append('span')
            .attr('class', 'graph-legend-label')
            .text(typeLabel[type] ?? type);
    }

    const neighbors = neighborMap(data.links);
    const degreeOf = (id: string) => neighbors.get(id)?.size ?? 0;
    const cx = width / 2;
    const cy = height / 2;
    const cloudRadius = Math.min(width, height) * 0.42;
    const large = data.nodes.length > 200;

    scatterInDisk(data.nodes, cx, cy, cloudRadius);

    const nodeRadius = (node: GraphNode) => {
        const degree = degreeOf(node.id);
        if (degree === 0) {
            return 3;
        }
        return 3.5 + Math.min(degree, 12) * 0.45;
    };

    const simulation = d3
        .forceSimulation(data.nodes)
        .alphaDecay(large ? 0.06 : 0.04)
        .velocityDecay(0.4)
        .force(
            'link',
            d3.forceLink<GraphNode, GraphLink>(data.links)
                .id((node) => node.id)
                .distance((link) => {
                    const hubDegree = Math.max(
                        degreeOf(endpointId(link.source)),
                        degreeOf(endpointId(link.target)),
                    );
                    return 36 + 16 * Math.min(hubDegree, 8);
                })
                .strength(0.3),
        )
        .force(
            'charge',
            d3.forceManyBody<GraphNode>()
                .theta(1.1)
                .strength((node) => {
                    const degree = degreeOf(node.id);
                    if (degree === 0) {
                        return -6;
                    }
                    return -90 - 40 * degree;
                })
                .distanceMax(cloudRadius * 1.4),
        )
        .force('center', d3.forceCenter(cx, cy))
        .force('x', d3.forceX(cx).strength(0.04))
        .force('y', d3.forceY(cy).strength(0.04))
        .force(
            'collide',
            d3.forceCollide<GraphNode>()
                .radius((node) => {
                    const degree = degreeOf(node.id);
                    return degree === 0 ? nodeRadius(node) + 1 : nodeRadius(node) + 4;
                })
                .strength(0.7)
                .iterations(1),
        );

    // Settle layout offscreen first so the browser isn't painting every early tick.
    simulation.stop();
    for (let i = 0; i < (large ? 180 : 80); i += 1) {
        simulation.tick();
    }

    const link = zoomLayer
        .append('g')
        .attr('class', 'links')
        .attr('stroke', '#6b7280')
        .attr('stroke-opacity', 0.28)
        .attr('stroke-width', 0.9)
        .attr('pointer-events', 'none')
        .selectAll<SVGLineElement, GraphLink>('line')
        .data(data.links)
        .join('line');

    const node = zoomLayer
        .append('g')
        .attr('class', 'nodes')
        .selectAll<SVGGElement, GraphNode>('g')
        .data(data.nodes)
        .join('g')
        .attr('cursor', 'pointer');

    node.append('circle')
        .attr('r', nodeRadius)
        .attr('fill', (d: GraphNode) => typeColor[d.type ?? ''] ?? '#2f5d9f');

    node.append('text')
        .text((d: GraphNode) => d.id)
        .attr('class', 'node-label')
        .attr('text-anchor', 'middle')
        .attr('y', (d: GraphNode) => nodeRadius(d) + 10)
        .attr('fill', '#1c1917')
        .attr('font-size', 10)
        .attr('font-family', 'ui-sans-serif, system-ui, sans-serif')
        .attr('pointer-events', 'none');

    const linkNodes = link.nodes();
    const nodeNodes = node.nodes();

    let hoveredId: string | null = null;

    const clearHighlight = () => {
        if (!hoveredId) {
            return;
        }
        for (const el of nodeNodes) {
            el.classList.remove('highlighted');
        }
        for (const el of linkNodes) {
            el.classList.remove('highlighted');
        }
        hoveredId = null;
    };

    node
        .on('mouseenter', (_event, hovered) => {
            clearHighlight();
            hoveredId = hovered.id;

            const connected = neighbors.get(hovered.id) ?? new Set<string>();
            data.nodes.forEach((d, index) => {
                if (d.id === hovered.id || connected.has(d.id)) {
                    nodeNodes[index]?.classList.add('highlighted');
                }
            });
            data.links.forEach((d, index) => {
                if (touches(d, hovered.id)) {
                    linkNodes[index]?.classList.add('highlighted');
                }
            });
        })
        .on('mouseleave', clearHighlight);

    const paint = () => {
        for (let i = 0; i < data.links.length; i += 1) {
            const d = data.links[i];
            const el = linkNodes[i];
            if (!d || !el) {
                continue;
            }
            el.setAttribute('x1', String(coord(d.source, 'x')));
            el.setAttribute('y1', String(coord(d.source, 'y')));
            el.setAttribute('x2', String(coord(d.target, 'x')));
            el.setAttribute('y2', String(coord(d.target, 'y')));
        }

        for (let i = 0; i < data.nodes.length; i += 1) {
            const d = data.nodes[i];
            const el = nodeNodes[i];
            if (!d || !el) {
                continue;
            }
            el.setAttribute('transform', `translate(${d.x ?? 0},${d.y ?? 0})`);
        }
    };

    const freeze = () => {
        for (const graphNode of data.nodes) {
            graphNode.vx = 0;
            graphNode.vy = 0;
        }
        simulation.stop();
        paint();
    };

    paint();
    simulation.on('tick', paint);
    simulation.on('end', freeze);
    freeze();

    node.call(
        d3.drag<SVGGElement, GraphNode>()
            .on('start', (event, d) => {
                event.sourceEvent.stopPropagation();
                // Wake the sim only while dragging so neighbors follow.
                if (!event.active) {
                    simulation.alphaDecay(large ? 0.06 : 0.04).alphaTarget(0.25).restart();
                }
                d.fx = d.x;
                d.fy = d.y;
            })
            .on('drag', (event, d) => {
                d.fx = event.x;
                d.fy = event.y;
            })
            .on('end', (event, d) => {
                d.fx = null;
                d.fy = null;
                if (!event.active) {
                    // Cool down quickly, then freeze hard so it doesn't keep jittering.
                    simulation.alphaTarget(0).alphaDecay(0.12);
                }
            }),
    );

    return simulation;
}

export function clearGraph(container: HTMLElement | string = '#graph'): void {
    d3.select(resolveContainer(container)).selectAll('*').remove();
}

function resolveContainer(container: HTMLElement | string): HTMLElement {
    if (typeof container !== 'string') {
        return container;
    }

    const element = document.querySelector(container);
    if (!(element instanceof HTMLElement)) {
        throw new Error(`No graph container found for ${container}`);
    }

    return element;
}

function coord(endpoint: GraphLink['source'], axis: 'x' | 'y'): number {
    return typeof endpoint === 'object' ? endpoint[axis] ?? 0 : 0;
}

function endpointId(endpoint: GraphLink['source'] | GraphLink['target']): string {
    return typeof endpoint === 'object' ? endpoint.id : String(endpoint);
}

function touches(link: GraphLink, nodeId: string): boolean {
    return endpointId(link.source) === nodeId || endpointId(link.target) === nodeId;
}

function neighborMap(links: GraphLink[]): Map<string, Set<string>> {
    const neighbors = new Map<string, Set<string>>();

    const remember = (a: string, b: string) => {
        if (!neighbors.has(a)) {
            neighbors.set(a, new Set());
        }
        neighbors.get(a)!.add(b);
    };

    for (const link of links) {
        const source = endpointId(link.source);
        const target = endpointId(link.target);
        remember(source, target);
        remember(target, source);
    }

    return neighbors;
}

function scatterInDisk(nodes: GraphNode[], cx: number, cy: number, radius: number): void {
    nodes.forEach((node, index) => {
        const angle = (2 * Math.PI * index) / Math.max(nodes.length, 1) + Math.random() * 0.4;
        const r = radius * Math.sqrt(Math.random());
        node.x = cx + r * Math.cos(angle);
        node.y = cy + r * Math.sin(angle);
    });
}
