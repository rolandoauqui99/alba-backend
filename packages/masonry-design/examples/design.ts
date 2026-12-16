import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
} from "@app-alba/masonry-design-integration";
const configuration = defaultDesignConfiguration({force:"N",length:"mm"});
const service = createMasonryDesignInUnits({force:"N",length:"mm"});
const result = await service.design(configuration);
console.log("Estado:", result.status, "Explorados:", result.explored);
for (const solution of result.alternatives) {
  console.log(
    solution.section.id,
    solution.reinforcement.bars.length,
    "barras",
    solution.validity,
  );
  console.log("Gobernantes:", solution.verification.governing.join(", "));
}
