import {
    createMasonryDesignInUnits,
    defaultDesignConfiguration,
} from '@app-alba/masonry-design-integration';

import type { DesignConfiguration } from '@rolandoauqui99/masonry-design';

const base = defaultDesignConfiguration({force:"N",length:"mm"});

const configuration: DesignConfiguration = {
    ...base,

    demands: {
        ...base.demands,

        element: {
            id: 'S1',
            kind: 'solera',
            wallId: 'M1X',
            levelId: 'N1',
            length: 4000,
            wallThickness: 150,
            slabThickness: 200,
        },

        regime: 'cracked',

        points: [
            {
                caseId: 'COMB_1',
                station: 0,
                tension: 30000, // N: same physical demand as the former 30 kN example.
                compression: 0,
                shear: 0,
                moment: 0,
                axial: 0,
                torsion: 0,
            },
        ],

        origin: {
            ...base.demands.origin,
            sourceIds: ['S1'],
            procedure: 'Tracción de diseño ingresada manualmente',
        },
    },

    materials: {
        concrete: { fc: 21, normalWeight: true },
        steel: { fy: 420, fyt: 420, es: 200000 },
    },

    context: {
        ...base.context,
        cover: 25,
        story: 1,
    },

    constraints: {
        ...base.constraints,
        sections: {
            mode: 'fixed',
            section: { width: 150, depth: 200 },
        },
    },
};

const design = createMasonryDesignInUnits({force:"N",length:"mm"});

// Requisitos sin seleccionar barras.
const requirements = design.calculateRequirements(configuration, {
    id: '150x200',
    width: 150,
    depth: 200,
});

console.log('As requerido, mm²:', requirements.requiredTotalSteel);

// Selección de armado y verificación.
const result = await design.design(configuration);

console.log('Estado:', result.status);

for (const solution of result.alternatives) {
    console.log({
        seccion: solution.section.id,
        barras: solution.reinforcement.bars.map((b) => b.diameter),
        estribos: solution.reinforcement.stirrup.zones,
        verificacion: solution.validity,
    });
}
