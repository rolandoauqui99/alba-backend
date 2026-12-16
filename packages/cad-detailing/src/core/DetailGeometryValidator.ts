import type { DetailMember } from "./types.js";
import { bounds } from "./graphics.js";
export function validateMember(m: DetailMember) {
    if (!m.id.trim() || !["column", "solera", "lintel", "beam", "wall"].includes(m.kind))
        throw new Error("Invalid detail member");
    for (const n of [
        m.length,
        m.width,
        m.depth,
        m.cover,
        ...(m.tie ? [m.tie.diameter, m.tie.physicalDiameter, m.tie.bendInsideDiameter, m.tie.hookTail] : []),
    ])
        if (!Number.isFinite(n) || n <= 0)
            throw new RangeError("Invalid member/tie geometry");
    if (m.outline.length < 3 || (m.tie && m.tie.path.length !== 4))
        throw new Error("Closed section and rectangular hoop contour required");
    if (m.cover >= Math.min(m.width, m.depth) / 2)
        throw new Error("Cover exceeds section");
    if (m.tie && !(m.tie.hookAngle > 0 && m.tie.hookAngle < 180))
        throw new Error("Unsupported hook angle");
    const ids = new Set<string>();
    for (const b of m.bars) {
        if (ids.has(b.id))
            throw new Error("Duplicate bar identity");
        ids.add(b.id);
        for (const n of [b.diameter, b.physicalDiameter])
            if (!Number.isFinite(n) || n <= 0)
                throw new Error("Invalid bar diameter");
        for (const n of [b.startExtension, b.endExtension])
            if (!Number.isFinite(n) || n < 0)
                throw new Error("Invalid bar extension");
    }
    for (const points of [m.outline, m.tie?.path ?? [], m.bars.map((b) => b.position)])
        for (const p of points)
            if (![p.x, p.y].every(Number.isFinite))
                throw new Error("Nonfinite geometry");
    if (m.tie) {
        const hoopBounds = bounds(m.tie.path), radius = (m.tie.bendInsideDiameter + m.tie.physicalDiameter) / 2;
        if (2 * radius >=
            Math.min(hoopBounds.max.x - hoopBounds.min.x, hoopBounds.max.y - hoopBounds.min.y))
            throw new Error("Actual hoop bend radius does not fit its contour");
        for (const group of [
            m.tie.stations,
            m.tie.startJointStations,
            m.tie.endJointStations,
            m.tie.footingStations,
        ])
            for (const n of group)
                if (!Number.isFinite(n) || n < 0)
                    throw new Error("Invalid hoop station");
        for (const z of m.tie.zones)
            if (![z.from, z.to, z.spacing].every(Number.isFinite) ||
                z.from < 0 ||
                z.to <= z.from ||
                z.to > m.length ||
                z.spacing <= 0)
                throw new Error("Invalid hoop zone");
    }
    for (const b of m.transverseBars ?? [])
        if (![b.station, b.from, b.to, b.diameter].every(Number.isFinite) || b.station < 0 || b.station > m.length || b.to <= b.from || b.diameter <= 0)
            throw new Error("Invalid transverse reinforcement");
    for (const s of m.splices)
        if (!ids.has(s.barId) ||
            ![s.from, s.to].every(Number.isFinite) ||
            s.from < 0 ||
            s.to <= s.from ||
            s.to > m.length)
            throw new Error("Invalid explicit splice");
    if (m.placement &&
        ![m.placement.origin.x, m.placement.origin.y, m.placement.rotation].every(Number.isFinite))
        throw new Error("Invalid plan placement");
}
