import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";

const gpsPingSchema = z.object({
  recordedOn: z
    .string()
    .datetime()
    .describe("UTC timestamp when the GPS ping was recorded"),
  latitude: z.number().describe("Latitude in decimal degrees"),
  longitude: z.number().describe("Longitude in decimal degrees"),
  speed: z.number().optional().describe("Speed reported by the source device"),
  heading: z.number().optional().describe("Heading in degrees from true north"),
  accuracy: z.number().optional().describe("GPS horizontal accuracy in meters"),
  technicianId: z.number().int().optional().describe("Related technician ID"),
  vehicleId: z.number().int().optional().describe("Related vehicle ID"),
  providerTechnicianId: z
    .string()
    .optional()
    .describe("Technician identifier from the provider system"),
});

export function registerPeopleGpsTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "people_gps_create",
    domain: "people",
    operation: "write",
    description: "Submit GPS pings from an external provider",
    schema: {
      gpsProvider: z.string().regex(/^[A-Za-z0-9_-]+$/, "GPS provider must be alphanumeric, hyphens, or underscores").describe("GPS provider identifier"),
      pings: z
        .array(gpsPingSchema)
        .min(1)
        .describe("One or more GPS ping events to ingest"),
    },
    request: ({ gpsProvider, pings }) => client.post(
      `/tenant/{tenant}/gps-provider/${gpsProvider}/gps-pings`,
      { pings },
    ),
  });
}
