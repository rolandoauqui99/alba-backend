import {AutoCadAutomationClient} from '../../dist/index.js';

/** Capture native command payloads while exercising the actual session envelope. */
export function nativeSession(transport) {
  return new AutoCadAutomationClient({
    async send(request) {
      if (request.kind !== 'automation' || request.type !== 'native') throw new Error('Expected a unified native request.');
      const response = await transport.send(request.command, request.service) ?? {ok:true};
      if (response.ok === false) return response;
      return {ok: true, data: request.service === 'drawing' ? {handle: response.handle} : response.data};
    },
  });
}
