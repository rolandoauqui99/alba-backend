import { OpenSees3DStaticStrategy,OpenSeesLinearTimeHistory,OpenSeesPushover,OpenSeesUnitLoadStrategy } from '@app-alba/opensees-engine';
import type { SpatialStructuralModel } from '@app-alba/structural-core';
import type { FloorMotionDefinition, LinearTimeHistoryDefinition } from '@app-alba/structural-core/domain/TimeHistory';
import type { PushoverDefinition } from '@app-alba/structural-core/domain/Pushover';

const RESULT_MARKER = '__APP_ALBA_OPENSEES_RESULT__';

interface WorkerRequest {
  model: SpatialStructuralModel;
  purpose?:'static'|'unit-loads'|'periods'|'time-history'|'floor-motion'|'pushover';
  pushover?: readonly PushoverDefinition[];
  timeHistory?: LinearTimeHistoryDefinition;
  floorMotion?: FloorMotionDefinition;
  bindingPath?: string;
}

void readInput().then(async (request) => {
  try {
    const options = request.bindingPath ? { bindingPath: request.bindingPath } : {};
    const result = request.purpose === 'periods' ? new OpenSeesLinearTimeHistory(options).periods(request.model)
      : request.purpose === 'time-history' ? new OpenSeesLinearTimeHistory(options).analyze(request.model, request.timeHistory!)
      : request.purpose === 'floor-motion' ? new OpenSeesLinearTimeHistory(options).floorMotion(request.model, request.floorMotion!)
      : request.purpose === 'pushover' ? request.pushover!.map((definition) => new OpenSeesPushover(options).analyze(request.model, definition))
      : await new (request.purpose === 'unit-loads' ? OpenSeesUnitLoadStrategy : OpenSees3DStaticStrategy)(options).analyze(request.model);
    process.stdout.write(`${RESULT_MARKER}${JSON.stringify({ ok: true, result })}\n`);
  } catch (error) {
    process.stdout.write(`${RESULT_MARKER}${JSON.stringify({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    })}\n`);
    process.exitCode = 1;
  }
}).catch((error) => {
  process.stdout.write(`${RESULT_MARKER}${JSON.stringify({
    ok: false,
    message: error instanceof Error ? error.message : String(error),
  })}\n`);
  process.exitCode = 1;
});

async function readInput(): Promise<WorkerRequest> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as WorkerRequest;
}
