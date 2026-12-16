/** Small synchronous event source. Publishers and subscribers share only a typed contract. */
export interface EventSource<Events extends object> {
    subscribe<K extends keyof Events>(type: K, listener: (payload: Events[K]) => void): () => void;
}
export class TypedEvents<Events extends object> implements EventSource<Events> {
    private readonly channels: {
        [K in keyof Events]?: Set<(payload: Events[K]) => void>;
    } = {};
    subscribe<K extends keyof Events>(type: K, listener: (payload: Events[K]) => void): () => void {
        const channel = this.channels[type] ?? (this.channels[type] = new Set());
        channel.add(listener);
        return () => { channel.delete(listener); };
    }
    emit<K extends keyof Events>(type: K, payload: Events[K]): void {
        const channel = this.channels[type];
        if (channel)
            for (const listener of [...channel])
                listener(payload);
    }
}
