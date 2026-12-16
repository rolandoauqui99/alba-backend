/** A depth for every lintel of a fixture, whatever its handle: what a project gives each of its lintels. */
export const everyLintel = (depth) => new Proxy({}, { get: (_, handle) => typeof handle === 'string' ? depth : undefined });
