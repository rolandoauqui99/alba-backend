/** Immutable transactions: previews do not mutate the source or history. */
export interface ReversibleCommand<T> {
    readonly before: T;
    readonly after: T;
}
export class CommandHistory<T> {
    private past: ReversibleCommand<T>[] = [];
    private future: ReversibleCommand<T>[] = [];
    constructor(private current: T, private limit = 50) { }
    get value() { return this.current; }
    commit(command: ReversibleCommand<T>) { if (command.before !== this.current)
        throw new Error('Stale transaction'); if (command.after === this.current)
        return; this.past.push(command); this.past = this.past.slice(-this.limit); this.future = []; this.current = command.after; }
    undo() { const c = this.past.pop(); if (c) {
        this.future.push(c);
        this.current = c.before;
    } return this.current; }
    redo() { const c = this.future.pop(); if (c) {
        this.past.push(c);
        this.current = c.after;
    } return this.current; }
}
