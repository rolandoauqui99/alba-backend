import type { DetailView } from "./types.js";
import { sceneBounds, translatePrimitive } from "./graphics.js";
/** Top-aligned shelves use the full geometry/annotation bounds and preserve requested view scales. */
export class LayoutPlanner {
    place(views: readonly DetailView[], rowWidth: number, gap: number): DetailView[] {
        let x = 0, y = 0, height = 0;
        return views.map((v) => {
            const w = v.bounds.max.x - v.bounds.min.x, h = v.bounds.max.y - v.bounds.min.y;
            if (x > 0 && x + w > rowWidth) {
                x = 0;
                y += height + gap;
                height = 0;
            }
            const primitives = v.primitives.map((p) => translatePrimitive(p, x - v.bounds.min.x, -y - v.bounds.max.y));
            x += w + gap;
            height = Math.max(height, h);
            return { ...v, primitives, bounds: sceneBounds(primitives) };
        });
    }
}
