export interface Point {
    readonly x: number;
    readonly y: number;
}
export interface Bounds {
    readonly min: Point;
    readonly max: Point;
}
export type Role = "concrete" | "steel" | "ties" | "axes" | "dimensions" | "labels" | "titles" | "symbols" | "schedule" | "hidden";
export type ViewKind = "plan" | "profile" | "section" | "details";
export interface Bar {
    readonly id: string;
    readonly catalogId: string;
    readonly diameter: number;
    readonly physicalDiameter: number;
    readonly position: Point;
    readonly face?: "top" | "bottom" | "left" | "right";
    readonly developmentStart?: number;
    readonly developmentEnd?: number;
    readonly startExtension: number;
    readonly endExtension: number;
}
export interface Tie {
    readonly catalogId: string;
    readonly diameter: number;
    readonly physicalDiameter: number;
    readonly path: readonly Point[];
    readonly bendInsideDiameter: number;
    readonly hookAngle: number;
    readonly hookTail: number;
    readonly stations: readonly number[];
    readonly startJointStations: readonly number[];
    readonly endJointStations: readonly number[];
    readonly footingStations: readonly number[];
    readonly zones: readonly {
        id: string;
        from: number;
        to: number;
        spacing: number;
    }[];
}
export interface PlanPlacement {
    readonly origin: Point;
    readonly rotation: number;
}
/** Explicit supplied splice geometry; no overlap is inferred from a boolean or a code rule. */
export interface Splice {
    readonly id: string;
    readonly barId: string;
    readonly from: number;
    readonly to: number;
}
export interface Connection {
    readonly id: string;
    readonly label: string;
    readonly paths: readonly (readonly Point[])[];
}
export interface DetailMember {
    readonly id: string;
    readonly label: string;
    readonly kind: "column" | "solera" | "lintel" | "beam" | "wall";
    readonly length: number;
    readonly width: number;
    readonly depth: number;
    readonly outline: readonly Point[];
    readonly cover: number;
    readonly bars: readonly Bar[];
    readonly tie?: Tie;
    readonly identification?: {
        readonly elementId: string;
        readonly level: string;
        readonly host?: string;
        readonly axis?: string;
    };
    readonly materialNotes?: readonly string[];
    readonly technicalNotes?: readonly string[];
    readonly steelArea?: number;
    readonly steelRatio?: number;
    readonly transverseBars?: readonly {
        readonly id: string;
        readonly station: number;
        readonly from: number;
        readonly to: number;
        readonly diameter: number;
    }[];
    readonly placement?: PlanPlacement;
    readonly splices: readonly Splice[];
    readonly connections: readonly Connection[];
}
export interface PrimitiveBase {
    readonly id: string;
    readonly role: Role;
}
export type Primitive = PrimitiveBase & ({
    readonly kind: "dimension";
    readonly a: Point;
    readonly b: Point;
    readonly lineA: Point;
    readonly lineB: Point;
    readonly textPosition: Point;
    readonly textHeight: number;
    readonly extensionOffset: number;
    readonly arrowSize: number;
    readonly text: string;
    readonly measurement: number;
} | {
    readonly kind: "line";
    readonly a: Point;
    readonly b: Point;
} | {
    readonly kind: "polyline";
    readonly points: readonly Point[];
    readonly closed: boolean;
    readonly filled?: boolean;
} | {
    readonly kind: "circle";
    readonly center: Point;
    readonly radius: number;
    readonly filled?: boolean;
} | {
    readonly kind: "arc";
    readonly center: Point;
    readonly radius: number;
    readonly start: number;
    readonly end: number;
} | {
    readonly kind: "text";
    readonly position: Point;
    readonly height: number;
    readonly text: string;
});
export interface DetailView {
    readonly id: string;
    readonly memberId: string;
    readonly kind: ViewKind | "assembly";
    readonly primitives: readonly Primitive[];
    readonly bounds: Bounds;
    readonly scale: number;
}
export interface DrawingScene {
    readonly schema: "cad-detail-scene/1";
    readonly id: string;
    readonly views: readonly DetailView[];
    readonly primitives: readonly Primitive[];
    readonly bounds: Bounds;
    readonly diagnostics: readonly string[];
    readonly appearance?: Readonly<Partial<Record<Role, {
        readonly width: number;
        readonly dash?: readonly number[];
    }>>>;
}
/** Presentation only: no unit knowledge in the drawing kernel. */
export interface DetailFormatter {
    bar?(diameter: number, catalogId: string): string;
    length(value: number): string;
    diameter(value: number): string;
    spacing(value: number): string;
    area?(value: number): string;
    ratio?(value: number): string;
}
export interface DrawingOptions {
    readonly id: string;
    readonly views: readonly ViewKind[];
    readonly scales: Readonly<Record<ViewKind, number>>;
    readonly textHeight: number;
    readonly gap: number;
    readonly rowWidth: number;
    readonly dimensionOffset: number;
    readonly formatter: DetailFormatter;
    readonly maxPrimitives: number;
    readonly appearance?: DrawingScene['appearance'];
    readonly symbols?: {
        readonly radius: number;
        readonly arrowSize: number;
        readonly leaderLanding: number;
    };
    readonly dimensionStyle?: {
        readonly textHeight: number;
        readonly arrowSize: number;
        readonly extensionOffset: number;
    };
    readonly elementScales?: Readonly<Partial<Record<DetailMember['kind'], Partial<Record<ViewKind, number>>>>>;
}
