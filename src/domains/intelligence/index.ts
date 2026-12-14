import type { DomainLoader, ToolRegistrar } from "../../registry.js";
import type { ServiceTitanClient } from "../../client.js";

import { registerIntelligenceCampaignPerformanceTool } from "./campaign-roi.js";
import { registerIntelligenceCsrPerformanceTool } from "./csr-performance.js";
import { registerIntelligenceInvoiceTrackingTool } from "./invoice-tracking.js";
import { registerIntelligenceLaborCostTool } from "./labor-cost.js";
import { registerIntelligenceLookupTool } from "./lookup.js";
import { registerIntelligenceMembershipHealthTool } from "./membership-health.js";
import { registerIntelligenceDailySnapshotTool } from "./operational.js";
import { registerIntelligenceEstimatePipelineTool } from "./pipeline.js";
import { registerIntelligenceRevenueTool } from "./revenue.js";
import { registerIntelligenceTechnicianPerformanceTool } from "./technician-performance.js";
import { withIntelCache } from "./result-cache.js";

function cachedTools(registry: ToolRegistrar, client: ServiceTitanClient): ToolRegistrar {
  return {
    get timezone() { return registry.timezone; },
    get reportBindings() { return registry.reportBindings; },
    register(tool) {
      registry.register({
        ...tool,
        handler: (params, extra) => withIntelCache(
          tool.name,
          {
            params: tool.cacheKeyParams ? tool.cacheKeyParams(params) : params,
            reportBindings: registry.reportBindings,
          },
          () => tool.handler(params, extra),
          tool.cacheTtlMs,
          client,
        ),
      });
    },
  };
}

export const loadIntelligenceDomain: DomainLoader = (client, registry) => {
  // Lookup owns its reference data cache. Other reads cache complete responses.
  registerIntelligenceLookupTool(client, registry);
  const cachedRegistry = cachedTools(registry, client);
  registerIntelligenceRevenueTool(client, cachedRegistry);
  registerIntelligenceTechnicianPerformanceTool(client, cachedRegistry);
  registerIntelligenceMembershipHealthTool(client, cachedRegistry);
  registerIntelligenceEstimatePipelineTool(client, cachedRegistry);
  registerIntelligenceCampaignPerformanceTool(client, cachedRegistry);
  registerIntelligenceDailySnapshotTool(client, cachedRegistry);
  registerIntelligenceCsrPerformanceTool(client, cachedRegistry);
  registerIntelligenceLaborCostTool(client, cachedRegistry);
  registerIntelligenceInvoiceTrackingTool(client, cachedRegistry);
};

export default loadIntelligenceDomain;
